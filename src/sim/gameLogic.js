// Logic: the rules. One run: the runner on the course, what happens when they touch something, and the score. Data in, transformation, data out:
// every function takes GameData, reads Balance, and allocates nothing.
import {
	BODY_LEGS, CHASE, GAME, KIND_ACT, KIND_D, KIND_POINTS, KIND_POWER, KIND_STEP, KIND_VAULT, KIND_W, KIND_Y0, KIND_Y1, LANES, PASS, POWER, POWER_TIME, RUN, RUNNER, SPRING, WATCHMAN
} from './balance.js';
import { ACT, COIN, CUE, EVENT, FLAG, KEY, MODE, STATE } from './gameData.js';
import { blendBody, crashBody, hold, isFree, jump, placeBody, rememberBody, slide, stumble, tickBody, vault } from './bodyLogic.js';
import { groundAt, haltTraffic, layCourse, listThings, moveThings, startCourse, topOf } from './courseLogic.js';
import { startRoute } from './routeLogic.js';
import { appear, arrive, chase, cue, seize, startWatchman, tickWatchman } from './watchmanLogic.js';
import { emit } from './events.js';

const ME = RUNNER, L = BODY_LEGS[ RUNNER ], STEP = L.step;
const underRunner = ( gd, b, x, z, y ) => groundAt( gd, x, z, y );

export const distance = ( gd ) => Math.max( 0, - gd.body.z[ ME ] - GAME.origin );
export const score = ( gd ) => Math.floor( gd.points );
/** What a metre, a coin or an obstacle is worth at the moment. */
export const worth = ( gd ) => gd.flow * ( gd.power[ POWER.DOUBLE ] > 0 ? 2 : 1 );

/** Everything back to the beginning, with the line that belongs to this seed. */
export function resetGame( gd, seed ) {

	gd.seed = seed;
	gd.state = STATE.READY;
	gd.lane = gd.before = 1;
	gd.key = KEY.NONE; gd.keyAge = 9;
	gd.rest = gd.time = gd.points = gd.streak = gd.cleared = gd.coins = gd.shaky = 0;
	gd.flow = 1;
	gd.power.fill( 0 );
	gd.vaulting = - 1;
	gd.caught = false;
	gd.eventHead = 0;
	startRoute( gd, seed );
	startCourse( gd, seed );
	startWatchman( gd );
	layCourse( gd, GAME.origin );
	placeBody( gd.body, ME, LANES[ 1 ], groundAt( gd, 0, - GAME.origin, 0 ), - GAME.origin );
	placeBody( gd.body, WATCHMAN, 0, 0, 0 );
	rememberBody( gd.was, gd.body, ME );
	showBetween( gd, 1 );

}

/** Off they go, with somebody shouting behind them. */
export function startRun( gd ) {

	if ( gd.state !== STATE.READY ) return;
	gd.state = STATE.RUN;
	gd.shaky = CHASE.start;
	appear( gd, CHASE.first, 3 );
	emit( gd, EVENT.START );

}

/** A key goes down. Sideways at once; up and down are remembered for a moment if they cannot be done yet. */
export function pressKey( gd, key ) {

	if ( gd.state !== STATE.RUN || gd.body.act[ ME ] >= ACT.FALL ) return;
	if ( key === KEY.UP || key === KEY.DOWN ) { gd.key = key; gd.keyAge = 0; return; }
	const to = gd.lane + ( key === KEY.LEFT ? - 1 : 1 );
	if ( to < 0 || to >= LANES.length ) return;
	gd.before = gd.lane;
	gd.lane = to;
	gd.body.lane[ ME ] = LANES[ to ];

}

/** Let any time pass, in fixed steps. */
export function updateGame( gd, dt ) {

	gd.rest = Math.min( gd.rest + dt, .1 );
	while ( gd.rest >= STEP - 1e-9 ) { gd.rest -= STEP; rememberBody( gd.was, gd.body, ME ); tick( gd, STEP ); }
	showBetween( gd, Math.max( 0, gd.rest / STEP ) );

}

