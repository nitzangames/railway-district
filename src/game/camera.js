// Board: the game camera: behind and above the runner, late in everything it does, never inside anything.
import * as THREE from 'three/webgpu';
import { KIND_ACT, KIND_D, KIND_RAMP, KIND_W, KIND_Y1, MAX, PASS, RUNNER } from '../sim/balance.js';
import { ACT, EVENT, STATE } from '../sim/gameData.js';
import { ceilingAt, topOf } from '../sim/courseLogic.js';

const ease = ( now, want, rate, dt ) => want + ( now - want ) * Math.exp( - rate * dt );
const lerp = ( a, b, t ) => a + ( b - a ) * t;
const BACK = 5.1, UP = 2.95, ROOM = .55, PULL = 130, ASIDE = .95;

export function createGameCamera( camera ) {

	const cam = {
		camera, aim: new THREE.Vector3(),
		fresh: true,				// has not been anywhere yet
		x: 0, y: 0, vx: 0, vy: 0, tx: 0, speed: 0, over: 0, under: 0, dip: 0, dipV: 0, roll: 0, beat: 0,
		mix: 0,						// 0: portrait before the start, 1: running
		end: 0,						// 1: after a fall
		near: 0,					// 1: the watchman is at the runner's heels, and needs room in the picture
		away: 0, awayV: 0,			// metres to the side they are not on, so that they do not cover the runner
		caught: 0, aside: 0,
		heard: 0					// events seen so far
	};
	return cam;

}

export function resetCamera( cam ) {

	for ( const k in cam ) if ( typeof cam[ k ] === 'number' ) cam[ k ] = 0;
	cam.fresh = true;

}

