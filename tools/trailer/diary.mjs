// What happens in one run, in order. node tools/trailer/diary.mjs seed from to
import { Game, EVENT, STATE } from '../../src/sim/game.js';
import { ACT, R } from '../../src/sim/runner.js';
import { POWERS, THINGS } from '../../src/sim/balance.js';
import { MAX } from '../../src/sim/course.js';
import { pilot } from '../../src/sim/pilot.js';
const [ seed, from = 0, to = 500 ] = process.argv.slice( 2 ).map( Number ), g = new Game( { seed } ), E = Object.fromEntries( Object.entries( EVENT ).map( ( [ k, v ] ) => [ v, k.toLowerCase() ] ) );
g.start();
let heard = 0, up = false, kind = '', lane = 1, coins = 0, line = '';
const out = ( s ) => { if ( g.distance >= from ) line += ` ${Math.round( g.distance )}:${s}`; }, seen = new Set();
while ( g.state === STATE.RUN && g.distance < to ) {

	pilot( g ); g.update( 1 / 60 );
	const S = g.runner.s, C = g.course, k = g.route.at( Math.floor( - S[ R.Z ] / 72 ) );
	if ( k !== kind ) { if ( line ) console.log( line ); line = `[${kind = k}]`; }
	for ( ; heard < g.head; heard ++ ) { const i = heard % 64 * 4, e = g.events[ i ], a = g.events[ i + 1 ]; if ( e === EVENT.COIN ) coins ++; else if ( ! [ EVENT.CLEAR, EVENT.FLOW ].includes( e ) ) out( E[ e ] + ( e === EVENT.POWER ? ' ' + POWERS[ a ].name : '' ) + ( e === EVENT.LAND ? ' y' + S[ R.Y ].toFixed( 1 ) : '' ) ); }
	if ( g.lane !== lane ) out( `lane ${lane}>${lane = g.lane}` );
	if ( S[ R.Y ] > 3.8 !== up ) { up = ! up; out( up ? 'ROOF' : 'down' ); }
	for ( let i = 0; i < MAX; i ++ ) if ( C.kind[ i ] >= 0 && - S[ R.Z ] > C.wake[ i ] && THINGS[ C.kind[ i ] ].train && Math.abs( C.z[ i ] - THINGS[ C.kind[ i ] ].d - S[ R.Z ] ) < .4 && ! seen.has( C.serial[ i ] ) ) { seen.add( C.serial[ i ] ); out( `<${THINGS[ C.kind[ i ] ].name} lane ${Math.round( C.x[ i ] / 4.2 ) + 1} ${C.v[ i ].toFixed( 0 )}m/s>` ); }

}
console.log( line, 'coins', coins );
