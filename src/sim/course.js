// What stands, moves and hangs on the line, piece after piece, from a seed. Each piece is laid out along a way through that is chosen first:
// whatever is put down leaves that way open, or passable with one well-timed move, and coins show where it goes. Distances s are metres run; z = -s.
import { rand } from '../world/layout.js';
import { LENGTH } from '../world/segments.js';
import { FREIGHT, GAME, LANES, PASS, POWERS, ROOF, RUN, THING, THINGS } from './balance.js';

export const MAX = 128, COINS = 512, AHEAD = 340, BEHIND = 46;
export const COIN = Object.freeze( { NONE: 0, THERE: 1, DRAWN: 2 } );
/** Metres between the middles of two coupled passenger cars, and of two wagons. */
const COACH = 20, WAGON = 14.74;
const smooth = ( a, b, x ) => { const t = Math.min( 1, Math.max( 0, ( x - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };
/** Bridges cross here, in metres into a stretch: room above the rails between them is less. Nobody is on a roof in the tunnel. */
const BRIDGES = { viaduct: [ 20, 40 ], gate_in: [ 45, 59 ], gate_out: [ 13, 27 ] }, TUNNEL = [ - 16, LENGTH + 14 ];

export class Course {

	constructor( route, seed = 1 ) {

		this.route = route;
		this.R = rand( seed * 104729 + 7 );
		// One slot per thing. kind -1: free. Reused in a ring; anything a runner can still meet is far younger than MAX.
		this.kind = new Int8Array( MAX ).fill( - 1 );
		this.behind = BEHIND;							// metres after which things behind the runner are taken away; more for a camera that looks back
		this.x = new Float64Array( MAX ); this.z = new Float64Array( MAX ); this.y = new Float64Array( MAX );
		this.v = new Float64Array( MAX );				// speed towards the runner once it moves
		this.wake = new Float64Array( MAX );			// it starts moving when the runner has run this far; Infinity: stands
		this.flags = new Uint8Array( MAX );				// PASSED, CLOSE, HIT
		this.turn = new Float32Array( MAX );
		this.serial = new Uint32Array( MAX );			// counts up whenever a slot is given to something new
		this.next = 0;
		// Coins, in a ring of their own.
		this.cx = new Float64Array( COINS ); this.cy = new Float64Array( COINS ); this.cz = new Float64Array( COINS );
		this.cs = new Uint8Array( COINS );
		this.nextCoin = 0;
		this.s = GAME.start;							// laid out up to here
		this.path = 1;									// the lane in which the way through is there
		this.busy = new Float64Array( LANES.length );	// each lane is taken up to here
		this.rows = [];									// the way through: [ s, lane, what to do ], for tests and the attract mode
		this.last = '';
		this.gift = GAME.gift[ 0 ] * .6;				// where the next power-up is due

	}

	/** Height of the ground for someone whose feet are at height y: tops of things count once they can be stepped onto. */
	ground( x, z, y = 0 ) {

		let g = this.floor( x );
		for ( let i = 0; i < MAX; i ++ ) {

			const k = this.kind[ i ];
			if ( k < 0 || THINGS[ k ].step !== true ) continue;
			const t = THINGS[ k ], dz = this.z[ i ] - z;
			// A little beyond the ends, so that roofs of coupled wagons are one.
			if ( Math.abs( dz ) > t.d + .12 || Math.abs( x - this.x[ i ] ) > t.w + .1 ) continue;
			const top = this.top( i, z );
			if ( top > g && y > top - GAME.climb ) g = top;

		}
		return g;

	}

	/** Upper side of thing i at z. */
	top( i, z ) {

		const t = THINGS[ this.kind[ i ] ];
		return this.y[ i ] + ( t.ramp ? t.y1 * Math.min( 1, Math.max( .04, ( this.z[ i ] + t.d - z ) / ( 2 * t.d ) ) ) : t.y1 );

	}

	/** The bare ground: ballast a little higher between the rails. */
	floor( x ) {

		const ax = Math.abs( x ), d = Math.abs( ax - ( ax > 2.1 ? 4.2 : 0 ) );
		return - .20 * smooth( 1.2, 2.0, d );

	}

	/** Room above the ground at s, for the camera. */
	ceiling( s ) {

		const n = Math.floor( s / LENGTH ), b = BRIDGES[ this.route.at( n ) ], l = s - n * LENGTH;
		for ( let i = Math.max( 0, n - 1 ); i <= n + 1; i ++ ) if ( this.route.at( i ) === 'tunnel' && s > i * LENGTH + TUNNEL[ 0 ] && s < i * LENGTH + TUNNEL[ 1 ] ) return 6.5;
		return b && l > b[ 0 ] - 1 && l < b[ 1 ] + 1 ? 7.1 : 99;

	}

	/** Metres from s to the next tunnel; negative inside one. */
	sky( s ) {

		for ( let i = Math.max( 0, Math.floor( s / LENGTH ) - 1 ); ; i ++ ) {

			if ( i * LENGTH > s + 400 ) return 400;
			if ( this.route.at( i ) === 'tunnel' && s < i * LENGTH + TUNNEL[ 1 ] ) return i * LENGTH + TUNNEL[ 0 ] - s;

		}

	}

	put( kind, lane, s, { v = 0, wake = Infinity, turn = 0, y } = {} ) {

		const i = this.next, t = THINGS[ kind ];
		this.next = ( i + 1 ) % MAX;
		this.kind[ i ] = kind;
		this.x[ i ] = LANES[ lane ];
		this.z[ i ] = - s;
		this.y[ i ] = y ?? 0;
		this.v[ i ] = v;
		this.wake[ i ] = wake;
		this.turn[ i ] = turn;
		this.flags[ i ] = 0;
		this.serial[ i ] ++;
		if ( v === 0 ) this.busy[ lane ] = Math.max( this.busy[ lane ], s + t.d );
		return i;

	}

	coin( x, y, s ) {

		const i = this.nextCoin;
		this.nextCoin = ( i + 1 ) % COINS;
		this.cx[ i ] = x; this.cy[ i ] = y; this.cz[ i ] = - s;
		this.cs[ i ] = COIN.THERE;

	}

	/**
	 * Coins along a lane from a to b. over: heights to follow, [ [ s, height of the ground ] … ], straight between them. arcs: middles of jumps in it.
	 * from: the lane the trail comes over from, at its beginning.
	 */
	trail( lane, a, b, { base = 0, from = lane, arcs = [], over = null } = {} ) {

		const v = GAME.speed( a ), step = v * GAME.coinEvery, half = v * Math.sqrt( 2 * RUN.jumpHeight / RUN.gravity );
		for ( let s = a; s <= b; s += step ) {

			let y = base;
			if ( over ) for ( let i = 1; i < over.length; i ++ ) if ( s >= over[ i - 1 ][ 0 ] && s <= over[ i ][ 0 ] ) y = over[ i - 1 ][ 1 ] + ( over[ i ][ 1 ] - over[ i - 1 ][ 1 ] ) * ( s - over[ i - 1 ][ 0 ] ) / Math.max( .01, over[ i ][ 0 ] - over[ i - 1 ][ 0 ] );
			for ( const m of arcs ) y += RUN.jumpHeight * Math.max( 0, 1 - ( ( s - m ) / half ) ** 2 );
			this.coin( LANES[ from ] + ( LANES[ lane ] - LANES[ from ] ) * smooth( a, a + v * .34, s ), y + GAME.coinHeight, s );

		}

	}

	/** A run of vehicles whose near end is at s. Returns where it ends. */
	train( lane, s, cars, o = {} ) {

		let end = s;
		cars.forEach( ( k, i ) => {

			const t = THINGS[ k ], coach = t.name.startsWith( 'emu' ), half = coach ? COACH / 2 : t.name === 'container_wagon' ? WAGON / 2 : t.d + .12;
			// The driving end faces the runner; the last car of a set faces away.
			this.put( k, lane, end + half, { ...o, turn: t.name === 'emu_cab' ? ( i === 0 ? Math.PI : 0 ) : this.R() < .5 ? Math.PI : 0 } );
			end += 2 * half;

		} );
		return end;

	}

	/** Vehicles for about that many metres. roof: ones that can be run on. */
	cars( metres, roof = false ) {

		const { R } = this;
		if ( roof ? R() < .38 : R() < .34 ) return Array.from( { length: Math.max( 1, Math.round( metres / COACH ) ) }, ( _, i, n = Math.max( 1, Math.round( metres / COACH ) ) ) => i === 0 || ( i === n - 1 && n > 2 ) ? THING.emu_cab : THING.emu_mid );
		return Array.from( { length: Math.max( 1, Math.round( metres / WAGON ) ) }, () => roof ? THING.container_wagon : FREIGHT[ Math.floor( R() * FREIGHT.length ) ] );

	}

	/** Lay out the line until it reaches as far as the runner can see. Then clear what they have left behind. */
	update( s ) {

		while ( this.s < s + AHEAD ) this.piece();
		for ( let i = 0; i < MAX; i ++ ) if ( this.kind[ i ] >= 0 && - this.z[ i ] + THINGS[ this.kind[ i ] ].d < s - this.behind ) this.kind[ i ] = - 1;
		for ( let i = 0; i < COINS; i ++ ) if ( this.cs[ i ] && - this.cz[ i ] < s - 6 ) this.cs[ i ] = COIN.NONE;
		if ( this.rows.length > 400 ) this.rows.splice( 0, 200 );

	}

	way( s, lane, act = - 1 ) { this.rows.push( [ s, lane, act ] ); this.path = lane; }

	/** The next piece of line. */
	piece() {

		const { R } = this, s = this.s, level = GAME.level( s ), v = GAME.speed( s ), gap = GAME.gap( level ) * v, all = this.busy.every( ( b ) => b < s ), sky = this.sky( s ), q = R();
		const c = { s, level, v, gap };
		let kind;
		// The first thing anyone meets is a ramp: that is what the game is about.
		if ( this.last === '' ) kind = 'roofs';
		else if ( all && sky > 120 && this.last !== 'roofs' && q < .52 ) kind = 'roofs';
		else if ( all && this.last !== 'corridor' && q < .72 ) kind = 'corridor';
		else if ( all && s > 260 && this.last !== 'oncoming' && q < .72 + .20 * ( .4 + level ) ) kind = 'oncoming';
		else kind = 'open';
		this.s = this[ kind ]( c, sky );
		this.last = kind;
		if ( s > this.gift && kind !== 'oncoming' ) {

			this.put( THING[ POWERS[ Math.floor( R() * POWERS.length ) ].name ], this.path, this.s + v * .1, {} );
			this.gift = s + GAME.gift[ 0 ] + R() * ( GAME.gift[ 1 ] - GAME.gift[ 0 ] );
			this.s += v * .5;

		}

	}

	/** Something to get over or under. */
	hurdle( lane, s, { moving = true } = {} ) {

		const { R } = this, q = R(), v = GAME.speed( s );
		if ( moving && s > 200 && q < .12 && this.busy[ lane ] < s ) {

			// A trolley rolling down the line: it is where the row is at the moment the runner gets there.
			const u = THINGS[ THING.trolley ].speed, D = 70, far = D * u / ( u + v );
			this.put( THING.trolley, lane, s + far, { v: u, wake: s + far - D } );
			this.busy[ lane ] = s + far + 5;
			return THING.trolley;

		}
		const k = q < .55 ? THING.block : q < .90 ? THING.low_bar : THING.sleeper_stack;
		this.put( k, lane, s, { turn: k === THING.block ? ( R() < .5 ? Math.PI : 0 ) : 0 } );
		return k;

	}

	/** Open line: rows of barriers with a way between them, now and then right across all three tracks. */
	open( { s, level, v, gap } ) {

		const { R } = this, n = 2 + Math.floor( R() * 3 );
		let at = s;
		for ( let i = 0; i < n; i ++, at += gap ) {

			const from = this.path, free = [ from - 1, from, from + 1 ].filter( ( l ) => l >= 0 && l < 3 && this.busy[ l ] < at - gap * .3 ), to = free.includes( from ) && R() < .22 ? from : free.filter( ( l ) => l !== from )[ Math.floor( R() * free.filter( ( l ) => l !== from ).length ) ] ?? from;
			let act = - 1, arcs = [];
			if ( R() < ( to === from ? .62 : .25 ) + .25 * level && this.busy[ to ] < at - 2 ) {

				const k = this.hurdle( to, at );
				act = THINGS[ k ].act;
				if ( act === PASS.OVER ) arcs = [ at ];

			}
			if ( R() < .72 ) this.trail( to, at - gap * .72, at + gap * .22, { from, arcs } );
			this.way( at, to, act );
			for ( let l = 0; l < 3; l ++ ) {

				if ( l === to || this.busy[ l ] > at - 3 || R() > .50 + .35 * level ) continue;
				if ( R() < .22 && i < n - 1 ) this.train( l, at - 1, [ FREIGHT[ Math.floor( R() * FREIGHT.length ) ] ] );
				else if ( R() < .16 ) this.put( THING.buffer_stop, l, at );
				else this.hurdle( l, at, { moving: false } );

			}

		}
		return at;

	}

	/** Two trains stand side by side; the way leads along the third track. */
	corridor( { s, level, v, gap } ) {

		const { R } = this, from = this.path, n = 2 + Math.floor( R() * ( 2 + 2 * level ) ), long = gap * ( n + .5 );
		const to = R() < .35 ? from : from === 1 ? ( R() < .5 ? 0 : 2 ) : 1, first = s + v * .25;
		let end = s;
		for ( let l = 0; l < 3; l ++ ) if ( l !== to ) end = Math.max( end, this.train( l, first + R() * v * .7, this.cars( long * ( .7 + R() * .45 ) ) ) );
		this.way( s, to );
		this.trail( to, s - v * .45, s + gap * .4, { from } );
		let at = s + gap;
		for ( ; at < end - gap * .3; at += gap ) {

			if ( R() < .55 + .35 * level ) {

				const act = THINGS[ this.hurdle( to, at, { moving: false } ) ].act;
				this.way( at, to, act );
				this.trail( to, at - gap * .4, at + gap * .4, { arcs: act === PASS.OVER ? [ at ] : [] } );

			} else this.trail( to, at - gap * .4, at + gap * .4 );

		}
		return end + gap * .8;

	}

	/** A ramp up to the roofs, a run along them with gaps to leap and a train beside to change to, and a drop at the end. The ground stays passable. */
	roofs( { s, level, v, gap }, sky ) {

		const { R } = this, from = this.path, up = from === 1 ? ( R() < .5 ? 0 : 2 ) : R() < .5 ? from : 1, t = THINGS[ THING.loading_ramp ];
		const foot = s + v * .35, head = foot + 2 * t.d, most = Math.min( 150, sky - 60 );
		this.put( THING.loading_ramp, up, foot + t.d );
		const first = this.cars( 30 + R() * 30, true );
		let end = this.train( up, head, first ), lane = up;
		this.way( foot - v * .1, up );
		const over = [ [ foot, 0 ], [ head, ROOF ], [ 1e9, ROOF ] ];
		this.trail( up, foot - v * .55, head + v * .2, { from, over } );
		let done = head + v * .4;
		const beside = up === 1 ? ( R() < .5 ? 0 : 2 ) : 1, third = 3 - up - beside;
		// One to three changes on top.
		for ( let n = 1 + Math.floor( R() * ( 1.5 + 1.6 * level ) ); n > 0; n -- ) {

			const metres = 28 + R() * 30, next = lane === up ? beside : up;
			if ( end - foot + metres > most ) break;
			if ( R() < .5 || this.busy[ next ] > end - v * .9 ) {

				// Over the gap to the next train on this track.
				const wide = v * ( .34 + .08 * level );
				this.trail( lane, done, end - v * .28, { base: ROOF } );
				this.trail( lane, end - v * .16, end + wide + v * .2, { base: ROOF, arcs: [ end + wide / 2 ] } );
				this.way( end, lane, PASS.LEAP );
				done = end + wide + v * .35;
				end = this.train( lane, end + wide, this.cars( metres, true ) );

			} else {

				// Across to the train alongside, before this one ends.
				const change = end - v * ( .55 + R() * .3 ), start = Math.max( this.busy[ next ] + 3, change - v * .5 );
				this.trail( lane, done, change - v * .2, { base: ROOF } );
				this.trail( next, change, change + v * .55, { base: ROOF, from: lane } );
				this.way( change + v * .2, next );
				done = change + v * .75;
				end = Math.max( this.train( next, start, this.cars( change + metres - start, true ) ), end );
				lane = next;

			}

		}
		this.trail( lane, done, end - v * .1, { base: ROOF } );
		// Below: something on the third track, for those who stayed down.
		for ( let at = foot + gap; at < end; at += gap * 1.25 ) if ( R() < .6 ) {

			const act = THINGS[ this.hurdle( third, at, { moving: false } ) ].act;
			if ( R() < .5 ) this.trail( third, at - gap * .4, at + gap * .4, { arcs: act === PASS.OVER ? [ at ] : [] } );

		}
		// Down again, with room to land.
		this.way( end + v * .4, lane );
		return end + v * 1.25;

	}

	/** One or two trains come the other way. */
	oncoming( { s, level, v, gap } ) {

		const { R } = this, from = this.path, two = R() < .25 + .4 * level, to = two ? ( R() < .5 ? from : from === 1 ? ( R() < .5 ? 0 : 2 ) : 1 ) : from;
		const others = [ 0, 1, 2 ].filter( ( l ) => l !== to ), come = two ? others : [ others[ Math.floor( R() * 2 ) ] ];
		come.forEach( ( lane, i ) => {

			// It sets off when the runner is still far away and meets them just behind here.
			const u = 10 + 7 * level, D = 170, start = s + 10 + i * v * .8 + D * u / ( u + v );
			this.busy[ lane ] = this.train( lane, start, [ THING.emu_cab, ...Array( 1 + Math.floor( R() * 2 ) ).fill( THING.emu_mid ) ], { v: u, wake: start - D } ) + 6;

		} );
		this.way( s - v * .1, to );
		this.trail( to, s - v * .5, s + gap * .8, { from } );
		return s + gap;

	}

}
