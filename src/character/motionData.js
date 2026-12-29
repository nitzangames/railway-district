// GameData of one person's movement: numbers only, one array per property where there are several of a thing. Only motionLogic.js writes to it, and it
// starts with resetMotion() there.
import { KEYS } from './gait.js';
import { COUNT, NA, NL } from './channels.js';

/** What a leg is doing: on the ground, in the air, or part of a pose. */
export const STANCE = 0, SWING = 1, POSED = 2;
/** Which way it goes through the air: as part of a stride, or in front of or behind a jump. */
export const STRIDE = 0, LEAD = 1, TRAIL = 2;

const f = ( n ) => new Float64Array( n ), two = ( n ) => [ f( n ), f( n ) ];

/** Both legs, right then left. */
const allocateLegs = () => ( {
	mode: new Uint8Array( 2 ), path: new Uint8Array( 2 ),
	a: two( NL ), v: two( NL ),				// joint angles now, and how fast they change
	a0: two( NL ), v0: two( NL ),			// at lift-off
	a1: two( NL ), v1: two( NL ), b1: two( NL ),		// at the coming contact, and just after
	at: two( 3 ),							// where the sole is planted: world x, height, world z of the ankle standing flat
	err: two( 3 ),							// what is left of the difference to that when it landed
	yaw: f( 2 ),
	goal: two( 4 ),							// where a foot in the air is heading: place and yaw
	ph: f( 2 ), lift: f( 2 ),	// phase; stride share at which it left the ground
	u: f( 2 ), span: f( 2 ),		// share of the air time done; seconds in the air
	pitch: f( 2 ),
	age: f( 2 ), free: f( 2 ),	// seconds since contact, and since a pose let go of it; 1 and more in a stride
	load: f( 2 ),					// share of weight, for sound and dust
	out: new Uint8Array( 2 )				// cannot reach the ground any more
} );

/** rig: the bones to be moved (rig.js). ground( x, z ): height of the ground there. */
export const allocateMotion = ( rig, ground = () => 0 ) => ( {
	rig, ground,
	g: f( KEYS.length ),					// the gait at this speed
	phase: 0,								// of the right leg; 0 is its contact
	legs: allocateLegs(),
	to: f( COUNT ), now: f( COUNT ), vel: f( COUNT ),		// where the pose is headed, where it is, and how fast it changes
	off: f( COUNT ), offV: f( COUNT ), half: 0,			// the difference that dies away after a change, and the time half of it takes
	act: 0,
	lead: 0,								// leading side of a jump, slide, vault or fall
	time: 0, speed: 0, yaw: 0,
	acc: f( 2 ), accV: f( 2 ),				// acceleration along and across, smoothed, as a lean
	velPrev: f( 2 ), pull: f( 2 ),			// acceleration, for guessing where the body will be
	dip: 0, dipV: 0,						// knees giving on landing
	vyLast: 0, drop: 0,
	first: true, fresh: false, resting: false, fell: false, stretched: false,
	was: f( 2 ),							// root in the last frame
	contact: 0, lift: 0, steps: 0,		// the foot that came down in this frame, the one that left; how many there have been
	trip: 0, jerk: 0, spent: 0,				// stumbling; pulled back by the hood; bent over with hands on knees
	gripW: 0, grip: f( 3 ),
	morph: f( 10 ),							// folds of the clothes: elbow r l, knee r l, hip forward r l, hip back r l, hip far forward r l
	loose: f( 18 ), chestV: f( 6 ),			// hood and two cords: angles about X and Z, and their speeds
	// For whoever moves this person: extra yaw and pitch for the eyes, arms taken out of the stride (angles, and how much of them), hands that go to a
	// place, fists round something, a bent back.
	look: f( 2 ), arm: two( NA ), armW: f( 2 ), touchW: f( 2 ), touchAt: two( 3 ), fist: f( 2 ), stoop: 0
} );
