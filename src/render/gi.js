// Baked global illumination: a 3D grid of six-axis irradiance ("ambient cube") plus sky visibility and sun visibility.
// Implemented as a light, so every lit material, instanced or not, picks it up without per-material wiring.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, vec4, float, uniform, texture3D, normalWorld, positionWorld, positionViewDirection, normalView,
	cameraWorldMatrix, roughness, positionView, smoothstep, pmremTexture, max, min, mix, saturate, cos, sin
} from 'three/tsl';
import { files } from '../files.js';

/** Direction in which to look up the sky when sun and sky have been turned by an angle round the vertical axis. */
export const turned = ( dir, angle ) => {

	if ( ! angle ) return dir;
	const c = cos( angle ), s = sin( angle );
	return vec3( dir.x.mul( c ).sub( dir.z.mul( s ) ), dir.y, dir.x.mul( s ).add( dir.z.mul( c ) ) );

};

export class GIVolume extends THREE.Light {

	/**
	 * @param {{texture:THREE.Data3DTexture, fog:THREE.Data3DTexture, min:number[], max:number[], res:number[]}} data
	 * @param {THREE.Texture} sky
	 * @param skyTurn optional uniform: angle the sky has been turned by
	 */
	constructor( data, sky, skyTurn = null ) {

		super( 0xffffff, 1 );
		this.isGIVolume = true;
		this.type = 'GIVolume';
		this.volumeMap = data.texture;
		this.fogMap = data.fog;
		this.sky = sky;
		this.skyTurn = skyTurn;
		this.uMin = uniform( new THREE.Vector3( ...data.min ) );
		this.uSize = uniform( new THREE.Vector3( ...data.max ).sub( new THREE.Vector3( ...data.min ) ) );
		this.uRes = uniform( new THREE.Vector3( ...data.res ) );
		this.uIntensity = uniform( 1 );
		this.uSpecular = uniform( 1 );
		this.data = data;
		/** The endless line: the volume repeats along z, and its six directions are stacked in y instead of z. */
		this.ring = data.ring === true;

	}

	/** Mean irradiance (luminance) ahead of the camera, read from the baked probes on the CPU. */
	meter( pos, dir ) {

		const { res, min, max } = this.data, px = this.data.fog.image.data, h = THREE.DataUtils.fromHalfFloat;
		let sum = 0, w = 0;
		for ( let i = 0; i < 6; i ++ ) {

			const d = 1 + i * 3.2, k = 1 / ( 1 + i * .35 );
			let o = 0, stride = 1;
			for ( let a = 0; a < 3; a ++ ) {

				const q = pos.getComponent( a ) + dir.getComponent( a ) * d;
				const n = Math.floor( ( q - ( a === 2 ? this.uMin.value.z : min[ a ] ) ) / ( max[ a ] - min[ a ] ) * res[ a ] );
				o += stride * ( a === 2 && this.ring ? ( n % res[ 2 ] + res[ 2 ] ) % res[ 2 ] : Math.max( 0, Math.min( res[ a ] - 1, n ) ) );
				stride *= res[ a ];

			}
			o *= 4;
			sum += k * ( .2126 * h( px[ o ] ) + .7152 * h( px[ o + 1 ] ) + .0722 * h( px[ o + 2 ] ) );
			w += k;

		}
		return sum / w;

	}

}

/** Irradiance along direction n at volume coordinate uvw (0..1), alpha = sky visibility in that hemisphere. */
export const sampleCube = ( gi, uvw, n ) => {

	// Six slabs stacked in Z: +x -x +y -y +z -z. Clamping to texel centres keeps the filter inside its slab.
	const half = float( 0.5 ).div( gi.uRes );
	const k = uvw.clamp( half, half.oneMinus() ), c = ( gi.ring ? vec3( k.xy, uvw.z ) : k ).toVar();
	const n2 = n.mul( n ).toVar();
	const slab = ( i ) => gi.ring ? vec3( c.x, c.y.add( i ).div( 6 ), c.z ) : vec3( c.x, c.y, c.z.add( i ).div( 6 ) );
	const sx = texture3D( gi.volumeMap, slab( n.x.greaterThan( 0 ).select( float( 0 ), float( 1 ) ) ) ).level( 0 );
	const sy = texture3D( gi.volumeMap, slab( n.y.greaterThan( 0 ).select( float( 2 ), float( 3 ) ) ) ).level( 0 );
	const sz = texture3D( gi.volumeMap, slab( n.z.greaterThan( 0 ).select( float( 4 ), float( 5 ) ) ) ).level( 0 );
	return sx.mul( n2.x ).add( sy.mul( n2.y ) ).add( sz.mul( n2.z ) );

};

export const volumeUV = ( gi, p ) => p.sub( gi.uMin ).div( gi.uSize );
/** The same, kept off the borders where the volume ends. */
export const insideUV = ( gi, p ) => {

	const c = volumeUV( gi, p ), k = c.clamp( .004, .996 );
	return gi.ring ? vec3( k.xy, c.z ) : k;

};

