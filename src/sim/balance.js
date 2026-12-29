// Balance: every number of the game that is a matter of taste. Nothing here changes while playing, and code that runs while playing trusts it:
// what could be wrong with it is looked for by `validate`, when it is changed (tools/check-game.mjs, and every web build).

/** The three tracks one can run on. */
export const LANES = Float64Array.of( - 4.2, 0, 4.2 );

export const GAME = Object.freeze( {
	start: 46,									// metres before the first obstacle
	origin: 82,									// where along the line a run begins
	speed: ( s ) => 11 + 8 * ( 1 - Math.exp( - s / 2400 ) ),			// m/s after s metres
	level: ( s ) => 1 - Math.exp( - s / 1500 ),						// difficulty, 0 to 1
	gap: ( level ) => 1.40 - .52 * level,		// seconds between things to react to
	buffer: .20,								// how long a key pressed too early is remembered
	vaultFrom: .09, vaultTo: .24,				// seconds before the edge between which a jump becomes a vault: too late for a clean jump, early enough for the hands
	halfWidth: .25, halfDepth: .16, tall: 1.72, low: .84,			// the runner's own size, upright and sliding
	unsteady: 5,								// seconds after a stumble in which another one is a fall
	flowMax: 5, flowStep: 8,					// score multiplier, and how many obstacles raise it by one
	near: .55,									// passing this close to something solid at a run counts
	climb: .70,									// what is no higher than this above the feet is stepped onto
	coinEvery: .165,							// seconds of running from one coin to the next
	coinHeight: .95, coinReach: 1.05,			// where their middle hangs, and how close the runner has to come
	coinPoints: 2,
	giftFrom: 330, giftTo: 520,					// metres from one power-up to the next
	ahead: 340, behind: 46,						// metres of line laid out before the runner, and kept behind them
	lookBack: 300,								// kept behind them once they are caught: the camera turns round
	halt: 6, haltBrake: 11						// metres short of somebody who is held at which traffic on their track stops, and how hard it brakes
} );

/** How a body runs, jumps and falls: the person in the studio. */
export const LEGS = Object.freeze( {
	step: 1 / 120,
	gravity: 21,							// brisker than the real 9.8, so jumps stay short and answer quickly
	accel: 6.5, brake: 9,
	turnAccel: 30, sideSpeed: 5.2,			// changing lanes
	jumpHeight: 1.15,
	slideTime: .85,
	vaultTime: .62, vaultReach: 1.35,		// seconds over the obstacle, and how far before it the runner leaves the ground
	stumbleTime: .95, stumbleDrag: 5,
	heldDrag: 15,							// somebody has them by the hood
	fallDrag: 9, crashBack: 3.4, downTime: 1.4, riseTime: 1.25,
	yawRate: 9, face: 1,					// how quickly, and how far, they turn towards where they are going
	dive: 6									// pulled down in the air: at least this fast
} );
/** The runner on the line is quicker on their feet than the one in the studio. */
export const RUN = Object.freeze( { ...LEGS, gravity: 27, accel: 9, turnAccel: 200, sideSpeed: 17.5, jumpHeight: 1.62, slideTime: .70, dive: 15, face: .34, vaultTime: .56 } );
/** The watchman. Metres behind the runner unless noted. */
export const CHASE = Object.freeze( {
	start: 3.4,									// seconds they keep up at the beginning of a run
	first: 3.5,									// how far behind they are then: just behind the camera
	from: 5.8,									// where they come from after a stumble
	close: 1.65, beside: .50,					// at the runner's heels, and how far to the side: between the rails, whose inner edges are .72 from the middle
	letGo: 1.3, fallBack: 2.3,					// seconds before the danger is over at which they tire, and how fast they drop back, m/s
	gone: 7,									// out of sight
	quicker: 8, pull: 4.2,						// how much faster than the runner they can be, and how eagerly they close up
	arm: .66, hold: .24,						// behind and beside the runner they have got hold of
	over: .25, stand: 1.02, walkup: 6.5,		// beside the runner on the ground, outside the rail, and the speed they come up with
	reach: 2,									// they cannot jump higher than this: spring boots shake them off
	half: .22									// half their width
} );
/** Bodies of a run, and the legs of each. */
export const RUNNER = 0, WATCHMAN = 1, BODIES = 2;
export const BODY_LEGS = [ RUN, Object.freeze( { ...RUN, accel: 30, brake: 30, turnAccel: 170, sideSpeed: 16 } ) ];
/** Jumping with spring boots, from the ground and from a roof (there are bridges). */
export const SPRING = Object.freeze( { ground: 4.6, roof: 2.5 } );

