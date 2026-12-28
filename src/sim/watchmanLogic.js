// Logic: the watchman runs after whoever tags the trains. Behind them for the first seconds and again after every stumble; whoever stumbles while they
// are close is caught. They run the same way with the same legs (bodyLogic.js), a moment later: over, under and across where the runner went.
import { BODY_LEGS, CHASE, GAME, KIND_ACT, KIND_D, KIND_STEP, KIND_W, KIND_Y1, LANES, MAX, PASS, RUN, RUNNER, WATCHMAN } from './balance.js';
import { CUE, EVENT, MODE, STATE } from './gameData.js';
import { jump, placeBody, rememberBody, slide, tickBody, vault } from './bodyLogic.js';
import { groundAt, topOf } from './courseLogic.js';
import { emit } from './events.js';

const HE = WATCHMAN, ME = RUNNER, L = BODY_LEGS[ WATCHMAN ];
const underHim = ( gd, b, x, z, y ) => Math.max( groundAt( gd, x, z, y ), gd.chaseFloat );

export function startWatchman( gd ) {

	gd.chaseMode = MODE.AWAY;
	gd.chaseFloat = - 99;
	gd.cueHead = gd.cueRead = 0;
	gd.chaseSide = 1;
	gd.chaseLane = 1;
	gd.chaseGap = 99;
	gd.chaseWant = CHASE.close;
	gd.chaseAge = gd.chaseSerial = gd.chaseNear = gd.chaseTurn = 0;

}

/** What the runner did, and where. Written all the time, read when somebody is behind them. */
export function cue( gd, what, height = 0, ahead = 0 ) {

	const i = gd.cueHead ++ & MAX.cues - 1;
	gd.cueZ[ i ] = gd.body.z[ ME ]; gd.cueWhat[ i ] = what; gd.cueHeight[ i ] = height; gd.cueAhead[ i ] = ahead;

}

/** Is there room for them in a lane, from `before` metres in front to `after` behind them, and until things that move have come by? */
function hasRoom( gd, x, z, y, before, after ) {

	const { live, liveCount, thingKind, thingX, thingY, thingZ, thingV, thingWake, body: B } = gd, s = - B.z[ ME ], v = Math.max( - B.vz[ HE ], 4 );
	let room = true;
	for ( let j = 0; j < liveCount && room; j ++ ) {

		const i = live[ j ], k = thingKind[ i ], d = thingZ[ i ] - z;
		if ( KIND_ACT[ k ] !== PASS.AROUND || Math.abs( x - thingX[ i ] ) > KIND_W[ k ] + CHASE.half || d > KIND_D[ k ] + after ) continue;
		const come = s > thingWake[ i ] ? thingV[ i ] : 0;
		if ( d < - KIND_D[ k ] - before - come * before / v ) continue;
		room = y >= ( KIND_STEP[ k ] ? topOf( gd, i, z ) - GAME.climb : thingY[ i ] + KIND_Y1[ k ] - .16 );

	}
	return room;

}

/** Come up from behind. The place is out of the picture: behind the camera. */
export function appear( gd, gap, speed ) {

	const { body: B, was } = gd, z = B.z[ ME ] + gap;
	// To the side the runner has more room on.
	gd.chaseLane = gd.lane;
	gd.chaseSide = gd.lane === 0 ? 1 : gd.lane === 2 ? - 1 : gd.chaseSide;
	const x = LANES[ gd.lane ] + gd.chaseSide * CHASE.beside, there = groundAt( gd, x, z, B.y[ ME ] + 1 );
	gd.chaseFloat = there < B.ground[ ME ] - .8 ? B.ground[ ME ] : - 99;
	placeBody( B, HE, x, Math.max( there, gd.chaseFloat ), z );
	B.vz[ HE ] = - speed;
	gd.chaseGap = gap;
	gd.chaseAge = 0;
	gd.chaseSerial ++;
	gd.chaseMode = MODE.CHASE;
	// What was done behind them is no business of theirs any more.
	gd.cueRead = Math.max( gd.cueRead, gd.cueHead - MAX.cues );
	while ( gd.cueRead < gd.cueHead && gd.cueZ[ gd.cueRead & MAX.cues - 1 ] > z ) gd.cueRead ++;
	rememberBody( was, B, HE );

}

/** The runner is off balance: after them. */
export function chase( gd ) {

	if ( gd.chaseMode === MODE.AWAY ) appear( gd, CHASE.from, - gd.body.vz[ ME ] + 6 );
	else if ( gd.chaseMode === MODE.LEAVE ) gd.chaseMode = MODE.CHASE;

}

/** They cannot follow, and if that is before the time was up, a stumble is no danger any more. */
function shaken( gd ) {

	if ( gd.chaseMode === MODE.CHASE ) { gd.chaseMode = MODE.LEAVE; gd.chaseWant = Math.max( gd.chaseWant, gd.chaseGap ); }
	if ( gd.shaky > 0 && gd.state === STATE.RUN ) { gd.shaky = 0; emit( gd, EVENT.AWAY ); }

}

/** The runner is held. */
export function seize( gd ) { if ( gd.chaseMode === MODE.AWAY ) chase( gd ); gd.chaseMode = MODE.CATCH; }

/** The runner lies on the ground: come up to them and stand over them, if there is a way there. */
export function arrive( gd ) {

	if ( gd.chaseMode === MODE.AWAY ) {

		const z = gd.body.z[ ME ];
		let gap = 0;
		for ( let d = 6.5; d > 4 && ! gap; d -- ) if ( isClear( gd, gd.body.x[ ME ], z, z + d ) ) gap = d;
		if ( ! gap ) return;
		appear( gd, gap, CHASE.walkup );

	}
	gd.chaseMode = MODE.STAND;

}

