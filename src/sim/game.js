// One run: the runner on the course, what happens when they touch something, and the score. Fixed steps, no rendering.
import { ACT, R, Runner } from './runner.js';
import { Route } from './route.js';
import { COIN, COINS, Course, MAX } from './course.js';
import { CUE, Watchman } from './watchman.js';
import { CHASE, GAME, LANES, PASS, POWER, POWERS, RUN, SPRING, THINGS } from './balance.js';

export const STATE = Object.freeze( { READY: 0, RUN: 1, OVER: 2 } );
/** What happened, for sound and picture: [ event, value, x, z ]. */
export const EVENT = Object.freeze( { JUMP: 1, SLIDE: 2, VAULT: 3, LAND: 4, CLEAR: 5, NEAR: 6, STUMBLE: 7, CRASH: 8, FLOW: 9, COIN: 10, POWER: 11, START: 12, AWAY: 13, CAUGHT: 14 } );
export const KEY = Object.freeze( { LEFT: 1, RIGHT: 2, UP: 3, DOWN: 4 } );
const BLEND = [ R.X, R.Y, R.Z, R.VX, R.VY, R.VZ, R.YAW, R.GROUND ];
const PASSED = 1, CLOSE = 4, QUEUE = 64;
/** Set in Course.flags once the runner has run into a thing. */
export const HIT = 2;

export class Game {

	constructor( { seed = 1 } = {} ) {

		this.events = new Float64Array( QUEUE * 4 );
		this.watchman = new Watchman( this );
		this.head = 0;							// total ever written; readers keep their own count
		this.reset( seed );

	}

	reset( seed = this.seed ) {

		this.seed = seed;
		this.route = new Route( seed );
		this.course = new Course( this.route, seed );
		this.runner = new Runner( { ground: ( x, z, y ) => this.course.ground( x, z, y ), balance: RUN } );
		this.state = STATE.READY;
		this.lane = 1;
		this.before = 1;						// lane they came from, to go back to after running into something sideways
		this.key = 0; this.keyAge = 9;
		this.rest = 0;
		this.time = 0;
		this.origin = 82;						// where along the line the run begins
		this.points = 0; this.streak = 0; this.flow = 1; this.cleared = 0;
		this.coins = 0;
		this.power = new Float64Array( POWERS.length );			// seconds left of each
		this.shaky = 0;							// seconds in which a second stumble is a fall
		this.vaulting = - 1;
		this.caught = false;
		this.watchman.reset();
		this.view = new Float64Array( R.COUNT + 1 );			// the runner as of now, between two steps; last: how far into the step
		this.was = new Float64Array( R.COUNT );
		const S = this.runner.s;
		S[ R.X ] = this.runner.lane = LANES[ 1 ];
		S[ R.Z ] = - this.origin;
		S[ R.Y ] = S[ R.GROUND ] = this.course.ground( 0, S[ R.Z ], 0 );
		this.course.s = this.origin + GAME.start;
		this.course.update( this.origin );
		this.was.set( S );
		this.view.set( S );

	}

	get distance() { return Math.max( 0, - this.runner.s[ R.Z ] - this.origin ); }
	get score() { return Math.floor( this.points ); }

	/** Off they go, with somebody shouting behind them. */
	start() {

		if ( this.state !== STATE.READY ) return;
		this.state = STATE.RUN;
		this.shaky = CHASE.start;
		this.watchman.appear( CHASE.first, 3 );
		this.emit( EVENT.START );

	}

	/** The watchman has been shaken off before the time was up: no danger from a stumble any more. */
	shaken() { this.watchman.lose(); if ( this.shaky > 0 && this.state === STATE.RUN ) { this.shaky = 0; this.emit( EVENT.AWAY ); } }

	emit( e, value = 0, x = this.runner.s[ R.X ], z = this.runner.s[ R.Z ] ) { this.events.set( [ e, value, x, z ], this.head ++ % QUEUE * 4 ); }