/** Things that help for a while. time: seconds. */
export const POWERS = [
	{ name: 'magnet', label: 'Magnet', time: 10 },
	{ name: 'spring_boots', label: 'Spring boots', time: 10 },
	{ name: 'double_badge', label: 'Double points', time: 15 }
].map( Object.freeze );
export const POWER = Object.freeze( { MAGNET: 0, SPRING: 1, DOUBLE: 2 } );

/** Metres between the middles of two coupled passenger cars, and of two wagons. */
export const COACH = 20, WAGON = 14.74;

/**
 * Things on the line, one record for each kind, written to be read and edited. w, d: half width and half length; y0, y1: from and to this height above
 * the ground there. act: how to get past. step: can be stood on. ramp: its top climbs from nothing to y1 along the way. long: metres it takes up in a
 * train, if not its own length and a little. The name is also the model's. Code that runs while playing reads the arrays below instead.
 */
export const PASS = Object.freeze( { AROUND: 0, OVER: 1, UNDER: 2, TAKE: 3, LEAP: 4 } );
const { AROUND, OVER, UNDER, TAKE } = PASS;
export const THINGS = [
	{ name: 'block', w: 1.0, d: .26, y0: 0, y1: .90, act: OVER, vault: true, points: 10 },
	{ name: 'low_bar', w: 1.02, d: .10, y0: .97, y1: 2.5, act: UNDER, points: 10 },
	{ name: 'sleeper_stack', w: .84, d: 1.36, y0: 0, y1: .63, act: OVER, step: true, points: 10, rail: .16 },
	{ name: 'trolley', w: .86, d: 1.16, y0: 0, y1: .84, act: OVER, vault: true, points: 25, rail: .184, speed: 2.6 },
	{ name: 'buffer_stop', w: 1.18, d: 1.0, y0: 0, y1: 1.7, act: AROUND },
	{ name: 'emu_cab', w: 1.45, d: 10.0, y0: 0, y1: 4.02, act: AROUND, rail: .184, train: true, step: true, long: COACH },
	{ name: 'emu_mid', w: 1.45, d: 10.0, y0: 0, y1: 4.02, act: AROUND, rail: .184, train: true, step: true, long: COACH },
	{ name: 'container_wagon', w: 1.28, d: 7.37, y0: 0, y1: 4.005, act: AROUND, rail: .184, train: true, step: true, long: WAGON },
	{ name: 'tank_wagon', w: 1.42, d: 7.3, y0: 0, y1: 4.4, act: AROUND, rail: .184, train: true },
	{ name: 'tank_cream', w: 1.42, d: 6.7, y0: 0, y1: 4.4, act: AROUND, rail: .184, train: true },
	{ name: 'hopper', w: 1.52, d: 6.9, y0: 0, y1: 3.6, act: AROUND, rail: .184, train: true },
	{ name: 'loading_ramp', w: 1.24, d: 4.8, y0: 0, y1: 4.005, act: AROUND, rail: .184, step: true, ramp: true },
	...POWERS.map( ( p, i ) => ( { name: p.name, w: .75, d: .5, y0: .1, y1: 1.9, act: TAKE, power: i, rail: 1.05 } ) )
].map( Object.freeze );
/** Kind of a thing by its name. For writing code and tools; while playing, a kind is only ever its number. */
export const THING = Object.freeze( Object.fromEntries( THINGS.map( ( t, i ) => [ t.name, i ] ) ) );

// The same as one array for every property, indexed by kind.
const column = ( Type, f ) => Type.from( THINGS, f );
export const KIND_W = column( Float64Array, ( t ) => t.w ), KIND_D = column( Float64Array, ( t ) => t.d ), KIND_Y0 = column( Float64Array, ( t ) => t.y0 ), KIND_Y1 = column( Float64Array, ( t ) => t.y1 );
export const KIND_ACT = column( Uint8Array, ( t ) => t.act ), KIND_STEP = column( Uint8Array, ( t ) => t.step ? 1 : 0 ), KIND_RAMP = column( Uint8Array, ( t ) => t.ramp ? 1 : 0 ), KIND_VAULT = column( Uint8Array, ( t ) => t.vault ? 1 : 0 );
export const KIND_POINTS = column( Uint8Array, ( t ) => t.points ?? 0 ), KIND_POWER = column( Int8Array, ( t ) => t.power ?? - 1 ), KIND_RAIL = column( Float64Array, ( t ) => t.rail ?? 0 );
/** Half of what it takes up in a train. */
export const KIND_HALF = column( Float64Array, ( t ) => t.long ? t.long / 2 : t.d + .12 );
/** Wagons that only stand in the way, height of the roofs one can run on, and the thing each power-up lies there as. */
export const FREIGHT = Uint8Array.from( [ 'tank_wagon', 'tank_cream', 'hopper', 'container_wagon' ], ( n ) => THING[ n ] );
export const ROOF = 4.01, POWER_TIME = Float64Array.from( POWERS, ( p ) => p.time ), POWER_THING = Uint8Array.from( POWERS, ( p ) => THING[ p.name ] );

