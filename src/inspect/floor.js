// Studio floor: trowelled concrete under the asset that turns into the sky's own horizon further out, so there is no edge of the world to look at.
import * as THREE from 'three/webgpu';
import { Fn, abs, cameraPosition, equirectUV, float, fract, fwidth, luminance, max, mix, output, positionLocal, positionPrevious, positionWorld, smoothstep, texture, vec3, vec4 } from 'three/tsl';
import { turned } from '../render/gi.js';
import { BACKDROP, HORIZON } from '../engine.js';

/** centre: where the floor is not yet lost in the distance (a uniform, for something that moves over it). grid: painted lines every metre and every five. */
export function createFloor( M, sky, gi, { centre = null, grid = false } = {} ) {

	const { lin, col, masks } = M.helpers, p = positionWorld.xz;
	const L = M.detiled( 'slab', p, 1, texture( masks, p.mul( .19 ) ).r );
	const away = positionWorld.sub( cameraPosition ), out = ( centre ? p.sub( centre ) : p ).length(), fade = smoothstep( 14, 90, out );
	// Stains are toned down, more so with distance, where their repeat would show.
	L.c = mix( L.c, vec3( .30, .29, .275 ).mul( luminance( L.c ).mul( .4 ).add( .88 ) ), smoothstep( 1, 14, out ).mul( .35 ).add( .6 ) ).mul( col( lin( .60, .59, .575 ) ) );
	if ( grid ) {

		const line = ( every, w ) => { const q = p.div( every ), d = abs( fract( q.sub( .5 ) ).sub( .5 ) ).mul( every ), px = fwidth( p ).max( .0004 ), s = px.max( w ), l = smoothstep( s.mul( .75 ), s.mul( .3 ), d ).mul( float( w ).div( s ) ); return max( l.x, l.y ); };
		L.c = mix( L.c, vec3( .70, .69, .66 ), max( line( 1, .012 ).mul( .42 ), line( 5, .035 ).mul( .75 ) ).mul( smoothstep( 34, 12, out ) ).mul( L.h.mul( .5 ).add( .6 ) ) );

	}
	const horizon = texture( sky, equirectUV( turned( vec3( away.x.div( away.xz.length() ), HORIZON, away.z.div( away.xz.length() ) ).normalize(), gi.skyTurn ) ) ).level( 0 ).rgb.mul( BACKDROP );
	const m = M.finish( Object.assign( new THREE.MeshStandardNodeMaterial(), { name: 'studio' } ), L, {} );
	m.outputNode = vec4( mix( output.rgb, horizon, fade ), 1 );
	if ( centre ) m.positionNode = Fn( () => {

		// The sheet goes along, but its motion vectors are those of ground that stays put.
		const go = vec3( centre.x, 0, centre.y );
		positionPrevious.addAssign( go );
		return positionLocal.add( go );

	} )();
	return m;

}