/** Pictures come at any moment, steps do not: show what lies between the last two, k of the way. */
function showBetween( gd, k ) {

	blendBody( gd.view, gd.was, gd.body, ME, k, STEP );
	blendBody( gd.view, gd.was, gd.body, WATCHMAN, k, STEP );

}

function tick( gd, h ) {

	const { body: B, power } = gd, act = B.act[ ME ], running = gd.state === STATE.RUN;
	for ( let i = 0; i < power.length; i ++ ) power[ i ] = Math.max( 0, power[ i ] - h );
	if ( running ) { gd.time += h; gd.points += Math.max( 0, - B.vz[ ME ] ) * h * worth( gd ); }
	B.goal[ ME ] = running ? GAME.speed( distance( gd ) ) : 0;
	gd.shaky = Math.max( 0, gd.shaky - h );
	gd.keyAge += h;
	if ( running && gd.key !== KEY.NONE ) useKey( gd );

	const falling = B.vy[ ME ];
	tickBody( B, ME, L, h, underRunner, gd );
	if ( act === ACT.AIR && B.act[ ME ] !== ACT.AIR ) emit( gd, EVENT.LAND, - falling );
	if ( B.act[ ME ] !== ACT.VAULT ) gd.vaulting = - 1;

	const s = - B.z[ ME ];
	if ( gd.caught ) haltTraffic( gd, B.x[ ME ], B.z[ ME ] );
	moveThings( gd, s, h );
	if ( B.act[ ME ] < ACT.FALL ) touch( gd );
	if ( gd.thingsStale ) listThings( gd );
	tickWatchman( gd, h );
	if ( gd.state === STATE.RUN || gd.caught && act === ACT.CAUGHT ) collect( gd, h );
	layCourse( gd, s );

}

/** Up and down, as soon as it can be done. */
function useKey( gd ) {

	const { body: B } = gd, act = B.act[ ME ], free = isFree( B, ME ), spring = gd.power[ POWER.SPRING ] > 0;
	if ( gd.key === KEY.UP && ( free || act === ACT.SLIDE ) ) {

		// Close in front of something waist-high there is no height left to gain: hands down and over.
		const v = - B.vz[ ME ], near = free && ! spring ? findVault( gd, v * GAME.vaultTo ) : - 1;
		if ( near >= 0 && gd.edge > v * GAME.vaultFrom ) {

			const over = gd.thingY[ near ] + KIND_Y1[ gd.thingKind[ near ] ] - B.y[ ME ];
			vault( B, ME, L, over, gd.edge );
			cue( gd, CUE.VAULT, over, gd.edge );
			gd.vaulting = near;
			emit( gd, EVENT.VAULT );

		} else {

			const height = spring ? ( B.y[ ME ] > 2 ? SPRING.roof : SPRING.ground ) : RUN.jumpHeight;
			jump( B, ME, L, height );
			cue( gd, CUE.JUMP, height );
			emit( gd, EVENT.JUMP );

		}
		gd.key = KEY.NONE;

	} else if ( gd.key === KEY.DOWN && slide( B, ME, L ) ) { gd.key = KEY.NONE; cue( gd, CUE.SLIDE ); emit( gd, EVENT.SLIDE ); }
	if ( gd.keyAge > GAME.buffer ) gd.key = KEY.NONE;

}

/** Nearest thing in the runner's way that can be vaulted, or -1; how far off its edge is goes to `edge`. */
function findVault( gd, reach ) {

	const { live, liveCount, thingKind, thingX, thingY, thingZ, body: B } = gd, x = B.x[ ME ], y = B.y[ ME ], z = B.z[ ME ];
	let best = - 1, edge = 1e9;
	for ( let j = 0; j < liveCount; j ++ ) {

		const i = live[ j ], k = thingKind[ i ], d = z - ( thingZ[ i ] + KIND_D[ k ] );
		if ( ! KIND_VAULT[ k ] || d < .1 || d > reach || d > edge || Math.abs( x - thingX[ i ] ) > KIND_W[ k ] || Math.abs( y - thingY[ i ] ) > .5 ) continue;
		edge = d; best = i;

	}
	gd.edge = edge;
	return best;

}

