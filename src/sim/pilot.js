// Plays by itself: follows the way through that the course was laid out along. Used by the tests, by the capture tools and behind the title.
import { ACT, R } from './runner.js';
import { LANES, PASS, RUN, THINGS } from './balance.js';
import { MAX } from './course.js';
import { KEY } from './game.js';

export function pilot( g ) {

	const S = g.runner.s, C = g.course, s = - S[ R.Z ], y = S[ R.Y ], v = Math.max( 3, - S[ R.VZ ] ), row = C.rows.find( ( r ) => r[ 0 ] > s - .3 );
	if ( ! row || g.key ) return;
	const [ at, lane, act ] = row;
	if ( g.lane !== lane ) {

		// Is there room beside them, now and until they are over there? And is it time?
		const over = g.lane + Math.sign( lane - g.lane );
		let room = true;
		for ( let i = 0; i < MAX && room; i ++ ) {

			if ( C.kind[ i ] < 0 ) continue;
			const T = THINGS[ C.kind[ i ] ], q = - C.z[ i ] - s;
			if ( T.act === PASS.TAKE || Math.abs( C.x[ i ] - LANES[ over ] ) > T.w + .3 || q + T.d < - .5 || q - T.d > v * .32 ) continue;
			if ( T.step ? C.top( i, S[ R.Z ] - Math.max( 0, q - T.d ) ) > y + .5 : T.act !== PASS.UNDER && C.y[ i ] + T.y1 > y + .1 ) room = false;

		}
		if ( room && Math.abs( S[ R.X ] - LANES[ g.lane ] ) < .5 && at - s < v * .75 ) g.press( lane < g.lane ? KEY.LEFT : KEY.RIGHT );
		return;

	}
	const flying = S[ R.ACT ] === ACT.AIR;
	if ( act < 0 || S[ R.ACT ] !== ACT.RUN && S[ R.ACT ] !== ACT.SLIDE && ! flying ) return;
	if ( act === PASS.LEAP ) { if ( S[ R.ACT ] === ACT.RUN && at - s < v * .13 ) g.press( KEY.UP ); return; }
	// The nearest thing in the way here: trolleys do not wait where they were put.
	let near = 1e9, next = null;
	for ( let i = 0; i < MAX; i ++ ) {

		if ( C.kind[ i ] < 0 ) continue;
		const T = THINGS[ C.kind[ i ] ], q = - C.z[ i ] - s - T.d;
		if ( T.points && Math.abs( C.x[ i ] - LANES[ lane ] ) < .1 && ( flying || Math.abs( C.y[ i ] - y ) < .6 ) && q > - .1 && q < near ) { near = q; next = T; }

	}
	if ( ! next ) return;
	// Still up from the last jump: dive, and slide on from there.
	if ( S[ R.ACT ] !== ACT.SLIDE && next.act === PASS.UNDER && near < v * ( flying ? .12 + Math.sqrt( Math.max( 0, y ) ) * .16 : .22 ) ) g.press( KEY.DOWN );
	if ( next.act !== PASS.OVER ) return;
	if ( ! flying ) { if ( near < v * .27 ) g.press( KEY.UP ); return; }
	// Coming down just in front of it, or on it: get down sooner and jump again.
	const t = near / v, there = y + S[ R.VY ] * t - RUN.gravity * t * t / 2;
	if ( S[ R.VY ] < 4 && there < 1.1 && S[ R.LEFT ] > t - .16 && t > .20 + y / 14 ) g.press( KEY.DOWN );

}
