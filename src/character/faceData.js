// GameData of one face: numbers only. Only faceLogic.js writes to it.
import { NF, SHAPES } from './moods.js';

const f = ( n ) => new Float64Array( n );

/** seed: people do not blink together. */
export const allocateFace = ( seed = 1 ) => ( {
	seed, dice: seed,
	to: f( NF ), now: f( NF ),				// where the mood is headed, and where it is
	weights: f( SHAPES.length ),			// of the blend shapes
	next: 1, blink: 9, blinks: 0,			// seconds to the next blink, since the last one began; how many there have been
	breath: 0, tired: 0,					// phase of breathing; 0 rested to 1 out of breath
	act: 0, age: 0, fall: 0, dip: 0,		// what the body was doing, for how long; how fast it is coming down, and how hard it last landed
	glance: f( 2 ), stay: 0,				// small movements of the eyes: where to (yaw to the left, pitch down), and for how much longer
	eyes: f( 2 ), lid: 0,					// angles of the eyes in the head; how far the lids are shut
	// For whoever moves this person.
	mood: null, moodW: 0, moodLeft: 0,		// something that has just moved them; how much of it there is, seconds left
	line: null, lineAge: 0, after: null, afterAge: 0,	// what is being shouted, and what comes next; ages count up from below 0
	temper: 0,								// 0 even, 1 angry throughout
	pinned: false, pin: f( NF ), pinEyes: f( 2 )		// held still, for looking at
} );
