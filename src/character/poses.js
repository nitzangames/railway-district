// Key poses for what is not a stride: sliding, vaulting, falling, getting up. Degrees and metres, written for a right leading side; the left one is mirrored.
// `a` is the leading side, `b` the other. A key names only what changes; the rest stays as it was.
import { C, A, L, ARMS, NA, LEGS, NL, COUNT } from './channels.js';
import { RAD } from './quat.js';

const REST = { px: 0, py: 0, pz: 0, pyaw: 0, ppitch: 4, proll: 0, spitch: 4, syaw: 0, sroll: 0, hpitch: 4, hyaw: 0, hroll: 0, arm: { shrug: 0, reach: 0, flex: 0, out: 12, turn: 14, elbow: 40, palm: 0, wrist: 6, wristSide: 0, curl: 34 }, leg: { hip: 20, spread: 4, hipTurn: 0, knee: 30, ankle: 0, ankleRoll: 0, ankleYaw: 0, toe: 0 } };

const slide = [
	{ t: 0, py: - .20, ppitch: - 6, spitch: 12, a: { hip: 55, knee: 40, ankle: - 5 }, b: { hip: 10, knee: 80 }, armA: { flex: 20, out: 35, elbow: 70 }, armB: { flex: - 20, out: 40, elbow: 50 } },
	{ t: .16, py: - .55, pz: .06, ppitch: - 34, proll: - 7, pyaw: 10, spitch: 26, syaw: - 12, a: { hip: 46, spread: 5, knee: 16, ankle: - 6 }, b: { hip: 34, spread: 26, hipTurn: - 34, knee: 116, ankle: - 22 }, armA: { flex: 46, out: 38, elbow: 66, curl: 30 }, armB: { flex: - 48, out: 34, elbow: 26, turn: - 10, curl: 12, wrist: - 30 } },
	{ t: .30, py: - .665, pz: .10, ppitch: - 42, proll: - 9, pyaw: 13, spitch: 34, syaw: - 16, hpitch: 2, a: { hip: 37, spread: 6, knee: 12, ankle: - 8 }, b: { hip: 38, spread: 34, hipTurn: - 42, knee: 122, ankle: - 28 }, armA: { flex: 52, out: 34, elbow: 74 }, armB: { flex: - 58, out: 30, elbow: 14 } },
	{ t: 1.2, py: - .672, ppitch: - 44, spitch: 36, armA: { flex: 48, out: 38, elbow: 70 } }
];

// Speed vault: hand B goes down on the obstacle, both legs pass beside it on side A.
const vault = [
	{ t: 0, py: - .05, ppitch: 12, spitch: 8, a: { hip: 62, knee: 82 }, b: { hip: - 16, knee: 14, ankle: - 34 }, armA: { flex: 20, out: 26, elbow: 80 }, armB: { flex: 62, out: 14, elbow: 40, curl: 12, wrist: - 40 } },
	{ t: .18, py: .03, px: - .03, ppitch: 34, proll: - 30, pyaw: - 8, spitch: 18, syaw: 8, a: { hip: 96, spread: 26, knee: 66 }, b: { hip: 60, spread: - 8, knee: 120, ankle: 16 }, armA: { flex: - 6, out: 54, elbow: 62 }, armB: { flex: 66, out: 14, elbow: 20, wrist: - 62, curl: 6 } },
	{ t: .32, py: .05, px: - .06, ppitch: 33, proll: - 62, pyaw: - 12, spitch: 18, syaw: 10, sroll: 6, hroll: - 8, a: { hip: 96, spread: 30, knee: 40, ankle: - 8 }, b: { hip: 116, spread: - 14, knee: 124, ankle: 26, hipTurn: - 18 }, armA: { flex: 10, out: 76, elbow: 50 }, armB: { flex: 46, out: 16, elbow: 10, wrist: - 66 } },
	{ t: .50, py: .04, px: - .05, ppitch: 25, proll: - 52, pyaw: - 8, spitch: 12, syaw: 6, sroll: 16, hroll: - 8, a: { hip: 82, spread: 24, knee: 30, ankle: - 8 }, b: { hip: 106, spread: - 14, knee: 104, ankle: 14, hipTurn: - 14 }, armA: { flex: 16, out: 72, elbow: 48 }, armB: { flex: 14, out: 20, elbow: 10 } },
	{ t: .72, py: .00, px: - .02, ppitch: 16, proll: - 24, pyaw: 0, spitch: 8, syaw: 0, sroll: 14, hroll: - 3, a: { hip: 50, spread: 10, knee: 24, ankle: - 6 }, b: { hip: 72, spread: 0, knee: 84 }, armA: { flex: 34, out: 50, elbow: 58 }, armB: { flex: - 28, out: 26, elbow: 34, wrist: - 10 } },
	{ t: 1, py: - .06, px: 0, ppitch: 12, proll: - 4, spitch: 7, sroll: 2, hroll: 0, a: { hip: 34, spread: 2, knee: 20, ankle: 2 }, b: { hip: 42, spread: 0, knee: 92 }, armA: { flex: 4, out: 26, elbow: 80 }, armB: { flex: 26, out: 22, elbow: 78, curl: 44 } }
];

