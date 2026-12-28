// Every number of the game that is a matter of taste. Nothing here changes while playing.
import { BALANCE } from './runner.js';

/** The three tracks one can run on. */
export const LANES = Float64Array.of( - 4.2, 0, 4.2 );

export const GAME = Object.freeze( {
	start: 46,									// metres before the first obstacle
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
	gift: [ 330, 520 ]							// metres from one power-up to the next
} );

/** The runner on the line is quicker on their feet than the one in the studio. */
export const RUN = Object.freeze( { ...BALANCE, gravity: 27, accel: 9, turnAccel: 200, sideSpeed: 17.5, jumpHeight: 1.62, slideTime: .70, dive: 15, face: .34, vaultTime: .56 } );
/** The watchman. Metres behind the runner unless noted. */
export const CHASE = Object.freeze( {
	legs: Object.freeze( { ...RUN, accel: 30, brake: 30, turnAccel: 170, sideSpeed: 16 } ),
	start: 3.4,									// seconds they keep up at the beginning of a run
	first: 3.5,									// how far behind they are then: just behind the camera
	from: 5.8,									// where they come from after a stumble
	close: 1.65, beside: .74,					// at the runner's heels, and how far to the side, so that the runner stays in view
	letGo: 1.3, fallBack: 2.3,					// seconds before the danger is over at which they tire, and how fast they drop back, m/s
	gone: 7,									// out of sight
	quicker: 8, pull: 4.2,						// how much faster than the runner they can be, and how eagerly they close up
	arm: .66, hold: .24,						// behind and beside the runner they have got hold of
	over: .25, stand: .86, walkup: 6.5,			// beside the runner on the ground, and the speed they come up with
	reach: 2,									// they cannot jump higher than this: spring boots shake them off
	half: .22									// half their width
} );
/** Jumping with spring boots, from the ground and from a roof (there are bridges). */
export const SPRING = Object.freeze( { ground: 4.6, roof: 2.5 } );

/** Things that help for a while. time: seconds. */
export const POWERS = [
	{ name: 'magnet', label: 'Magnet', time: 10 },
	{ name: 'spring_boots', label: 'Spring boots', time: 10 },
	{ name: 'double_badge', label: 'Double points', time: 15 }
].map( Object.freeze );
export const POWER = Object.freeze( { MAGNET: 0, SPRING: 1, DOUBLE: 2 } );

/**
 * Things on the line. w, d: half width and half length; y0, y1: from and to this height above the ground there. act: how to get past.
 * step: can be stood on. ramp: its top climbs from nothing to y1 along the way. The name is also the model's.
 */
export const PASS = Object.freeze( { AROUND: 0, OVER: 1, UNDER: 2, TAKE: 3, LEAP: 4 } );
const { AROUND, OVER, UNDER, TAKE } = PASS;
export const THINGS = [
	{ name: 'block', w: 1.0, d: .26, y0: 0, y1: .90, act: OVER, vault: true, points: 10 },
	{ name: 'low_bar', w: 1.02, d: .10, y0: .97, y1: 2.5, act: UNDER, points: 10 },
	{ name: 'sleeper_stack', w: .84, d: 1.36, y0: 0, y1: .63, act: OVER, step: true, points: 10, rail: .16 },
	{ name: 'trolley', w: .86, d: 1.16, y0: 0, y1: .84, act: OVER, vault: true, points: 25, rail: .184, speed: 2.6 },
	{ name: 'buffer_stop', w: 1.18, d: 1.0, y0: 0, y1: 1.7, act: AROUND },
	{ name: 'emu_cab', w: 1.45, d: 10.0, y0: 0, y1: 4.02, act: AROUND, rail: .184, train: true, step: true },
	{ name: 'emu_mid', w: 1.45, d: 10.0, y0: 0, y1: 4.02, act: AROUND, rail: .184, train: true, step: true },
	{ name: 'container_wagon', w: 1.28, d: 7.37, y0: 0, y1: 4.005, act: AROUND, rail: .184, train: true, step: true },
	{ name: 'tank_wagon', w: 1.42, d: 7.3, y0: 0, y1: 4.4, act: AROUND, rail: .184, train: true },
	{ name: 'tank_cream', w: 1.42, d: 6.7, y0: 0, y1: 4.4, act: AROUND, rail: .184, train: true },
	{ name: 'hopper', w: 1.52, d: 6.9, y0: 0, y1: 3.6, act: AROUND, rail: .184, train: true },
	{ name: 'loading_ramp', w: 1.24, d: 4.8, y0: 0, y1: 4.005, act: AROUND, rail: .184, step: true, ramp: true },
	...POWERS.map( ( p, i ) => ( { name: p.name, w: .75, d: .5, y0: .1, y1: 1.9, act: TAKE, power: i, rail: 1.05 } ) )
].map( Object.freeze );
export const THING = Object.freeze( Object.fromEntries( THINGS.map( ( t, i ) => [ t.name, i ] ) ) );
/** Wagons that only stand in the way, and height of the roofs one can run on. */
export const FREIGHT = [ 'tank_wagon', 'tank_cream', 'hopper', 'container_wagon' ].map( ( n ) => THING[ n ] );
export const ROOF = 4.01;
