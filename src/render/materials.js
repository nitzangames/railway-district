// Layered PBR materials. Geometry supplies the evidence (edge distance, baked occlusion, grime sources, part ids);
// the shader decides what weather and use would have done with it.
import * as THREE from 'three/webgpu';
import { Fn,
	texture as textureNode, uv, attribute, vec2, vec3, vec4, float, normalMap, normalWorldGeometry, positionWorld, uniform,
	mix, smoothstep, clamp, min, max, abs, fract, exp, step, sin, saturate, fwidth, floor, positionViewDirection,
	cameraPosition, normalWorld, faceDirection, texture3D, normalGeometry, positionGeometry, normalViewGeometry,
	interleavedGradientNoise, screenCoordinate, frameId
} from 'three/tsl';

import { sampleCube, insideUV } from './gi.js';
import { DISSOLVE } from '../world/layout.js';
import { PHONE } from '../phone.js';

export const TRACK_PITCH = 4.2;
/** Textures that only coins and power-ups wear. */
export const PICKUP_SURFACES = [ 'coinface', 'signface', 'meshknit', 'ribknit' ];

const lin = ( r, g, b ) => new THREE.Color().setRGB( r, g, b, THREE.SRGBColorSpace );
const col = ( c ) => vec3( c.r, c.g, c.b );
// Numbers and colours in which materials of one kind differ. On phones they are handed to the shader instead of being written into it, so that those
// materials share one: every shader costs a phone time and memory at the start. Elsewhere the driver may fold them into the code.
const own = ( v ) => PHONE ? uniform( v ) : float( v );
const dye = ( c ) => PHONE ? uniform( lin( ...c ) ) : col( lin( ...c ) );
const remap = ( x, a, b ) => clamp( x.sub( a ).div( b - a ), 0, 1 );