	/** A key goes down. Sideways at once; up and down are remembered for a moment if they cannot be done yet. */
	press( key ) {

		if ( this.state !== STATE.RUN || this.runner.s[ R.ACT ] >= ACT.FALL ) return;
		if ( key === KEY.LEFT || key === KEY.RIGHT ) {

			const l = this.lane + ( key === KEY.LEFT ? - 1 : 1 );
			if ( l < 0 || l >= LANES.length ) return;
			this.before = this.lane;
			this.lane = l;
			this.runner.lane = LANES[ l ];

		} else { this.key = key; this.keyAge = 0; }

	}

	update( dt ) {

		const h = this.runner.b.step;
		this.rest = Math.min( this.rest + dt, .1 );
		while ( this.rest >= h - 1e-9 ) { this.rest -= h; this.was.set( this.runner.s ); this.tick( h ); }
		// Pictures come at any moment, steps do not: show what lies between the last two.
		const S = this.runner.s, k = Math.max( 0, this.rest / h ), v = this.view;
		v.set( S );
		for ( const i of BLEND ) v[ i ] = this.was[ i ] + ( S[ i ] - this.was[ i ] ) * k;
		v[ R.T ] = Math.max( 0, S[ R.T ] - ( 1 - k ) * h );
		v[ R.COUNT ] = ( k - 1 ) * h;
		this.watchman.show( k, h );

	}

	/** Nearest thing in the runner's way that can be vaulted, and how far off its edge is. */
	ahead( reach ) {

		const c = this.course, S = this.runner.s;
		this.edge = 1e9;
		let best = - 1;
		for ( let i = 0; i < MAX; i ++ ) {

			if ( c.kind[ i ] < 0 || ! THINGS[ c.kind[ i ] ].vault ) continue;
			const t = THINGS[ c.kind[ i ] ], d = S[ R.Z ] - ( c.z[ i ] + t.d );
			if ( d < .1 || d > reach || d > this.edge || Math.abs( S[ R.X ] - c.x[ i ] ) > t.w || Math.abs( S[ R.Y ] - c.y[ i ] ) > .5 ) continue;
			this.edge = d; best = i;

		}
		return best;

	}

	tick( h ) {

		const { runner, course } = this, S = runner.s, act = S[ R.ACT ];
		for ( let i = 0; i < this.power.length; i ++ ) this.power[ i ] = Math.max( 0, this.power[ i ] - h );
		if ( this.state === STATE.RUN ) { this.time += h; this.points += Math.max( 0, - S[ R.VZ ] ) * h * this.worth; runner.goal = GAME.speed( this.distance ); } else runner.goal = 0;
		this.shaky = Math.max( 0, this.shaky - h );

		// Up and down.
		this.keyAge += h;
		if ( this.key && this.state === STATE.RUN ) {

			const v = - S[ R.VZ ];
			if ( this.key === KEY.UP && ( runner.free || act === ACT.SLIDE ) ) {

				// Close in front of something waist-high there is no height left to gain: hands down and over.
				const near = runner.free && this.power[ POWER.SPRING ] <= 0 ? this.ahead( v * GAME.vaultTo ) : - 1;
				if ( near >= 0 && this.edge > v * GAME.vaultFrom ) {

					const over = course.y[ near ] + THINGS[ course.kind[ near ] ].y1 - S[ R.Y ];
					runner.vault( over, this.edge );
					this.watchman.cue( CUE.VAULT, over, this.edge );
					this.vaulting = near;
					this.emit( EVENT.VAULT );

				} else {

					const height = this.power[ POWER.SPRING ] > 0 ? ( S[ R.Y ] > 2 ? SPRING.roof : SPRING.ground ) : RUN.jumpHeight;
					runner.jump( height );
					this.watchman.cue( CUE.JUMP, height );
					this.emit( EVENT.JUMP );

				}
				this.key = 0;

			} else if ( this.key === KEY.DOWN && ( runner.free || act === ACT.AIR ) && runner.slide() ) { this.key = 0; this.watchman.cue( CUE.SLIDE ); this.emit( EVENT.SLIDE ); }
			if ( this.keyAge > GAME.buffer ) this.key = 0;

		}

		const fall = S[ R.VY ];
		runner.tick( h );
		if ( act === ACT.AIR && S[ R.ACT ] !== ACT.AIR ) this.emit( EVENT.LAND, - fall );
		if ( S[ R.ACT ] !== ACT.VAULT ) this.vaulting = - 1;

		// What moves.
		const s = - S[ R.Z ];
		for ( let i = 0; i < MAX; i ++ ) if ( course.kind[ i ] >= 0 && s > course.wake[ i ] ) course.z[ i ] += course.v[ i ] * h;
		this.touch();
		this.watchman.tick( h );
		if ( this.state === STATE.RUN || this.caught && act === ACT.CAUGHT ) this.collect( h );
		course.update( s );

	}