/** Everything the runner overlaps, passes, or brushes past. The first thing they run into decides what becomes of them. */
function touch( gd ) {

	const { live, liveCount, thingKind, thingX, thingY, thingZ, thingV, thingFlags: flags, body: B } = gd;
	const x = B.x[ ME ], y = B.y[ ME ], z = B.z[ ME ], top = y + ( B.act[ ME ] === ACT.SLIDE && B.t[ ME ] > .10 ? GAME.low : GAME.tall );
	let hit = false;
	for ( let j = 0; j < liveCount && ! hit; j ++ ) {

		const i = live[ j ], k = thingKind[ i ], dz = thingZ[ i ] - z, near = KIND_D[ k ] + GAME.halfDepth;
		// Past it: that counts once.
		if ( dz > near ) { if ( ! ( flags[ i ] & FLAG.PASSED ) ) pass( gd, i, dz - near, Math.abs( x - thingX[ i ] ) ); continue; }
		if ( dz < - near ) continue;
		const act = KIND_ACT[ k ], dx = Math.abs( x - thingX[ i ] ) - KIND_W[ k ] - GAME.halfWidth;
		if ( act === PASS.TAKE ) { if ( dx < 0 && y < thingY[ i ] + KIND_Y1[ k ] && top > thingY[ i ] + KIND_Y0[ k ] ) take( gd, i ); continue; }
		if ( dx > 0 ) { if ( dx < GAME.near ) flags[ i ] |= FLAG.CLOSE; continue; }
		if ( flags[ i ] & FLAG.HIT || i === gd.vaulting ) continue;
		const step = KIND_STEP[ k ], hi = step ? topOf( gd, i, z ) : thingY[ i ] + KIND_Y1[ k ];
		if ( top <= thingY[ i ] + KIND_Y0[ k ] || y >= hi - ( step ? GAME.climb : .16 ) ) continue;
		// How far past its near face they are, and how much of it is still to come. Someone who moves over just as the end goes by gets away with it.
		const front = thingZ[ i ] + near - z, back = z - ( thingZ[ i ] - near );
		if ( front > .6 && back < .7 && dx > - .5 ) continue;
		hit = true;
		// From the side, or only a corner of it: pushed back to where they came from. Low things catch the feet of someone nearly over them.
		if ( front > .6 || Math.abs( B.vx[ ME ] ) > .6 && dx > - .26 ) bump( gd, gd.before );
		else { flags[ i ] |= FLAG.HIT; if ( act === PASS.OVER && y > hi - .50 ) trip( gd ); else crash( gd, i ); }

	}

}

/** Thing i now lies behind the runner, by `far` metres and `aside` metres from its middle. */
function pass( gd, i, far, aside ) {

	const k = gd.thingKind[ i ], flags = gd.thingFlags[ i ];
	gd.thingFlags[ i ] = flags | FLAG.PASSED;
	if ( far >= 1 || flags & FLAG.HIT ) return;
	if ( KIND_POINTS[ k ] && aside < KIND_W[ k ] + .15 ) clear( gd, KIND_POINTS[ k ], EVENT.CLEAR );
	else if ( flags & FLAG.CLOSE && KIND_ACT[ k ] === PASS.AROUND && gd.thingV[ i ] > 5 ) clear( gd, 30, EVENT.NEAR );

}

function take( gd, i ) {

	const power = KIND_POWER[ gd.thingKind[ i ] ];
	gd.thingKind[ i ] = - 1;
	gd.thingsStale = true;
	gd.power[ power ] = POWER_TIME[ power ];
	emit( gd, EVENT.POWER, power );

}

