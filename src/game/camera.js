// The game camera: behind and above the runner, late in everything it does, never inside anything.
import * as THREE from 'three/webgpu';
import { ACT, R } from '../sim/runner.js';
import { THINGS, PASS } from '../sim/balance.js';
import { MAX } from '../sim/course.js';
import { EVENT, STATE } from '../sim/game.js';

const ease = ( now, want, rate, dt ) => want + ( now - want ) * Math.exp( - rate * dt );
const lerp = ( a, b, t ) => a + ( b - a ) * t;
const BACK = 5.1, UP = 2.95, ROOM = .55, PULL = 130;

export class GameCamera {

	constructor( camera ) {

		this.camera = camera;
		this.aim = new THREE.Vector3();
		this.reset();

	}

	reset() {

		this.x = null; this.vx = 0;
		this.speed = 0; this.y = 0; this.over = 0; this.vy = 0; this.under = 0; this.dip = 0; this.dipV = 0; this.roll = 0; this.beat = 0;
		this.mix = 0;				// 0: portrait before the start, 1: running
		this.end = 0;				// 1: after a fall
		this.near = 0;				// 1: the watchman is at the runner's heels, and needs room in the picture
		this.away = 0;				// to the side they are not on
		this.caught = 0;
		this.aside = 0;
		this.head = 0;

	}

