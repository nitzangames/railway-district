// Motion blur from the exposure of one frame. The stock one averages along each pixel's own motion, which leaves moving things
// see-through inside a hard outline, and it takes the vertical motion upside down.
//  - the picture is divided into tiles that know the fastest motion in and around them, so what moves can spill over what rests;
//  - each pixel averages along its own motion, but only over surfaces that are as far away as itself or farther;
//  - then whatever is nearer and fast enough to have crossed the pixel during the exposure is laid over it, by the share of time it was there.
import { Fn, If, Loop, float, frameId, int, interleavedGradientNoise, length, max, min, mix, rtt, screenCoordinate, uv, vec2, vec4 } from 'three/tsl';

const TILE = 24;		// output pixels

/** color: rtt node. motion( uv ): movement during the exposure in uv. distance( uv ): metres. size: output size in pixels (vec2 node). */
export function exposureBlur( color, motion, distance, size, { own = 9, over = 9 } = {} ) {

	// Half the way travelled, in output pixels, at most one tile and a bit.
	const half = ( q ) => { const v = motion( q ).mul( size ).mul( .5 ).toVar(); return v.mul( min( float( 1 ), float( TILE * 1.25 ).div( length( v ).max( 1e-3 ) ) ) ); };
	const low = { resolutionScale: 1 / TILE };
	const tiles = size.div( TILE ).floor().max( 1 );
	const fastest = rtt( Fn( () => {

		const cell = uv().mul( tiles ).floor().toVar(), best = vec2( 0 ).toVar();
		for ( let y = 0; y < 6; y ++ ) for ( let x = 0; x < 6; x ++ ) {

			const v = half( cell.add( vec2( ( x + .5 ) / 6, ( y + .5 ) / 6 ) ).div( tiles ) ).toVar();
			best.assign( v.dot( v ).greaterThan( best.dot( best ) ).select( v, best ) );

		}
		return vec4( best, 0, 1 );

	} )(), null, null, low );
	const around = rtt( Fn( () => {

		const best = vec2( 0 ).toVar();
		for ( let y = - 1; y <= 1; y ++ ) for ( let x = - 1; x <= 1; x ++ ) {

			const v = fastest.sample( uv().mul( tiles ).floor().add( vec2( x + .5, y + .5 ) ).div( tiles ).clamp( 0, 1 ) ).xy.toVar();
			best.assign( v.dot( v ).greaterThan( best.dot( best ) ).select( v, best ) );

		}
		return vec4( best, 0, 1 );

	} )(), null, null, low );

	return Fn( () => {

		const at = uv(), out = color.sample( at ).rgb.toVar();
		const noise = interleavedGradientNoise( screenCoordinate.xy.add( float( frameId.mod( 64 ) ).mul( 5.588238 ) ) ).toVar();
		// Read at a slightly random place, so that the borders of the tiles do not show.
		const top = around.sample( at.add( vec2( noise.sub( .5 ), noise.mul( 7.13 ).fract().sub( .5 ) ).mul( .7 ).div( tiles ) ).clamp( 0, 1 ) ).xy.toVar();
		If( length( top ).greaterThan( .5 ), () => {

			const v = half( at ).toVar(), speed = length( v ).toVar(), z = distance( at ).toVar();
			If( speed.greaterThan( .5 ), () => {

				const sum = vec4( 0 ).toVar();
				Loop( { start: int( 0 ), end: int( own ), type: 'int', condition: '<' }, ( { i } ) => {

					const q = at.add( v.mul( float( i ).add( noise ).div( own ).mul( 2 ).sub( 1 ) ).div( size ) ).toVar(), zq = distance( q ).toVar();
					const w = zq.sub( z ).div( min( z, zq ).mul( .06 ).add( .03 ) ).add( 1.5 ).saturate();
					sum.addAssign( vec4( color.sample( q ).rgb.mul( w ), w ) );

				} );
				out.assign( sum.rgb.add( out.mul( .05 ) ).div( sum.a.add( .05 ) ) );

			} );
			// Something passing in front with a motion of its own.
			If( length( top.sub( v ) ).greaterThan( 1 ), () => {

				const sum = vec4( 0 ).toVar(), way = top.div( length( top ) ).toVar();
				Loop( { start: int( 0 ), end: int( over ), type: 'int', condition: '<' }, ( { i } ) => {

					const t = float( i ).add( noise ).div( over ).mul( 2 ).sub( 1 ).toVar(), off = top.mul( t ).toVar(), q = at.add( off.div( size ) ).toVar();
					const zq = distance( q ).toVar(), nearer = z.sub( zq ).div( min( z, zq ).mul( .06 ).add( .03 ) ).sub( .5 ).saturate();
					const reach = half( q ).dot( way ).abs().sub( length( off ) ).add( 1 ).saturate();
					const w = nearer.mul( reach );
					sum.addAssign( vec4( color.sample( q ).rgb.mul( w ), w ) );

				} );
				out.assign( mix( out, sum.rgb.div( max( sum.a, 1e-3 ) ), sum.a.div( over ).saturate() ) );

			} );

		} );
		return vec4( out, 1 );

	} )();

}
