// Plays the game without graphics, many times over. node tools/check-game.mjs [--runs=60 --seconds=240]
// A player who follows the way through must get through; one who does nothing must not; and a run must repeat exactly from its seed.
import { Game, STATE } from '../src/sim/game.js';
import { R } from '../src/sim/runner.js';
import { THINGS } from '../src/sim/balance.js';
import { pilot } from '../src/sim/pilot.js';
import { MAX } from '../src/sim/course.js';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => a.replace( /^--/, '' ).split( '=' ) ) ), runs = + ( opt.runs || 60 ), seconds = + ( opt.seconds || 240 );

const bad = [], t0 = Date.now();
let far = 0, cleared = 0, most = 0, idle = 0, coins = 0, high = 0, all = 0, taken = 0;
const play = ( seed, move, limit = seconds ) => { const g = new Game( { seed } ); g.start(); for ( let t = 0; t < limit && g.state === STATE.RUN; t += 1 / 60 ) { move?.( g ); g.update( 1 / 60 ); let n = 0; for ( let i = 0; i < MAX; i ++ ) n += g.course.kind[ i ] >= 0; most = Math.max( most, n ); if ( move ) { all ++; high += g.runner.s[ R.Y ] > 3; } } return g; };
for ( let seed = 1; seed <= runs; seed ++ ) {

	const g = play( seed, pilot );
	far += g.distance; cleared += g.cleared; coins += g.coins;
	if ( g.state !== STATE.RUN ) {

		const S = g.runner.s; let i = - 1, best = 9;
		for ( let j = 0; j < MAX; j ++ ) if ( g.course.kind[ j ] >= 0 && g.course.flags[ j ] & 2 ) { const d = Math.abs( g.course.z[ j ] - S[ R.Z ] ) - THINGS[ g.course.kind[ j ] ].d; if ( d < best ) best = d, i = j; }
		bad.push( `seed ${seed}: down after ${g.distance.toFixed( 0 )} m, ${i < 0 ? 'nothing near' : THINGS[ g.course.kind[ i ] ].name} in lane ${g.lane}, at x ${S[ R.X ].toFixed( 2 )}, rows ${JSON.stringify( g.course.rows.filter( ( r ) => Math.abs( r[ 0 ] + S[ R.Z ] ) < 14 ).map( ( r ) => [ + r[ 0 ].toFixed( 1 ), r[ 1 ], r[ 2 ] ] ) )}, s ${( - S[ R.Z ] ).toFixed( 1 )}` );

	}

}
for ( let seed = 1; seed <= 20; seed ++ ) idle += play( seed, null, 120 ).distance / 20;
const a = play( 5, pilot, 90 ), b = play( 5, pilot, 90 );
console.log( `${runs} runs of ${seconds} s: ${runs - bad.length} got through, ${( far / runs ).toFixed( 0 )} m and ${( cleared / runs ).toFixed( 0 )} obstacles and ${( coins / runs ).toFixed( 0 )} coins each, ${( high / all * 100 ).toFixed( 0 )} % of the time on roofs, up to ${most} of ${MAX} things at once, ${( ( Date.now() - t0 ) / 1000 ).toFixed( 1 )} s` );
console.log( `doing nothing ends after ${idle.toFixed( 0 )} m; repeats exactly: ${a.score === b.score && a.runner.s.every( ( v, i ) => v === b.runner.s[ i ] )}` );
bad.slice( 0, 12 ).forEach( ( l ) => console.log( '  ' + l ) );
process.exit( bad.length || a.score !== b.score ? 1 : 0 );
