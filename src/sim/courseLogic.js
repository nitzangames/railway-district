// Logic: what stands, moves and hangs on the line, piece after piece, from a seed. Each piece is laid out along a way through that is chosen first:
// whatever is put down leaves that way open, or passable with one well-timed move, and coins show where it goes. Distances s are metres run; z = -s.
import {
	BRIDGE_FROM, BRIDGE_TO, COACH, FREIGHT, GAME, KIND_ACT, KIND_D, KIND_HALF, KIND_RAMP, KIND_STEP, KIND_W, KIND_Y1, LANES, MAX, PASS, POWERS, POWER_THING,
	ROOF, RUN, S, STRETCH, THING, THINGS, TUNNEL_FROM, TUNNEL_TO, WAGON
} from './balance.js';
import { COIN, RNG } from './gameData.js';
import { roll } from './rng.js';
import { stretchAt } from './routeLogic.js';

const PIECE = Object.freeze( { NONE: 0, OPEN: 1, CORRIDOR: 2, ROOFS: 3, ONCOMING: 4 } );
const { block: BLOCK, low_bar: LOW_BAR, sleeper_stack: STACK, trolley: TROLLEY, buffer_stop: BUFFER, emu_cab: CAB, emu_mid: MID, container_wagon: CONTAINER, loading_ramp: RAMP } = THING;
const TROLLEY_SPEED = THINGS[ TROLLEY ].speed;
const smooth = ( a, b, x ) => { const t = Math.min( 1, Math.max( 0, ( x - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };

export function startCourse( gd, seed ) {

	gd.rng[ RNG.COURSE ] = seed * 104729 + 7;
	gd.thingKind.fill( - 1 );
	gd.thingSerial.fill( 0 );
	gd.coinState.fill( COIN.NONE );
	gd.busy.fill( 0 );
	gd.thingNext = gd.coinNext = gd.wayFrom = gd.wayTo = gd.wayNext = 0;
	gd.thingsStale = gd.coinsStale = true;
	gd.piece = PIECE.NONE;
	gd.path = 1;
	gd.behind = GAME.behind;						// more for a camera that looks back
	gd.gift = GAME.giftFrom * .6;
	gd.laid = GAME.origin + GAME.start;

}

// --- questions -----------------------------------------------------------------------------------------------------------

/** The bare ground: ballast a little higher between the rails. */
export function floorAt( x ) {

	const ax = Math.abs( x ), d = Math.abs( ax - ( ax > 2.1 ? 4.2 : 0 ) );
	return - .20 * smooth( 1.2, 2.0, d );

}

/** Upper side of thing i at z. */
export function topOf( gd, i, z ) {

	const k = gd.thingKind[ i ], d = KIND_D[ k ];
	return gd.thingY[ i ] + ( KIND_RAMP[ k ] ? KIND_Y1[ k ] * Math.min( 1, Math.max( .04, ( gd.thingZ[ i ] + d - z ) / ( 2 * d ) ) ) : KIND_Y1[ k ] );

}

/** Height of the ground for someone whose feet are at height y: tops of things count once they can be stepped onto. */
export function groundAt( gd, x, z, y ) {

	const { steps, stepCount, thingKind, thingX, thingZ } = gd;
	let g = floorAt( x );
	for ( let j = 0; j < stepCount; j ++ ) {

		const i = steps[ j ], k = thingKind[ i ];
		// A little beyond the ends, so that roofs of coupled wagons are one.
		if ( Math.abs( thingZ[ i ] - z ) > KIND_D[ k ] + .12 || Math.abs( x - thingX[ i ] ) > KIND_W[ k ] + .1 ) continue;
		const top = topOf( gd, i, z );
		if ( top > g && y > top - GAME.climb ) g = top;

	}
	return g;

}

/** Room above the ground at s, for the camera. */
export function ceilingAt( gd, s ) {

	const n = Math.floor( s / STRETCH ), kind = stretchAt( gd, n ), l = s - n * STRETCH;
	let room = BRIDGE_TO[ kind ] > 0 && l > BRIDGE_FROM[ kind ] - 1 && l < BRIDGE_TO[ kind ] + 1 ? 7.1 : 99;
	for ( let i = Math.max( 0, n - 1 ); i <= n + 1; i ++ ) if ( stretchAt( gd, i ) === S.tunnel && s > i * STRETCH + TUNNEL_FROM && s < i * STRETCH + TUNNEL_TO ) room = 6.5;
	return room;

}

/** Metres from s to the next tunnel, at most 400; negative inside one. */
function skyAt( gd, s ) {

	let i = Math.max( 0, Math.floor( s / STRETCH ) - 1 );
	while ( i * STRETCH <= s + 400 && ! ( stretchAt( gd, i ) === S.tunnel && s < i * STRETCH + TUNNEL_TO ) ) i ++;
	return i * STRETCH > s + 400 ? 400 : i * STRETCH + TUNNEL_FROM - s;

}

// --- lists ---------------------------------------------------------------------------------------------------------------

/** After things have come or gone: which slots are in use, in their order. */
export function listThings( gd ) {

	const { thingKind, thingV, live, steps, movers } = gd;
	let n = 0, s = 0, m = 0;
	for ( let i = 0; i < MAX.things; i ++ ) {

		const k = thingKind[ i ];
		if ( k < 0 ) continue;
		live[ n ++ ] = i;
		if ( KIND_STEP[ k ] ) steps[ s ++ ] = i;
		if ( thingV[ i ] !== 0 ) movers[ m ++ ] = i;

	}
	gd.liveCount = n; gd.stepCount = s; gd.moverCount = m;
	gd.thingsStale = false;

}

function listCoins( gd ) {

	const { coinState, coinLive } = gd;
	let n = 0;
	for ( let i = 0; i < MAX.coins; i ++ ) if ( coinState[ i ] !== COIN.NONE ) coinLive[ n ++ ] = i;
	gd.coinCount = n;
	gd.coinsStale = false;

}

// --- every step ----------------------------------------------------------------------------------------------------------

/** What moves, once the runner has come close enough. */
export function moveThings( gd, s, h ) {

	const { movers, moverCount, thingWake, thingZ, thingV } = gd;
	for ( let j = 0; j < moverCount; j ++ ) { const i = movers[ j ]; if ( s > thingWake[ i ] ) thingZ[ i ] += thingV[ i ] * h; }

}

/** Somebody is held at z on the track at x: what comes towards them there pulls up short of them, all of it together. */
export function haltTraffic( gd, x, z ) {

	const { movers, moverCount, thingKind, thingX, thingZ, thingV } = gd;
	let most = 1e9;
	for ( let j = 0; j < moverCount; j ++ ) {

		const i = movers[ j ], free = z - thingZ[ i ] - KIND_D[ thingKind[ i ] ];
		if ( Math.abs( thingX[ i ] - x ) < KIND_W[ thingKind[ i ] ] + .8 && thingZ[ i ] < z ) most = Math.min( most, Math.sqrt( 2 * GAME.haltBrake * Math.max( 0, free - GAME.halt ) ) );

	}
	for ( let j = 0; j < moverCount; j ++ ) { const i = movers[ j ]; if ( Math.abs( thingX[ i ] - x ) < KIND_W[ thingKind[ i ] ] + .8 && thingZ[ i ] < z ) thingV[ i ] = Math.min( thingV[ i ], most ); }

}

/** Lay out the line until it reaches as far as the runner can see, and clear what they have left behind. */
export function layCourse( gd, s ) {

	while ( gd.laid < s + GAME.ahead ) layPiece( gd );
	if ( gd.thingsStale ) listThings( gd );
	if ( gd.coinsStale ) listCoins( gd );

	const { live, liveCount, thingKind, thingZ, coinLive, coinCount, coinState, coinZ } = gd;
	for ( let j = 0; j < liveCount; j ++ ) { const i = live[ j ]; if ( - thingZ[ i ] + KIND_D[ thingKind[ i ] ] < s - gd.behind ) { thingKind[ i ] = - 1; gd.thingsStale = true; } }
	if ( gd.thingsStale ) listThings( gd );
	let n = 0;
	for ( let j = 0; j < coinCount; j ++ ) { const i = coinLive[ j ]; if ( - coinZ[ i ] < s - 6 ) coinState[ i ] = COIN.NONE; else coinLive[ n ++ ] = i; }
	gd.coinCount = n;
	if ( gd.wayTo - gd.wayFrom > 400 ) gd.wayFrom += 200;

}

// --- putting things down -------------------------------------------------------------------------------------------------

function put( gd, kind, lane, s, turn = 0, v = 0, wake = Infinity ) {

	const i = gd.thingNext;
	gd.thingNext = i + 1 & MAX.things - 1;
	gd.thingKind[ i ] = kind;
	gd.thingX[ i ] = LANES[ lane ]; gd.thingY[ i ] = 0; gd.thingZ[ i ] = - s;
	gd.thingV[ i ] = v; gd.thingWake[ i ] = wake;
	gd.thingTurn[ i ] = turn;
	gd.thingFlags[ i ] = 0;
	gd.thingSerial[ i ] ++;
	gd.thingsStale = true;
	if ( v === 0 ) gd.busy[ lane ] = Math.max( gd.busy[ lane ], s + KIND_D[ kind ] );

}

function putCoin( gd, x, y, s ) {

	const i = gd.coinNext;
	gd.coinNext = i + 1 & MAX.coins - 1;
	gd.coinX[ i ] = x; gd.coinY[ i ] = y; gd.coinZ[ i ] = - s;
	gd.coinState[ i ] = COIN.THERE;
	gd.coinsStale = true;

}

const NOWHERE = - 1e9;
/**
 * Coins along a lane from a to b. from: the lane the trail comes over from, at its beginning. base: height of the ground. arc: the middle of a jump in it.
 * foot, head: the ground climbs from nothing to the height of the roofs between them, and stays there.
 */
function trail( gd, lane, a, b, from = lane, base = 0, arc = NOWHERE, foot = NOWHERE, head = NOWHERE ) {

	const v = GAME.speed( a ), step = v * GAME.coinEvery, half = v * Math.sqrt( 2 * RUN.jumpHeight / RUN.gravity );
	for ( let s = a; s <= b; s += step ) {

		let y = base;
		if ( foot !== NOWHERE && s >= foot ) y = s >= head ? ROOF : ROOF * ( s - foot ) / Math.max( .01, head - foot );
		if ( arc !== NOWHERE ) y += RUN.jumpHeight * Math.max( 0, 1 - ( ( s - arc ) / half ) ** 2 );
		putCoin( gd, LANES[ from ] + ( LANES[ lane ] - LANES[ from ] ) * smooth( a, a + v * .34, s ), y + GAME.coinHeight, s );

	}

}

/** The vehicles in `cars` as a train whose near end is at s. Returns where it ends. */
function train( gd, lane, s, v = 0, wake = Infinity ) {

	let end = s;
	for ( let i = 0; i < gd.carCount; i ++ ) {

		// The driving end faces the runner; the last car of a set faces away.
		const k = gd.cars[ i ], turn = k === CAB ? ( i === 0 ? Math.PI : 0 ) : roll( gd.rng, RNG.COURSE ) < .5 ? Math.PI : 0;
		put( gd, k, lane, end + KIND_HALF[ k ], turn, v, wake );
		end += 2 * KIND_HALF[ k ];

	}
	return end;

}

/** Choose vehicles for about that many metres. roof: ones that can be run on. */
function chooseCars( gd, metres, roof ) {

	const { cars, rng } = gd, coaches = roll( rng, RNG.COURSE ) < ( roof ? .38 : .34 ), n = gd.carCount = Math.max( 1, Math.round( metres / ( coaches ? COACH : WAGON ) ) );
	for ( let i = 0; i < n; i ++ ) cars[ i ] = coaches ? ( i === 0 || i === n - 1 && n > 2 ? CAB : MID ) : roof ? CONTAINER : FREIGHT[ Math.floor( roll( rng, RNG.COURSE ) * FREIGHT.length ) ];

}

/** From s on, the way through is in this lane. act: what to do there. */
function way( gd, s, lane, act = - 1 ) {

	const i = gd.wayTo ++ & MAX.ways - 1;
	gd.wayS[ i ] = s; gd.wayLane[ i ] = lane; gd.wayAct[ i ] = act;
	gd.path = lane;

}

/** Something to get over or under. Returns its kind. */
function hurdle( gd, lane, s, moving ) {

	const { rng } = gd, q = roll( rng, RNG.COURSE ), v = GAME.speed( s );
	if ( moving && s > 200 && q < .12 && gd.busy[ lane ] < s ) {

		// A trolley rolling down the line: it is where the row is at the moment the runner gets there.
		const u = TROLLEY_SPEED, D = 70, far = D * u / ( u + v );
		put( gd, TROLLEY, lane, s + far, 0, u, s + far - D );
		gd.busy[ lane ] = s + far + 5;
		return TROLLEY;

	}
	const k = q < .55 ? BLOCK : q < .90 ? LOW_BAR : STACK;
	put( gd, k, lane, s, k === BLOCK && roll( rng, RNG.COURSE ) < .5 ? Math.PI : 0 );
	return k;

}

// --- pieces --------------------------------------------------------------------------------------------------------------

/** The next piece of line. */
function layPiece( gd ) {

	const { rng, busy } = gd, s = gd.laid, level = GAME.level( s ), v = GAME.speed( s ), gap = GAME.gap( level ) * v, all = busy[ 0 ] < s && busy[ 1 ] < s && busy[ 2 ] < s, sky = skyAt( gd, s ), q = roll( rng, RNG.COURSE ), last = gd.piece;
	// The first thing anyone meets is a ramp: that is what the game is about.
	if ( last === PIECE.NONE || all && sky > 120 && last !== PIECE.ROOFS && q < .52 ) { gd.piece = PIECE.ROOFS; gd.laid = layRoofs( gd, s, level, v, gap, sky ); }
	else if ( all && last !== PIECE.CORRIDOR && q < .72 ) { gd.piece = PIECE.CORRIDOR; gd.laid = layCorridor( gd, s, level, v, gap ); }
	else if ( all && s > 260 && last !== PIECE.ONCOMING && q < .72 + .20 * ( .4 + level ) ) { gd.piece = PIECE.ONCOMING; gd.laid = layOncoming( gd, s, level, v, gap ); }
	else { gd.piece = PIECE.OPEN; gd.laid = layOpen( gd, s, level, v, gap ); }
	if ( s > gd.gift && gd.piece !== PIECE.ONCOMING ) {

		put( gd, POWER_THING[ Math.floor( roll( rng, RNG.COURSE ) * POWERS.length ) ], gd.path, gd.laid + v * .1 );
		gd.gift = s + GAME.giftFrom + roll( rng, RNG.COURSE ) * ( GAME.giftTo - GAME.giftFrom );
		gd.laid += v * .5;

	}

}

/** Open line: rows of barriers with a way between them, now and then right across all three tracks. */
function layOpen( gd, s, level, v, gap ) {

	const { rng, busy } = gd, n = 2 + Math.floor( roll( rng, RNG.COURSE ) * 3 );
	let at = s;
	for ( let i = 0; i < n; i ++, at += gap ) {

		// Stay, or go to one of the lanes beside that are free by then.
		const from = gd.path, room = at - gap * .3, left = from > 0 && busy[ from - 1 ] < room, right = from < 2 && busy[ from + 1 ] < room;
		let to = from;
		if ( ! ( busy[ from ] < room && roll( rng, RNG.COURSE ) < .22 ) ) {

			const second = roll( rng, RNG.COURSE ) >= .5;
			if ( left && right ) to = second ? from + 1 : from - 1; else if ( left ) to = from - 1; else if ( right ) to = from + 1;

		}
		let act = - 1;
		if ( roll( rng, RNG.COURSE ) < ( to === from ? .62 : .25 ) + .25 * level && busy[ to ] < at - 2 ) act = KIND_ACT[ hurdle( gd, to, at, true ) ];
		if ( roll( rng, RNG.COURSE ) < .72 ) trail( gd, to, at - gap * .72, at + gap * .22, from, 0, act === PASS.OVER ? at : NOWHERE );
		way( gd, at, to, act );
		for ( let l = 0; l < 3; l ++ ) {

			if ( l === to || busy[ l ] > at - 3 || roll( rng, RNG.COURSE ) > .50 + .35 * level ) continue;
			if ( roll( rng, RNG.COURSE ) < .22 && i < n - 1 ) { gd.cars[ 0 ] = FREIGHT[ Math.floor( roll( rng, RNG.COURSE ) * FREIGHT.length ) ]; gd.carCount = 1; train( gd, l, at - 1 ); }
			else if ( roll( rng, RNG.COURSE ) < .16 ) put( gd, BUFFER, l, at );
			else hurdle( gd, l, at, false );

		}

	}
	return at;

}

/** Two trains stand side by side; the way leads along the third track. */
function layCorridor( gd, s, level, v, gap ) {

	const { rng } = gd, from = gd.path, n = 2 + Math.floor( roll( rng, RNG.COURSE ) * ( 2 + 2 * level ) ), long = gap * ( n + .5 );
	const to = roll( rng, RNG.COURSE ) < .35 ? from : from === 1 ? ( roll( rng, RNG.COURSE ) < .5 ? 0 : 2 ) : 1, first = s + v * .25;
	let end = s;
	for ( let l = 0; l < 3; l ++ ) {

		if ( l === to ) continue;
		const near = first + roll( rng, RNG.COURSE ) * v * .7;
		chooseCars( gd, long * ( .7 + roll( rng, RNG.COURSE ) * .45 ), false );
		end = Math.max( end, train( gd, l, near ) );

	}
	way( gd, s, to );
	trail( gd, to, s - v * .45, s + gap * .4, from );
	for ( let at = s + gap; at < end - gap * .3; at += gap ) {

		let act = - 1;
		if ( roll( rng, RNG.COURSE ) < .55 + .35 * level ) { act = KIND_ACT[ hurdle( gd, to, at, false ) ]; way( gd, at, to, act ); }
		trail( gd, to, at - gap * .4, at + gap * .4, to, 0, act === PASS.OVER ? at : NOWHERE );

	}
	return end + gap * .8;

}

/** A ramp up to the roofs, a run along them with gaps to leap and a train beside to change to, and a drop at the end. The ground stays passable. */
function layRoofs( gd, s, level, v, gap, sky ) {

	const { rng, busy } = gd, from = gd.path, up = from === 1 ? ( roll( rng, RNG.COURSE ) < .5 ? 0 : 2 ) : roll( rng, RNG.COURSE ) < .5 ? from : 1;
	const foot = s + v * .35, head = foot + 2 * KIND_D[ RAMP ], most = Math.min( 150, sky - 60 );
	put( gd, RAMP, up, foot + KIND_D[ RAMP ] );
	chooseCars( gd, 30 + roll( rng, RNG.COURSE ) * 30, true );
	let end = train( gd, up, head ), lane = up;
	way( gd, foot - v * .1, up );
	trail( gd, up, foot - v * .55, head + v * .2, from, 0, NOWHERE, foot, head );
	let done = head + v * .4;
	const beside = up === 1 ? ( roll( rng, RNG.COURSE ) < .5 ? 0 : 2 ) : 1, third = 3 - up - beside;
	// One to three changes on top.
	for ( let n = 1 + Math.floor( roll( rng, RNG.COURSE ) * ( 1.5 + 1.6 * level ) ); n > 0; n -- ) {

		const metres = 28 + roll( rng, RNG.COURSE ) * 30, next = lane === up ? beside : up;
		if ( end - foot + metres > most ) break;
		if ( roll( rng, RNG.COURSE ) < .5 || busy[ next ] > end - v * .9 ) {

			// Over the gap to the next train on this track.
			const wide = v * ( .34 + .08 * level );
			trail( gd, lane, done, end - v * .28, lane, ROOF );
			trail( gd, lane, end - v * .16, end + wide + v * .2, lane, ROOF, end + wide / 2 );
			way( gd, end, lane, PASS.LEAP );
			done = end + wide + v * .35;
			chooseCars( gd, metres, true );
			end = train( gd, lane, end + wide );

		} else {

			// Across to the train alongside, before this one ends.
			const change = end - v * ( .55 + roll( rng, RNG.COURSE ) * .3 ), start = Math.max( busy[ next ] + 3, change - v * .5 );
			trail( gd, lane, done, change - v * .2, lane, ROOF );
			trail( gd, next, change, change + v * .55, lane, ROOF );
			way( gd, change + v * .2, next );
			done = change + v * .75;
			chooseCars( gd, change + metres - start, true );
			end = Math.max( train( gd, next, start ), end );
			lane = next;

		}

	}
	trail( gd, lane, done, end - v * .1, lane, ROOF );
	// Below: something on the third track, for those who stayed down.
	for ( let at = foot + gap; at < end; at += gap * 1.25 ) {

		if ( roll( rng, RNG.COURSE ) >= .6 ) continue;
		const act = KIND_ACT[ hurdle( gd, third, at, false ) ];
		if ( roll( rng, RNG.COURSE ) < .5 ) trail( gd, third, at - gap * .4, at + gap * .4, third, 0, act === PASS.OVER ? at : NOWHERE );

	}
	// Down again, with room to land.
	way( gd, end + v * .4, lane );
	return end + v * 1.25;

}

/** One or two trains come the other way. */
function layOncoming( gd, s, level, v, gap ) {

	const { rng } = gd, from = gd.path, two = roll( rng, RNG.COURSE ) < .25 + .4 * level;
	const to = two ? ( roll( rng, RNG.COURSE ) < .5 ? from : from === 1 ? ( roll( rng, RNG.COURSE ) < .5 ? 0 : 2 ) : 1 ) : from;
	const a = to === 0 ? 1 : 0, b = to === 2 ? 1 : 2, only = two ? - 1 : roll( rng, RNG.COURSE ) < .5 ? a : b;
	for ( let i = 0, n = two ? 2 : 1; i < n; i ++ ) {

		// It sets off when the runner is still far away and meets them just behind here.
		const lane = only >= 0 ? only : i ? b : a, u = 10 + 7 * level, D = 170, start = s + 10 + i * v * .8 + D * u / ( u + v );
		gd.carCount = 2 + Math.floor( roll( rng, RNG.COURSE ) * 2 );
		gd.cars[ 0 ] = CAB; gd.cars[ 1 ] = gd.cars[ 2 ] = MID;
		gd.busy[ lane ] = train( gd, lane, start, u, start - D ) + 6;

	}
	way( gd, s - v * .1, to );
	trail( gd, to, s - v * .5, s + gap * .8, from );
	return s + gap;

}
