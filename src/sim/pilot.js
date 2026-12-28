// Plays by itself: follows the way through that the course was laid out along. Used by the tests, by the capture tools and for ?pilot.
import { KIND_ACT, KIND_D, KIND_POINTS, KIND_STEP, KIND_W, KIND_Y1, LANES, MAX, PASS, RUN, RUNNER } from './balance.js';
import { ACT, KEY } from './gameData.js';
import { topOf } from './courseLogic.js';
import { pressKey } from './gameLogic.js';

export function pilot( gd ) {

	const { body: B, live, liveCount, thingKind, thingX, thingY, thingZ } = gd, x = B.x[ RUNNER ], y = B.y[ RUNNER ], z = B.z[ RUNNER ], vy = B.vy[ RUNNER ], doing = B.act[ RUNNER ], s = - z, v = Math.max( 3, - B.vz[ RUNNER ] );
	if ( gd.wayNext < gd.wayFrom ) gd.wayNext = gd.wayFrom;
	while ( gd.wayNext < gd.wayTo && ! ( gd.wayS[ gd.wayNext & MAX.ways - 1 ] > s - .3 ) ) gd.wayNext ++;
	if ( gd.wayNext === gd.wayTo || gd.key ) return;
	const row = gd.wayNext & MAX.ways - 1, at = gd.wayS[ row ], lane = gd.wayLane[ row ], act = gd.wayAct[ row ];
	if ( gd.lane !== lane ) {

		// Is there room beside them, now and until they are over there? And is it time?
		const over = gd.lane + Math.sign( lane - gd.lane );
		let room = true;
		for ( let j = 0; j < liveCount && room; j ++ ) {

			const i = live[ j ], k = thingKind[ i ], d = KIND_D[ k ], q = - thingZ[ i ] - s;
			if ( KIND_ACT[ k ] === PASS.TAKE || Math.abs( thingX[ i ] - LANES[ over ] ) > KIND_W[ k ] + .3 || q + d < - .5 || q - d > v * .32 ) continue;
			if ( KIND_STEP[ k ] ? topOf( gd, i, z - Math.max( 0, q - d ) ) > y + .5 : KIND_ACT[ k ] !== PASS.UNDER && thingY[ i ] + KIND_Y1[ k ] > y + .1 ) room = false;

		}
		if ( room && Math.abs( x - LANES[ gd.lane ] ) < .5 && at - s < v * .75 ) pressKey( gd, lane < gd.lane ? KEY.LEFT : KEY.RIGHT );
		return;

	}
	const flying = doing === ACT.AIR;
	if ( act < 0 || doing !== ACT.RUN && doing !== ACT.SLIDE && ! flying ) return;
	if ( act === PASS.LEAP ) { if ( doing === ACT.RUN && at - s < v * .13 ) pressKey( gd, KEY.UP ); return; }
	// The nearest thing in the way here: trolleys do not wait where they were put.
	let near = 1e9, next = - 1;
	for ( let j = 0; j < liveCount; j ++ ) {

		const i = live[ j ], k = thingKind[ i ], q = - thingZ[ i ] - s - KIND_D[ k ];
		if ( KIND_POINTS[ k ] && Math.abs( thingX[ i ] - LANES[ lane ] ) < .1 && ( flying || Math.abs( thingY[ i ] - y ) < .6 ) && q > - .1 && q < near ) { near = q; next = KIND_ACT[ k ]; }

	}
	if ( next < 0 ) return;
	// Still up from the last jump: dive, and slide on from there.
	if ( doing !== ACT.SLIDE && next === PASS.UNDER && near < v * ( flying ? .12 + Math.sqrt( Math.max( 0, y ) ) * .16 : .22 ) ) pressKey( gd, KEY.DOWN );
	if ( next !== PASS.OVER ) return;
	if ( ! flying ) { if ( near < v * .27 ) pressKey( gd, KEY.UP ); return; }
	// Coming down just in front of it, or on it: get down sooner and jump again.
	const t = near / v, there = y + vy * t - RUN.gravity * t * t / 2;
	if ( vy < 4 && there < 1.1 && B.left[ RUNNER ] > t - .16 && t > .20 + y / 14 ) pressKey( gd, KEY.DOWN );

}
