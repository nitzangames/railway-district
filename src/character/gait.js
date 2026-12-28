// How people move at different speeds. Immutable tuning data; motionLogic.js does the moving. Angles in degrees, lengths in metres for a person 1.76 m tall, times in seconds.
// Each row is read off by speed and blended with its neighbours, so there is no switching between "a walk" and "a run".

const SPEED = [ 0, .7, 1.4, 2.1, 3.0, 4.2, 5.6, 7.2, 9.0, 11.0, 14.0, 18.0, 22.0 ];
const ROWS = {
	stride: [ 1.30, 1.22, 1.02, .80, .73, .69, .64, .57, .50, .45, .43, .415, .4 ],	// time from one contact to the next of the same foot
	duty: [ .70, .66, .60, .52, .37, .31, .265, .23, .205, .195, .158, .126, .106 ],		// share of that time on the ground
	ahead: [ .50, .40, .32, .315, .315, .305, .30, .30, .30, .30, .33, .36, .38 ],			// share of the ground travel that lies in front of the hip
	width: [ .098, .080, .068, .062, .060, .060, .060, .060, .060, .060, .060, .060, .060 ],	// foot beside the middle line; runners seen from behind look knock-kneed with less
	toeOut: [ 9, 8, 7, 6, 5, 5, 4, 3, 2, 2, 2, 2, 2 ],
	strike: [ 0, 10, 18, 17, 9, 6, 3, - 3, - 8, - 10, - 10, - 10, - 10 ],						// foot at contact: toes up is positive
	flat: [ .10, .16, .17, .17, .16, .14, .10, .10, .12, .14, .14, .14, .14 ],				// share of ground time until the sole is down
	rise: [ .80, .62, .56, .53, .52, .52, .52, .52, .52, .52, .52, .52, .52 ],				// and until the heel leaves
	push: [ 12, 34, 52, 54, 52, 50, 48, 46, 45, 45, 45, 45, 45 ],						// heel-up angle at toe-off
	sink: [ .010, .018, .026, .040, .056, .060, .060, .058, .055, .054, .054, .054, .054 ],	// pelvis below standing height
	bob: [ .000, .010, .019, .020, 0, 0, 0, 0, 0, 0, 0, 0, 0 ],						// walking rise and fall; running gets its own from the flight time
	yaw: [ 0, 3, 5, 6, 6, 7, 8.5, 10, 11, 12, 12, 12, 12 ],								// pelvis turns with the leading leg
	list: [ 0, 3, 4.5, 5, 5, 5, 5, 5, 4.5, 4.5, 4.5, 4.5, 4.5 ],							// and drops on the side in the air
	sway: [ .012, .018, .018, .014, .010, .008, .006, .005, .004, .003, .003, .003, .003 ],
	tilt: [ 2, 3, 4, 6, 9, 10, 12, 13, 14, 14, 14, 14, 14 ],							// pelvis forward
	lean: [ - 1, - 1, 1, 2, 2, 2.5, 3, 4, 5, 6, 7, 8, 9 ],							// spine on top of that
	twist: [ 0, 5, 8, 10, 13, 15, 18, 21, 23, 24, 25, 26, 26 ],							// shoulders against pelvis
	kneeUp: [ 40, 47, 55, 70, 79, 84, 89, 95, 93.5, 95, 96, 98.5, 100 ],					// knee on its way up through the air, and when (share of air time); it bends some 20 degrees further before it opens
	kneeUpAt: [ .36, .34, .32, .34, .267, .262, .268, .26, .26, .26, .26, .26, .26 ],
	kneeMid: [ 26, 30, 35, 47, 55, 57, 63, 64.5, 64, 64, 63.5, 64, 62 ],					// knee as the thigh comes up to its highest
	kneeMidAt: [ .60, .60, .62, .62, .7, .69, .71, .72, .755, .76, .76, .755, .76 ],
	hipUp: [ 14, 22, 29, 34, 40, 47, 57, 68, 78, 84, 88, 92, 94 ],						// highest thigh, from the pelvis's own axis
	hipUpAt: [ .80, .80, .80, .79, .69, .64, .575, .56, .56, .56, .56, .56, .56 ],
	toesUp: [ 0, 2, 3, 3, 3, 2, 2, 3, 4, 5, 5, 5, 5 ],								// ankle on the way forward
	armUp: [ 2, 8, 17, 22, 18, 23, 30, 38, 46, 50, 54, 57, 58 ],						// upper arm, foremost and hindmost
	armBack: [ - 1, - 10, - 20, - 30, - 42, - 47, - 53, - 59, - 64, - 66, - 68, - 70, - 70 ],
	elbow: [ 14, 18, 24, 48, 86, 90, 93, 94, 94, 94, 94, 94, 94 ],
	pump: [ 0, 3, 7, 10, 8, 10, 13, 17, 21, 23, 23, 23, 23 ],							// elbow closes in front and opens behind
	out: [ 9, 9, 9, 10, 12, 13, 13, 13, 13, 13, 13, 13, 13 ],
	across: [ 6, 8, 10, 14, 24, 24, 22, 19, 16, 14, 14, 14, 14 ],						// forearms swing towards the middle
	curl: [ 26, 28, 30, 36, 46, 50, 54, 50, 40, 34, 34, 34, 34 ]
};

export const KEYS = Object.keys( ROWS );
export const G = Object.freeze( Object.fromEntries( KEYS.map( ( k, i ) => [ k, i ] ) ) );
/** Speeds and rows as one table; tools/tune-steps.mjs tries other values in it. */
export const AT = SPEED, TABLE = Float64Array.from( SPEED.flatMap( ( _, j ) => KEYS.map( ( k ) => ROWS[ k ][ j ] ) ) ), W = KEYS.length;

/** Fill `out` with every row at a speed. */
export function gaitAt( out, speed ) {

	let j = 0;
	while ( j < SPEED.length - 2 && speed > SPEED[ j + 1 ] ) j ++;
	const t = Math.min( 1, Math.max( 0, ( speed - SPEED[ j ] ) / ( SPEED[ j + 1 ] - SPEED[ j ] ) ) );
	for ( let i = 0; i < W; i ++ ) out[ i ] = TABLE[ j * W + i ] * ( 1 - t ) + TABLE[ ( j + 1 ) * W + i ] * t;
	return out;

}

/** Leg paths through the air that are not part of a stride, by LEAD and TRAIL: share of air time and angle for thigh and knee. */
export const AIR_PATH = Object.freeze( [
	null,
	{ hipUp: 82, hipUpAt: .42, kneeUp: 100, kneeUpAt: .34, kneeMid: 62, kneeMidAt: .66, toesUp: 4 },
	{ hipUp: 48, hipUpAt: .82, kneeUp: 92, kneeUpAt: .42, kneeMid: 84, kneeMidAt: .70, toesUp: - 14 }
] );

/** Limits of the joints, for everything that moves. */
export const LIMIT = Object.freeze( { hip: [ - 32, 128 ], spread: [ - 28, 52 ], hipTwist: [ - 45, 60 ], knee: [ 1, 152 ], ankle: [ - 58, 34 ], toe: [ - 20, 62 ], elbow: [ 3, 148 ], shoulder: [ - 82, 178 ] } );
