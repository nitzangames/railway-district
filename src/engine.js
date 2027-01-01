// Everything a page needs to show our assets: renderer, generated data, sun, sky, baked light, materials, frame graph.
// Shared by the game (main.js) and the inspection scenes (inspect/), so an asset looks the same in both.
import * as THREE from 'three/webgpu';
import { equirectUV, positionWorldDirection, texture, uniform, vec3 } from 'three/tsl';
import { files } from './files.js';
import { letGo, PHONE, REACH, SCALE, SHADOWS, sweep } from './phone.js';
import { createBatch } from './render/batch.js';
import { shareGroups } from './render/groups.js';
import { poolBuffers } from './render/pool.js';
import { tapeBundles } from './render/tape.js';
import { createSun } from './render/sun.js';
import { letGoOfSurface, loadSurface, loadSky, loadMasks } from './render/textures.js';
import { GIVolume, farSunVisibility, loadRing, loadVolume, placeholderVolume, turned } from './render/gi.js';
import { createMaterials } from './render/materials.js';
import { createPipeline } from './render/pipeline.js';
import { createSubmit } from './render/submit.js';
import { createWorld, loadAssets, SHADOW_LAYER, updateWorld } from './world/world.js';
import { holdBack, rear, rearAhead, tidyNursery } from './world/nursery.js';

export const Q = new URLSearchParams( location.search );
export const flag = ( k, d ) => Q.has( k ) ? Q.get( k ) !== '0' : d;
/** Height of the lowest direction in which an open studio sky is looked up. */
export const HORIZON = .02;
/** How bright that sky is shown, as a share of the light it gives: a full one would glare round everything in front of it. */
export const BACKDROP = .2;
/** What is downloaded after the models and textures, in this order. */
export const RANK = Object.freeze( { LIGHT: 1, SOUND: 2, FAR: 3 } );
export const SURFACES = [ 'concrete', 'slab', 'brick', 'rust', 'steel', 'paint', 'wood', 'asphalt', 'ground', 'ballast', 'stone', 'felt' ];

/**
 * Resolves when the graphics card has done all it was given. Safari cuts the connection to a card that falls 15 seconds behind, and may never say so:
 * no answer for 20 seconds is an error.
 */
export const caughtUp = ( renderer ) => new Promise( ( done, fail ) => {

	const late = setTimeout( () => fail( new Error( 'the graphics no longer answer' ) ), 20000 );
	renderer.backend.device.queue.onSubmittedWorkDone().catch( () => {} ).then( () => { clearTimeout( late ); done(); } );

} );

const NO_PHONE = 'This phone or its browser can’t run the game yet. It needs a recent phone with Chrome on Android, or Safari on iOS 26 or later.';

/**
 * names: assets to load. volume: baked light to use, a number for that many stretches of the endless line, or null for open sky. size: () => [ width, height ] of the picture.
 * order: names of its stretches as they will be needed, if the scene can be built before their light is there, see loadRing.
 * turnable: the light can be turned round the scene with `turn( radians )`. surfaces: textures beyond the usual ones.
 */
