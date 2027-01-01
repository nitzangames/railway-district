// Frame graph: prepass -> GTAO + denoised stochastic SSR -> lit pass -> volumetrics -> TAAU -> DOF -> motion blur -> bloom -> grade.
import * as THREE from 'three/webgpu';
import {
	pass, mrt, output, normalView, roughness, velocity, velocityViewZ, vec2, vec3, vec4, float, uniform, uv, screenUV, sample,
	builtinAOContext, builtinIndirectSpecularContext, packNormalToRGB, unpackRGBToNormal, Fn, Loop, texture3D, getViewPosition,
	interleavedGradientNoise, screenCoordinate, mix, smoothstep, exp, max, min, agxToneMapping, luminance, int, rtt, dot, fract, sin,
	texture, step, pow, equirectUV, outputStruct, metalness, acesFilmicToneMapping, frameId, cameraWorldMatrix, isBackgroundDepth, context, ivec2
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { temporalReproject } from 'three/addons/tsl/display/TemporalReprojectNode.js';
import { recurrentDenoise } from 'three/addons/tsl/display/RecurrentDenoiseNode.js';
import { reprojectedBeauty } from 'three/addons/tsl/display/ReprojectedBeautyNode.js';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { exposureBlur } from './blur.js';
import { sharpen } from 'three/addons/tsl/display/SharpenNode.js';
import { upscale, untone } from './upscale.js';
import { createShift } from './shift.js';
import { insideUV } from './gi.js';
import { PHONE } from '../phone.js';

/**
 * Runs an effect at the resolution of the scene passes. Some of three's effects size themselves to the screen but read depth and
 * normals by texel, so with a scaled scene they would look up the wrong pixels and run off the edge of the smaller buffers.
 * Only the first size query of each update is answered with the scaled size; that is the effect asking for itself.
 */
function atSceneScale( node, scale ) {

	const update = node.updateBefore;
	node.updateBefore = ( frame ) => {

		const r = frame.renderer, had = Object.hasOwn( r, 'getDrawingBufferSize' ), size = r.getDrawingBufferSize;
		const restore = () => { if ( had ) r.getDrawingBufferSize = size; else delete r.getDrawingBufferSize; };
		r.getDrawingBufferSize = ( v ) => {

			restore();
			return size.call( r, v ).multiplyScalar( scale ).floor();

		};
		try {

			return update.call( node, frame );

		} finally {

			restore();

		}

	};
	return node;

}

/** What three's SharpenNode does (RCAS of AMD's FidelityFX), as part of the last step instead of a step and an image of its own. t: an image of the same size as the picture. */
function sharpened( t, amount ) {

	const at = ivec2( screenCoordinate.xy.floor() ), read = ( x, y ) => t.load( at.add( ivec2( x, y ) ) ).rgb.toVar();
	const e = read( 0, 0 ), b = read( 0, - 1 ), d = read( - 1, 0 ), f = read( 1, 0 ), h = read( 0, 1 );
	const low = b.min( d ).min( f.min( h ) ).toVar(), high = b.max( d ).max( f.max( h ) ).toVar();
	const least = low.min( e ).div( high.mul( 4 ) ), most = high.max( e ).oneMinus().div( low.mul( 4 ).sub( 4 ) ), lobes = least.negate().max( most ).toVar();
	const lobe = lobes.r.max( lobes.g.max( lobes.b ) ).min( 0 ).max( - 3 / 16 ).mul( amount.negate().exp2() ).toVar();
	return b.add( d ).add( f ).add( h ).mul( lobe ).add( e ).div( lobe.mul( 4 ).add( 1 ) );

}

/** rtt(), without the distances three keeps for every image: nothing here is in front of anything. */
const image = ( node, options ) => rtt( node, null, null, { depthBuffer: false, ...options } );

export function createPipeline( renderer, scene, camera, { gi, sun, sky, scale = .75, features = {}, caughtUp = async () => {} } ) {

	const F = { ao: true, ssr: true, fog: true, aa: true, bloom: true, dof: false, blur: true, grade: true, upscale: true, sharpen: true, once: true, mirror: [ .5, .64 ], steps: 14, haze: null, view: null, ...features };
	const U = {
		exposure: uniform( 1.0 ), key: 1.6, white: uniform( new THREE.Vector3( .935, .985, 1.10 ) ), fogDensity: uniform( .0015 ), fogHeight: uniform( 14 ), sunScatter: uniform( .34 ), ambScatter: uniform( 1.0 ),
		sunDir: uniform( sun.position.clone().normalize() ), sunColor: uniform( new THREE.Color().copy( sun.color ).multiplyScalar( sun.intensity ) ),
		haze: uniform( .5 ), bloom: uniform( .034 ), shutter: uniform( .5 ), size: uniform( new THREE.Vector2( 1, 1 ) ), depthW: uniform( new THREE.Vector2() ), sharp: uniform( .9 ), focus: uniform( 9 ), focusRange: uniform( 60 ), bokeh: uniform( 1 ), vignette: uniform( .30 ), grain: uniform( .018 ), contrast: uniform( 1.24 ), saturation: uniform( 1.12 ), time: uniform( 0 )
	};
	const rp = new THREE.RenderPipeline( renderer );
	let stale = true;			// materials have come or gone since `solid` was put together
	const solid = new Set();	// all materials that cover what is behind them
	// What such a material looks like is of no interest to a first pass that only finds out distance and movement. Without this three would work out
	// textures and shading there too, in a shader for each of a hundred materials instead of a few for all.
	const bare = [], SHAPE = new Set( [ 'maskNode', 'positionNode', 'vertexNode', 'geometryNode', 'depthNode' ] );
	// three tells shaders apart by a key it keeps for each material. In that pass it needs another one.
	const library = renderer._nodes, bareKeys = new WeakMap(), bareKey = ( m, scene ) => {

		if ( ! solid.has( m ) ) return Object.getPrototypeOf( library ).getCustomProgramCacheKey.call( library, m, scene );
		if ( ! bareKeys.has( m ) ) bareKeys.set( m, m.customProgramCacheKey() );
		return bareKeys.get( m );

	};
	function look() {

		if ( ! stale ) return;
		stale = false;
		solid.clear();
		bare.length = 0;
		scene.traverse( ( o ) => { for ( const m of o.isMesh ? [ o.material ].flat() : [] ) if ( ! m.transparent && m.depthWrite && m.depthTest && m.isMeshStandardNodeMaterial ) solid.add( m ); } );
		for ( const m of solid ) { const keys = Object.keys( m ).filter( ( k ) => k.endsWith( 'Node' ) && m[ k ]?.isNode && ! SHAPE.has( k ) ); bare.push( { m, keys, nodes: keys.map( ( k ) => m[ k ] ), lights: m.lights } ); }

	}

	const pre = pass( scene, camera );
	pre.name = 'prepass';
	pre.transparent = false;
	pre.setResolutionScale( scale );
	// Without anything that needs to know the surfaces, movement is all it has to find out besides distance: one image less to write.
	const plain = ! F.ao && ! F.ssr && ! F.view, motionOut = vec4( velocity, velocityViewZ, plain ? 0 : metalness );
	if ( plain ) {

		// The one image takes the other's place and name. Only for an output of that name does three keep track of where everything was a frame ago.
		const only = pre.renderTarget.texture;
		only.name = 'velocity';
		pre._textures.velocity = only;

	}
	pre.setMRT( mrt( plain ? { velocity: motionOut } : { output: vec4( packNormalToRGB( normalView ), roughness ), velocity: motionOut } ) );
	const preNR = pre.getTextureNode( 'output' ), preDepth = pre.getTextureNode( 'depth' ), preVel = pre.getTextureNode( 'velocity' );
	if ( plain ) {

		// The sky would paint its colour where movement is expected. It is told by its distance, and the upscaler knows itself how it moves.
		const draw = pre.updateBefore.bind( pre );
		pre.updateBefore = ( frame ) => {

			const sky = scene.backgroundNode;
			look();
			scene.backgroundNode = null;
			for ( const s of bare ) { for ( const k of s.keys ) s.m[ k ] = null; s.m.lights = false; }
			library.getCustomProgramCacheKey = bareKey;
			try { draw( frame ); } finally { delete library.getCustomProgramCacheKey; scene.backgroundNode = sky; for ( const s of bare ) { for ( let i = 0; i < s.keys.length; i ++ ) s.m[ s.keys[ i ] ] = s.nodes[ i ]; s.m.lights = s.lights; } }

		};

	}
	const nrm = sample( ( q ) => unpackRGBToNormal( preNR.sample( q ).rgb ) );
	const rgh = sample( ( q ) => preNR.sample( q ).a );

	// The first pass has found out what is in front. The second one takes over its depth and works out light only for what matches it exactly:
	// every pixel once, and what has dissolved there need not be sorted out again.
	const once = F.once, main = pass( scene, camera, once ? { depthTexture: pre.renderTarget.depthTexture } : {} );
	main.name = 'main';
	if ( once ) {

		const draw = main.updateBefore.bind( main );
		main.autoClearDepth = false;
		pre.contextNode = context( { invariant: true } );
		main.updateBefore = ( frame ) => {

			look();
			// (The first pass keeps last frame's depth for the reflections and changes places with it every time.)
			main.renderTarget.depthTexture = pre.renderTarget.depthTexture;
			const masks = [];
			for ( const m of solid ) { masks.push( m.maskNode ); m.maskNode = null; m.depthFunc = THREE.EqualDepth; m.depthWrite = false; }
			draw( frame );
			let i = 0;
			for ( const m of solid ) { m.maskNode = masks[ i ++ ]; m.depthFunc = THREE.LessEqualDepth; m.depthWrite = true; }

		};

	}
	main.setResolutionScale( scale );
	let ctx = once ? context( { invariant: true } ) : null;
	const nodes = { pre };

	if ( F.ao ) {

		const g = ao( preDepth, nrm, camera );
		g.resolutionScale = .5;
		g.radius.value = .9;
		g.thickness.value = .6;
		g.samples.value = 12;
		g.useTemporalFiltering = true;
		nodes.ao = g;
		// One frame's worth is grainy, and what moves has few frames to average: smooth it over its noise pattern, within a surface.
		const raw = g.getTextureNode(), size = U.size.mul( g.resolutionScale ).floor();
		const metres = ( q ) => preDepth.sample( q ).r.mul( U.depthW.x ).add( U.depthW.y ).reciprocal();
		nodes.aoSoft = rtt( Fn( () => {

			const at = uv(), z = metres( at ).toVar(), sum = float( 0 ).toVar(), W = float( 0 ).toVar();
			for ( let y = - 2; y <= 2; y ++ ) for ( let x = - 2; x <= 2; x ++ ) {

				const q = at.add( vec2( x, y ).div( size ) ).toVar();
				const w = metres( q ).sub( z ).abs().div( z.mul( .035 ) ).oneMinus().max( 0 ).mul( Math.exp( - ( x * x + y * y ) / 4.5 ) ).add( x || y ? 0 : 1e-3 ).toVar();
				sum.addAssign( raw.sample( q ).r.mul( w ) );
				W.addAssign( w );

			}
			return vec4( sum.div( W ), 0, 0, 1 );

		} )(), null, null, { resolutionScale: g.resolutionScale } );
		ctx = builtinAOContext( nodes.aoSoft.sample( screenUV ).r, ctx );

	}

	if ( F.ssr ) {

		// Most of the picture is brick, stone and timber, which mirror nothing one could make out. Tracing and smoothing their reflections took a
		// third of the frame; now they fade out between these two roughnesses, and what is rougher is skipped.
		const [ SMOOTH, ROUGH ] = F.mirror, dull = ( q ) => rgh.sample( q ).greaterThan( ROUGH );
		const prev = rtt( reprojectedBeauty( main, pre ) );
		const s = ssr( prev, preDepth, nrm, { stochastic: true, roughnessNode: rgh, camera } );
		s.resolutionScale = .5;
		s.maxDistance.value = 30;
		s.thickness.value = .35;
		s.quality = dull( uv() ).select( float( 0 ), float( .45 ) );		// steps along the ray
		const tr = temporalReproject( s, preDepth, preNR, preVel, camera, { mode: 'specular', hitDistance: s.getHitDistanceNode(), normalDecode: ( v ) => unpackRGBToNormal( v.rgb ) } );
		const build = tr._buildResolve.bind( tr ), none = renderer.reversedDepthBuffer ? 0 : 1;
		tr._buildResolve = () => {

			const o = build();
			return outputStruct( Fn( () => {

				dull( uv() ).discard();
				return o.members[ 0 ];

			} )(), o.members[ 1 ] );

		};
		const mirrors = sample( ( q ) => vec4( dull( q ).select( float( none ), preDepth.sample( q ).r ), 0, 0, 1 ) );
		const dn = recurrentDenoise( tr, camera, { depth: mirrors, normal: nrm, raw: s, hitDistance: s.getHitDistanceNode(), mode: 'specular' } );
		tr.setHistoryTexture( dn );
		atSceneScale( tr, scale );
		atSceneScale( dn, scale );
		nodes.ssr = s;
		nodes.ssrFrom = tr;
		nodes.ssrOut = dn;
		// Rays that happen to hit a lamp leave sparks of a few pixels, which streak like rain once the camera moves.
		// A real reflection is also seen by some of the surroundings.
		const seen = dn.getTextureNode(), texel = vec2( 4 ).div( U.size.mul( scale ).floor() );
		nodes.ssrClean = rtt( Fn( () => {

			const at = uv(), x = seen.sample( at ).toVar(), most = float( 0 ).toVar();
			for ( const [ i, j ] of [ [ 1, .4 ], [ - .4, 1 ], [ - 1, - .4 ], [ .4, - 1 ] ] ) most.assign( max( most, luminance( seen.sample( at.add( vec2( i, j ).mul( texel ) ) ).rgb ) ) );
			const part = rgh.sample( at ).smoothstep( SMOOTH, ROUGH ).oneMinus();
			return vec4( x.rgb.mul( min( float( 1 ), most.mul( 1.25 ).div( luminance( x.rgb ).max( 1e-4 ) ) ) ), x.a ).mul( part );

		} )(), null, null, { resolutionScale: scale } );
		ctx = builtinIndirectSpecularContext( nodes.ssrClean.sample( screenUV ), ctx );

	}

	if ( ctx ) main.contextNode = ctx;

	const beauty = main.getTextureNode( 'output' ), depth = once ? preDepth : main.getTextureNode( 'depth' );
	let c = beauty;

	const projInv = uniform( camera.projectionMatrixInverse ), camWorld = uniform( camera.matrixWorld ), camPos = uniform( new THREE.Vector3() );

	if ( F.fog ) {

		// Ray-march through the baked light volume: real GI and real sun shafts in the haze, no shadow-map noise.
		c = Fn( () => {

			const base = beauty.sample( uv() ).toVar();
			const d = depth.sample( uv() ).r.toVar();
			const vp = getViewPosition( uv(), d, projInv );
			const wp = camWorld.mul( vec4( vp, 1 ) ).xyz;
			const ray = wp.sub( camPos ).toVar();
			const dist = ray.length().toVar();
			const dir = ray.div( dist ).toVar();
			const isSky = isBackgroundDepth( d ).select( float( 1 ), float( 0 ) ).toVar();
			const far = min( dist, float( 150 ) ).toVar();
			const N = F.steps;
			const jit = fract( interleavedGradientNoise( screenCoordinate.xy ).add( float( frameId.mod( 1024 ) ).mul( .618034 ) ) ).toVar();
			const mu = dir.dot( U.sunDir ).toVar();
			const hg = ( g ) => float( ( 1 - g * g ) / ( 4 * Math.PI ) ).div( float( 1 + g * g ).sub( mu.mul( 2 * g ) ).pow( 1.5 ) );
			const phase = hg( .72 ).mul( .6 ).add( hg( .15 ).mul( .4 ) ).toVar();
			const T = float( 1 ).toVar(), S = vec3( 0 ).toVar();
			const prevT = float( 0 ).toVar();
			Loop( { start: int( 0 ), end: int( N ), type: 'int' }, ( { i } ) => {

				const t1 = float( i ).add( 1 ).div( N ).pow( 1.7 ).mul( far ).toVar();
				const seg = t1.sub( prevT ).toVar();
				const p = camPos.add( dir.mul( prevT.add( seg.mul( jit ) ) ) ).toVar();
				const v = texture3D( gi.fogMap, insideUV( gi, p ) ).level( 0 );
				const den = U.fogDensity.mul( exp( max( p.y, 0 ).div( U.fogHeight ).negate() ) );
				const tr = exp( den.mul( seg ).negate() ).toVar();
				const src = v.rgb.mul( U.ambScatter ).div( Math.PI ).add( U.sunColor.mul( phase ).mul( v.a ).mul( U.sunScatter ) );
				S.addAssign( src.mul( T ).mul( tr.oneMinus() ) );
				T.mulAssign( tr );
				prevT.assign( t1 );

			} );
			const seen = base.rgb.mul( mix( T, float( 1 ), isSky.mul( .8 ) ) ).add( S.mul( mix( float( 1 ), float( .55 ), isSky ) ) ).toVar();
			if ( F.haze ) {

				// Evening mist lying over the city in the distance: [ from, to ] metres, thinning upwards. It has the colour of the sky low behind it.
				const low = texture( sky, equirectUV( vec3( dir.x, max( dir.y, .035 ), dir.z ).normalize() ) ).level( 0 ).rgb;
				// Reaches higher just before the horizon, where buildings dissolve (see `horizon` in materials.js), than over the skyline behind it.
				const top = max( wp.y.sub( 9 ), 0 ).div( mix( float( 95 ), float( 46 ), smoothstep( 300, 400, dist ) ) ), amount = smoothstep( ...F.haze, dist ).mul( exp( top.negate() ) ).mul( isSky.oneMinus() );
				seen.assign( mix( seen, low.mul( U.haze ), amount ) );

			}
			return vec4( seen, 1 );

		} )();
		c = image( c );
		c.setResolutionScale?.( scale );

	}

	// The sky turns with the camera but never comes closer.
	const skyNow = uniform( new THREE.Matrix4() ), skyFrom = ( q ) => {

		const v = skyNow.mul( vec4( q.x.mul( 2 ).sub( 1 ), q.y.mul( - 2 ).add( 1 ), .5, 1 ) );
		return v.xy.div( v.w ).mul( vec2( .5, - .5 ) ).add( .5 );

	};
	const turnOnly = ( m ) => m.setPosition( 0, 0, 0 ), then = { view: null, proj: new THREE.Matrix4() }, _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
	const followSky = () => {

		_a.copy( camera.matrixWorld );
		turnOnly( _a );
		if ( ! then.view ) { then.view = _a.clone().invert(); then.proj.copy( camera.projectionMatrix ); }
		_b.copy( camera.projectionMatrix ).invert();
		_b.elements[ 3 ] = _b.elements[ 7 ] = _b.elements[ 11 ] = _b.elements[ 15 ] = 0;
		skyNow.value.copy( then.proj ).multiply( then.view ).multiply( _a ).multiply( _b );
		then.view.copy( _a ).invert();
		then.proj.copy( camera.projectionMatrix );

	};
	if ( F.aa ) nodes.aa = c = Object.assign( ( F.upscale ? upscale : scale < 1 ? taau : traa )( c, preDepth, preVel, camera ), F.upscale ? { skyFrom } : {}, F.taa );
	// What hangs in the air for a moment is laid over the finished picture. The upscaler would take it for noise in front of a surface that it
	// knows to be still there, and average it away. It lives in a scene of its own and compares distances itself (see `metres`).
	const air = F.air ? new THREE.Scene() : null;
	if ( F.aa && F.upscale ) {

		c = untone( nodes.aa.getTextureNode().rgb );
		if ( air ) {

			const over = pass( air, camera );
			over.setResolutionScale( scale );
			const a = over.getTextureNode( 'output' );
			c = c.mul( a.a.oneMinus() ).add( a.rgb );

		}
		c = image( vec4( c, 1 ) );

	}
	if ( F.dof ) c = dof( c, ( once ? pre : main ).getViewZNode(), U.focus, U.focusRange, U.bokeh );
	if ( F.blur ) {

		const motion = ( q ) => isBackgroundDepth( preDepth.sample( q ).r ).select( q.sub( skyFrom( q ) ), preVel.sample( q ).xy.mul( vec2( .5, - .5 ) ) ).mul( U.shutter );
		const metres = ( q ) => preDepth.sample( q ).r.mul( U.depthW.x ).add( U.depthW.y ).reciprocal().clamp( 0, 5000 );
		c = exposureBlur( c.isRTTNode ? c : rtt( c ), motion, metres, U.size );

	}
	if ( F.bloom ) {

		const t = c.isRTTNode ? c : image( c );
		c = mix( t, bloom( t, 1, .75, 0 ), U.bloom );

	}

	if ( F.view === 'normal' ) c = preNR;
	if ( F.view === 'rough' ) c = vec4( vec3( preNR.a ), 1 );
	if ( F.view === 'ao' ) c = vec4( vec3( nodes.ao.getTextureNode().r ), 1 );
	if ( F.view === 'ssr' ) c = nodes.ssrOut.getTextureNode();

	if ( F.grade && ! F.view ) {

		const s = c;
		c = Fn( () => {

			let x = s.rgb.mul( U.white ).mul( U.exposure ).toVar();
			const q = uv().sub( .5 ).mul( vec2( 1.15, 1 ) );
			x.mulAssign( float( 1 ).sub( dot( q, q ).mul( U.vignette ).mul( 2 ) ).max( 0 ) );
			const y = agxToneMapping( x, float( 1 ) ).toVar();
			// Print-film style contrast around middle grey, then a cool-shadow / warm-highlight split.
			const l = luminance( y );
			y.assign( mix( vec3( l ), y, U.saturation ) );
			y.assign( y.max( 0 ).div( .18 ).pow( U.contrast ).mul( .18 ) );
			y.mulAssign( mix( vec3( .965, .99, 1.045 ), vec3( 1.02, 1.0, .965 ), smoothstep( .02, .6, l ) ) );
			return vec4( y.clamp( 0, 1 ), 1 );

		} )();
		const own = PHONE && F.sharpen ? image( c ) : null, g = F.sharpen && ! own ? sharpen( image( c ), U.sharp ) : c;
		c = Fn( () => {

			const y = ( own ? sharpened( own, U.sharp ) : g.rgb ).toVar();
			const n = fract( sin( dot( screenCoordinate.xy.add( U.time.mul( 61.7 ) ), vec2( 12.9898, 78.233 ) ) ).mul( 43758.5453 ) ).sub( .5 );
			y.addAssign( n.mul( U.grain ).mul( y.sqrt() ) );
			return vec4( y.clamp( 0, 1 ), 1 );

		} )();

	}

	// Eye adaptation: partial, like a camera operator who protects the mood of dark places.
	const viewDir = new THREE.Vector3();
	let exposure = 0, still = 0;		// still: frames without motion blur, because the camera has just been somewhere else
	const adapt = ( dt ) => {

		const target = U.key * Math.pow( Math.max( gi.meter( camPos.value, camera.getWorldDirection( viewDir ) ), .02 ), - .72 );
		exposure = exposure === 0 ? target : exposure + ( target - exposure ) * ( 1 - Math.exp( - dt / ( target < exposure ? .6 : 1.4 ) ) );
		U.exposure.value = exposure;

	};

	const shift = createShift( [ nodes.aa, nodes.ssrFrom ] );

	renderer.toneMapping = THREE.NoToneMapping;
	rp.outputNode = c;

	return {
		U, F, nodes, rp, air,
		/** Node: metres along the view to the nearest surface at a place on screen. Not for the scene itself, only for what is laid over it. */
		metres: ( q ) => preDepth.sample( q ).r.mul( U.depthW.x ).add( U.depthW.y ).reciprocal().clamp( 0, 5000 ),
		/**
		 * The picture gets another size. Left to itself, the second pass would find that out when it is its turn. Three would then make everything new that it
		 * draws to, and empty a depth it takes for unused, both of which hits what the first pass has just drawn: one picture without a world, a flash of
		 * bright sky. So its images are made now, and three is told that there will be something in that depth.
		 */
		resize( w, h ) {

			main.setSize( w, h );
			if ( once ) {

				renderer.initRenderTarget( main.renderTarget );
				renderer._textures.get( main.renderTarget ).depthInitialized = true;

			}
			if ( nodes.aa?.restart ) nodes.aa.restart.value = 1;

		},
		/** Record every draw list anew. They hold on to the very images they were recorded with, so this is due whenever those are replaced. */
		renew() {

			scene.traverse( ( o ) => { if ( o.isBundleGroup ) o.needsUpdate = true; } );
			stale = true;

		},

		/**
		 * Walk full frames with drawing suppressed, handing every pipeline to the driver's worker threads at once. parts: puts one part of the scene on show
		 * after another and yields the share done, for scenes that take many seconds; the page can breathe in between, and the driver is at work already.
		 * most: how many the driver gets at once. If it finishes none for `patience` ms, those it has are left out of the
		 * picture until they are there, and it gets the next ones. The second time nothing is waited for any more: a game with gaps is better than none.
		 */
		async compile( onProgress = () => {}, parts = [ 1 ], { most = Infinity, patience = 20000 } = {} ) {

			const b = renderer.backend, u = b.pipelineUtils, jobs = [], open = new Set(), wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
			let last = 0, tries = 0, again = 0;
			// Frames ask for a hundred at a time. The driver gets them one by one. (three uses its description again, so it is copied.)
			const { device } = b, queue = [], busy = new Set();
			const feed = () => { while ( busy.size < most && queue.length > 0 ) { const one = queue.shift(); busy.add( one ); one().finally( () => { if ( busy.delete( one ) ) feed(); } ); } };
			if ( most < Infinity ) device.createRenderPipelineAsync = ( d ) => { const own = { ...d, multisample: { ...d.multisample } }; return new Promise( ( done, fail ) => { queue.push( () => GPUDevice.prototype.createRenderPipelineAsync.call( device, own ).then( done, fail ) ); feed(); } ); };
			u.createRenderPipeline = ( o ) => {

				const made = [];
				Object.getPrototypeOf( u ).createRenderPipeline.call( u, o, made );
				const job = { data: b.get( o.pipeline ), late: false };
				for ( const p of made ) {

					open.add( job );
					jobs.push( p.then( () => { open.delete( job ); last = performance.now(); if ( job.late && job.data.pipeline ) { job.data.error = false; clearTimeout( again ); again = setTimeout( () => this.renew(), 500 ); } } ) );

				}

			};
			/** Until no more than n are left, or it seems to have stopped. */
			const down = async ( n, step ) => {

				last = performance.now();
				while ( open.size > n && tries < 2 ) {

					await wait( 15 );
					step?.();
					if ( performance.now() - last < patience ) continue;
					tries ++;
					console.warn( `${open.size} of ${jobs.length} shaders are not finished` );
					giveUp();
					last = performance.now();

				}

			};
			const giveUp = () => { for ( const job of open ) job.late = job.data.error = true; open.clear(); busy.clear(); feed(); };
			b.draw = b.beginBundle = b.finishBundle = b.addBundle = () => {};		// nothing is drawn, so nothing needs to be recorded either
			let was = 0;
			// With few at once, most of what a frame has asked for is finished before the next one, and counted as it gets there.
			const paced = most < Infinity, body = paced ? .98 : .8;
			try {

				for ( const share of parts ) {

					this.render( 0 );
					if ( paced ) {

						const all = open.size;
						await onProgress( was * body );
						await down( most, () => { onProgress( ( was + ( share - was ) * ( 1 - open.size / Math.max( 1, all ) ) ) * body ); } );
						await caughtUp();
						was = share;

					} else await onProgress( share * body );

				}

			} finally {

				delete u.createRenderPipeline;
				delete device.createRenderPipelineAsync;
				for ( const k of [ 'draw', 'beginBundle', 'finishBundle', 'addBundle' ] ) delete b[ k ];

			}
			await down( 0, () => { onProgress( 1 - ( 1 - body ) * open.size / jobs.length ); } );
			giveUp();
			// The frames above left nothing behind that could be built on, and what they recorded is empty.
			this.renew();
			this.cut();
			return jobs.length;

		},
		/** Say that something moves by itself within this rectangle (uv, top left first) in the coming frame. */
		mover( x0, y0, x1, y1 ) {

			const free = nodes.aa?.movers?.find( ( m ) => m.z < m.x );
			free?.set( x0, y0, x1, y1 );

		},
		/** The whole drawn world, camera included, has just been put down dz metres further along z: carry over what is known of the last frame. */
		shift( dz ) { shift.by( dz ); },
		/** Forget temporal exposure, for camera cuts. */
		cut() {

			exposure = 0;
			still = 2;
			if ( nodes.aa?.restart ) nodes.aa.restart.value = 1;

		},
		render( time, dt = 1 / 60 ) {

			U.time.value = time % 10;
			// A fixed exposure time: slow frames must not smear further than fast ones.
			U.shutter.value = still > 0 ? ( still --, 0 ) : Math.min( .5, ( 1 / 280 ) / Math.max( dt, 1e-3 ) );
			renderer.getDrawingBufferSize( U.size.value );
			U.depthW.value.set( camera.projectionMatrixInverse.elements[ 11 ], camera.projectionMatrixInverse.elements[ 15 ] );
			const e = camera.matrixWorld.elements, p = camPos.value;
			if ( nodes.aa?.travel ) nodes.aa.travel.value = Math.hypot( e[ 12 ] - p.x, e[ 13 ] - p.y, e[ 14 ] - p.z ) > 1e-4 ? 1 : 0;
			p.setFromMatrixPosition( camera.matrixWorld );
			adapt( dt );
			followSky();
			rp.render();
			shift.done();
			if ( nodes.aa?.restart ) nodes.aa.restart.value = 0;
			nodes.aa?.movers?.forEach( ( m ) => m.set( 2, 2, - 1, - 1 ) );

		}
	};

}