// Tripped: over forwards, caught on the hands, chest down, sliding to rest.
const fall = [
	{ t: 0, py: - .08, ppitch: 22, spitch: 14, hpitch: - 4, a: { hip: 34, knee: 50 }, b: { hip: - 8, knee: 44, ankle: - 30 }, armA: { flex: 48, out: 26, elbow: 60, curl: 14 }, armB: { flex: 34, out: 34, elbow: 70, curl: 14 } },
	{ t: .20, py: - .28, ppitch: 52, spitch: 12, hpitch: 4, a: { hip: 30, knee: 66, ankle: - 20 }, b: { hip: - 6, knee: 58, ankle: - 40 }, armA: { flex: 92, out: 20, elbow: 34, wrist: - 45, curl: 6 }, armB: { flex: 84, out: 24, elbow: 40, wrist: - 45, curl: 6 } },
	{ t: .40, py: - .62, pz: .02, ppitch: 76, proll: 5, spitch: 2, hpitch: 26, a: { hip: 16, knee: 40, ankle: - 40, spread: 8 }, b: { hip: - 4, knee: 34, ankle: - 48, spread: 8 }, armA: { flex: 98, out: 26, elbow: 62, wrist: - 66 }, armB: { flex: 92, out: 30, elbow: 70, wrist: - 66 } },
	{ t: .58, py: - .80, pz: .04, ppitch: 88, proll: 7, spitch: - 8, hpitch: 40, a: { hip: 10, knee: 26, ankle: - 52, spread: 10 }, b: { hip: 7, knee: 14, ankle: - 54, spread: 9 }, armA: { flex: 104, out: 42, elbow: 98, wrist: - 40 }, armB: { flex: 112, out: 40, elbow: 82, wrist: - 40 } },
	{ t: .82, py: - .815, ppitch: 91, proll: 5, spitch: - 4, hpitch: 62, hyaw: 20, hroll: 12, a: { hip: 13, knee: 17, spread: 15, hipTurn: - 14, ankle: - 50 }, b: { hip: 10, knee: 8, spread: 9, ankle: - 52 }, armA: { flex: 108, out: 52, elbow: 104, wrist: - 14, curl: 20 }, armB: { flex: 126, out: 44, elbow: 70, wrist: - 14, curl: 20 } },
	{ t: 1.3, py: - .818, ppitch: 91, proll: 4, spitch: - 2, hpitch: 74, hyaw: 30, hroll: 16 }
];

const rise = [
	{ t: 0, py: - .815, ppitch: 90, proll: 4, spitch: - 4, hpitch: 58, hyaw: 10, a: { hip: 14, knee: 22, ankle: - 46, spread: 13 }, b: { hip: 10, knee: 8, ankle: - 52, spread: 8 }, armA: { flex: 78, out: 44, elbow: 112, wrist: - 60, curl: 8 }, armB: { flex: 80, out: 42, elbow: 110, wrist: - 60, curl: 8 } },
	{ t: .45, py: - .60, pz: .06, ppitch: 66, proll: 2, spitch: 4, hpitch: 30, hyaw: 0, a: { hip: 84, knee: 106, ankle: 4, spread: 10 }, b: { hip: 46, knee: 92, ankle: - 34, spread: 6 }, armA: { flex: 82, out: 20, elbow: 26, wrist: - 66 }, armB: { flex: 80, out: 20, elbow: 24, wrist: - 66 } },
	{ t: .85, py: - .40, pz: .05, ppitch: 40, spitch: 14, hpitch: 10, a: { hip: 98, knee: 104, ankle: 14, spread: 6 }, b: { hip: 36, knee: 96, ankle: - 8 }, armA: { flex: 40, out: 18, elbow: 50, wrist: - 10, curl: 30 }, armB: { flex: 22, out: 22, elbow: 44, wrist: - 10, curl: 30 } },
	{ t: 1.25, py: - .10, pz: .01, ppitch: 12, spitch: 10, hpitch: 4, a: { hip: 46, knee: 50, ankle: 6, spread: 3 }, b: { hip: 14, knee: 40, ankle: - 4 }, armA: { flex: 10, out: 14, elbow: 34 }, armB: { flex: 4, out: 14, elbow: 30 } }
];

