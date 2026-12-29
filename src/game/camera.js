// Board: the game camera: behind and above the runner, late in everything it does, never inside anything.
import * as THREE from 'three/webgpu';
import { KIND_ACT, KIND_D, KIND_RAMP, KIND_W, KIND_Y0, KIND_Y1, MAX, PASS, RUN, RUNNER, STRETCH } from '../sim/balance.js';
import { ACT, EVENT, STATE } from '../sim/gameData.js';
import { ceilingAt, groundAt, topOf } from '../sim/courseLogic.js';

const ease = ( now, want, rate, dt ) => want + ( now - want ) * Math.exp( - rate * dt );
const lerp = ( a, b, t ) => a + ( b - a ) * t;
const BACK = 5.1, UP = 2.95, ROOM = .55, PULL = 130, ASIDE = .95, RAD = Math.PI / 180;
const smooth = ( a, b, x ) => { const t = Math.min( 1, Math.max( 0, ( x - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };
/** Caught: once round them to where both faces are. Seconds it takes; metres beside them on the way and in front of them at the end; height there. */
const ROUND = Object.freeze( { time: 1.35, beside: 2.0, before: 2.3, up: 1.42, fov: 40, clear: .40, sharp: 2.5 } );
/** How far round, in degrees from straight behind, and how much of the distance in front: the first that is free. */
const PLACES = Float64Array.of( 157, 1, 157, .8, 140, .8, 118, 1, 95, 1, 65, 1, 40, 1 );
/** How much of the ellipse is still the long end, by the cosine of how far round. */
const share = ( c ) => ( ( 1 + c ) / 2 ) ** ROUND.sharp;
/** Metres of line kept behind the runner once the camera looks that way. */
const LOOK_BACK = STRETCH * 3;

export function createGameCamera( camera ) {

	const cam = {
		camera, aim: new THREE.Vector3(),
		fresh: true,				// has not been anywhere yet
		x: 0, y: 0, vx: 0, vy: 0, tx: 0, speed: 0, over: 0, under: 0, dip: 0, dipV: 0, roll: 0, beat: 0,
		mix: 0,						// 0: portrait before the start, 1: running
		end: 0,						// 1: after a fall
		near: 0,					// 1: the watchman is at the runner's heels, and needs room in the picture
		away: 0, awayV: 0,			// metres to the side they are not on, so that they do not cover the runner
		aside: 0,
		caught: 0,					// seconds since the runner was caught; the camera goes round to the front of them
		round: 0, before: 0,		// where to: radians from straight behind, to the right if positive, and metres in front
		high: 0, highV: 0, last: 0,	// height it comes from, how fast that was changing, and height in the last picture
		floor: 0, lift: 0,			// where their feet are, and how much higher the camera has to be to clear what it is above
		cap: 0,						// no higher than this, for what is overhead
		stop: 0,					// how much of the way it can go: less than 1 if something turns out to stand there after all
		back: 0,					// metres of line that have to stand behind the runner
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
	cam.end = ease( cam.end, gd.state === STATE.OVER && ! gd.caught ? 1 : 0, 1.5, dt );

	const seen = gd.chaseNear * ( 1 - cam.end );
	cam.near = ease( cam.near, seen, 3.2, dt );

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
	const camZ = z + lerp( lerp( 2.75, back, m ), 3.4, e );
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
	const tall = lerp( UP + .28 * cam.near, 1.9, e ), press = Math.max( 0, cam.y + tall - most );
	cam.under += Math.max( - 2 * dt, Math.min( 2.4 * dt, ease( cam.under, press, 9, dt ) - cam.under ) );

	// Three framings, blended: portrait, running, fallen.
	const turn = Math.sin( time * .11 ) * .5;
	// After the end it stands to one side, as far as there is room.
	const aside = Math.max( Math.min( 0, left - cam.x ), Math.min( Math.max( 0, right - cam.x ), 1.15 ) );
	cam.aside = ease( cam.aside, aside, 5, dt );
	const px = lerp( lerp( 1.35 + turn * .35, sway + cam.away, m ), cam.aside, e ), py = lerp( 1.32, tall + bob - cam.under, m );
	const ax = lerp( lerp( - .55, 0, m ), .1, e ), ay = lerp( lerp( 1.12, 1.20 - cam.under * .4, m ), .45, e ), az = lerp( lerp( - 2.4, - 6.2, m ), - .1, e );
	const y = cam.y + py + cam.dip;
	camera.position.set( cam.x + px, Math.min( y, room - .25 ), camZ + shift );
	cam.aim.set( cam.tx * .8 + cam.x * .2 + ax, cam.y + ay + cam.dip * .6, z + az + shift );
	camera.fov = lerp( lerp( 40, 57 + 8 * cam.speed, m ), 46, e );
	const u = gd.caught ? goRound( cam, gd, dt, shift ) : 0;
	camera.lookAt( cam.aim );
	camera.rotateZ( cam.roll * m * ( 1 - e ) * ( 1 - u ) );
	camera.fov += Math.max( 0, 1.35 - camera.aspect ) * 22;
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld();

}

/** Where the camera is after u of the way round somebody who stands at x, y, z, if it began `from` round and `far` behind them, at height y0. Goes to `_p`; returns the angle. */
function along( cam, u, x, y, z, from, far, y0, before ) {

	const a = lerp( from, cam.round, u ), c = Math.cos( a ), c0 = Math.cos( from ), w0 = share( c0 );
	// Long behind them and short in front, and the one goes over into the other without a kink.
	const behind = ( far / c0 - before * ( 1 - w0 ) ) / w0;
	_p.set( x + Math.sin( a ) * ROUND.beside, lerp( y0, y + ROUND.up, smooth( .1, 1, u ) ), z + c * lerp( before, behind, share( c ) ) );
	return a;

}
const _p = new THREE.Vector3(), angle = ( aside ) => Math.asin( Math.max( - .95, Math.min( .95, aside / ROUND.beside ) ) );

/**
 * The runner is held, and the camera is not: it runs on past the two of them and turns round. Starts from where it stands behind them (position, aim and
 * angle of view are set already) and goes along half an ellipse. Returns how much of the way is done.
 */
function goRound( cam, gd, dt, shift ) {

	const { camera, aim } = cam, p = camera.position, v = gd.view, x = v.x[ RUNNER ], z = v.z[ RUNNER ], y = v.y[ RUNNER ];
	if ( cam.caught === 0 ) { findPlace( cam, gd, p.x, p.y ); cam.floor = y; cam.high = cam.last = p.y; cam.highV = cam.vy; cam.cap = p.y + .3; cam.stop = 1; }
	cam.caught += dt;
	cam.floor = ease( cam.floor, y, 14, dt );
	cam.high += cam.highV * dt;
	cam.highV *= Math.exp( - 6 * dt );
	const t = cam.caught, u = Math.min( cam.stop, smooth( 0, ROUND.time, t ) ), creep = 1 - Math.exp( - .35 * Math.max( 0, t - ROUND.time * .6 ) ), mid = lerp( cam.tx, x, u );
	const a = along( cam, u, mid, cam.floor, z, angle( p.x - mid ), p.z - shift - z, cam.high, cam.before * ( 1 - .16 * creep ) );
	// Not through what they have just come down from, nor into the ramp in front of them.
	let least = - 99, solid = false;
	for ( let j = 0; j < gd.liveCount; j ++ ) {

		const i = gd.live[ j ], k = gd.thingKind[ i ];
		if ( KIND_ACT[ k ] === PASS.TAKE || Math.abs( _p.x - gd.thingX[ i ] ) > KIND_W[ k ] + .3 || Math.abs( _p.z - gd.thingZ[ i ] ) > KIND_D[ k ] + .5 ) continue;
		const top = topOf( gd, i, _p.z );
		if ( cam.last > top ) least = Math.max( least, top + ROUND.clear ); else if ( _p.y > gd.thingY[ i ] + KIND_Y0[ k ] - .2 ) solid = true;

	}
	// They have come to rest somewhere else than it looked: no further round than this.
	if ( solid && cam.stop === 1 && u > .5 ) cam.stop = u - .02;
	cam.lift = Math.max( ease( cam.lift, 0, 7, dt ), least - _p.y );
	// Out from under a bridge it comes up gently.
	cam.cap = Math.min( ceilingAt( gd, - _p.z ) - .35, cam.cap + 2 * dt );
	p.set( _p.x, Math.min( _p.y + cam.lift, cam.cap ), _p.z + shift );
	cam.last = p.y;
	// The runner first, then the space between the two heads.
	// (A little to the right of the middle: the writing at the end of a run stands on the left.)
	const w = smooth( 0, .5, u ), c = Math.cos( a );
	aim.set( lerp( aim.x, mid + gd.chaseSide * .13 - .13 * c, w ), lerp( aim.y, cam.floor + lerp( 1.15, 1.36, u ), w ), lerp( aim.z, z + .15 + shift, w ) );
	camera.fov = lerp( camera.fov, ROUND.fov, u );
	// Neither end of the line is in the picture while it looks across: time to put down what lies behind.
	if ( Math.abs( a ) > 80 * RAD && cam.back < LOOK_BACK ) cam.back += STRETCH;
	return u;

}

/**
 * How far to go round: in front of them if there is nothing on the way or in the way, else less far. Preferably on the watchman's side, where the two do
 * not hide each other.
 */
function findPlace( cam, gd, x0, y0 ) {

	const { body: B } = gd, v = - B.vz[ RUNNER ], air = B.act[ RUNNER ] === ACT.AIR ? B.left[ RUNNER ] : 0, v1 = Math.max( 0, v - RUN.brake * air );
	// Where they will come to a stop, and on what.
	const x = B.lane[ RUNNER ], z = B.z[ RUNNER ] - ( v + v1 ) / 2 * air - v1 * v1 / ( 2 * RUN.heldDrag ), y = groundAt( gd, x, z, B.y[ RUNNER ] ), from = angle( x0 - x );
	let found = false;
	for ( let q = 0; q < PLACES.length && ! found; q += 2 ) for ( let s = 1; s > - 2 && ! found; s -= 2 ) {

		cam.round = PLACES[ q ] * RAD * gd.chaseSide * s;
		cam.before = ROUND.before * PLACES[ q + 1 ];
		found = true;
		for ( let u = .4; u < 1.01 && found; u += .1 ) { along( cam, u, x, y, z, from, BACK, y0, cam.before ); found = isFree( gd, _p.x, _p.y, _p.z ); }

	}

}

/** Is there nothing at this place, power-ups included, and nothing about to come through it? */
function isFree( gd, x, y, z ) {

	let free = true;
	for ( let j = 0; j < gd.liveCount && free; j ++ ) {

		const i = gd.live[ j ], k = gd.thingKind[ i ], dz = Math.abs( z - gd.thingZ[ i ] ), comes = gd.thingV[ i ] > 0 && gd.thingZ[ i ] < z && dz < 160 && Math.abs( gd.thingX[ i ] - gd.body.lane[ RUNNER ] ) > 2;
		if ( Math.abs( x - gd.thingX[ i ] ) > KIND_W[ k ] + ROUND.clear || dz > KIND_D[ k ] + ROUND.clear && ! comes ) continue;
		free = y > topOf( gd, i, z ) + ROUND.clear * .8;

	}
	return free;

}