/** z values are along the line; shift takes them to where things are drawn. */
export function updateCamera( cam, gd, dt, shift, time ) {

	const { camera } = cam, v = gd.view, z = v.z[ RUNNER ], x = v.x[ RUNNER ];
	// It rises with ramps and roofs, and only a little with jumps.
	const high = v.y[ RUNNER ] - v.ground[ RUNNER ], ground = v.ground[ RUNNER ] + .34 * Math.min( high, 1.6 ) + .85 * Math.max( 0, high - 1.6 );
	if ( cam.fresh ) { cam.fresh = false; cam.x = cam.tx = x; cam.y = ground; cam.heard = gd.eventHead; }
	cam.speed = ease( cam.speed, Math.min( 1.1, Math.max( 0, - v.vz[ RUNNER ] ) / 17 ), 1.6, dt );
	cam.mix = ease( cam.mix, gd.state === STATE.READY ? 0 : 1, 2.6, dt );
	cam.end = ease( cam.end, gd.state === STATE.OVER ? 1 : 0, 1.5, dt );

	const seen = gd.chaseNear * ( 1 - cam.end );
	cam.near = ease( cam.near, seen, 3.2, dt );
	cam.caught = ease( cam.caught, gd.caught ? 1 : 0, 2.2, dt );

	// Follow across with a little inertia, looking slightly to where they are going.
	cam.tx = ease( cam.tx, x * .94 + v.vx[ RUNNER ] * .02, 12, dt );
	cam.roll = ease( cam.roll, - v.vx[ RUNNER ] * .0016, 8, dt );

	// Landing presses it down and it comes back up; a crash shakes it once.
	for ( ; cam.heard < gd.eventHead; cam.heard ++ ) {

		const i = cam.heard & MAX.events - 1, e = gd.eventKind[ i ];
		if ( e === EVENT.LAND ) cam.dipV -= Math.min( 1.2, gd.eventValue[ i ] * .08 );
		if ( e === EVENT.STUMBLE ) cam.dipV -= .6;
		if ( e === EVENT.CRASH ) cam.dipV -= 1.6;

	}
	for ( let t = dt; t > 0; t -= 1 / 120 ) { const h = Math.min( t, 1 / 120 ); cam.dipV += ( - 170 * cam.dip - 20 * cam.dipV ) * h; cam.dip += cam.dipV * h; }
	cam.beat += dt * ( 5 + 4 * cam.speed );
	const on = v.act[ RUNNER ] === ACT.RUN ? cam.speed : 0, bob = Math.sin( cam.beat * 2.05 ) * .006 * on, sway = Math.sin( cam.beat ) * .005 * on;

	const back = BACK - .35 * cam.speed + .85 * cam.near, m = cam.mix * cam.mix * ( 3 - 2 * cam.mix ), e = cam.end * cam.end * ( 3 - 2 * cam.end );
	const camZ = z + lerp( lerp( 2.75, back, m ), lerp( 3.4, 3.7, cam.caught ), e );
	// Trains beside or behind the runner: round them, or above the one they have just run along.
	let left = - 1e9, right = 1e9, over = 0;
	for ( let j = 0; j < gd.liveCount; j ++ ) {

		const i = gd.live[ j ], k = gd.thingKind[ i ], dz = camZ - gd.thingZ[ i ];
		// From a little before it is reached until it is behind.
		if ( KIND_ACT[ k ] !== PASS.AROUND || dz > KIND_D[ k ] + 3.5 || dz < - KIND_D[ k ] - .6 ) continue;
		const top = gd.thingY[ i ] + ( KIND_RAMP[ k ] ? topOf( gd, i, camZ - 1.2 ) : KIND_Y1[ k ] ), w = KIND_W[ k ] + ROOM, dx = cam.x - gd.thingX[ i ];
		if ( cam.y + UP > top + .7 ) { if ( Math.abs( dx ) < w ) over = Math.max( over, top + .7 ); continue; }
		// The runner has dropped off its end, and the camera is still above it: stay there until it is past.
		if ( Math.abs( dx ) < KIND_W[ k ] - .2 && cam.over > 0 ) { over = Math.max( over, top + .7 ); continue; }
		if ( dx > 0 ) left = Math.max( left, gd.thingX[ i ] + w ); else right = Math.min( right, gd.thingX[ i ] - w );

	}
	cam.over = over;
	// A damped spring towards the runner's side, as far as there is room; never quicker off the mark than a person's hand.
	let want = x * .94;
	const rest = Math.max( ground, over ? over - UP + .15 : - 9 );
	if ( left < right ) want = Math.min( right, Math.max( left, want ) );
	for ( let t = dt; t > 0; t -= 1 / 120 ) {

		const h = Math.min( t, 1 / 120 );
		cam.vx += Math.min( PULL, Math.max( - PULL, 260 * ( want - cam.x ) - 30 * cam.vx ) ) * h;
		cam.x += cam.vx * h;
		cam.vy += Math.min( PULL, Math.max( - PULL, 150 * ( rest - cam.y ) - 24 * cam.vy ) ) * h;
		cam.y += cam.vy * h;

	}
	if ( left < right && ( cam.x < left - .2 || cam.x > right + .2 ) ) { cam.x = Math.min( right + .2, Math.max( left - .2, cam.x ) ); cam.vx = 0; }
	// Room for the watchman, but not at the price of a train alongside.
	const free = Math.max( Math.min( 0, left - cam.x ), Math.min( Math.max( 0, right - cam.x ), - gd.chaseSide * ASIDE * seen ) );
	for ( let t = dt; t > 0; t -= 1 / 120 ) { const h = Math.min( t, 1 / 120 ); cam.awayV += ( 49 * ( free - cam.away ) - 14 * cam.awayV ) * h; cam.away += cam.awayV * h; }
	const room = ceilingAt( gd, - camZ ), most = Math.min( room, ceilingAt( gd, - camZ + 4 ), ceilingAt( gd, - camZ + 8 ) ) - .4;
	const tall = lerp( UP + .28 * cam.near, lerp( 1.9, 1.75, cam.caught ), e ), press = Math.max( 0, cam.y + tall - most );
	cam.under += Math.max( - 2 * dt, Math.min( 2.4 * dt, ease( cam.under, press, 9, dt ) - cam.under ) );

	// Three framings, blended: portrait, running, fallen.
	const turn = Math.sin( time * .11 ) * .5;
	// After the end it stands to one side, as far as there is room.
	const aside = Math.max( Math.min( 0, left - cam.x ), Math.min( Math.max( 0, right - cam.x ), lerp( 1.15, - gd.chaseSide * 1.9, cam.caught ) ) );
	cam.aside = ease( cam.aside, aside, 5, dt );
	const px = lerp( lerp( 1.35 + turn * .35, sway + cam.away, m ), cam.aside, e ), py = lerp( 1.32, tall + bob - cam.under, m );
	const ax = lerp( lerp( - .55, 0, m ), .1, e ), ay = lerp( lerp( 1.12, 1.20 - cam.under * .4, m ), lerp( .45, 1.02, cam.caught ), e ), az = lerp( lerp( - 2.4, - 6.2, m ), lerp( - .1, .30, cam.caught ), e );
	const y = cam.y + py + cam.dip;
	camera.position.set( cam.x + px, Math.min( y, room - .25 ), camZ + shift );
	camera.lookAt( cam.aim.set( cam.tx * .8 + cam.x * .2 + ax, cam.y + ay + cam.dip * .6, z + az + shift ) );
	camera.rotateZ( cam.roll * m * ( 1 - e ) );
	const wide = Math.max( 0, 1.35 - camera.aspect ) * 22;
	camera.fov = lerp( lerp( 40, 57 + 8 * cam.speed, m ), 46, e ) + wide;
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld();

}
