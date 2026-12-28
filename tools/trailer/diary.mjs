// What happens in one run, in order. node tools/trailer/diary.mjs seed from to
import { newRun } from '../sim.mjs';
import { EVENT, STATE } from '../../src/sim/gameData.js';
import { distance, updateGame } from '../../src/sim/gameLogic.js';
import { stretchAt } from '../../src/sim/routeLogic.js';
import { MAX, POWERS, RUNNER, STRETCHES, THINGS } from '../../src/sim/balance.js';
import { pilot } from '../../src/sim/pilot.js';
const [ seed, from = 0, to = 500 ] = process.argv.slice( 2 ).map( Number ), g = newRun( seed ), E = Object.fromEntries( Object.entries( EVENT ).map( ( [ k, v ] ) => [ v, k.toLowerCase() ] ) );
let heard = 0, up = false, kind = '', lane = 1, coins = 0, line = '';
const out = ( s ) => { if ( distance( g ) >= from ) line += ` ${Math.round( distance( g ) )}:${s}`; }, seen = new Set();
while ( g.state === STATE.RUN && distance( g ) < to ) {

	pilot( g ); updateGame( g, 1 / 60 );
	const S = g.body, k = STRETCHES[ stretchAt( g, Math.floor( - S.z[ RUNNER ] / 72 ) ) ];
	if ( k !== kind ) { if ( line ) console.log( line ); line = `[${kind = k}]`; }
	for ( ; heard < g.eventHead; heard ++ ) { const i = heard % MAX.events, e = g.eventKind[ i ], a = g.eventValue[ i ]; if ( e === EVENT.COIN ) coins ++; else if ( ! [ EVENT.CLEAR, EVENT.FLOW ].includes( e ) ) out( E[ e ] + ( e === EVENT.POWER ? ' ' + POWERS[ a ].name : '' ) + ( e === EVENT.LAND ? ' y' + S.y[ RUNNER ].toFixed( 1 ) : '' ) ); }
	if ( g.lane !== lane ) out( `lane ${lane}>${lane = g.lane}` );
	if ( S.y[ RUNNER ] > 3.8 !== up ) { up = ! up; out( up ? 'ROOF' : 'down' ); }
	for ( let i = 0; i < MAX.things; i ++ ) if ( g.thingKind[ i ] >= 0 && - S.z[ RUNNER ] > g.thingWake[ i ] && THINGS[ g.thingKind[ i ] ].train && Math.abs( g.thingZ[ i ] - THINGS[ g.thingKind[ i ] ].d - S.z[ RUNNER ] ) < .4 && ! seen.has( g.thingSerial[ i ] ) ) { seen.add( g.thingSerial[ i ] ); out( `<${THINGS[ g.thingKind[ i ] ].name} lane ${Math.round( g.thingX[ i ] / 4.2 ) + 1} ${C.v[ i ].toFixed( 0 )}m/s>` ); }

}
console.log( line, 'coins', coins );
