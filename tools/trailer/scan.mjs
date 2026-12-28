// Looks through simulated runs for moments worth filming. node tools/trailer/scan.mjs [seeds] [metres]
import { Game, EVENT, STATE } from '../../src/sim/game.js';
import { ACT, R } from '../../src/sim/runner.js';
import { PASS, POWERS, THINGS } from '../../src/sim/balance.js';
import { MAX } from '../../src/sim/course.js';
import { pilot } from '../../src/sim/pilot.js';
const seeds = + process.argv[ 2 ] || 12, metres = + process.argv[ 3 ] || 1500, found = {};
const add = ( what, score, seed, s, note ) => ( found[ what ] ??= [] ).push( { score, seed, s: Math.round( s ), note } );
for ( let seed = 1; seed <= seeds; seed ++ ) {

	const g = new Game( { seed } );
	g.start();
	let heard = 0, up = null, air = null, roofs = 0;
	const passed = new Set();
	while ( g.state === STATE.RUN && g.distance < metres ) {

		pilot( g ); g.update( 1 / 60 );
		const S = g.runner.s, s = g.distance, y = S[ R.Y ], C = g.course, where = g.route.at( Math.floor( - S[ R.Z ] / 72 ) );
		for ( ; heard < g.head; heard ++ ) {

			const i = heard % 64 * 4, e = g.events[ i ], a = g.events[ i + 1 ];
			if ( e === EVENT.JUMP ) air = { s, y, t: g.time, spring: g.power[ 1 ] > 0, coins: g.coins };
			if ( e === EVENT.LAND && air ) { const far = s - air.s; if ( air.y > 3 && y > 3 ) add( 'roof leap', far + ( g.coins - air.coins ), seed, air.s, `${far.toFixed( 0 )} m, ${g.coins - air.coins} coins, ${where}` ); if ( air.spring && air.y < 1 ) add( 'spring', far + ( y > 3 ? 30 : 0 ), seed, air.s, `${far.toFixed( 0 )} m to height ${y.toFixed( 1 )}, ${where}` ); air = null; }
			if ( e === EVENT.SLIDE ) add( 'slide', S[ R.ACT ] === ACT.SLIDE ? - S[ R.VZ ] : 0, seed, s, where );
			if ( e === EVENT.VAULT ) add( 'vault', - S[ R.VZ ], seed, s, where );
			if ( e === EVENT.POWER ) add( 'power ' + POWERS[ a ].name, - S[ R.VZ ], seed, s, where );
			if ( e === EVENT.NEAR ) add( 'near', a, seed, s, where );

		}
		if ( y > 3.9 && S[ R.ACT ] === ACT.RUN ) { up ??= { s, coins: g.coins }; } else if ( up && y < 1 ) { add( 'roof run', s - up.s, seed, up.s, `${( s - up.s ).toFixed( 0 )} m up there, ${g.coins - up.coins} coins, ${where}` ); up = null; }
		// Trains coming the other way, on the next track.
		for ( let i = 0; i < MAX; i ++ ) if ( C.kind[ i ] >= 0 && C.v && C.v[ i ] > 1 && THINGS[ C.kind[ i ] ].train && Math.abs( C.z[ i ] - S[ R.Z ] ) < .4 && ! passed.has( i + ':' + Math.round( C.v[ i ] ) ) ) add( 'oncoming', C.v[ i ] + ( Math.abs( C.x[ i ] - S[ R.X ] ) < 5 ? 10 : 0 ) + ( y < 1 ? 5 : 0 ), seed, s, `${THINGS[ C.kind[ i ] ].name} at ${C.v[ i ].toFixed( 0 )} m/s, ${( C.x[ i ] - S[ R.X ] ).toFixed( 1 )} m beside, runner at ${y.toFixed( 1 )}, ${where}` );

	}

}
for ( const k in found ) { console.log( `\n${k}: ${found[ k ].length}` ); for ( const f of found[ k ].sort( ( a, b ) => b.score - a.score ).slice( 0, 7 ) ) console.log( `  seed ${f.seed} at ${f.s} m: ${f.note}` ); }
