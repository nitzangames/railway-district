// Plays the game without graphics, many times over. node tools/check-game.mjs [--runs=60 --seconds=240]
// A player who follows the way through must get through; one who does nothing must not; and a run must repeat exactly from its seed.
import { newRun } from './sim.mjs';
import { FLAG, STATE } from '../src/sim/gameData.js';
import { distance, score, updateGame } from '../src/sim/gameLogic.js';
import { MAX, RUNNER, THINGS, validate } from '../src/sim/balance.js';
import { pilot } from '../src/sim/pilot.js';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => a.replace( /^--/, '' ).split( '=' ) ) ), runs = + ( opt.runs || 60 ), seconds = + ( opt.seconds || 240 );

validate();			// the numbers must make sense before anything is played with them
const bad = [], t0 = Date.now();
let far = 0, cleared = 0, most = 0, idle = 0, coins = 0, high = 0, all = 0, taken = 0;
/** What the line asks for around here: metres, lane, what to do. */
const way = ( g, s ) => { const out = []; for ( let i = g.wayFrom; i < g.wayTo; i ++ ) { const k = i % MAX.ways; if ( Math.abs( g.wayS[ k ] - s ) < 14 ) out.push( `${g.wayS[ k ].toFixed( 1 )}:${g.wayLane[ k ]}:${g.wayAct[ k ]}` ); } return out.join( ' ' ); };
/** Every number of two games, one by one. */
const same = ( a, b ) => Object.keys( a ).every( ( k ) => ArrayBuffer.isView( a[ k ] ) ? a[ k ].every( ( v, i ) => Object.is( v, b[ k ][ i ] ) ) : a[ k ] !== null && typeof a[ k ] === 'object' ? same( a[ k ], b[ k ] ) : Object.is( a[ k ], b[ k ] ) );
const play = ( seed, move, limit = seconds ) => { const g = newRun( seed ); for ( let t = 0; t < limit && g.state === STATE.RUN; t += 1 / 60 ) { move?.( g ); updateGame( g, 1 / 60 ); let n = 0; for ( let i = 0; i < MAX.things; i ++ ) n += g.thingKind[ i ] >= 0; most = Math.max( most, n ); if ( move ) { all ++; high += g.body.y[ RUNNER ] > 3; } } return g; };
for ( let seed = 1; seed <= runs; seed ++ ) {

	const g = play( seed, pilot );
	far += distance( g ); cleared += g.cleared; coins += g.coins;
	if ( g.state !== STATE.RUN ) {

		const S = g.body; let i = - 1, best = 9;
		for ( let j = 0; j < MAX.things; j ++ ) if ( g.thingKind[ j ] >= 0 && g.thingFlags[ j ] & FLAG.HIT ) { const d = Math.abs( g.thingZ[ j ] - S.z[ RUNNER ] ) - THINGS[ g.thingKind[ j ] ].d; if ( d < best ) best = d, i = j; }
		bad.push( `seed ${seed}: down after ${distance( g ).toFixed( 0 )} m, ${i < 0 ? 'nothing near' : THINGS[ g.thingKind[ i ] ].name} in lane ${g.lane}, at x ${S.x[ RUNNER ].toFixed( 2 )}, rows ${way( g, - S.z[ RUNNER ] )}, s ${( - S.z[ RUNNER ] ).toFixed( 1 )}` );

	}

}
for ( let seed = 1; seed <= 20; seed ++ ) idle += distance( play( seed, null, 120 ) ) / 20;
const a = play( 5, pilot, 90 ), b = play( 5, pilot, 90 );
console.log( `${runs} runs of ${seconds} s: ${runs - bad.length} got through, ${( far / runs ).toFixed( 0 )} m and ${( cleared / runs ).toFixed( 0 )} obstacles and ${( coins / runs ).toFixed( 0 )} coins each, ${( high / all * 100 ).toFixed( 0 )} % of the time on roofs, up to ${most} of ${MAX.things} things at once, ${( ( Date.now() - t0 ) / 1000 ).toFixed( 1 )} s` );
console.log( `doing nothing ends after ${idle.toFixed( 0 )} m; repeats exactly: ${score( a ) === score( b ) && same( a, b )}` );
bad.slice( 0, 12 ).forEach( ( l ) => console.log( '  ' + l ) );
process.exit( bad.length || score( a ) !== score( b ) ? 1 : 0 );