export async function createEngine( { loading, names, volume = 'gi', order = null, size, parent = document.body, turnable = false, features = {}, surfaces: extra = [] } ) {

	if ( ! navigator.gpu ) {

		loading.fail( PHONE ? NO_PHONE : 'This scene needs WebGPU. Please open it in a current version of Chrome or Edge.' );
		throw new Error( 'WebGPU is not available' );

	}

	// Everything is asked for at once, before the graphics card answers.
	let got = 0;
	const wanted = [ ...SURFACES, ...extra ];
	const count = ( v ) => ( loading.to( .02 + .43 * ++ got / ( wanted.length + 3 + names.length ), 'Loading materials and models' ), v );
	// Where memory is short, textures go to the graphics card one by one as they arrive, and the page keeps nothing of them.
	// The next one waits until the last has arrived: until then there are two or three copies of each.
	let ready, turn = new Promise( ( r ) => { ready = r; } );
	const send = ( s ) => PHONE ? turn = turn.then( () => { letGoOfSurface( s, ( t ) => renderer.initTexture( t ) ); return caughtUp( renderer ); } ).then( () => s ) : s;
	const coming = Promise.all( [
		Promise.all( wanted.map( ( s ) => loadSurface( s ).then( send ).then( count ) ) ).then( a => Object.fromEntries( a.map( s => [ s.name, s ] ) ) ),
		loadSky().then( count ), loadMasks().then( count ), ( typeof volume === 'number' ? loadRing( volume, { order, ranks: [ RANK.LIGHT, RANK.FAR ] } ) : volume && flag( 'gi', true ) ? loadVolume( volume ) : Promise.resolve( null ) ).then( count ), loadAssets( names, count )
	] );

	// Reversed float depth keeps sub-millimetre separation out to the skyline; the usual layout loses it after a few tens of metres.
	const renderer = new THREE.WebGPURenderer( { antialias: false, depth: ! PHONE, reversedDepthBuffer: flag( 'rz', true ) } );
	renderer.setPixelRatio( 1 );
	const [ w, h ] = size();
	renderer.setSize( w, h );
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFShadowMap;
	parent.appendChild( renderer.domElement );
	await renderer.init();
	// (Phones get other textures. What they may lack is the full set of WebGPU: older ones only have a reduced one.)
	const lacks = ! renderer.backend.isWebGPUBackend ? 'WebGPU did not start' : PHONE ? renderer.backend.compatibilityMode ? 'only compatibility mode' : null : ! renderer.hasFeature( 'texture-compression-bc' ) ? 'no block-compressed textures' : null;
	if ( ! lacks ) files.device( renderer.backend.device );
	if ( lacks ) {

		loading.fail( PHONE ? NO_PHONE : 'This needs a computer with a recent graphics card, and a current version of Chrome or Edge.' );
		throw new Error( lacks );

	}
	ready();
	const tapes = PHONE && flag( 'tape', true ) ? tapeBundles( renderer.backend.device ) : null;
	const pool = PHONE && flag( 'pool', true ) ? poolBuffers( renderer.backend.device ) : null;
	if ( tapes && pool ) tapes.where = pool.where;
	const groups = pool && flag( 'share', true ) ? shareGroups( renderer.backend.device, pool.real ) : null;
	const batch = tapes && pool && flag( 'batch', true ) ? createBatch( renderer.backend.device, tapes, pool ) : null;
	renderer.info.autoReset = false;
	// Phones take the graphics card away from a page that asks too much of it, or that was in the background for long.
	const lost = renderer.onDeviceLost;
	let gone = null;
	renderer.onDeviceLost = ( info ) => { lost.call( renderer, info ); if ( gone ) return gone( `lost: ${info.reason}, ${info.message}` ); loading.lost( PHONE ? 'The phone has taken the graphics away, perhaps to save memory. Closing other apps may help. Tap to load the game again.' : 'The connection to the graphics card was lost. Click to load the page again.' ); };
	// three keeps quiet about a device that was "destroyed". Nobody does that here, but Safari may call it that when its graphics process has died.
	let leaving = false;
	for ( const [ e, v ] of [ [ 'pagehide', true ], [ 'pageshow', false ] ] ) addEventListener( e, () => { leaving = v; } );
	renderer.backend.device.lost.then( ( { reason, message } ) => { if ( reason === 'destroyed' && ! leaving ) renderer.onDeviceLost( { api: 'WebGPU', message: message || 'none', reason } ); } );
	const submit = flag( 'freeze', true ) ? createSubmit( renderer ) : { invalidate() {} };

	const [ surfaces, sky, masks, baked, assets ] = await coming;
	await loading.to( .5, 'Building the scene' );

	// The world's blocks place themselves when they are moved. Left to three, every one of its thousands of objects would be recomputed in every pass.
	const scene = Object.assign( new THREE.Scene(), { matrixWorldAutoUpdate: false } ), camera = new THREE.PerspectiveCamera( 50, w / h, .08, 900 );
	const skyTurn = turnable ? uniform( 0 ) : null;
	// With no world around it, the sky goes on below the horizon in the colour it has there.
	const look = turnable ? vec3( positionWorldDirection.x, positionWorldDirection.y.max( HORIZON ), positionWorldDirection.z ).normalize() : positionWorldDirection;
	scene.backgroundNode = texture( sky.texture, equirectUV( turned( look, skyTurn ) ) ).level( 0 ).mul( turnable ? BACKDROP : 1 );

	const sun = createSun( new THREE.Color().setRGB( ...sky.meta.sunColor ), 3.1 ), sunDir = new THREE.Vector3( ...sky.meta.sun ).normalize();
	sun.position.copy( sunDir ).multiplyScalar( 100 );
	sun.castShadow = true;
	sun.shadow.mapSize.setScalar( + Q.get( 'shadows' ) || ( PHONE ? SHADOWS : 2048 ) );
	for ( let i = 0; i < sun.shadow.getViewportCount(); i ++ ) sun.shadow.getCamera( i ).layers.set( SHADOW_LAYER );
	sun.shadow.camera.far = 110;
	sun.shadow.bias = - .00012;
	sun.shadow.normalBias = + Q.get( 'sb' ) || 1.1;	// in shadow map texels, see render/sun.js
	sun.shadow.radius = 2.2;
	scene.add( sun );

	const gi = new GIVolume( baked ?? placeholderVolume( sky.meta.skyIrradiance ), sky.mirrored, skyTurn );
	scene.add( gi );
	const sunPower = uniform( sun.color.clone().multiplyScalar( sun.intensity ) );
	sun.colorNode = sunPower.mul( farSunVisibility( gi, 88, 104 ) );

	const scale = + Q.get( 'scale' ) || ( PHONE ? SCALE : .75 );
	const M = createMaterials( surfaces, masks, { gi, sun, mipBias: Q.has( 'mip' ) ? + Q.get( 'mip' ) : Math.log2( scale ) } );
	const world = createWorld( scene, assets, M.lib );
	world.reach = + Q.get( 'reach' ) || ( PHONE ? REACH : 1 );

	const feat = { ...( PHONE ? { ao: false, ssr: false, blur: false, steps: 8 } : {} ), ...features };
	for ( const k of [ 'ao', 'ssr', 'fog', 'aa', 'bloom', 'dof', 'blur', 'grade', 'upscale', 'sharpen', 'once' ] ) if ( Q.has( k ) ) feat[ k ] = flag( k );
	if ( Q.has( 'mirror' ) ) feat.mirror = Q.get( 'mirror' ).split( ',' ).map( Number );
	if ( Q.has( 'view' ) ) feat.view = Q.get( 'view' );
	if ( Q.has( 'taa' ) ) feat.taa = Object.fromEntries( Q.get( 'taa' ).split( ',' ).map( ( p ) => p.split( ':' ) ).map( ( [ k, v ] ) => [ k, + v ] ) );
	const pipe = createPipeline( renderer, scene, camera, { gi, sun, sky: sky.texture, scale, features: feat, caughtUp: () => caughtUp( renderer ) } );

	let time = 0, due = null, resized = 0, swept = 0;		// due: another size for the picture. swept: frames until the images of the old one are cleared away
	function refit( [ w, h ] ) {

		due = null;
		renderer.setSize( w, h );
		pipe.resize( w, h );
		submit.invalidate();
		resized = 3;
		swept = 10;

	}
	const engine = {
		/** Called with dt at the start of every frame. */
		before: [],
		/** Phones: what gets the rest of the world ready while the game goes on, see world/nursery.js. */
		nursery: null,
		/** Phones: counts of small buffers, shared bind groups and batches, see render/pool.js, groups.js and batch.js. */
		pool, groups, batch,
		caughtUp: () => caughtUp( renderer ),
		/** f( why ): called instead of the message of the loading screen when the device is lost. */
		onGone( f ) { gone = f; },
		THREE, renderer, submit, scene, camera, sun, sky: sky.texture, gi, M, world, worlds: [ world ], assets, pipe,

		/** Draw one frame. */
		frame( dt ) {

			time += dt;
			if ( due ) refit( due );
			for ( const f of engine.before ) f( dt );
			renderer.info.reset();
			if ( engine.nursery ) tidyNursery( engine.nursery, world );
			for ( const w of engine.worlds ) updateWorld( w, camera.position, camera );
			if ( engine.nursery ) if ( engine.nursery.most === 0 ) rearAhead( engine.nursery, world, camera.position ); else if ( engine.nursery.most < Infinity || ! holdBack( engine.nursery, world ) ) rear( engine.nursery, world, camera.position, dt );
			for ( const o of scene.children ) if ( ! o.placed ) o.updateMatrixWorld();
			// The images of the new size appear in the course of a frame, some of them a frame later.
			if ( resized ) resized --, pipe.renew();
			batch?.begin();
			try { pipe.render( time, dt ); } finally { batch?.end(); }
			if ( PHONE && swept && -- swept === 0 ) sweep();

		},

		/** Everything goes to the graphics card now, and the page's own copies go, if memory is short. Returns how many bytes that was. */
		async lighten() {

			if ( ! PHONE || ! flag( 'lighten', true ) ) return 0;
			const drawn = new Set(), sent = renderer._attributes, [ VERTEX, INDEX ] = [ 1, 2 ];
			scene.traverse( ( o ) => { if ( o.isMesh ) drawn.add( o.geometry ); } );
			for ( const w of engine.worlds ) w.shadowGeo = {};
			const bytes = await letGo( drawn, Object.values( assets ).flatMap( ( l ) => [ ...l.flat(), ...( l.far ?? [] ) ] ).map( ( p ) => p.geometry ), ( a, index ) => sent.update( a, index ? INDEX : VERTEX ), () => caughtUp( renderer ) );
			sweep();
			return bytes;

		},

		/** size() has changed. That empties the picture on the page, so it waits until the next one is drawn. */
		resize() {

			due = size();
			camera.aspect = due[ 0 ] / due[ 1 ];
			camera.updateProjectionMatrix();

		},

		/** Turn sun and sky together round the vertical axis, and set how much of the light is direct (0..1). */
		light( angle, direct = 1 ) {

			sun.position.copy( sunDir ).applyAxisAngle( THREE.Object3D.DEFAULT_UP, angle ).multiplyScalar( 100 );
			sunPower.value.copy( sun.color ).multiplyScalar( sun.intensity * direct );
			if ( skyTurn ) skyTurn.value = angle;
			for ( const u of [ M.env, pipe.U ] ) {

				u.sunDir.value.copy( sun.position ).normalize();
				u.sunColor.value.copy( sunPower.value );

			}
			submit.invalidate();

		},

		// For tools/: fixed-step frames, draw statistics, frame time on the graphics card.
		async frames( n ) {

			for ( let i = 0; i < n; i ++ ) {

				engine.frame( 1 / 60 );
				await new Promise( r => requestAnimationFrame( r ) );

			}
			await renderer.backend.device.queue.onSubmittedWorkDone();

		},
		info() {

			const r = renderer.info.render;
			return { calls: r.drawCalls, tris: r.triangles };

		},
		async gpu( n = 40 ) {

			const t = new THREE.GPUTimer( renderer ), v = [];
			for ( let i = 0; i < n; i ++ ) {

				t.begin();
				engine.frame( 1 / 60 );
				const r = await t.end();
				if ( r ) v.push( r.delta );
				await new Promise( r => requestAnimationFrame( r ) );

			}
			v.sort( ( a, b ) => a - b );
			return { median: v[ v.length >> 1 ], p90: v[ Math.floor( v.length * .9 ) ] };

		}
	};
	return engine;

}
