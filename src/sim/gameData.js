// GameData: everything about a run that changes, as plain arrays with one entry per thing, coin or body. No methods here, and only the *Logic files write
// to it. Identity is an index: thing i is thingX[ i ], thingKind[ i ] and so on. All of it is allocated here, once, and used again for every run.
import { BODIES, LANES, MAX, POWERS } from './balance.js';

export const STATE = Object.freeze( { READY: 0, RUN: 1, OVER: 2 } );
/** What a body is doing. From FALL on it is not on its own feet any more, except when CAUGHT. */
export const ACT = Object.freeze( { RUN: 0, AIR: 1, SLIDE: 2, VAULT: 3, STUMBLE: 4, FALL: 5, DOWN: 6, RISE: 7, CRASH: 8, CAUGHT: 9 } );
/** What happened, for sound and picture. */
export const EVENT = Object.freeze( { JUMP: 1, SLIDE: 2, VAULT: 3, LAND: 4, CLEAR: 5, NEAR: 6, STUMBLE: 7, CRASH: 8, FLOW: 9, COIN: 10, POWER: 11, START: 12, AWAY: 13, CAUGHT: 14 } );
export const KEY = Object.freeze( { NONE: 0, LEFT: 1, RIGHT: 2, UP: 3, DOWN: 4 } );
export const COIN = Object.freeze( { NONE: 0, THERE: 1, DRAWN: 2 } );
/** What the watchman is up to, and what the runner did that they have to do as well. */
export const MODE = Object.freeze( { AWAY: 0, CHASE: 1, LEAVE: 2, CATCH: 3, STAND: 4 } );
export const CUE = Object.freeze( { JUMP: 1, SLIDE: 2, VAULT: 3 } );
/** What there is to know about a thing the runner has met. */
export const FLAG = Object.freeze( { PASSED: 1, HIT: 2, CLOSE: 4 } );
/** Two rows of random numbers, so that the course of a run does not depend on its scenery. */
export const RNG = Object.freeze( { COURSE: 0, ROUTE: 1 } );

/** People as the game knows them: points with a heading and something they are doing. Metres, seconds, radians; they run towards -z. */
export function allocateBodies( n ) {

	const f = () => new Float64Array( n );
	return {
		x: f(), y: f(), z: f(), vx: f(), vy: f(), vz: f(), yaw: f(),
		act: new Uint8Array( n ), t: f(),			// ACT, and seconds since it began
		left: f(), span: f(),						// seconds left of it, and altogether
		px: f(), py: f(), pz: f(),					// where the hands go in a vault
		ground: f(),								// height of what is underfoot
		goal: f(), lane: f(), want: new Uint8Array( n ),		// speed and x asked for; ACT to go on with after landing
		rest: f(),									// time not yet simulated
		ahead: f()									// in a view: how far into the current step the picture is taken, seconds, negative
	};

}

export function allocateGameData() {

	const { things, coins, events, cues, ways, stretches, cars } = MAX, f = ( n ) => new Float64Array( n ), i16 = ( n ) => new Int16Array( n );
	return {
		seed: 1, rng: new Int32Array( 2 ),
		state: STATE.READY, time: 0,
		rest: 0,									// time not yet simulated
		points: 0, streak: 0, flow: 1, cleared: 0, coins: 0,
		power: f( POWERS.length ),					// seconds left of each
		shaky: 0,									// seconds in which a second stumble is a fall
		lane: 1, before: 1,							// the lane they are in or on their way to, and the one they came from, to go back to after running into something sideways
		key: 0, keyAge: 9,							// up or down, not done yet, and since when
		vaulting: - 1, edge: 0,						// the thing they are vaulting; how far off the last one looked for was
		caught: false,

		// The runner and the watchman (RUNNER and WATCHMAN in balance.js): now, one step ago, and in between, for the picture.
		body: allocateBodies( BODIES ), was: allocateBodies( BODIES ), view: allocateBodies( BODIES ),

		// What stands and moves on the line. Slots are given out in a ring; anything a runner can still meet is far younger than MAX.things.
		thingKind: new Int8Array( things ),			// index into the KIND_ arrays of balance.js; -1: nothing
		thingX: f( things ), thingY: f( things ), thingZ: f( things ),
		thingV: f( things ), thingWake: f( things ),	// speed towards the runner, once they have run this far; Infinity: stands
		thingTurn: new Float32Array( things ), thingFlags: new Uint8Array( things ),
		thingSerial: new Uint32Array( things ),		// counts up whenever a slot is given to something new
		thingNext: 0, thingsStale: false,			// something has come or gone, and the lists below have yet to follow
		// The slots in use, so that nobody has to look at the others: all, those one can stand on, those that will move.
		live: i16( things ), liveCount: 0, steps: i16( things ), stepCount: 0, movers: i16( things ), moverCount: 0,

		coinX: f( coins ), coinY: f( coins ), coinZ: f( coins ), coinState: new Uint8Array( coins ), coinNext: 0, coinsStale: false,
		coinLive: i16( coins ), coinCount: 0,

		// How far the course has been laid out, and what the next piece has to know about the last ones.
		laid: 0, path: 1, piece: 0, gift: 0, behind: 0,
		busy: f( LANES.length ),					// each lane is taken up to here
		cars: new Uint8Array( cars ), carCount: 0,	// scratch: the train being put together
		// The way through, for tests and for the pilot: from here on in this lane, and what to do there (PASS, or -1). A ring.
		wayS: f( ways ), wayLane: new Uint8Array( ways ), wayAct: new Int8Array( ways ), wayFrom: 0, wayTo: 0, wayNext: 0,

		// Which stretch of the line comes where, in a ring, and when each kind was last used.
		stretch: new Uint8Array( stretches ), stretchCount: 0, stretchLast: new Int32Array( 16 ),

		// What has happened, in a ring. eventHead counts all there ever were; readers keep their own count.
		eventKind: new Uint8Array( events ), eventValue: f( events ), eventX: f( events ), eventZ: f( events ), eventHead: 0,

		// The watchman, beyond their body.
		chaseMode: MODE.AWAY, chaseLane: 1, chaseSide: 1,		// the side of the runner they keep to
		chaseGap: 99, chaseWant: 0,					// metres behind the runner, and where they would like to be
		chaseAge: 0, chaseSerial: 0,				// seconds since they came into it; counts up whenever they appear
		chaseNear: 0,								// 0 out of sight to 1 at the runner's heels, for the camera
		chaseFloat: - 99,							// out of sight there need not be anything under them: a gap between roofs, the space before a ramp
		chaseTurn: 0,
		cueZ: f( cues ), cueWhat: new Uint8Array( cues ), cueHeight: f( cues ), cueAhead: f( cues ), cueHead: 0, cueRead: 0
	};

}