/** Coins within reach; with the magnet, every coin near by comes flying. */
function collect( gd, h ) {

	const { coinLive, coinCount, coinState, coinX, coinY, coinZ, body: B } = gd, x = B.x[ ME ], y = B.y[ ME ] + ( B.act[ ME ] === ACT.SLIDE ? .5 : GAME.coinHeight ), z = B.z[ ME ], pull = gd.power[ POWER.MAGNET ] > 0;
	let n = 0;
	for ( let j = 0; j < coinCount; j ++ ) {

		const i = coinLive[ j ];
		let dx = x - coinX[ i ], dy = y - coinY[ i ], dz = z - coinZ[ i ];
		if ( pull && coinState[ i ] === COIN.THERE && dz > - 1.5 && dz < 13 ) coinState[ i ] = COIN.DRAWN;
		if ( coinState[ i ] === COIN.DRAWN ) {

			const far = Math.hypot( dx, dy, dz ), step = Math.min( far, ( 14 - B.vz[ ME ] * ( dz < 0 ? 1.3 : .2 ) ) * h );
			if ( far > 1e-6 ) { coinX[ i ] += dx / far * step; coinY[ i ] += dy / far * step; coinZ[ i ] += dz / far * step; }
			dx = x - coinX[ i ]; dy = y - coinY[ i ]; dz = z - coinZ[ i ];

		}
		if ( Math.abs( dz ) > .7 || Math.abs( dx ) > GAME.coinReach || Math.abs( dy ) > 1.25 ) { coinLive[ n ++ ] = i; continue; }
		gd.coins ++;
		gd.points += GAME.coinPoints * worth( gd );
		emit( gd, EVENT.COIN, gd.coins, coinX[ i ], coinZ[ i ] );
		coinState[ i ] = COIN.NONE;

	}
	gd.coinCount = n;

}

function clear( gd, points, event ) {

	gd.cleared ++;
	gd.streak ++;
	const flow = Math.min( GAME.flowMax, 1 + Math.floor( gd.streak / GAME.flowStep ) );
	if ( flow > gd.flow ) emit( gd, EVENT.FLOW, flow );
	gd.flow = flow;
	gd.points += points * worth( gd );
	emit( gd, event, points * worth( gd ) );

}

/** Off balance, and the watchman comes up. The second time in a row they are caught. */
export function trip( gd ) {

	gd.streak = 0; gd.flow = 1;
	if ( gd.shaky > 0 && gd.shaky < GAME.unsteady - .6 ) { gd.caught = true; gd.behind = GAME.lookBack; hold( gd.body, ME ); seize( gd ); emit( gd, EVENT.CAUGHT ); endRun( gd ); return; }
	gd.shaky = GAME.unsteady;
	stumble( gd.body, ME, L );
	chase( gd );
	emit( gd, EVENT.STUMBLE );

}

/** Ran sideways into something: back to where there was room. */
function bump( gd, lane ) {

	const { body: B } = gd;
	gd.lane = lane;
	B.lane[ ME ] = LANES[ lane ];
	B.vx[ ME ] = Math.sign( LANES[ lane ] - B.x[ ME ] ) * 9;
	trip( gd );

}

function crash( gd, i ) {

	const { body: B } = gd;
	// Not into it.
	B.z[ ME ] = Math.max( B.z[ ME ], gd.thingZ[ i ] + KIND_D[ gd.thingKind[ i ] ] + .30 );
	crashBody( B, ME, L );
	if ( gd.thingV[ i ] > 0 && - B.z[ ME ] > gd.thingWake[ i ] ) B.vz[ ME ] += gd.thingV[ i ] * .55;
	else arrive( gd );
	endRun( gd );

}

function endRun( gd ) { gd.state = STATE.OVER; gd.key = KEY.NONE; emit( gd, EVENT.CRASH ); }

export const isChased = ( gd ) => gd.chaseMode !== MODE.AWAY;
