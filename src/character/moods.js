// What a face looks like when: plain numbers, one row per mood. The shapes themselves are made in tools/gen/human/express.py.
/** Blend shapes in the person's file. The lids have two, because they turn about the ball instead of going straight. */
export const SHAPES = Object.freeze( [ 'half', 'shut', 'open', 'wide', 'smile', 'round', 'up', 'knit' ] );
/** What a mood is made of. LIDS: 0 as when resting, 1 shut, below 0 wide open. */
export const F = Object.freeze( { LIDS: 0, OPEN: 1, WIDE: 2, SMILE: 3, ROUND: 4, UP: 5, KNIT: 6 } ), NF = 7;

const m = ( lids, open, wide, smile, round, up, knit ) => Float64Array.of( lids, open, wide, smile, round, up, knit );
export const MOOD = Object.freeze( {
	CALM: m( .02, 0, 0, .10, 0, 0, 0 ),
	RUN: m( .12, .05, .06, 0, 0, 0, .34 ),					// eyes narrowed against the wind
	SPRINT: m( .17, .12, .26, 0, 0, 0, .62 ),
	AIR: m( - .22, .24, 0, .12, .10, .75, 0 ),
	LAND: m( .30, .08, .55, 0, 0, 0, .55 ),
	SLIDE: m( .30, .06, .72, 0, 0, 0, .80 ),
	VAULT: m( .14, .06, .48, 0, 0, 0, .60 ),
	TRIP: m( - .30, .62, .10, 0, .22, 1, 0 ),				// startled, then
	SAVE: m( .16, .20, .75, 0, 0, .15, .70 ),				// getting it back
	HIT: m( 1, .16, 1, 0, 0, 0, 1 ),
	DOWN: m( .55, .26, .10, 0, 0, .20, .45 ),
	HELD: m( - .34, .70, .15, 0, 0, 1, 0 ),
	SPENT: m( .26, .34, 0, 0, 0, .35, .25 ),
	JOY: m( .18, .05, 0, 1, 0, .40, 0 ),
	ALARM: m( - .30, .30, .20, 0, 0, .95, .10 ),
	ANGRY: m( .10, .04, .22, 0, 0, 0, 1 )
} );

/** What is shouted, in time with the sounds (tools/gen/sound.py). Rows of: seconds, then a mood. */
const line = ( ...rows ) => Object.freeze( { n: rows.length, span: rows[ rows.length - 1 ][ 0 ], k: Float64Array.from( rows.flat() ) } );
export const SAY = Object.freeze( {
	oi: line( [ 0, .05, .30, 0, 0, .8, 0, .9 ], [ .07, 0, .66, 0, 0, 1, 0, 1 ], [ .22, 0, .74, .10, 0, .75, 0, 1 ], [ .34, .05, .44, .80, 0, .05, 0, 1 ], [ .50, .08, .28, .90, 0, 0, 0, 1 ], [ .66, .10, .05, .30, 0, 0, 0, 1 ] ),
	hey: line( [ 0, .05, .25, .30, 0, 0, .2, .8 ], [ .08, - .10, .70, .55, 0, 0, .3, .9 ], [ .24, 0, .62, .75, 0, 0, .1, 1 ], [ .42, .06, .30, .95, 0, 0, 0, 1 ], [ .60, .10, .05, .30, 0, 0, 0, 1 ] ),
	whistle: line( [ 0, .20, .04, 0, 0, .85, 0, .8 ], [ .16, .22, .04, 0, 0, 1, 0, .9 ], [ .24, .18, .06, 0, 0, .8, 0, .8 ], [ .84, .24, .04, 0, 0, 1, 0, .9 ], [ .96, .12, .04, .1, 0, .2, 0, .8 ] ),
	whistle_short: line( [ 0, .20, .04, 0, 0, .85, 0, .8 ], [ .28, .24, .04, 0, 0, 1, 0, .9 ], [ .40, .12, .04, .1, 0, .2, 0, .8 ] )
} );
