// Runs in the game's page: takes a shot of shots.js, brings the game to that moment and moves a film camera through it, frame by frame.
import { EVENT, MODE } from '../../src/sim/gameData.js';
import { MAX, PASS, RUNNER, THINGS, WATCHMAN } from '../../src/sim/balance.js';
import { topOf } from '../../src/sim/courseLogic.js';
import { clearThings } from '../../src/game/things.js';
import { updateCamera } from '../../src/game/camera.js';

const NAMES = Object.fromEntries( Object.entries( EVENT ).map( ( [ k, v ] ) => [ v, k.toLowerCase() ] ) );
// Always the list as it is now: the server does not watch this folder.
const { SHOTS, BEAT, title } = await import( /* @vite-ignore */ './shots.js?' + Date.now() );

const ease = ( now, want, rate, dt ) => want + ( now - want ) * Math.exp( - rate * dt );
export const FPS = 60;
export { SHOTS, BEAT };
export const frames = ( shot ) => Math.round( shot.beats * BEAT * FPS );

/** Prepares a shot. Gives back next(), which draws the next frame of it, and paint( context, w, h ) for what is written over the picture. */
export function stage( app, shot ) {

	const { gd, board, line, camera, pipe, world, person, cam } = app, N = frames( shot ), c = { t: 0, u: 0, k: 0, time: 0, dt: 0, gd, app, sx: 0, sy: 0, x: 0, y: 0, z: 0, wx: 0, wy: 0, wz: 0 };
	let fresh = true, rolling = false;
	world.trim = 0;
	board.look = null;
	board.back = 0;
	const look = () => {

		const q = shot.cam( c );
		camera.position.set( ...q.p );
		camera.lookAt( ...q.a );
		if ( q.roll ) camera.rotateZ( q.roll * Math.PI / 180 );
		camera.fov = q.fov ?? 40;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		const far = q.focus ?? Math.hypot( q.a[ 0 ] - q.p[ 0 ], q.a[ 1 ] - q.p[ 1 ], q.a[ 2 ] - q.p[ 2 ] );
		pipe.U.focus.value = far;
		pipe.U.focusRange.value = q.range ?? far * .5;
		pipe.U.bokeh.value = q.bokeh ?? 0;

	};
	if ( shot.place !== undefined ) {

		app.setCamera( `run:0,${shot.seed ?? 1}` );
		app.setCamera( `at:${shot.place}` );
		app.person.group.visible = false;
		for ( const p of app.coins.all ) p.mesh.visible = false;
		clearThings( app.things );
		c.z = line.shift - shot.place;

	} else {

		app.person.group.visible = true;
		// A coin right in front of a face says nothing about either.
		for ( const p of app.coins.all ) p.hidden = !! shot.plain;
		app.setCamera( `run:0,${shot.seed}` );
		gd.behind = 60 + ( shot.back ?? 0 );
		board.back = shot.back ?? 0;
		board.look = ( dt ) => {

			const v = gd.view, { shift } = line;
			Object.assign( c, { x: v.x[ RUNNER ], y: v.y[ RUNNER ], z: v.z[ RUNNER ] + shift, ground: v.ground[ RUNNER ], act: v.act[ RUNNER ], speed: - v.vz[ RUNNER ], wx: v.x[ WATCHMAN ], wy: v.y[ WATCHMAN ], wz: v.z[ WATCHMAN ] + shift, dt } );
			if ( fresh ) { c.sx = c.x; c.sy = c.y; fresh = false; }
			if ( ! rolling ) c.z0 = c.z;
			c.sx = ease( c.sx, c.x, shot.followX ?? 6, dt );
			c.sy = ease( c.sy, c.y, shot.followY ?? 5, dt );
			if ( ! shot.game ) { look(); return; }
			// As the player sees it.
			updateCamera( cam, gd, dt, shift, c.time );
			pipe.U.focus.value = pipe.U.focusRange.value = Math.max( 1.5, camera.position.distanceTo( cam.aim ) );
			pipe.U.bokeh.value = 0;

		};
		shot.before?.( app );
		if ( shot.at > 0 ) app.setCamera( `run:${shot.at},${shot.seed}` );
		shot.setup?.( app );

	}
	let f = 0, done = 0;
	const cues = ( shot.cues ?? [] ).slice(), sounds = [], inside = [], live = shot.place === undefined;
	let heard = gd.eventHead;
	const draw = ( dt ) => { if ( shot.place !== undefined ) look(); app.frame( dt ); };
	pipe.cut();
	// The picture is built up from several frames: let it settle while time stands still.
	return {
		frames: N,
		settle() { draw( 1e-6 ); },
		next() {

			rolling = true;
			c.k = f; c.t = f / FPS; c.u = N > 1 ? f / ( N - 1 ) : 0;
			while ( done < cues.length && c.t >= cues[ done ][ 0 ] ) cues[ done ++ ][ 1 ]( app );
			const dt = ( typeof shot.speed === 'function' ? shot.speed( c.t, c.u ) : shot.speed ?? 1 ) / FPS;
			c.time += dt;
			draw( dt );
			// What there is to hear in this frame: [ frame, what, how much, where from left to right ].
			if ( live && ! shot.black ) {

				const pan = ( x, z ) => { const e = camera.matrixWorld.elements, dx = x - e[ 12 ], dz = z - e[ 14 ], l = Math.hypot( dx, dz ) || 1; return Math.round( 100 * ( dx * e[ 0 ] + dz * e[ 2 ] ) / l ) / 100; };
				const near = ( x, y, z ) => Math.hypot( x - camera.position.x, y - camera.position.y, z - camera.position.z );
				if ( person.motion.contact >= 0 ) sounds.push( [ f, c.y > 3 ? 'step roof' : 'step', near( c.x, c.y, c.z ), pan( c.x, c.z ) ] );
				if ( app.chaser.person.group.visible && gd.chaseMode !== MODE.AWAY && app.chaser.person.motion.contact >= 0 ) sounds.push( [ f, 'step boot', near( c.wx, c.wy, c.wz ), pan( c.wx, c.wz ) ] );
				for ( ; heard < gd.eventHead; heard ++ ) { const i = heard % MAX.events; if ( ! shot.plain || gd.eventKind[ i ] !== EVENT.COIN ) sounds.push( [ f, NAMES[ gd.eventKind[ i ] ], near( c.x, c.y, c.z ), pan( c.x, c.z ), gd.eventValue[ i ] ] ); }
				// A camera must not fly through anything either.
				for ( let i = 0; i < MAX.things; i ++ ) {

					const T = THINGS[ gd.thingKind[ i ] ], q = camera.position;
					if ( ! T || T.act === PASS.TAKE || Math.abs( q.x - gd.thingX[ i ] ) > T.w + .12 || Math.abs( q.z - line.shift - gd.thingZ[ i ] ) > T.d + .12 ) continue;
					const y = q.y - gd.thingY[ i ];
					if ( y > T.y0 - .12 && y < ( T.ramp ? topOf( gd, i, q.z - line.shift ) - gd.thingY[ i ] : T.y1 ) + .15 ) inside.push( `${T.name} at ${( f / FPS ).toFixed( 2 )} s` );

				}
				// The nearest vehicle on the move, and how fast it comes closer.
				let best = null;
				for ( let i = 0; i < MAX.things; i ++ ) {

					if ( gd.thingKind[ i ] < 0 || ! THINGS[ gd.thingKind[ i ] ].train || - c.z + line.shift <= gd.thingWake[ i ] ) continue;
					const T = THINGS[ gd.thingKind[ i ] ], dz = Math.max( 0, Math.abs( gd.thingZ[ i ] + line.shift - camera.position.z ) - T.d ), dx = Math.max( .5, Math.abs( gd.thingX[ i ] - camera.position.x ) - T.w ), d = Math.hypot( dz, dx, camera.position.y > 5 ? camera.position.y - 4 : 0 );
					if ( ! best || d < best[ 0 ] ) best = [ d, pan( gd.thingX[ i ], Math.max( gd.thingZ[ i ] - T.d, Math.min( gd.thingZ[ i ] + T.d, camera.position.z - line.shift ) ) + line.shift ) ];

				}
				if ( best && best[ 0 ] < 90 ) sounds.push( [ f, 'train', Math.round( best[ 0 ] * 100 ) / 100, best[ 1 ] ] );

			}
			f ++;

		},
		paint( g, w, h ) {

			if ( shot.black ) { g.fillStyle = '#000'; g.fillRect( 0, 0, w, h ); }
			const t = ( f - 1 ) / FPS, long = N / FPS, dark = Math.max( shot.fadeIn ? 1 - t / shot.fadeIn : 0, shot.fadeOut ? 1 - ( long - t ) / shot.fadeOut : 0, 0 ), light = shot.flash ? Math.max( 0, 1 - t / shot.flash ) : 0;
			if ( dark > 0 ) { g.fillStyle = `rgba(0,0,0,${Math.min( 1, dark ) ** 1.4})`; g.fillRect( 0, 0, w, h ); }
			if ( shot.dim ) { g.fillStyle = `rgba(8,7,6,${shot.dim * Math.min( 1, Math.max( 0, ( t - .3 ) / .8 ) )})`; g.fillRect( 0, 0, w, h ); }
			if ( light > 0 ) { g.fillStyle = `rgba(255,244,226,${light ** 2 * .55})`; g.fillRect( 0, 0, w, h ); }
			title( g, w, h, shot, t, long );

		},
		c, person, sounds, inside
	};

}