/** 1 inside shadow-map range; past it, the baked sun visibility. Without this, everything beyond the last cascade is fully sunlit. */
export const farSunVisibility = ( gi, near, far ) => {

	const v = texture3D( gi.fogMap, insideUV( gi, positionWorld.add( normalWorld.mul( .7 ) ) ) ).level( 0 ).a;
	return mix( float( 1 ), smoothstep( .15, .75, v ), smoothstep( near, far, positionView.z.negate() ) );

};

class GIVolumeNode extends THREE.AnalyticLightNode {

	static get type() {

		return 'GIVolumeNode';

	}

	setup( builder ) {

		const gi = this.light;
		const cell = gi.uSize.div( gi.uRes );

		// Step off the surface so that the filter footprint does not straddle walls.
		const uvw = volumeUV( gi, positionWorld.add( normalWorld.mul( cell ).mul( 0.6 ) ) ).toVar();

		const irr = sampleCube( gi, uvw, normalWorld ).toVar();
		builder.context.irradiance.addAssign( irr.rgb.mul( gi.uIntensity ) );

		// Specular: prefiltered sky where the reflected ray sees sky, otherwise the locally bounced light.
		const r = positionViewDirection.negate().reflect( normalView );
		const dir = mix( r, normalView, roughness.pow( 4 ) ).normalize().transformDirection( cameraWorldMatrix ).toVar();
		const local = sampleCube( gi, uvw, dir ).toVar();
		// The stored visibility is cosine-wide. Sharpen it for glossy lobes, which see a narrower cone.
		const vis = local.a.sub( 0.5 ).mul( mix( float( 2.2 ), float( 1.0 ), roughness ) ).add( 0.5 ).clamp();
		const skyRad = pmremTexture( gi.sky, turned( dir, gi.skyTurn ), roughness );
		const rad = mix( local.rgb.div( Math.PI ), skyRad, vis );
		builder.context.radiance.addAssign( rad.mul( gi.uSpecular ) );

	}

}

GIVolume.registerNode( GIVolumeNode );

/** Neutral stand-in used until a scene has been baked. */
export function placeholderVolume( skyE = [ 1.3, 1.3, 1.3 ] ) {

	const h = THREE.DataUtils.toHalfFloat;
	const px = [ [ .62, .5 ], [ .62, .5 ], [ 1, 1 ], [ .22, 0 ], [ .62, .5 ], [ .62, .5 ] ];
	const a = new Uint16Array( 6 * 4 );
	px.forEach( ( [ k, v ], i ) => a.set( [ h( skyE[ 0 ] * k ), h( skyE[ 1 ] * k ), h( skyE[ 2 ] * k ), h( v ) ], i * 4 ) );
	const f = new Uint16Array( [ h( .3 ), h( .3 ), h( .3 ), h( 1 ) ] );
	return { texture: tex3D( a, 1, 1, 6 ), fog: tex3D( f, 1, 1, 1 ), min: [ - 500, - 50, - 500 ], max: [ 500, 200, 500 ], res: [ 1, 1, 1 ] };

}

function tex3D( data, w, h, d, repeat = false ) {

	const t = new THREE.Data3DTexture( data, w, h, d );
	t.format = THREE.RGBAFormat;
	t.type = THREE.HalfFloatType;
	t.minFilter = t.magFilter = THREE.LinearFilter;
	t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
	if ( repeat ) t.wrapR = THREE.RepeatWrapping;
	t.needsUpdate = true;
	return t;

}

export async function loadVolume( name ) {

	const res = await fetch( `gen/${name}.json` );
	if ( ! res.ok || ! ( res.headers.get( 'content-type' ) || '' ).includes( 'json' ) ) return null;
	const meta = await res.json();
	const buf = await fetch( `gen/${name}.bin` ).then( r => r.arrayBuffer() );
	const [ x, y, z ] = meta.res;
	const n = x * y * z * 4;
	return {
		texture: tex3D( new Uint16Array( buf, 0, n * 6 ), x, y, z * 6 ),
		fog: tex3D( new Uint16Array( buf, n * 6 * 2, n ), x, y, z ),
		min: meta.min, max: meta.max, res: meta.res
	};

}

/** How many stretches ahead there is anything to see at the start. */
const NEAR = 5;

/**
 * Light of the endless line. Each kind of stretch has its own baked volume; the ones around the runner are copied into one volume that repeats
 * along z, so shaders look light up by position alone and never notice a stretch being replaced.
 * order: names of the stretches as they will be needed. Then this does not wait for any of them: `data.near` resolves when the first NEAR are there, and
 * from `data.start()` on, one that is missing is lit like another until it has come. ranks: how urgent those are, and the others.
 */