export function createMaterials( S, masks, { gi, sun, mipBias = 0 } ) {

	// The image is rendered below output size and reconstructed over time, so mip levels are picked for the output pixels.
	const texture = ( map, at ) => textureNode( map, at ).bias( mipBias );

	const env = { wet: uniform( 0.62 ), puddle: uniform( 0.5 ), sunDir: uniform( sun.position.clone().normalize() ), sunColor: uniform( new THREE.Color().copy( sun.color ).multiplyScalar( sun.intensity ) ),
		/** Metres over which everything dissolves into the distance. The endless line lays its next stretch just beyond, where nobody sees it appear. */
		horizon: uniform( new THREE.Vector2( 1e6, 2e6 ) ),
		/** Share of the sun that loose stones send back, compared with a flat surface of their colour (measured with tools/mean.mjs). */
		bedSun: uniform( .42 ) };
	const lib = {};

	const vcol = attribute( 'color', 'vec4' );
	const occ = vcol.r, grime = vcol.g, pid = vcol.b, extra = vcol.a;
	// Interpolated per-instance values carry float jitter, which the hashes below would amplify into pixel noise.
	const seed = floor( attribute( 'iSeed', 'vec2' ).x.mul( 1024 ).add( .5 ) ).div( 1024 );
	// One detail level dissolves into the next over the last quarter of its distance, pixel by pixel. Neighbouring levels split the pixels between them
	// with the same dither, which the temporal filter averages (golden-ratio steps, so that it never falls into step with the camera jitter).
	// The second number of iSeed says where: metres at which this level comes in, plus 128 times metres at which it goes out; 0 for never.
	// At the horizon everything goes, except what has -128 there: the skyline.
	const code = floor( attribute( 'iSeed', 'vec2' ).y.add( .5 ) ), goes = floor( code.div( 128 ) ), comes = code.sub( goes.mul( 128 ) );
	const away = positionWorld.distance( cameraPosition ), dither = fract( interleavedGradientNoise( screenCoordinate.xy ).add( float( frameId.mod( 1024 ) ).mul( .618034 ) ) );
	const gone = ( d ) => smoothstep( d.mul( DISSOLVE ), d, away );
	const dissolve = goes.lessThan( .5 ).or( dither.greaterThanEqual( gone( goes.max( 1 ) ) ) ).and( comes.lessThan( .5 ).or( dither.lessThan( gone( comes.max( 1 ) ).add( .02 ) ) ) ).and( goes.lessThan( - .5 ).or( dither.greaterThanEqual( smoothstep( env.horizon.x, env.horizon.y, away ) ) ) );
	const edge4 = attribute( '_edge', 'vec4' ).mul( 64 );
	const edge = min( min( edge4.x, edge4.y ), min( edge4.z, edge4.w ) );
	const baseUV = uv().add( vec2( seed.mul( 17.31 ), seed.mul( 9.17 ) ) );
	const up = normalWorldGeometry.y;
	const wn = abs( normalWorldGeometry );
	const worldPlanar = wn.y.greaterThan( .7 ).select( positionWorld.xz, wn.x.greaterThan( wn.z ).select( positionWorld.zy, positionWorld.xy ) );
	const hash = ( x, k ) => fract( sin( x.mul( 91.7 ).add( k ) ).mul( 437.585 ) );

	const surf = ( name, st, k = 1, soften = 0 ) => {

		const s = S[ name ], q = st.mul( own( k / s.metres ) ), look = soften ? ( map, at ) => textureNode( map, at ).bias( mipBias + soften ) : texture;
		const c = look( s.color, q ), nr = look( s.normal, q ), n = nr.rg.mul( 2 ).sub( 1 ), r = s.rough ? look( s.rough, q ) : nr.ba;
		return { c: c.rgb, h: c.a, n, r: r.x, ao: r.y };

	};

	const blend = ( a, b, t ) => ( { c: mix( a.c, b.c, t ), h: mix( a.h, b.h, t ), n: mix( a.n, b.n, t ), r: mix( a.r, b.r, t ), ao: mix( a.ao, b.ao, t ) } );

	// Two differently scaled and rotated lookups, swapped along noisy borders: no visible tile grid on large areas.
	const detiled = ( name, st, k, m ) => {

		const rot = vec2( st.x.mul( .809 ).sub( st.y.mul( .588 ) ), st.x.mul( .588 ).add( st.y.mul( .809 ) ) ).add( 3.7 );
		const a = surf( name, st, k ), b = surf( name, rot, k * .87 );
		return blend( a, b, smoothstep( .42, .58, m.add( a.h.sub( b.h ).mul( .35 ) ) ) );

	};

	function finish( mat, L, { metal = float( 0 ), normalScale = 1, occlusion = true, emissive = null } ) {

		const n = L.n.mul( own( normalScale ) );
		const nz = float( 1 ).sub( n.dot( n ) ).max( .05 ).sqrt();
		mat.colorNode = vec4( L.c, 1 );
		mat.normalNode = normalMap( vec3( n, nz ).mul( .5 ).add( .5 ) );
		mat.roughnessNode = L.r.clamp( .035, 1 );
		mat.metalnessNode = metal;
		mat.aoNode = occlusion ? L.ao.mul( occ ) : L.ao;
		if ( emissive ) mat.emissiveNode = emissive;
		return mat;

	}

	/**
	 * Generic weathered surface.
	 * wear: chip width in metres. rust/spots/runs/dirt/dust/splash: 0..1 strengths. splash height is in metres.
	 */
	function layered( name, o ) {

		o = { base: 'paint', scale: 1, tint: null, vary: .06, metal: 0, wear: 0, under: 'rust', spots: 0, rust: 0, runs: .5, dirt: .6, dust: .35, splash: 0, porous: .5, normal: 1, rough: [ 1, 0 ], detile: false, swap: false, space: 'uv', palette: null, band: null, courses: null, runScale: 1, dirtColor: [ .16, .135, .11 ], ...o };
		const mat = o.shine === undefined ? new THREE.MeshStandardNodeMaterial() : new THREE.MeshPhysicalNodeMaterial( { specularIntensity: o.shine } );
		mat.name = name;

		// 'world' keeps coursing continuous across building modules; 'uv' lets paintwork travel with moving parts.
		const metricUV = o.space === 'world' ? worldPlanar : o.space === 'object' ? positionGeometry.xy.add( seed.mul( 13 ) ) : o.swap ? baseUV.yx : baseUV;
		const m0 = texture( masks, metricUV.mul( .43 ).add( pid.mul( 7.7 ) ) );
		const m1 = texture( masks, metricUV.mul( 1.9 ).add( pid.mul( 3.1 ) ) );
		let L = o.detile ? detiled( o.base, metricUV, o.scale, m0.r ) : surf( o.base, metricUV, o.scale );
		if ( o.tint ) L.c = L.c.mul( dye( o.tint ) );
		if ( o.palette ) {

			// One colour per instance.
			const k = floor( hash( seed, 4.4 ).mul( o.palette.length ) );
			let t = dye( o.palette[ 0 ] );
			for ( let i = 1; i < o.palette.length; i ++ ) t = mix( t, dye( o.palette[ i ] ), step( i - .5, k ) );
			L.c = L.c.mul( t );

		}
		if ( o.courses ) {

			// Dressed blocks in running bond: tone per block, recessed mortar joints that fade out before they alias.
			const [ bw, bh, j ] = o.courses, row = floor( metricUV.y.div( bh ) );
			const g = vec2( metricUV.x.div( bw ).add( fract( row.mul( .5 ) ) ), metricUV.y.div( bh ) ), id = floor( g ), f = g.sub( id );
			const d = min( min( f.x, f.x.oneMinus() ).mul( bw ), min( f.y, f.y.oneMinus() ).mul( bh ) );
			const px = max( fwidth( metricUV.x ), fwidth( metricUV.y ) ), wide = max( float( j ), px );
			const joint = smoothstep( wide.mul( 1.3 ), wide.mul( .5 ), d ).mul( float( j ).div( wide ).clamp() );
			const tone = hash( id.x.mul( 1.37 ).add( id.y.mul( 5.71 ) ), 7.1 );
			L.c = L.c.mul( tone.mul( .22 ).add( .89 ) ).mul( mix( vec3( 1.02, 1, .96 ), vec3( .97, 1, 1.03 ), fract( tone.mul( 7 ) ) ) );
			L.c = L.c.mul( joint.mul( .62 ).oneMinus() );
			L.ao = L.ao.mul( joint.mul( .5 ).oneMinus() );
			L.r = mix( L.r, float( .95 ), joint );

		}
		if ( o.band ) {

			// Livery band painted at a fixed height on the body, with a masked, very slightly soft edge.
			const [ y0, y1, t ] = o.band, y = positionGeometry.y;
			L.c = L.c.mul( mix( vec3( 1 ), col( lin( ...t ) ), smoothstep( float( y0 ), fwidth( y ).add( y0 + .003 ), y ).mul( smoothstep( float( y1 ), float( y1 - .003 ).sub( fwidth( y ) ), y ) ) ) );

		}

		L.c = L.c.mul( hash( pid.add( seed ), 1.3 ).sub( .5 ).mul( own( o.vary * 2 ) ).add( 1 ) ).mul( m0.r.sub( .5 ).mul( .16 ).add( 1 ) );
		L.r = L.r.mul( own( o.rough[ 0 ] ) ).add( own( o.rough[ 1 ] ) );
		let metal = own( o.metal );

		const vertical = float( 1 ).sub( abs( up ) ).clamp();

		if ( o.wear > 0 || o.spots > 0 ) {

			const near = o.wear > 0 ? float( 1 ).sub( edge.div( own( o.wear ) ) ).clamp() : float( 0 );
			const field = near.mul( 1.05 ).add( m1.g.sub( .5 ).mul( .95 ) ).add( m1.a.sub( .5 ).mul( .22 ) ).add( grime.mul( .12 ) ).sub( .78 );
			const blot = m0.g.mul( .55 ).add( m0.r.mul( .45 ) ).add( m1.a.sub( .5 ).mul( .16 ) ).sub( own( 1.02 - o.spots * .30 ) );
			const f = max( field, blot );
			const U = surf( o.under, metricUV, 1 );
			const R = surf( 'rust', metricUV, 1 );
			const halo = smoothstep( - .20, .02, f );
			// Chip borders widen to a pixel's worth of noise, so distant paint goes evenly worn instead of glittering.
			const soft = fwidth( f ).mul( .6 ).min( .25 );
			const chip = smoothstep( soft.negate(), soft.add( .035 ), f );
			// Rust creeps under the coating edge and stains it before it lifts.
			L.c = mix( L.c, L.c.mul( .55 ).add( R.c.mul( .35 ) ), halo.mul( .75 ) );
			L.r = mix( L.r, float( .75 ), halo.mul( .5 ) );
			// The lifted coating leaves a tiny step at the chip border.
			L = blend( L, U, chip );
			metal = mix( metal, own( o.under === 'steel' ? .85 : 0 ), chip );

		}

		if ( o.rust > 0 ) {

			const R = surf( 'rust', metricUV.add( .37 ), 1.3 );
			const f = m0.r.mul( .5 ).add( m1.g.mul( .5 ) ).add( grime.mul( .35 ) ).add( float( 1 ).sub( occ ).mul( .25 ) );
			const t = smoothstep( own( 1.0 - o.rust ), own( 1.22 - o.rust ), f );
			L = blend( L, R, t );
			metal = metal.mul( t.oneMinus() );

		}

		if ( o.runs > 0 ) {

			const st = vec2( metricUV.x.mul( .55 ), metricUV.y.mul( .21 ) ).mul( own( o.runScale ) ).add( pid.mul( 5.3 ) );
			const run = texture( masks, st ).b.mul( .7 ).add( texture( masks, st.mul( 2.7 ) ).b.mul( .45 ) );
			const t = run.mul( vertical ).mul( own( o.runs ) ).clamp();
			L.c = mix( L.c, L.c.mul( .38 ).add( col( lin( .20, .15, .11 ) ).mul( .30 ) ), t );
			L.r = mix( L.r, float( .62 ), t.mul( .6 ) );

		}

		const dirtC = dye( o.dirtColor );

		if ( o.dirt > 0 ) {

			const recess = smoothstep( .92, .30, occ.add( m1.g.sub( .5 ).mul( .35 ) ) );
			const greasy = smoothstep( .35, 1, grime.add( m1.g.sub( .5 ).mul( .5 ) ) );
			const t = max( recess, greasy ).mul( own( o.dirt ) );
			L.c = mix( L.c, dirtC.mul( m1.a.mul( .5 ).add( .6 ) ), t.mul( .82 ) );
			L.r = mix( L.r, mix( float( .92 ), float( .42 ), greasy ), t.mul( .8 ) );
			metal = metal.mul( t.mul( .85 ).oneMinus() );

		}

		if ( o.splash > 0 ) {

			// Track spray: brownest at the bottom, dying out in ragged tongues.
			const t = smoothstep( own( o.splash ), .1, positionWorld.y.add( m0.g.sub( .5 ).mul( own( o.splash * .9 ) ) ).add( m1.g.sub( .5 ).mul( .3 ) ) );
			L.c = mix( L.c, col( lin( .29, .235, .185 ) ).mul( m1.g.mul( .5 ).add( .7 ) ), t.mul( .72 ) );
			L.r = mix( L.r, float( .9 ), t.mul( .8 ) );
			metal = metal.mul( t.mul( .8 ).oneMinus() );

		}

		if ( o.dust > 0 ) {

			const t = smoothstep( .55, .98, up ).mul( smoothstep( .25, .8, m0.g.mul( .6 ).add( m1.r.mul( .4 ) ) ) ).mul( own( o.dust ) );
			L.c = mix( L.c, col( lin( .42, .385, .335 ) ), t );
			L.r = mix( L.r, float( .92 ), t );
			metal = metal.mul( t.oneMinus() );

		}

		applyWet( L, up, o.porous, m0 );
		mat.userData.bake = { base: o.base, tint: o.tint, palette: o.palette };
		mat.userData.recipe = o;
		mat.userData.ownSpace = o.space === 'object' || !! o.band;
		lib[ name ] = finish( mat, L, { metal, normalScale: o.normal } );
		return mat;

	}

	// Rain left films on upward faces and damp drifts lower down. Porous surfaces darken, sealed ones only gloss up.
	function applyWet( L, upness, porous, m ) {

		const w = env.wet.mul( smoothstep( .25, .9, upness ).mul( .75 ).add( .25 ) ).mul( smoothstep( .15, .75, m.r.mul( .7 ).add( m.g.mul( .3 ) ) ) );
		L.c = L.c.mul( mix( float( 1 ), own( 1 - .48 * porous ), w ) );
		L.r = mix( L.r, L.r.mul( .42 ), w.mul( .85 ) );

	}

	function applyPuddles( L, world, level, m ) {

		const pool = texture( masks, world.mul( .045 ) ).r.mul( .75 ).add( texture( masks, world.mul( .17 ).add( .3 ) ).r.mul( .25 ) );
		const depth = pool.sub( L.h.mul( .16 ) ).sub( float( 1.0 ).sub( env.puddle.mul( level ) ) );
		const damp = smoothstep( - .22, .0, depth ), water = smoothstep( 0, .035, depth );
		L.c = L.c.mul( mix( float( 1 ), float( .52 ), damp ) );
		L.r = mix( mix( L.r, L.r.mul( .5 ), damp ), float( .045 ), water );
		L.n = L.n.mul( water.mul( .97 ).oneMinus() );
		L.ao = mix( L.ao, float( 1 ), water );
		return water;

	}

	// Rail dust, grease and brake-block fines are laid down relative to the track, not at random.
	const blurred = smoothstep( 18, 42, away ).mul( .8 );
	const trackX = () => positionWorld.x.add( TRACK_PITCH * 50.5 ).mod( TRACK_PITCH ).sub( TRACK_PITCH / 2 );
	const inFormation = () => smoothstep( 6.6, 6.1, abs( positionWorld.x ) );

	function trackStain( c, m ) {

		const x = trackX(), rail = abs( abs( x ).sub( .753 ) );
		const rust = exp( rail.div( .30 ).pow( 2 ).negate() ).mul( .55 ).add( .10 ).mul( inFormation() ).mul( m.r.mul( .9 ).add( .5 ) );
		const oil = exp( x.div( .26 ).pow( 2 ).negate() ).mul( .55 ).mul( smoothstep( .35, .75, m.r ) ).mul( inFormation() );
		return mix( mix( c, c.mul( vec3( .74, .50, .37 ) ), rust.clamp() ), c.mul( .28 ), oil );

	}

	// --- permanent way -------------------------------------------------------------------------------------------

	{

		// Modelled ballast. Tone per stone follows the same recipe as the baked ballast texture used at distance.
		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = 'ballast';
		const id = fract( pid.add( seed.mul( 3.17 ) ) );
		const D = surf( 'concrete', uv(), 3.0 );
		const m = texture( masks, positionWorld.xz.mul( .11 ) );
		const g = float( .30 ).add( fract( id.mul( 5.1 ) ).mul( .24 ) ).add( smoothstep( .86, .95, id ).mul( .16 ) ).sub( smoothstep( .12, .04, id ).mul( .13 ) );
		const w = fract( id.mul( 11.9 ) ).sub( .35 ).mul( .085 );
		const tone = vec3( g.add( w ), g.add( w.mul( .35 ) ), g.sub( w.mul( .7 ) ) ).pow( 2.2 );
		let c = tone.mul( D.c.dot( vec3( .33 ) ).div( .26 ).clamp( .4, 1.7 ) );
		c = trackStain( c, m );
		c = mix( c, col( lin( .17, .145, .12 ) ), smoothstep( .55, .08, occ ).mul( .75 ) );
		const L = { c, n: D.n, r: float( .84 ).add( D.h.sub( .5 ).mul( .16 ) ), ao: float( 1 ), h: D.h };
		applyWet( L, up, .85, m );
		mat.userData.bake = { base: 'ballast' };
		lib.ballast = finish( mat, L, { normalScale: .7 } );

	}

	{

		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = 'bed';
		const m = texture( masks, positionWorld.xz.mul( .11 ) );
		const L = detiled( 'ballast', positionWorld.xz, 1, texture( masks, positionWorld.xz.mul( .23 ) ).r );
		// Matched to the modelled stones, whose gaps shade each other (measured with tools/mean.mjs).
		L.c = trackStain( L.c, m ).mul( vec3( .61, .60, .59 ) );
		applyWet( L, float( 1 ), .85, m );
		// Sleepers a few pixels apart make moire. With distance they and the stones between them take on the tone they have together (see `sleeper` below).
		L.c = L.c.mul( mix( float( 1 ), float( 1.58 ), blurred.mul( smoothstep( 1.32, 1.20, abs( trackX() ) ) ).mul( step( - TRACK_PITCH / 2, positionWorld.x ) ) ) );
		// Loose stones turn every way: no common sheen towards a low sun, wet or not, and each lies half in the shade of the next.
		L.r = L.r.max( .96 );
		mat.receivedShadowNode = Fn( ( [ lit ] ) => lit.mul( env.bedSun ) );
		mat.userData.bake = { base: 'ballast' };
		lib.bed = finish( mat, L, { normalScale: 1 } );

	}

	{

		// Head polished by traffic (extra = 1), everything below stained brown.
		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = 'rail';
		const st = vec2( positionWorld.z, uv().y );
		const R = surf( 'rust', st, 1 ), T = surf( 'steel', st.mul( vec2( .22, 3 ) ), 1 );
		const m = texture( masks, vec2( positionWorld.z.mul( .5 ), uv().y.mul( 3 ).add( floor( positionWorld.x ) ) ) );
		const pol = smoothstep( .42, .60, extra.add( m.g.sub( .5 ).mul( .30 ) ) );
		const side = R.c.mul( vec3( .72, .66, .62 ) ).mul( .8 );
		const L = {
			c: mix( side, mix( vec3( .56, .55, .53 ), T.c.mul( 1.5 ), .35 ), pol ), h: T.h,
			n: mix( R.n, T.n.mul( .25 ), pol ), r: mix( R.r, T.r.mul( .42 ).add( .05 ), pol ), ao: mix( R.ao, float( 1 ), pol )
		};
		mat.userData.bake = { base: 'rust' };
		lib.rail = finish( mat, L, { metal: pol } );

	}

	// Second tank livery: road dirt and spills show far more on pale paint.
	layered( 'tankcream', { base: 'paint', tint: [ .78, .74, .63 ], under: 'rust', porous: .15, swap: true, wear: 0, spots: .50, runs: 1.25, dirt: .8, dust: .5, splash: 1.9, rough: [ .85, .02 ] } );
	layered( 'tankendcream', { base: 'paint', space: 'object', tint: [ .78, .74, .63 ], under: 'rust', porous: .15, spots: .62, runs: 1.6, runScale: .8, dirt: .8, dust: .4, splash: 2.7, rough: [ .85, .02 ] } );
	layered( 'castrust', { base: 'rust', tint: [ .80, .74, .72 ], vary: .12, runs: 0, dust: .3, dirt: .8, porous: .4 } );
	layered( 'nylon', { base: 'paint', tint: [ .16, .16, .17 ], runs: 0, dust: .7 } );
	layered( 'rubber', { base: 'felt', tint: [ .55, .55, .56 ], runs: 0, dust: .5, normal: .5 } );
	layered( 'sleeper', { base: 'concrete', scale: 1.6, tint: [ .90, .87, .82 ], vary: .10, runs: 0, dirt: .8, dust: .55, dirtColor: [ .27, .20, .15 ], porous: .8 } );
	lib.sleeper.colorNode = vec4( lib.sleeper.colorNode.rgb.mul( mix( float( 1 ), float( .67 ), blurred ) ), 1 );
	layered( 'sleeperwood', { base: 'wood', tint: [ .55, .47, .41 ], vary: .16, runs: 0, dirt: .8, dust: .35, porous: .8, normal: 1.4 } );

	// --- ground --------------------------------------------------------------------------------------------------

	const groundMat = ( name, base, tint, level, k = 1, mossy = 0 ) => {

		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = name;
		const p = positionWorld.xz;
		const m = texture( masks, p.mul( .09 ) ), m2 = texture( masks, p.mul( .7 ) );
		const L = detiled( base, p, k, texture( masks, p.mul( .19 ) ).r );
		L.c = L.c.mul( col( lin( ...tint ) ) ).mul( m.r.sub( .5 ).mul( .35 ).add( 1 ) );
		if ( mossy > 0 ) {

			const t = smoothstep( .62, .85, m.r.mul( .5 ).add( m2.g.mul( .5 ) ) ).mul( mossy );
			L.c = mix( L.c, col( lin( .20, .23, .10 ) ).mul( m2.a.mul( .8 ).add( .5 ) ), t );

		}
		L.c = mix( L.c, col( lin( .16, .135, .11 ) ), smoothstep( .7, .2, occ.add( m2.g.sub( .5 ).mul( .3 ) ) ).mul( .7 ) );
		applyWet( L, float( 1 ), .8, m );
		applyPuddles( L, p, level, m );
		mat.userData.bake = { base, tint };
		return lib[ name ] = finish( mat, L, {} );

	};
	groundMat( 'cess', 'ground', [ .92, .90, .88 ], .74, 1, .5 );
	groundMat( 'yard', 'asphalt', [ 1.12, 1.10, 1.06 ], .84 );
	groundMat( 'paving', 'slab', [ .96, .95, .93 ], .62 );

	// --- glazing -------------------------------------------------------------------------------------------------

	/**
	 * Interior mapping: intersects the view ray with a virtual room behind the pane.
	 * Coordinates come from the geometry itself, so the room stays put while the vehicle or camera moves.
	 */
	function interior( { w, h, d, y0 = 0, lit = .4, warm = [ 1, .72, .42 ], power = 3, floorC = [ .20, .17, .14 ], wallC = [ .55, .50, .43 ], coach = false, panes = null, fitted = null, shop = false } ) {

		const N = normalWorldGeometry, T = vec3( N.z, 0, N.x.negate() );
		const Tl = vec3( normalGeometry.z, 0, normalGeometry.x.negate() );
		const V = positionWorld.sub( cameraPosition ).normalize();
		const dir = vec3( V.dot( T ), V.y, V.dot( N ).negate().max( .02 ) );
		let o = vec2( positionGeometry.dot( Tl ), positionGeometry.y.sub( y0 ) );
		const flat = o;
		// Metres per pixel on the pane. Patterns finer than a few pixels fade to their mean; there are no mip levels for them.
		const px = max( fwidth( flat.x ), fwidth( flat.y ) ).toVar(), fine = ( size ) => px.div( size ).sub( .22 ).div( .3 ).clamp().oneMinus();
		if ( fitted ) {

			// Vertex data carries the facade grid (window pitch, storey height, phase), so rooms line up with real openings.
			w = pid.mul( 8 ).mul( fitted ).max( .5 );
			h = extra.mul( 8 ).max( 1 );
			o = vec2( o.x.sub( grime.mul( pid.mul( 8 ) ) ), o.y );

		}
		const cell = floor( o.div( vec2( w, h ) ) );
		const q = o.sub( cell.mul( vec2( w, h ) ) );
		const id = hash( cell.x.mul( 3.1 ).add( cell.y.mul( 7.7 ) ).add( seed.mul( 13 ) ), 2.2 );
		const tx = step( 0, dir.x ).mul( w ).sub( q.x ).div( dir.x.abs().max( 1e-4 ).mul( dir.x.sign() ) );
		const ty = step( 0, dir.y ).mul( h ).sub( q.y ).div( dir.y.abs().max( 1e-4 ).mul( dir.y.sign() ) );
		const tz = float( d ).div( dir.z );
		const t = min( tx, min( ty, tz ) );
		const p = vec3( q, 0 ).add( dir.mul( t ) );
		const isY = step( ty, min( tx, tz ) ), isZ = step( tz, min( tx, ty ) );
		const ceil = isY.mul( step( 0, dir.y ) ), flr = isY.sub( ceil );
		// Wall tone varies per room; the back wall gets furniture-like blocks and a doorway.
		const tone = col( lin( ...wallC ) ).mul( id.mul( .7 ).add( .6 ) );
		const blocks = step( p.y, hash( floor( p.x.mul( 2.2 ) ).add( cell.x.mul( 5 ) ), 9.1 ).mul( .55 ).mul( h ) ).mul( isZ );
		let c = mix( tone, tone.mul( .28 ), blocks );
		c = mix( c, col( lin( ...floorC ) ), flr );
		if ( shop ) {

			// Stock on wall shelving: boards every 42 cm, goods of random width, height and colour.
			const u = isZ.greaterThan( .5 ).select( p.x, p.z ), wall = isY.oneMinus();
			const row = floor( p.y.div( .42 ) ), v = p.y.sub( row.mul( .42 ) );
			const it = floor( u.div( .17 ).add( hash( row.add( cell.x.mul( 3 ) ), 5.2 ) ) ), k = hash( it.mul( 1.9 ).add( row.mul( 7.3 ) ).add( cell.x.mul( 11 ) ), 3.7 );
			const goods = step( v, k.mul( .20 ).add( .12 ) ).mul( step( .12, k ) ), hue = fract( k.mul( 13.1 ) );
			let shelf = mix( tone.mul( .22 ), mix( mix( vec3( .32, .07, .04 ), vec3( .42, .33, .12 ), smoothstep( .2, .5, hue ) ), vec3( .06, .13, .17 ), smoothstep( .55, .8, hue ) ).mul( fract( k.mul( 37 ) ).mul( 1.1 ).add( .4 ) ), goods );
			shelf = mix( shelf, tone.mul( .75 ), step( .385, v ) );
			shelf = mix( vec3( .115, .085, .05 ).add( tone.mul( .13 ) ), shelf, fine( .13 ) );
			c = mix( c, shelf, wall.mul( step( p.y, 2.52 ) ) );

		}
		const panel = ceil.mul( smoothstep( .32, .28, abs( fract( p.z.div( 1.5 ) ).sub( .5 ) ) ) ).mul( smoothstep( .30, .26, abs( p.x.div( w ).sub( .5 ) ) ) );
		const on = step( float( 1 - lit ), id );
		const fall = float( 1.15 ).sub( p.z.div( d ).mul( .5 ) ).mul( mix( float( .55 ), float( 1 ), p.y.div( h ) ) );
		let L = col( lin( ...warm ) ).mul( on.mul( power ) );
		if ( fitted ) {

			// Few rooms share a lamp: tungsten, neutral office tubes, the odd cold screen, and very different levels.
			const k = hash( id.mul( 17.3 ), 8.8 ), lv = hash( id.mul( 29.1 ), 1.9 );
			L = mix( L, vec3( .98, .95, .88 ).mul( on.mul( power * .85 ) ), smoothstep( .58, .60, k ) );
			L = mix( L, vec3( .42, .62, .90 ).mul( on.mul( power * .28 ) ), smoothstep( .93, .94, k ) );
			L = L.mul( lv.mul( lv ).mul( 1.35 ).add( .22 ) );

		}
		if ( coach ) {

			// Saloon: far-side windows look straight through to the evening, seats and grab poles stand in front of them.
			const at = ( z ) => vec3( q, 0 ).add( dir.mul( float( z ).div( dir.z ) ) );
			const box = ( v, a, b, s = .02 ) => smoothstep( a, a + s, v ).mul( smoothstep( b, b - s, v ) );
			const wx = fract( p.x.div( 1.72 ) ), win = isZ.mul( box( wx, .10, .90 ) ).mul( box( p.y, .62, 1.52 ) );
			let r = c.mul( L ).mul( fall ).mul( .9 );
			r = mix( r, mix( vec3( .10, .10, .10 ), vec3( .34, .37, .40 ), smoothstep( .7, 1.6, p.y.add( hash( floor( p.x.mul( .9 ) ), 3.3 ).mul( .5 ) ) ) ), win.mul( .92 ) );
			r = r.add( ceil.mul( smoothstep( .14, .10, abs( p.z.sub( 1.3 ) ) ) ).mul( L ).mul( 3.2 ) );
			for ( const [ z, shade ] of [ [ 2.25, .42 ], [ .42, .8 ] ] ) {

				// Pairs of moulded seat shells with headrest notches.
				const s = at( z ), u = fract( s.x.div( .86 ).add( z ) );
				const top = float( 1.02 ).sub( abs( fract( u.mul( 2 ) ).sub( .5 ) ).pow( 4 ).mul( 1.6 ) );
				const m = smoothstep( top.add( .01 ), top.sub( .01 ), s.y ).mul( box( u, .05, .95 ) ).mul( step( 0, s.y ) );
				const cloth = mix( col( lin( .10, .20, .30 ) ), col( lin( .20, .32, .40 ) ), smoothstep( .3, 1, s.y ) );
				const round = float( 1 ).sub( abs( fract( u.mul( 2 ) ).sub( .5 ) ).mul( 1.5 ).pow( 2 ).mul( .7 ) ).mul( smoothstep( - .3, 1.0, s.y ) );
				r = mix( r, cloth.mul( L ).mul( shade ).mul( round ), m );

			}
			for ( const z of [ 1.75, .85 ] ) {

				const s = at( z ), d1 = abs( fract( s.x.div( 1.9 ).add( z ) ).sub( .5 ) ).mul( 1.9 );
				const pole = smoothstep( .022, .016, d1 ).add( smoothstep( .018, .012, abs( s.y.sub( 1.82 ) ) ) ).clamp().mul( step( 0, s.y ) ).mul( step( s.y, 2.2 ) );
				r = mix( r, col( lin( .86, .66, .16 ) ).mul( L ).mul( float( .85 ).sub( d1.mul( 22 ) ).max( .3 ) ), pole );

			}
			return { c: r, on, id };

		}
		let k = float( 1 );
		if ( panes ) {

			// Old glass was replaced pane by pane: each one is differently dirty.
			const pc = floor( o.div( vec2( ...panes ) ) );
			k = hash( pc.x.mul( 1.7 ).add( pc.y.mul( 5.3 ) ).add( seed.mul( 7 ) ), 6.6 ).mul( .7 ).add( .5 );

		}
		let glow = c.mul( L ).mul( fall ).add( L.mul( panel ).mul( 5 ) ).add( c.mul( .035 ) ).mul( k );
		if ( fitted ) {

			// Dressings hang right behind the glass, one set per window.
			const g = vec2( flat.x.div( pid.mul( 8 ).max( .5 ) ).sub( grime ), flat.y.div( h ) ), gi = floor( g ), f = g.sub( gi );
			const r = hash( gi.x.mul( 2.3 ).add( gi.y.mul( 9.1 ) ).add( seed.mul( 31 ) ), 4.7 ), r2 = hash( r.mul( 13.7 ), 2.9 );
			const slat = smoothstep( .1, .5, abs( fract( flat.y.div( .055 ) ).sub( .5 ) ) ).sub( .72 ).mul( fine( .055 ) ).add( .72 ).mul( .35 ).add( .65 );
			const blind = step( r, .42 ).mul( step( float( .84 ).sub( r2.mul( .52 ) ), f.y ) );
			const drape = step( .66, r ).mul( smoothstep( .10, .125, abs( f.x.sub( .5 ) ).sub( r2.mul( .06 ) ) ) );
			const pleat = sin( flat.x.mul( 62 ).add( sin( flat.x.mul( 19 ) ).mul( 2 ) ) ).mul( fine( .10 ) ).mul( .16 ).add( .84 );
			glow = mix( glow, L.mul( .30 ).add( .012 ).mul( slat ).mul( vec3( 1, .96, .88 ) ), blind );
			glow = mix( glow, L.mul( .22 ).add( .010 ).mul( pleat ).mul( mix( vec3( 1, .86, .68 ), vec3( .82, .90, .92 ), r2 ) ), drape );

		}
		return { c: glow, on, id };

	}

	function glazing( name, room, { dirt = .35, tint = [ .85, .92, .92 ], frost = 0 } = {} ) {

		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = name;
		const m0 = texture( masks, baseUV.mul( .37 ) ), m1 = texture( masks, baseUV.mul( vec2( 1.3, .5 ) ) );
		const film = m0.r.mul( .5 ).add( m1.b.mul( .8 ) ).add( smoothstep( .25, 0, edge ).mul( .45 ) ).mul( dirt ).clamp( 0, .92 );
		const R = interior( room );
		const facing = positionViewDirection.dot( normalViewGeometry ).abs();
		// Transmission drops as the Fresnel reflection takes over.
		const trans = facing.oneMinus().pow( 5 ).mul( .95 ).oneMinus().mul( .85 );
		mat.colorNode = vec4( mix( vec3( .012 ), col( lin( .42, .39, .34 ) ), film.mul( .55 ) ), 1 );
		// Very slight pane bow keeps reflections from looking computer-flat.
		const bow = m0.rg.sub( .5 ).mul( .018 );
		mat.normalNode = normalMap( vec3( bow, 1 ).mul( .5 ).add( .5 ) );
		mat.roughnessNode = mix( float( .045 + frost ), float( .55 ), film.mul( .8 ) );
		mat.metalnessNode = float( 0 );
		mat.aoNode = occ;
		// Mean radiance of a lit room seen through the dirty pane, for the offline bake.
		mat.userData.bake = { color: [ .2, .19, .18 ], emit: room.warm, power: room.lit * room.power * .5 * ( 1 - dirt * .45 ) };
		mat.emissiveNode = R.c.mul( col( lin( ...tint ) ) ).mul( trans ).mul( film.mul( .75 ).oneMinus() );
		mat.userData.ownSpace = true;
		return lib[ name ] = mat;

	}

	const emissive = ( name, c, power, base = [ .8, .8, .8 ] ) => {

		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = name;
		mat.colorNode = vec4( dye( base ), 1 );
		mat.roughnessNode = float( .3 );
		mat.metalnessNode = float( 0 );
		mat.emissiveNode = dye( c ).mul( own( power ) );
		mat.userData.noShadow = true;
		mat.userData.bake = { color: base, emit: c, power };
		return lib[ name ] = mat;

	};

	// --- rolling stock -------------------------------------------------------------------------------------------

	const metalPaint = { base: 'paint', wear: .016, under: 'rust', spots: .55, runs: .7, dirt: .7, dust: .4, porous: .15 };
	layered( 'underframe', { base: 'paint', tint: [ .20, .185, .175 ], vary: .15, wear: .012, spots: .9, rust: .30, runs: .3, dirt: .95, dust: .7, splash: 1.15, porous: .3, rough: [ .9, .18 ], dirtColor: [ .20, .165, .13 ] } );
	layered( 'castgrey', { base: 'steel', tint: [ .52, .50, .48 ], vary: .12, wear: .01, rust: .34, runs: .2, dirt: 1, dust: .6, splash: 1.0, porous: .3, rough: [ .8, .25 ], dirtColor: [ .17, .14, .11 ] } );
	layered( 'greasy', { base: 'steel', tint: [ .34, .31, .28 ], metal: .5, rust: .26, runs: 0, dirt: .9, dust: .35, porous: .1, rough: [ .7, .08 ], dirtColor: [ .10, .085, .07 ] } );
	layered( 'wheel', { base: 'rust', tint: [ .60, .53, .49 ], runs: 0, dirt: .9, dust: .3, porous: .3, dirtColor: [ .19, .155, .125 ] } );
	layered( 'tread', { base: 'steel', tint: [ 1.35, 1.33, 1.30 ], metal: 1, runs: 0, dirt: .5, dust: 0, porous: 0, rough: [ .45, .03 ] } );
	layered( 'bufferface', { base: 'steel', tint: [ .75, .73, .70 ], metal: .9, rust: .30, runs: .2, dirt: .8, dust: .2, porous: 0, rough: [ .6, .05 ], dirtColor: [ .09, .075, .06 ] } );
	layered( 'rubberhose', { base: 'felt', tint: [ .50, .50, .51 ], runs: 0, dirt: .4, dust: .5, normal: .3, rough: [ .75, 0 ] } );
	layered( 'redvalve', { ...metalPaint, tint: [ .62, .10, .07 ], wear: .006 } );
	layered( 'yellowpaint', { ...metalPaint, tint: [ .80, .58, .10 ], wear: .007, spots: .75 } );
	layered( 'lagging', { base: 'steel', tint: [ 1.22, 1.25, 1.27 ], metal: .9, runs: .7, dirt: .7, dust: .5, rough: [ .55, .16 ] } );
	layered( 'moss', { base: 'ground', space: 'object', tint: [ .62, .86, .22 ], vary: .22, runs: 0, dirt: .5, dust: 0, normal: 1.6, porous: .9, rough: [ .2, .8 ] } );
	// Ballast that a foot has turned up: dry, its pale broken faces outwards. The bed's own stones are washed, stained and dark.
	layered( 'loosestone', { base: 'concrete', scale: 2.5, tint: [ 1.12, 1.08, 1.0 ], vary: .34, runs: 0, dirt: .15, dust: .25, porous: .1, normal: .7 } );
	layered( 'stoneload', { base: 'ballast', detile: true, tint: [ .61, .60, .59 ], vary: 0, runs: 0, dirt: .2, dust: 0, porous: .8 } );
	layered( 'fines', { base: 'ground', tint: [ .98, .90, .80 ], vary: 0, runs: 0, dirt: .3, dust: .3, normal: 1.4, porous: .9 } );
	layered( 'bulkbag', { base: 'paint', tint: [ .60, .58, .52 ], vary: .05, runs: .7, dirt: .6, dust: .5, splash: .35, porous: .5, normal: .6, rough: [ .4, .55 ] } );
	// What lies about to be picked up. The faces of coin and sign are drawings of their own (tools/gen/emblems.py), laid on by the model.
	if ( S.coinface ) {

		const mat = Object.assign( new THREE.MeshStandardNodeMaterial(), { name: 'coinface' } ), L = surf( 'coinface', uv() );
		// Patina is oxide, not metal: it hardly mirrors anything.
		const clean = smoothstep( .12, .60, L.h );
		lib.coinface = finish( mat, L, { metal: mix( float( .55 ), float( 1 ), clean ) } );

	}
	if ( S.signface ) {

		const mat = Object.assign( new THREE.MeshStandardNodeMaterial(), { name: 'signface' } );
		lib.signface = finish( mat, surf( 'signface', uv() ), {} );

	}
	// Little shine: in the hand it swings through the low sun, and at full strength the whole thing flashes white.
	layered( 'magnetred', { base: 'paint', tint: [ .47, .022, .018 ], vary: .02, wear: .011, under: 'steel', spots: .30, runs: .25, dirt: .75, dust: .12, porous: 0, rough: [ .50, .24 ], shine: .2, normal: .9 } );
	layered( 'magnetwhite', { base: 'paint', tint: [ .80, .78, .72 ], vary: .02, wear: .003, under: 'steel', runs: .2, dirt: .5, dust: .1, porous: 0, rough: [ .50, .24 ], shine: .2 } );
	layered( 'polesteel', { base: 'steel', tint: [ .95, .95, .94 ], metal: 1, rust: .10, runs: 0, dirt: .7, dust: .05, porous: 0, rough: [ .50, .34 ], normal: .7 } );
	layered( 'zinc', { base: 'steel', tint: [ 1.30, 1.27, 1.12 ], metal: 1, rust: .10, runs: 0, dirt: .8, dust: 0, porous: 0, rough: [ .46, .06 ], normal: .5 } );
	layered( 'chrome', { base: 'steel', tint: [ 1.5, 1.5, 1.5 ], metal: 1, runs: 0, dirt: .45, dust: 0, porous: 0, rough: [ .22, .04 ], normal: .25 } );
	layered( 'filings', { base: 'steel', tint: [ .50, .50, .52 ], metal: .9, vary: .3, runs: 0, dirt: .3, dust: 0, porous: 0, rough: [ .7, .1 ] } );
	layered( 'strap', { base: 'felt', tint: [ .16, .15, .145 ], runs: 0, dirt: .4, dust: .3, wear: .0012, under: 'felt', normal: .8 } );
	if ( S.meshknit ) {

		layered( 'bootknit', { base: 'meshknit', scale: 1.8, tint: [ .13, .46, .20 ], runs: 0, dirt: .5, dust: .1, porous: .5 } );
		layered( 'bootpanel', { base: 'paint', scale: 2.2, tint: [ .82, .81, .76 ], runs: 0, dirt: .6, dust: .1, porous: 0, rough: [ .7, .1 ], normal: .5 } );
		layered( 'bootfoam', { base: 'concrete', scale: 9, tint: [ 1.42, 1.40, 1.36 ], runs: 0, dirt: .7, dust: 0, porous: .2, normal: .35 } );
		layered( 'bootlace', { base: 'ribknit', scale: 1.7, tint: [ .86, .85, .80 ], runs: 0, dirt: .3, dust: 0, porous: .4 } );

	}
	layered( 'rampdeck', { base: 'steel', tint: [ .98, .97, .94 ], metal: .6, rust: .22, runs: 0, dirt: .7, dust: .4, porous: .15, rough: [ .7, .2 ] } );
	layered( 'galv', { base: 'steel', tint: [ 1.05, 1.07, 1.08 ], metal: .75, rust: .16, runs: .3, dirt: .6, dust: .3, porous: .1, rough: [ .7, .16 ] } );
	layered( 'galvold', { base: 'steel', tint: [ .88, .88, .87 ], metal: .7, rust: .33, runs: .3, dirt: .7, dust: .3, porous: .1, rough: [ .7, .16 ] } );
	layered( 'plate_steel', { base: 'steel', tint: [ 1.2, 1.2, 1.2 ], metal: .8, runs: .4, dirt: .7 } );
	layered( 'plate_orange', { ...metalPaint, tint: [ .95, .42, .06 ], wear: .008 } );
	layered( 'plate_white', { ...metalPaint, tint: [ .86, .86, .83 ], wear: .008 } );
	layered( 'tankpaint', { ...metalPaint, tint: [ .135, .165, .185 ], swap: true, wear: 0, spots: .62, runs: 1.0, dust: .55, splash: 1.75, rough: [ .85, .02 ] } );
	layered( 'tankend', { ...metalPaint, space: 'object', tint: [ .135, .165, .185 ], spots: .74, runs: 1.5, runScale: .8, dust: .4, splash: 2.6, rough: [ .85, .02 ] } );
	layered( 'tankband', { ...metalPaint, tint: [ .84, .82, .76 ], swap: true, wear: .02, runs: 1.1, dust: .5, splash: 1.75 } );
	layered( 'hopperpaint', { ...metalPaint, tint: [ .50, .33, .10 ], wear: .02, spots: .74, runs: 1.1, dust: .6, rough: [ .95, .04 ] } );
	layered( 'pipegreen', { ...metalPaint, tint: [ .10, .21, .15 ], wear: .006, spots: .5 } );
	layered( 'shedsheet', { ...metalPaint, tint: [ .25, .34, .335 ], wear: .010, spots: .55, runs: 1.25, dust: .4 } );
	layered( 'sheddoor', { ...metalPaint, tint: [ .36, .115, .08 ], wear: .016, spots: .66, runs: 1.0, dust: .4 } );
	layered( 'rooflight', { base: 'paint', tint: [ .50, .52, .44 ], runs: 1.0, dirt: .9, dust: .8, rough: [ .6, .1 ] } );
	layered( 'container', { ...metalPaint, palette: [ [ .47, .16, .11 ], [ .13, .27, .33 ], [ .60, .57, .50 ], [ .17, .24, .19 ], [ .67, .33, .10 ] ], wear: .03, spots: .72, runs: .95, dust: .45, rough: [ .95, .04 ] } );
	layered( 'equipbox', { ...metalPaint, tint: [ .25, .255, .26 ], wear: .010, dirt: .9, splash: 1.0 } );
	const coach = { base: 'paint', wear: .006, under: 'steel', spots: .08, runs: .85, dirt: .6, dust: .3, porous: .1, splash: 1.45, rough: [ .72, 0 ], normal: .8 };
	layered( 'trainbody', { ...coach, tint: [ .80, .80, .77 ], runs: .38, dirt: .5, band: [ 1.52, 2.62, [ .13, .14, .15 ] ] } );
	layered( 'trainmask', { ...coach, tint: [ .055, .205, .245 ], wear: .008, spots: .05 } );
	layered( 'traindoor', { ...coach, tint: [ .075, .235, .27 ] } );
	layered( 'trainstripe', { ...coach, tint: [ .88, .42, .09 ] } );
	layered( 'stainless', { base: 'steel', tint: [ 1.28, 1.27, 1.25 ], metal: 1, runs: .22, dirt: .5, dust: .1, splash: .95, porous: 0, rough: [ .55, .05 ], normal: .5 } );
	layered( 'trainroof', { base: 'steel', tint: [ .95, .94, .92 ], metal: .45, runs: .5, dirt: .9, dust: .75, rust: .05, porous: .2, rough: [ .7, .2 ], dirtColor: [ .20, .185, .165 ] } );
	layered( 'trainroofbox', { ...coach, tint: [ .55, .56, .56 ], dust: .8, dirt: .9, wear: .02, splash: 0 } );
	layered( 'alu', { base: 'steel', tint: [ 1.45, 1.45, 1.45 ], metal: 1, runs: .2, dirt: .5, dust: .1, rough: [ .5, .06 ] } );
	{

		// Openings into unlit space: a light trap, so it never picks up sky gloss or ambient.
		const mat = new THREE.MeshStandardNodeMaterial();
		mat.name = 'void';
		mat.colorNode = vec4( .004, .004, .0045, 1 );
		mat.roughnessNode = float( 1 );
		mat.metalnessNode = float( 1 );
		mat.aoNode = float( 0 );
		mat.userData.bake = { color: [ .03, .03, .03 ] };
		lib.void = mat;

	}
	layered( 'decal_white', { base: 'paint', tint: [ .84, .83, .79 ], runs: .9, spots: .85, under: 'steel', dirt: .4, dust: 0 } );
	layered( 'decal_dark', { base: 'paint', tint: [ .10, .12, .13 ], runs: .4, spots: .5, dirt: .3, dust: 0 } );
	for ( const k of [ 'decal_white', 'decal_dark' ] ) Object.assign( lib[ k ], { polygonOffset: true, polygonOffsetFactor: - 2, polygonOffsetUnits: - 2 } );
	glazing( 'trainglass', { w: 40, h: 2.2, d: 2.6, y0: 1.05, lit: 1, warm: [ 1, .93, .80 ], power: .55, floorC: [ .16, .17, .18 ], wallC: [ .62, .62, .58 ], coach: true }, { dirt: .30, tint: [ .86, .90, .90 ] } );
	emissive( 'headlamp', [ 1, .93, .80 ], 60 );
	emissive( 'taillamp', [ .9, .05, .03 ], .25, [ .35, .03, .02 ] );
	emissive( 'amberlamp', [ 1, .5, .08 ], .15, [ .5, .25, .05 ] );
	emissive( 'ledamber', [ 1, .52, .10 ], 5 );

	// --- architecture --------------------------------------------------------------------------------------------

	const W = { space: 'world' };
	const masonry = { ...W, runs: 1.0, dirt: .8, dust: .25, porous: .7, vary: .02 };
	layered( 'brick', { ...masonry, base: 'brick', tint: [ .97, .93, .90 ], splash: 1.5, normal: 1.1 } );
	layered( 'brickarch', { base: 'concrete', tint: [ .62, .37, .29 ], vary: .22, runs: .6, dirt: .7, porous: .7 } );
	layered( 'brickinfill', { ...masonry, base: 'brick', tint: [ 1.12, 1.10, 1.06 ], runs: .5 } );
	layered( 'citybrick', { ...masonry, base: 'brick', tint: [ .86, .80, .74 ], runs: .8 } );
	layered( 'stonetrim', { ...W, base: 'stone', tint: [ .93, .92, .89 ], runs: .6, runScale: .55, dirt: .9, dust: .4, porous: .6, wear: .012, under: 'stone' } );
	layered( 'ashlar', { ...W, base: 'stone', tint: [ 1.0, .97, .92 ], runs: .55, runScale: .4, dirt: .8, porous: .6, courses: [ .92, .40, .006 ] } );
	layered( 'granite', { ...W, base: 'slab', tint: [ .52, .50, .50 ], runs: .3, dirt: .6, rough: [ .6, 0 ] } );
	layered( 'renderwall', { ...W, base: 'concrete', tint: [ 1.12, 1.10, 1.05 ], runs: .8, runScale: .5, dirt: .8 } );
	layered( 'curtainpanel', { ...W, base: 'paint', tint: [ .42, .45, .47 ], runs: .8, dirt: .6, rough: [ .7, 0 ] } );
	layered( 'concrete', { ...W, base: 'concrete', runs: 1.0, dirt: .85, dust: .3, porous: .8, wear: .010, under: 'slab', splash: .55 } );
	layered( 'coping', { ...W, base: 'slab', tint: [ 1.08, 1.07, 1.04 ], vary: .08, runs: .8, dirt: .8, dust: .2, porous: .7, wear: .012, under: 'concrete' } );
	layered( 'tactile', { base: 'slab', tint: [ 1.45, 1.08, .30 ], vary: .10, runs: 0, dirt: .9, dust: .35, wear: .010, spots: .6, under: 'slab', porous: .6 } );
	layered( 'linepaint', { ...W, base: 'paint', tint: [ .88, .87, .82 ], spots: 1.0, under: 'slab', wear: .012, dirt: .5, dust: .2, porous: .4 } );
	layered( 'roofing', { ...W, base: 'felt', runs: 0, dust: .5 } );
	layered( 'awning', { base: 'paint', tint: [ .23, .30, .24 ], runs: .8, dirt: .5, dust: .5, rough: [ .6, .4 ], porous: .7 } );
	layered( 'balcony', { base: 'paint', tint: [ .60, .60, .57 ], runs: 1.0, dirt: .6, rough: [ .8, .1 ] } );
	layered( 'windowpaint', { ...metalPaint, tint: [ .13, .20, .185 ], wear: .008, spots: .8 } );
	layered( 'windowlight', { base: 'paint', tint: [ .78, .77, .73 ], runs: .5, dirt: .6, dust: .3 } );
	layered( 'plywood', { base: 'wood', tint: [ 1.05, .92, .74 ], runs: .6 } );
	layered( 'paintedpane', { base: 'paint', tint: [ .34, .40, .38 ], runs: .5, dirt: .5 } );
	layered( 'acbox', { ...metalPaint, tint: [ .70, .69, .64 ], wear: .008, spots: .35 } );
	layered( 'rustysteel', { ...metalPaint, tint: [ .24, .23, .22 ], wear: .02, spots: 1.3, rust: .35 } );
	layered( 'shutter', { ...metalPaint, palette: [ [ .22, .32, .36 ], [ .44, .45, .43 ], [ .36, .17, .13 ] ], wear: .010, spots: .75, runs: 1.0, splash: 1.0 } );
	layered( 'escapeiron', { ...metalPaint, tint: [ .085, .09, .09 ], wear: .008, spots: .8 } );
	layered( 'ghostsign', { ...W, base: 'brick', tint: [ 1.75, 1.95, 2.0 ], runs: .8, spots: 1.15, under: 'brick', dirt: .3 } );
	layered( 'signband', { ...W, base: 'brick', tint: [ .36, .40, .46 ], runs: .8, spots: 1.0, under: 'brick', dirt: .3 } );
	layered( 'tankwood', { base: 'wood', tint: [ .62, .52, .44 ], swap: true, runs: .8, dirt: .6 } );
	layered( 'canopysteel', { ...metalPaint, tint: [ .10, .235, .255 ], wear: .010, spots: .45 } );
	layered( 'canopytrim', { ...metalPaint, tint: [ .78, .77, .72 ], wear: .010, spots: .5 } );
	layered( 'canopysheet', { base: 'steel', tint: [ 1.0, 1.0, .99 ], metal: .55, rust: .20, runs: .8, dirt: .7, dust: .7, rough: [ .7, .2 ] } );
	layered( 'signblue', { ...metalPaint, tint: [ .035, .115, .22 ], wear: .006, spots: .15 } );
	layered( 'girderpaint', { ...metalPaint, tint: [ .20, .285, .27 ], wear: .016, spots: .95, runs: 1.1, dirt: .8, rust: .06, dirtColor: [ .17, .12, .09 ] } );
	layered( 'orangeconduit', { base: 'paint', tint: [ .50, .24, .10 ], runs: 0, dust: .8 } );

	// --- lineside ------------------------------------------------------------------------------------------------

	layered( 'maststeel', { base: 'steel', tint: [ .92, .93, .93 ], metal: .55, wear: .006, rust: .24, runs: .5, dirt: .5, dust: .3, rough: [ .7, .2 ] } );
	layered( 'porcelain', { base: 'paint', tint: [ .30, .16, .11 ], runs: .3, dirt: .5, dust: .3, rough: [ .35, 0 ], porous: 0 } );
	layered( 'copperold', { base: 'steel', tint: [ .42, .37, .31 ], metal: .7, runs: 0, dirt: .3, dust: 0, rough: [ .7, .1 ] } );
	layered( 'lampiron', { ...metalPaint, tint: [ .06, .075, .075 ], wear: .008, spots: .45, rough: [ .8, .02 ] } );
	layered( 'signalblack', { base: 'paint', tint: [ .055, .055, .058 ], runs: .4, dirt: .4, dust: .7, rough: [ .9, .15 ] } );
	layered( 'cabinetgrey', { ...metalPaint, tint: [ .47, .49, .46 ], wear: .008, spots: .5, runs: .9, splash: .7 } );
	layered( 'palletwood', { base: 'wood', tint: [ .92, .84, .72 ], vary: .2, runs: 0, dirt: .8, dust: .25, porous: .8, normal: 1.2 } );
	layered( 'benchwood', { base: 'wood', tint: [ .62, .42, .28 ], vary: .12, runs: 0, dirt: .6, dust: .15, porous: .5, rough: [ .75, 0 ] } );
	layered( 'drumblue', { ...metalPaint, tint: [ .07, .20, .36 ], wear: .014, spots: .9 } );
	layered( 'drumrust', { ...metalPaint, tint: [ .42, .15, .10 ], wear: .014, spots: 1.3, rust: .15 } );
	layered( 'conered', { base: 'paint', tint: [ .82, .15, .05 ], runs: .4, dirt: .7, dust: .4, rough: [ .8, .1 ] } );
	layered( 'conewhite', { base: 'paint', tint: [ .84, .83, .80 ], runs: .6, dirt: .8, dust: .4 } );
	layered( 'bufferpaint', { ...metalPaint, tint: [ .15, .15, .15 ], wear: .014, spots: 1.0, rust: .2 } );

	// Aerosol paint sits on top of whatever it was sprayed on, so each layer is pulled a little further forward.
	for ( const [ n, tint, k ] of [ [ 'sprayglow', [ .62, .63, .60 ], 2 ], [ 'spraywhite', [ .80, .80, .77 ], 5 ], [ 'spraydark', [ .035, .035, .045 ], 3 ], [ 'spraysilver', [ .60, .61, .62 ], 4 ], [ 'sprayblue', [ .07, .30, .46 ], 4 ], [ 'sprayred', [ .60, .10, .09 ], 4 ] ] ) {

		layered( n, { base: 'paint', tint, vary: 0, spots: .55, under: 'slab', runs: .55, dirt: .3, dust: .1, porous: .5, rough: [ .7, 0 ] } );
		Object.assign( lib[ n ], { polygonOffset: true, polygonOffsetFactor: - k, polygonOffsetUnits: - k } );

	}

	// --- windows and lights --------------------------------------------------------------------------------------

	glazing( 'millglass', { w: 4.5, h: 4.2, d: 9, lit: .38, warm: [ 1, .70, .38 ], power: 1.1, wallC: [ .46, .38, .31 ], floorC: [ .22, .20, .18 ], panes: [ .506, .40 ] }, { dirt: .95, tint: [ .82, .92, .86 ], frost: .05 } );
	glazing( 'cityglass', { w: 3.6, h: 3.6, d: 5.5, y0: 5, lit: .40, warm: [ 1, .74, .44 ], power: 1.9, fitted: 2 }, { dirt: .38 } );
	glazing( 'groundglass', { w: 4.8, h: 5, d: 7, lit: .85, warm: [ 1, .78, .50 ], power: 1.25, wallC: [ .62, .54, .44 ], shop: true }, { dirt: .25 } );
	emissive( 'sodium', [ 1, .56, .20 ], 90 );
	emissive( 'lampglobe', [ 1, .66, .33 ], 48 );
	emissive( 'striplight', [ 1, .90, .74 ], 42 );
	emissive( 'screen', [ .05, .16, .30 ], .7, [ .04, .05, .06 ] );
	emissive( 'screenbar', [ .04, .30, .52 ], .8, [ .04, .05, .06 ] );
	emissive( 'screenkey', [ .10, .34, .55 ], .7, [ .04, .05, .06 ] );
	emissive( 'screenamber', [ 1, .58, .12 ], .9, [ .04, .05, .06 ] );
	emissive( 'screenlight', [ .86, .95, 1 ], 1.6, [ .2, .2, .2 ] );
	layered( 'clockface', { base: 'paint', tint: [ .90, .89, .84 ], runs: .3, dirt: .4, dust: .2, rough: [ .5, 0 ] } );
	for ( const [ k, t ] of [ [ 'posterA', [ .74, .47, .20 ] ], [ 'posterB', [ .78, .74, .64 ] ], [ 'posterC', [ .40, .56, .53 ] ] ] ) layered( k, { base: 'paint', tint: t, runs: .5, dirt: .4, dust: .1, rough: [ .7, .1 ] } );
	emissive( 'lens_red', [ 1, .05, .02 ], 22 );
	emissive( 'lens_green', [ .02, .12, .09 ], .1, [ .03, .16, .12 ] );
	emissive( 'lens_off', [ .10, .07, .02 ], .1, [ .20, .14, .04 ] );
	emissive( 'lens_dark', [ .10, .01, .01 ], .1, [ .18, .03, .03 ] );
	emissive( 'lens_go', [ .05, 1, .52 ], 16 );
	emissive( 'lens_amber', [ 1, .50, .04 ], 20 );

	// --- vegetation ----------------------------------------------------------------------------------------------

	const plant = ( name, a, b, c2, rough, trans ) => {

		const mat = new THREE.MeshStandardNodeMaterial( { side: THREE.DoubleSide } );
		mat.name = name;
		const t = fract( pid.mul( .82 ).add( seed.mul( .18 ) ) );
		let c = mix( dye( a ), dye( b ), smoothstep( .15, .60, t ) );
		c = mix( c, dye( c2 ), smoothstep( .62, .98, t ) );
		// Midrib, blotches, and a darker petiole end.
		const vein = smoothstep( .10, .0, abs( uv().x.sub( .5 ) ) );
		c = c.mul( hash( pid, 5.1 ).mul( .5 ).add( .75 ) ).mul( vein.mul( .18 ).add( 1 ) ).mul( extra.mul( .25 ).add( .8 ) );
		mat.colorNode = vec4( c, 1 );
		mat.roughnessNode = own( rough );
		mat.metalnessNode = float( 0 );
		mat.aoNode = occ;
		// Light passing through the blade: sky from behind, plus sun where the baked visibility says it arrives.
		const back = normalWorld.negate();
		const p = insideUV( gi, positionWorld );
		const sky = sampleCube( gi, p, back ).rgb.div( Math.PI );
		const vis = texture3D( gi.fogMap, p ).level( 0 ).a;
		const sunT = env.sunColor.mul( back.dot( env.sunDir ).max( 0 ) ).mul( vis ).div( Math.PI );
		mat.userData.bake = { color: a.map( ( v, i ) => ( v + b[ i ] ) / 2 ), twoSided: true };
		mat.emissiveNode = c.mul( vec3( 1.25, 1.15, .45 ) ).mul( sky.mul( .6 ).add( sunT ) ).mul( own( trans ) ).mul( occ );
		return lib[ name ] = mat;

	};
	plant( 'leaf', [ .20, .27, .09 ], [ .43, .42, .11 ], [ .60, .40, .12 ], .74, .6 );
	plant( 'grass', [ .21, .29, .10 ], [ .32, .37, .14 ], [ .48, .44, .22 ], .74, .55 );
	plant( 'drygrass', [ .52, .44, .27 ], [ .60, .52, .34 ], [ .44, .35, .22 ], .7, .45 );
	layered( 'bark', { base: 'wood', scale: 2.2, tint: [ .46, .42, .38 ], runs: 0, dirt: .7, dust: 0, porous: .7, normal: 2 } );

	for ( const k in lib ) lib[ k ].maskNode = dissolve;

	return { lib, env, noise: masks, layered, finish, surf, detiled, helpers: { vcol, occ, grime, pid, extra, seed, edge, edge4, baseUV, worldPlanar, interior, glazing, emissive, up, hash, lin, col, blend, applyWet, applyPuddles, masks } };

}