/** Stretches of the line, each STRETCH metres long. Their number is their place in this list; world/segments.js builds them by name. */
export const STRETCH = 72;
export const STRETCHES = Object.freeze( [ 'kestrel', 'sheds', 'halt', 'mill', 'viaduct', 'gate_in', 'cutting', 'tunnel', 'gate_out' ] );
export const S = Object.freeze( Object.fromEntries( STRETCHES.map( ( n, i ) => [ n, i ] ) ) );
/** The first OPEN of them are open ground, told apart by what stands beside the line. */
export const OPEN = 5;
export const START = Uint8Array.from( [ 'mill', 'kestrel', 'sheds', 'halt', 'gate_in', 'cutting', 'gate_out', 'viaduct', 'mill', 'kestrel', 'sheds', 'gate_in', 'tunnel', 'gate_out' ], ( n ) => S[ n ] );
/** What lies before the first stretch, nearest first: only ever seen by somebody who looks back. Closed off by a tunnel. */
export const BEFORE = Uint8Array.from( [ 'viaduct', 'gate_out', 'tunnel' ], ( n ) => S[ n ] );
/** How many stretches stand at once, none of which may be the same. */
export const APART = 6;
/** Where bridges cross, in metres into a stretch: room above the rails between them is less. to 0: none. And how far a tunnel reaches. */
export const BRIDGE_FROM = Float64Array.from( STRETCHES, ( n ) => ( { viaduct: 20, gate_in: 45, gate_out: 13 } )[ n ] ?? 0 ), BRIDGE_TO = Float64Array.from( STRETCHES, ( n ) => ( { viaduct: 40, gate_in: 59, gate_out: 27 } )[ n ] ?? 0 );
export const TUNNEL_FROM = - 16, TUNNEL_TO = STRETCH + 14;

/** Most of everything that can be there at once. All of it is allocated at the start; tools/check-game.mjs counts how much is used. */
export const MAX = Object.freeze( { things: 128, coins: 512, events: 64, cues: 32, ways: 512, stretches: 256, cars: 16 } );

/** Throws if any of the above cannot work. Run when it has been changed, not while playing. */
export function validate() {

	const bad = [], need = ( ok, text ) => { if ( ! ok ) bad.push( text ); }, power2 = ( n ) => ( n & n - 1 ) === 0;
	need( new Set( THINGS.map( ( t ) => t.name ) ).size === THINGS.length, 'two things have the same name' );
	need( new Set( STRETCHES ).size === STRETCHES.length, 'two stretches have the same name' );
	for ( const t of THINGS ) {

		need( t.w > 0 && t.d > 0 && t.y1 > t.y0, `${t.name}: no size` );
		need( t.act !== OVER || t.y1 < RUN.jumpHeight - .2, `${t.name}: too high to jump` );
		need( t.act !== UNDER || t.y0 > GAME.low + .05, `${t.name}: too low to slide under` );
		need( ( t.act === TAKE ) === ( t.power !== undefined ), `${t.name}: a power-up is something to take` );
		need( ( t.points ?? 0 ) < 256, `${t.name}: more points than fit` );

	}
	for ( const p of POWERS ) need( THING[ p.name ] !== undefined && p.time > 0, `${p.name}: nothing to pick up, or no time` );
	for ( let s = 0; s < 2e4; s += 50 ) need( GAME.speed( s + 50 ) >= GAME.speed( s ) && GAME.level( s + 50 ) >= GAME.level( s ) && GAME.gap( GAME.level( s ) ) > .5, `speed, difficulty or gap at ${s} m` );
	need( GAME.giftTo > GAME.giftFrom, 'power-ups' );
	for ( const l of BODY_LEGS ) need( l.step === LEGS.step && l.gravity > 0 && l.jumpHeight > 0, 'legs' );
	need( CHASE.start < GAME.unsteady - .6, 'the watchman at the start' );
	need( [ ...BEFORE ].reverse().concat( [ ...START ] ).every( ( k, i, a ) => ! a.slice( Math.max( 0, i - APART + 1 ), i ).includes( k ) ), 'what lies before the start repeats too soon' );
	need( OPEN < APART + OPEN && START.length > APART && START.every( ( k, i ) => ! START.subarray( Math.max( 0, i - APART + 1 ), i ).includes( k ) ), 'the first stretches repeat too soon' );
	for ( const k of [ 'things', 'coins', 'events', 'cues', 'ways', 'stretches' ] ) need( power2( MAX[ k ] ), `MAX.${k} is no power of two` );
	if ( bad.length ) throw new Error( 'balance: ' + [ ...new Set( bad ) ].join( '; ' ) );

}