export async function loadRing( slots, { order = null, ranks = [ 0, 0 ] } = {} ) {

	const meta = await files.json( 'gi/segments.json' ).catch( () => { throw new Error( `the light of the line is missing. ${files.advice( 'tools/gen/scene.sh' )}` ); } );
	const [ X, Y, Z ] = meta.res, lap = meta.lap, own = Z - 2 * lap, D = own * slots, F16 = globalThis.Float16Array;
	const row = [ X * Y * 6 * 4, X * Y * 4 ], ring = row.map( ( n ) => new Uint16Array( n * D ) ), cell = ( meta.max[ 2 ] - meta.min[ 2 ] ) / Z;
	const kinds = {}, names = order ?? meta.kinds, down = new Array( slots ).fill( null );		// down: what has been placed
	let live = ! order;
	const loads = names.map( async ( k, i ) => {

		const b = await files.bytes( `gi/${k}.bin`, ranks[ i < NEAR ? 0 : 1 ] );
		kinds[ k ] = [ new Uint16Array( b, 0, row[ 0 ] * Z ), new Uint16Array( b, row[ 0 ] * Z * 2, row[ 1 ] * Z ) ];
		if ( order && live ) arrived( k );

	} );
	if ( ! order ) await Promise.all( loads );
	else for ( const l of loads.slice( NEAR ) ) l.catch( ( e ) => console.warn( `Some of the light is missing: ${e.message}` ) );
	const texture = tex3D( ring[ 0 ], X, Y * 6, D, true ), fog = tex3D( ring[ 1 ], X, Y, D, true );
	const { toHalfFloat: enc, fromHalfFloat: dec } = THREE.DataUtils;
	const data = { ring: true, texture, fog, res: [ X, Y, D ], min: [ meta.min[ 0 ], meta.min[ 1 ], 0 ], max: [ meta.max[ 0 ], meta.max[ 1 ], cell * D ], slots };

	/** out = a * w + b * (1 - w), all half floats. */
	const mixInto = ( out, o, a, ao, b, bo, n, w ) => {

		if ( F16 ) {

			const O = new F16( out.buffer, out.byteOffset + o * 2, n ), A = new F16( a.buffer, a.byteOffset + ao * 2, n ), B = new F16( b.buffer, b.byteOffset + bo * 2, n );
			for ( let i = 0; i < n; i ++ ) O[ i ] = A[ i ] * w + B[ i ] * ( 1 - w );

		} else for ( let i = 0; i < n; i ++ ) out[ o + i ] = enc( dec( a[ ao + i ] ) * w + dec( b[ bo + i ] ) * ( 1 - w ) );

	};
	/** First slice of stretch n: z runs up, stretches run down. */
	const base = ( n ) => ( ( - n - 1 ) % slots + slots ) % slots * own;

	/** Stretch n is of this kind and joins the one before it. renderer: absent before the first frame. */
	data.place = ( n, kind, before, renderer ) => {

		down[ base( n ) / own ] = { n, kind, before, renderer };
		if ( ! live ) return;
		const at = base( n ), K = lit( kind ), P = before && lit( before );
		for ( let t = 0; t < 2; t ++ ) {

			const r = row[ t ], o = ring[ t ];
			o.set( K[ t ].subarray( lap * r, ( lap + own ) * r ), at * r );
			if ( P ) for ( let k = 0; k < lap; k ++ ) {

				// Both volumes cover the ground round the joint; go over from one to the other across it.
				const near = lap + own - lap + k, far = lap + k, w = ( k + .5 ) / ( 2 * lap ) + .5;
				mixInto( o, ( at + own - lap + k ) * r, K[ t ], near * r, P[ t ], k * r, r, 1.5 - w );
				mixInto( o, ( base( n - 1 ) + k ) * r, P[ t ], far * r, K[ t ], ( lap + own + k ) * r, r, w );

			}
			if ( renderer ) for ( const [ z, d ] of P ? [ [ at, own ], [ base( n - 1 ), lap ] ] : [ [ at, own ] ] ) {

				const g = renderer.backend.get( t ? fog : texture ).texture, h = t ? Y : Y * 6;
				if ( g ) renderer.backend.device.queue.writeTexture( { texture: g, origin: [ 0, 0, z ] }, o, { offset: z * r * 2, bytesPerRow: X * 8, rowsPerImage: h }, [ X, h, d ] );

			}

		}

	};
	const lit = ( kind ) => kinds[ kind ] ?? kinds[ names.find( ( k ) => kinds[ k ] ) ];
	/** The light of this kind of stretch has come. Every joint is made by the later of its two stretches, so all from there on are placed once more. */
	const arrived = ( kind ) => {

		const on = down.filter( Boolean ).sort( ( a, b ) => a.n - b.n ), from = on.findIndex( ( d ) => d.kind === kind );
		if ( from >= 0 ) for ( const d of on.slice( from ) ) data.place( d.n, d.kind, d.before, d.renderer );

	};
	data.near = Promise.all( loads.slice( 0, NEAR ) );
	/** From now on there is something to see. What is down has to be placed again. */
	data.start = () => { live = true; };
	return data;

}