	/** Everything the runner overlaps, passes, or brushes past. */
	touch() {

		const c = this.course, S = this.runner.s, act = S[ R.ACT ];
		if ( act >= ACT.FALL ) return;
		const x = S[ R.X ], y = S[ R.Y ], z = S[ R.Z ], top = y + ( act === ACT.SLIDE && S[ R.T ] > .10 ? GAME.low : GAME.tall );

		for ( let i = 0; i < MAX; i ++ ) {

			const k = c.kind[ i ];
			if ( k < 0 ) continue;
			const t = THINGS[ k ], dz = c.z[ i ] - z, near = t.d + GAME.halfDepth;
			// Past it: that counts once.
			if ( dz > near && ! ( c.flags[ i ] & PASSED ) ) {

				c.flags[ i ] |= PASSED;
				if ( dz < near + 1 && ! ( c.flags[ i ] & HIT ) ) {

					if ( t.points && Math.abs( x - c.x[ i ] ) < t.w + .15 ) this.clear( t.points );
					else if ( c.flags[ i ] & CLOSE && t.act === PASS.AROUND && c.v[ i ] > 5 ) this.clear( 30, EVENT.NEAR );

				}

			}
			if ( Math.abs( dz ) > near ) continue;
			if ( t.act === PASS.TAKE ) { if ( Math.abs( x - c.x[ i ] ) < t.w + GAME.halfWidth && y < c.y[ i ] + t.y1 && top > c.y[ i ] + t.y0 ) this.take( i, t.power ); continue; }
			const dx = Math.abs( x - c.x[ i ] ) - t.w - GAME.halfWidth;
			if ( dx > 0 ) { if ( dx < GAME.near ) c.flags[ i ] |= CLOSE; continue; }
			if ( c.flags[ i ] & HIT || i === this.vaulting ) continue;
			const lo = c.y[ i ] + t.y0, hi = t.step ? c.top( i, z ) : c.y[ i ] + t.y1;
			if ( top <= lo || y >= hi - ( t.step ? GAME.climb : .16 ) ) continue;
			// How far past its near face they are, and how much of it is still to come. Someone who moves over just as the end goes by gets away with it.
			const front = c.z[ i ] + near - z, back = z - ( c.z[ i ] - near );
			if ( front > .6 && back < .7 && dx > - .5 ) continue;
			c.flags[ i ] |= HIT;
			// From the side, or only a corner of it: pushed back to where they came from.
			if ( front > .6 || ( Math.abs( S[ R.VX ] ) > .6 && dx > - .26 ) ) { c.flags[ i ] &= ~ HIT; return this.bump( this.before ); }
			// Low things catch the feet of someone nearly over them.
			if ( t.act === PASS.OVER && y > hi - .50 ) return this.trip();
			return this.crash( i );

		}

	}