// Into something solid: folded over it for a moment, thrown back, caught on the seat and hands, down on the back with one knee up.
const crash = [
	{ t: 0, py: - .02, ppitch: 2, spitch: 24, hpitch: 12, a: { hip: 44, knee: 56 }, b: { hip: - 8, knee: 34, ankle: - 20 }, armA: { flex: 70, out: 34, elbow: 74, curl: 10 }, armB: { flex: 58, out: 40, elbow: 82, curl: 10 } },
	{ t: .11, py: - .05, ppitch: - 13, spitch: 8, hpitch: - 12, a: { hip: 52, knee: 44, ankle: 8 }, b: { hip: 16, knee: 26, ankle: - 8 }, armA: { flex: 82, out: 42, elbow: 36 }, armB: { flex: 74, out: 48, elbow: 44 } },
	{ t: .34, py: - .44, ppitch: - 36, spitch: 12, hpitch: 10, a: { hip: 72, knee: 58, ankle: 10, spread: 8 }, b: { hip: 62, knee: 44, ankle: 6, spread: 9 }, armA: { flex: - 34, out: 40, elbow: 24, wrist: - 60, curl: 8 }, armB: { flex: - 30, out: 46, elbow: 20, wrist: - 60, curl: 8 } },
	{ t: .52, py: - .775, ppitch: - 48, spitch: 18, hpitch: 22, a: { hip: 70, knee: 66, ankle: 4 }, b: { hip: 52, knee: 38, ankle: - 4 }, armA: { flex: - 50, out: 42, elbow: 22 }, armB: { flex: - 46, out: 48, elbow: 18 } },
	{ t: .84, py: - .815, ppitch: - 76, spitch: 6, hpitch: 24, a: { hip: 48, knee: 74, ankle: - 4 }, b: { hip: 22, knee: 20, ankle: - 14, spread: 12 }, armA: { flex: - 12, out: 58, elbow: 38, wrist: - 20 }, armB: { flex: - 14, out: 62, elbow: 30, wrist: - 20 } },
	{ t: 1.35, py: - .825, ppitch: - 87, spitch: 2, hpitch: 12, hyaw: 22, hroll: 6, a: { hip: 42, knee: 82, ankle: - 8, spread: 6 }, b: { hip: 8, knee: 8, ankle: - 22, spread: 14, hipTurn: 12 }, armA: { flex: - 6, out: 48, elbow: 14, wrist: 0, curl: 30 }, armB: { flex: 10, out: 18, elbow: 100, turn: 62, wrist: 0, curl: 28 } }
];

const METRES = new Set( [ C.px, C.py, C.pz ] ), MIRROR = new Set( [ C.px, C.pyaw, C.proll, C.syaw, C.sroll, C.hyaw, C.hroll ] );

function compile( keys ) {

	const n = keys.length, times = Float64Array.from( keys, ( k ) => k.t ), v = new Float64Array( n * COUNT );
	let now = new Float64Array( COUNT );
	const put = ( base, names, o ) => { for ( const k in o ) now[ base + names[ k ] ] = o[ k ]; };
	for ( const k in REST ) if ( k in C ) now[ C[ k ] ] = REST[ k ];
	for ( const s of [ 0, 1 ] ) { put( ARMS + s * NA, A, REST.arm ); put( LEGS + s * NL, L, REST.leg ); }
	keys.forEach( ( k, i ) => {

		now = now.slice();
		for ( const c in k ) if ( c in C ) now[ C[ c ] ] = k[ c ];
		put( LEGS, L, k.a ); put( LEGS + NL, L, k.b ); put( ARMS, A, k.armA ); put( ARMS + NA, A, k.armB );
		for ( let j = 0; j < COUNT; j ++ ) v[ i * COUNT + j ] = METRES.has( j ) ? now[ j ] : now[ j ] * RAD;

	} );
	// Slopes that never overshoot a key.
	const m = new Float64Array( n * COUNT );
	for ( let i = 1; i < n - 1; i ++ ) for ( let j = 0; j < COUNT; j ++ ) {

		const a = ( v[ i * COUNT + j ] - v[ ( i - 1 ) * COUNT + j ] ) / ( times[ i ] - times[ i - 1 ] ), b = ( v[ ( i + 1 ) * COUNT + j ] - v[ i * COUNT + j ] ) / ( times[ i + 1 ] - times[ i ] );
		m[ i * COUNT + j ] = a * b > 0 ? 2 * a * b / ( a + b ) : 0;

	}
	return { times, v, m, n, end: times[ n - 1 ] };

}

export const POSES = Object.freeze( { slide: compile( slide ), vault: compile( vault ), fall: compile( fall ), rise: compile( rise ), crash: compile( crash ) } );

/** Read a sequence at time t into `out`. lead 1 mirrors it. */
export function poseAt( out, p, t, lead ) {

	const { times, v, m, n } = p;
	let i = 0;
	while ( i < n - 2 && t > times[ i + 1 ] ) i ++;
	const h = times[ i + 1 ] - times[ i ], u = Math.min( 1, Math.max( 0, ( t - times[ i ] ) / h ) ), u2 = u * u, u3 = u2 * u;
	const h0 = 2 * u3 - 3 * u2 + 1, h1 = u3 - 2 * u2 + u, h2 = - 2 * u3 + 3 * u2, h3 = u3 - u2, a = i * COUNT, b = a + COUNT;
	for ( let j = 0; j < COUNT; j ++ ) {

		const x = h0 * v[ a + j ] + h1 * h * m[ a + j ] + h2 * v[ b + j ] + h3 * h * m[ b + j ];
		let k = j;
		if ( lead ) k = j < ARMS ? j : j < LEGS ? ARMS + ( j - ARMS + NA ) % ( 2 * NA ) : LEGS + ( j - LEGS + NL ) % ( 2 * NL );
		out[ k ] = lead && MIRROR.has( j ) ? - x : x;

	}

}
