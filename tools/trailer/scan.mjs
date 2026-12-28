// Looks through simulated runs for moments worth filming. node tools/trailer/scan.mjs [seeds] [metres]
import { newRun } from '../sim.mjs';
import { ACT, EVENT, STATE } from '../../src/sim/gameData.js';
import { distance, updateGame } from '../../src/sim/gameLogic.js';
import { stretchAt } from '../../src/sim/routeLogic.js';
import { MAX, POWERS, RUNNER, STRETCHES, THINGS } from '../../src/sim/balance.js';
import { pilot } from '../../src/sim/pilot.js';
const seeds = + process.argv[ 2 ] || 12, metres = + process.argv[ 3 ] || 1500, found = {};
const add = ( what, score, seed, s, note ) => ( found[ what ] ??= [] ).push( { score, seed, s: Math.round( s ), note } );
for ( let seed = 1; seed <= seeds; seed ++ ) {

	const g = newRun( seed );
	let heard = 0, up = null, air = null, roofs = 0;
	const passed = new Set();
	while ( g.state === STATE.RUN && distance( g ) < metres ) {

		pilot( g ); updateGame( g, 1 / 60 );
		const S = g.body, s = distance( g ), y = S.y[ RUNNER ], where = STRETCHES[ stretchAt( g, Math.floor( - S.z[ RUNNER ] / 72 ) ) ];
		for ( ; heard < g.eventHead; heard ++ ) {

			const i = heard % MAX.events, e = g.eventKind[ i ], a = g.eventValue[ i ];
			if ( e === EVENT.JUMP ) air = { s, y, t: g.time, spring: g.power[ 1 ] > 0, coins: g.coins };
			if ( e === EVENT.LAND && air ) { const far = s - air.s; if ( air.y > 3 && y > 3 ) add( 'roof leap', far + ( g.coins - air.coins ), seed, air.s, `${far.toFixed( 0 )} m, ${g.coins - air.coins} coins, ${where}` ); if ( air.spring && air.y < 1 ) add( 'spring', far + ( y > 3 ? 30 : 0 ), seed, air.s, `${far.toFixed( 0 )} m to height ${y.toFixed( 1 )}, ${where}` ); air = null; }
			if ( e === EVENT.SLIDE ) add( 'slide', S.act[ RUNNER ] === ACT.SLIDE ? - S.vz[ RUNNER ] : 0, seed, s, where );
			if ( e === EVENT.VAULT ) add( 'vault', - S.vz[ RUNNER ], seed, s, where );
			if ( e === EVENT.POWER ) add( 'power ' + POWERS[ a ].name, - S.vz[ RUNNER ], seed, s, where );
			if ( e === EVENT.NEAR ) add( 'near', a, seed, s, where );

		}
		if ( y > 3.9 && S.act[ RUNNER ] === ACT.RUN ) { up ??= { s, coins: g.coins }; } else if ( up && y < 1 ) { add( 'roof run', s - up.s, seed, up.s, `${( s - up.s ).toFixed( 0 )} m up there, ${g.coins - up.coins} coins, ${where}` ); up = null; }
		// Trains coming the other way, on the next track.
		for ( let i = 0; i < MAX.things; i ++ ) if ( g.thingKind[ i ] >= 0 && g.thingV[ i ] > 1 && THINGS[ g.thingKind[ i ] ].train && Math.abs( g.thingZ[ i ] - S.z[ RUNNER ] ) < .4 && ! passed.has( i + ':' + Math.round( g.thingV[ i ] ) ) ) add( 'oncoming', g.thingV[ i ] + ( Math.abs( g.thingX[ i ] - S.x[ RUNNER ] ) < 5 ? 10 : 0 ) + ( y < 1 ? 5 : 0 ), seed, s, `${THINGS[ g.thingKind[ i ] ].name} at ${g.thingV[ i ].toFixed( 0 )} m/s, ${( g.thingX[ i ] - S.x[ RUNNER ] ).toFixed( 1 )} m beside, runner at ${y.toFixed( 1 )}, ${where}` );

	}

}
for ( const k in found ) { console.log( `\n${k}: ${found[ k ].length}` ); for ( const f of found[ k ].sort( ( a, b ) => b.score - a.score ).slice( 0, 7 ) ) console.log( `  seed ${f.seed} at ${f.s} m: ${f.note}` ); }