	/** What a metre, a coin or an obstacle is worth at the moment. */
	get worth() { return this.flow * ( this.power[ POWER.DOUBLE ] > 0 ? 2 : 1 ); }

	take( i, power ) {

		this.course.kind[ i ] = - 1;
		this.power[ power ] = POWERS[ power ].time;
		this.emit( EVENT.POWER, power );

	}

	/** Coins within reach; with the magnet, every coin near by comes flying. */
	collect( h ) {

		const c = this.course, S = this.runner.s, x = S[ R.X ], y = S[ R.Y ] + ( S[ R.ACT ] === ACT.SLIDE ? .5 : GAME.coinHeight ), z = S[ R.Z ], pull = this.power[ POWER.MAGNET ] > 0;
		for ( let i = 0; i < COINS; i ++ ) {

			if ( c.cs[ i ] === COIN.NONE ) continue;
			let dx = x - c.cx[ i ], dy = y - c.cy[ i ], dz = z - c.cz[ i ];
			if ( pull && c.cs[ i ] === COIN.THERE && dz > - 1.5 && dz < 13 ) c.cs[ i ] = COIN.DRAWN;
			if ( c.cs[ i ] === COIN.DRAWN ) {

				const far = Math.hypot( dx, dy, dz ), step = Math.min( far, ( 14 - S[ R.VZ ] * ( dz < 0 ? 1.3 : .2 ) ) * h );
				if ( far > 1e-6 ) { c.cx[ i ] += dx / far * step; c.cy[ i ] += dy / far * step; c.cz[ i ] += dz / far * step; }
				dx = x - c.cx[ i ]; dy = y - c.cy[ i ]; dz = z - c.cz[ i ];

			}
			if ( Math.abs( dz ) > .7 || Math.abs( dx ) > GAME.coinReach || Math.abs( dy ) > 1.25 ) continue;
			this.coins ++;
			this.points += GAME.coinPoints * this.worth;
			this.emit( EVENT.COIN, this.coins, c.cx[ i ], c.cz[ i ] );
			c.cs[ i ] = COIN.NONE;

		}

	}

	clear( points, event = EVENT.CLEAR ) {

		this.cleared ++;
		this.streak ++;
		const f = Math.min( GAME.flowMax, 1 + Math.floor( this.streak / GAME.flowStep ) );
		if ( f > this.flow ) this.emit( EVENT.FLOW, f );
		this.flow = f;
		this.points += points * this.worth;
		this.emit( event, points * this.worth );

	}

	/** Off balance, and the watchman comes up. The second time in a row they are caught. */
	trip() {

		this.streak = 0; this.flow = 1;
		if ( this.shaky > 0 && this.shaky < GAME.unsteady - .6 ) { this.caught = true; this.runner.hold(); this.watchman.seize(); this.emit( EVENT.CAUGHT ); return this.end(); }
		this.shaky = GAME.unsteady;
		this.runner.stumble();
		this.watchman.chase();
		this.emit( EVENT.STUMBLE );

	}

	/** Ran sideways into something: back to where there was room. */
	bump( lane ) {

		this.lane = lane;
		this.runner.lane = LANES[ lane ];
		this.runner.s[ R.VX ] = Math.sign( LANES[ lane ] - this.runner.s[ R.X ] ) * 9;
		this.trip();

	}

	crash( i ) {

		const c = this.course, S = this.runner.s, t = THINGS[ c.kind[ i ] ];
		// Not into it.
		S[ R.Z ] = Math.max( S[ R.Z ], c.z[ i ] + t.d + .30 );
		this.runner.crash();
		if ( c.v[ i ] > 0 && - S[ R.Z ] > c.wake[ i ] ) S[ R.VZ ] += c.v[ i ] * .55;
		else this.watchman.arrive();
		this.end();

	}

	end() { this.state = STATE.OVER; this.key = 0; this.emit( EVENT.CRASH ); }

}