	/** v: the runner now (game.view). z values are along the line; shift takes them to where things are drawn. */
	update( dt, game, v, shift, time ) {

		const cam = this.camera, C = game.course, z = v[ R.Z ], x = v[ R.X ];
		// It rises with ramps and roofs, and only a little with jumps.
		const high = v[ R.Y ] - v[ R.GROUND ], ground = v[ R.GROUND ] + .34 * Math.min( high, 1.6 ) + .85 * Math.max( 0, high - 1.6 );
		if ( this.x === null ) { this.x = this.tx = x; this.y = ground; this.head = game.head; }
		this.speed = ease( this.speed, Math.min( 1.1, Math.max( 0, - v[ R.VZ ] ) / 17 ), 1.6, dt );
		this.mix = ease( this.mix, game.state === STATE.READY ? 0 : 1, 2.6, dt );
		this.end = ease( this.end, game.state === STATE.OVER ? 1 : 0, 1.5, dt );

		const w = game.watchman, seen = w.near * ( 1 - this.end );
		this.near = ease( this.near, seen, 3.2, dt );
		this.away = ease( this.away, - w.side * seen, 3, dt );
		this.caught = ease( this.caught, game.caught ? 1 : 0, 2.2, dt );

		// Follow across with a little inertia, looking slightly to where they are going.
		this.tx = ease( this.tx, x * .94 + v[ R.VX ] * .02, 12, dt );
		this.roll = ease( this.roll, - v[ R.VX ] * .0016, 8, dt );

		// Landing presses it down and it comes back up; a crash shakes it once.
		for ( ; this.head < game.head; this.head ++ ) {

			const i = this.head % 64 * 4, e = game.events[ i ], a = game.events[ i + 1 ];
			if ( e === EVENT.LAND ) this.dipV -= Math.min( 1.2, a * .08 );
			if ( e === EVENT.STUMBLE ) this.dipV -= .6;
			if ( e === EVENT.CRASH ) this.dipV -= 1.6;

		}
		for ( let t = dt; t > 0; t -= 1 / 120 ) { const h = Math.min( t, 1 / 120 ); this.dipV += ( - 170 * this.dip - 20 * this.dipV ) * h; this.dip += this.dipV * h; }
		this.beat += dt * ( 5 + 4 * this.speed );
		const on = v[ R.ACT ] === ACT.RUN ? this.speed : 0, bob = Math.sin( this.beat * 2.05 ) * .006 * on, sway = Math.sin( this.beat ) * .005 * on;

		const back = BACK - .35 * this.speed + .85 * this.near, m = this.mix * this.mix * ( 3 - 2 * this.mix ), e = this.end * this.end * ( 3 - 2 * this.end );
		const camZ = z + lerp( lerp( 2.75, back, m ), lerp( 3.4, 3.7, this.caught ), e );
		// Trains beside or behind the runner: round them, or above the one they have just run along.
		let left = - 1e9, right = 1e9, over = 0;
		for ( let i = 0; i < MAX; i ++ ) {

			if ( C.kind[ i ] < 0 ) continue;
			const t = THINGS[ C.kind[ i ] ], dz = camZ - C.z[ i ];
			// From a little before it is reached until it is behind.
			if ( t.act !== PASS.AROUND || dz > t.d + 3.5 || dz < - t.d - .6 ) continue;
			const top = C.y[ i ] + ( t.ramp ? C.top( i, camZ - 1.2 ) : t.y1 ), w = t.w + ROOM, dx = this.x - C.x[ i ];
			if ( this.y + UP > top + .7 ) { if ( Math.abs( dx ) < w ) over = Math.max( over, top + .7 ); continue; }
			// The runner has dropped off its end, and the camera is still above it: stay there until it is past.
			if ( Math.abs( dx ) < t.w - .2 && this.over > 0 ) { over = Math.max( over, top + .7 ); continue; }
			if ( dx > 0 ) left = Math.max( left, C.x[ i ] + w ); else right = Math.min( right, C.x[ i ] - w );

		}
		this.over = over;
		// A damped spring towards the runner's side, as far as there is room; never quicker off the mark than a person's hand.
		let want = x * .94;
		const rest = Math.max( ground, over ? over - UP + .15 : - 9 );
		if ( left < right ) want = Math.min( right, Math.max( left, want ) );
		for ( let t = dt; t > 0; t -= 1 / 120 ) {

			const h = Math.min( t, 1 / 120 );
			this.vx += Math.min( PULL, Math.max( - PULL, 260 * ( want - this.x ) - 30 * this.vx ) ) * h;
			this.x += this.vx * h;
			this.vy += Math.min( PULL, Math.max( - PULL, 150 * ( rest - this.y ) - 24 * this.vy ) ) * h;
			this.y += this.vy * h;

		}
		if ( left < right && ( this.x < left - .2 || this.x > right + .2 ) ) { this.x = Math.min( right + .2, Math.max( left - .2, this.x ) ); this.vx = 0; }
		const room = C.ceiling( - camZ ), most = Math.min( room, C.ceiling( - camZ + 4 ), C.ceiling( - camZ + 8 ) ) - .4;
		const tall = lerp( UP + .28 * this.near, lerp( 1.9, 1.75, this.caught ), e ), press = Math.max( 0, this.y + tall - most );
		this.under += Math.max( - 2 * dt, Math.min( 2.4 * dt, ease( this.under, press, 9, dt ) - this.under ) );

		// Three framings, blended: portrait, running, fallen.
		const turn = Math.sin( time * .11 ) * .5;
		// After the end it stands to one side, as far as there is room.
		const aside = Math.max( Math.min( 0, left - this.x ), Math.min( Math.max( 0, right - this.x ), lerp( 1.15, - w.side * 1.9, this.caught ) ) );
		this.aside = ease( this.aside, aside, 5, dt );
		const px = lerp( lerp( 1.35 + turn * .35, sway + .22 * this.away, m ), this.aside, e ), py = lerp( 1.32, tall + bob - this.under, m );
		const ax = lerp( lerp( - .55, 0, m ), .1, e ), ay = lerp( lerp( 1.12, 1.20 - this.under * .4, m ), lerp( .45, 1.02, this.caught ), e ), az = lerp( lerp( - 2.4, - 6.2, m ), lerp( - .1, .30, this.caught ), e );
		const y = this.y + py + this.dip;
		cam.position.set( this.x + px, Math.min( y, room - .25 ), camZ + shift );
		cam.lookAt( this.aim.set( this.tx * .8 + this.x * .2 + ax, this.y + ay + this.dip * .6, z + az + shift ) );
		cam.rotateZ( this.roll * m * ( 1 - e ) );
		const wide = Math.max( 0, 1.35 - cam.aspect ) * 22;
		cam.fov = lerp( lerp( 40, 57 + 8 * this.speed, m ), 46, e ) + wide;
		cam.updateProjectionMatrix();
		cam.updateMatrixWorld();

	}

}