/** Nothing at all lies between two places in a lane. */
function isClear( gd, x, z0, z1 ) {

	const { live, liveCount, thingKind, thingX, thingZ } = gd;
	let clear = true;
	for ( let j = 0; j < liveCount && clear; j ++ ) {

		const i = live[ j ], k = thingKind[ i ];
		clear = KIND_ACT[ k ] === PASS.TAKE || KIND_STEP[ k ] === 1 || Math.abs( x - thingX[ i ] ) >= KIND_W[ k ] + 1 || thingZ[ i ] + KIND_D[ k ] <= z0 + .4 || thingZ[ i ] - KIND_D[ k ] >= z1 + .4;

	}
	return clear;

}

export function tickWatchman( gd, h ) {

	if ( gd.chaseMode === MODE.AWAY ) { gd.chaseNear = 0; return; }
	const { body: B } = gd, chasing = gd.chaseMode === MODE.CHASE;
	rememberBody( gd.was, B, HE );
	gd.chaseAge += h;
	gd.chaseGap = B.z[ HE ] - B.z[ ME ];
	if ( gd.chaseFloat > - 99 && ( gd.chaseGap < 3.4 || groundAt( gd, B.x[ HE ], B.z[ HE ], B.y[ HE ] ) > gd.chaseFloat - .3 ) ) gd.chaseFloat = - 99;

	// How close: at the heels for as long as a stumble would be the end, then further and further back.
	if ( chasing ) {

		gd.chaseWant = gd.shaky > CHASE.letGo ? CHASE.close : Math.min( gd.chaseWant + CHASE.fallBack * h, 99 );
		if ( gd.shaky <= 0 ) gd.chaseMode = MODE.LEAVE;

	} else if ( gd.chaseMode === MODE.LEAVE ) gd.chaseWant += CHASE.fallBack * 1.6 * h;
	else gd.chaseWant = gd.chaseMode === MODE.CATCH ? CHASE.arm : CHASE.over;
	if ( gd.chaseMode === MODE.LEAVE && gd.chaseGap > CHASE.gone ) { gd.chaseMode = MODE.AWAY; gd.chaseNear = 0; return; }
	const pull = ( gd.chaseGap - gd.chaseWant ) * CHASE.pull;
	B.goal[ HE ] = gd.chaseMode === MODE.STAND ? Math.min( CHASE.walkup, Math.max( 0, pull ) ) : Math.max( 0, - B.vz[ ME ] + Math.max( - 5, Math.min( CHASE.quicker, pull ) ) );
	gd.chaseNear += ( Math.min( 1, Math.max( 0, ( 4.2 - gd.chaseGap ) / 2 ) ) - gd.chaseNear ) * ( 1 - Math.exp( - h * 5 ) );

	// Across: with the runner, as soon as there is room; away from the side they last went to.
	const z = B.z[ HE ], y = B.y[ HE ];
	if ( gd.chaseLane !== gd.lane && hasRoom( gd, LANES[ gd.lane ] + gd.chaseSide * .2, z, y, .5, .5 ) ) {

		gd.chaseSide = gd.lane === 0 ? 1 : gd.lane === 2 ? - 1 : Math.sign( gd.chaseLane - gd.lane );
		gd.chaseLane = gd.lane;

	}
	B.lane[ HE ] = LANES[ gd.chaseLane ] + gd.chaseSide * ( gd.chaseMode === MODE.CATCH ? CHASE.hold : gd.chaseMode === MODE.STAND ? CHASE.stand : CHASE.beside );
	// Something solid in front that the runner has got round: they pull up short of it.
	if ( chasing && ! hasRoom( gd, B.x[ HE ], z, y, - B.vz[ ME ] * .10, - .2 ) ) { shaken( gd ); gd.chaseWant = gd.chaseGap + 6; B.goal[ HE ] = 0; }

	follow( gd, z );
	tickBody( B, HE, L, h, underHim, gd );
	// Standing, they turn towards the one on the ground.
	if ( gd.chaseMode === MODE.STAND && - B.vz[ HE ] < 1.5 ) gd.chaseTurn += ( Math.atan2( B.x[ HE ] - B.x[ ME ], Math.max( .2, B.z[ HE ] - B.z[ ME ] + .1 ) ) * .85 - gd.chaseTurn ) * ( 1 - Math.exp( - h * 6 ) );
	else gd.chaseTurn = 0;
	if ( gd.chaseTurn ) B.yaw[ HE ] = gd.chaseTurn;

}

/** Over and under where the runner went over and under. */
function follow( gd, z ) {

	const { body: B, cueZ, cueWhat, cueHeight, cueAhead } = gd;
	while ( gd.cueRead < gd.cueHead && cueZ[ gd.cueRead & MAX.cues - 1 ] >= z ) {

		const i = gd.cueRead ++ & MAX.cues - 1, what = cueWhat[ i ], height = cueHeight[ i ];
		if ( gd.chaseMode === MODE.LEAVE && gd.chaseGap > 4 ) continue;
		if ( what === CUE.JUMP && height > CHASE.reach ) shaken( gd );
		else if ( what === CUE.JUMP ) jump( B, HE, L, height );
		else if ( what === CUE.SLIDE ) slide( B, HE, L );
		else if ( ! vault( B, HE, L, height, cueAhead[ i ] ) ) jump( B, HE, L, RUN.jumpHeight );

	}

}
