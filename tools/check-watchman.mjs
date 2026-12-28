// Plays with a clumsy player and watches the watchman, without graphics. node tools/check-watchman.mjs [--runs=60 --seconds=120 --verbose]
// Close behind for as long as a stumble is the end, gone afterwards, never through anything solid, and there when somebody is caught or has crashed.
import { newRun } from './sim.mjs';
import { ACT, MODE, STATE } from '../src/sim/gameData.js';
import { isChased, trip, updateGame } from '../src/sim/gameLogic.js';
import { isFree } from '../src/sim/bodyLogic.js';
import { topOf } from '../src/sim/courseLogic.js';
import { MAX, PASS, RUNNER, THINGS, WATCHMAN } from '../src/sim/balance.js';
import { pilot } from '../src/sim/pilot.js';
import { rand } from '../src/world/layout.js';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, v = true ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v ]; } ) ), runs = + ( opt.runs || 60 ), seconds = + ( opt.seconds || 120 ), H = 1 / 60;

/** The solid thing they are inside of, or -1. */
const inside = ( g ) => {

	const s = g.body, act = s.act[ WATCHMAN ], top = s.y[ WATCHMAN ] + ( act === ACT.SLIDE ? .8 : 1.5 );
	for ( let i = 0; i < MAX.things; i ++ ) {

		if ( g.thingKind[ i ] < 0 ) continue;
		const t = THINGS[ g.thingKind[ i ] ];
		if ( t.act === PASS.TAKE || Math.abs( s.x[ WATCHMAN ] - g.thingX[ i ] ) > t.w + .1 || Math.abs( s.z[ WATCHMAN ] - g.thingZ[ i ] ) > t.d + .05 ) continue;
		if ( s.y[ WATCHMAN ] < ( t.step ? topOf( g, i, s.z[ WATCHMAN ] ) - .35 : g.thingY[ i ] + t.y1 - .25 ) && top > g.thingY[ i ] + t.y0 && act !== ACT.VAULT ) return i;

	}
	return - 1;

};
const bad = [], what = {};
let chases = 0, seen = 0, through = 0, shaken = 0, worst = 0, late = 0, startGap = 9, after = 0, afterSeen = 0, jumps = 0;
for ( let seed = 1; seed <= runs; seed ++ ) {

	const g = newRun( seed ), r = rand( seed * 77 + 5 );
	let next = 7 + r() * 5, since = 99, last = new Float64Array( 3 ), was = 0, clip = false;
	for ( let t = 0; t < seconds && g.state === STATE.RUN; t += H ) {

		pilot( g );
		if ( t > next && g.shaky <= 0 && isFree( g.body, RUNNER ) ) { trip( g ); next = t + 9 + r() * 6; since = 0; chases ++; clip = false; }
		const danger = g.shaky;
		updateGame( g, H );
		since += H;
		if ( t < 2.5 ) startGap = Math.min( startGap, g.chaseGap );
		if ( danger > 0 && g.shaky === 0 && since < 4 ) shaken ++;
		if ( since > .6 && since < .65 ) { if ( g.chaseGap > 2.4 ) { late ++; if ( opt.verbose ) console.log( `  late: seed ${seed} t ${t.toFixed( 2 )} gap ${g.chaseGap.toFixed( 2 )} mode ${g.chaseMode} act ${g.body.act[ WATCHMAN ]}/${g.body.act[ RUNNER ]} speed ${( - g.body.vz[ WATCHMAN ] ).toFixed( 1 )}/${( - g.body.vz[ RUNNER ] ).toFixed( 1 )} shaky ${g.shaky.toFixed( 2 )} lane ${g.chaseLane}/${g.lane} y ${g.body.y[ WATCHMAN ].toFixed( 2 )}/${g.body.y[ RUNNER ].toFixed( 2 )}` ); } worst = Math.max( worst, g.chaseGap ); }
		if ( since > 6 && since < 8 ) { after ++; if ( isChased( g ) && g.chaseGap < 3.4 ) afterSeen ++; }
		if ( isChased( g ) && g.chaseGap < 3.6 && g.chaseMode === MODE.CHASE ) {

			seen ++;
			const i = inside( g );
			if ( i >= 0 ) { through ++; if ( ! clip ) { clip = true; const n = THINGS[ g.thingKind[ i ] ].name; what[ n ] = ( what[ n ] ?? 0 ) + 1; if ( opt.verbose ) console.log( `  seed ${seed} t ${t.toFixed( 2 )} in ${n} act ${g.body.act[ WATCHMAN ]} y ${g.body.y[ WATCHMAN ].toFixed( 2 )} runner y ${g.body.y[ RUNNER ].toFixed( 2 )} gap ${g.chaseGap.toFixed( 2 )} lane ${g.chaseLane}/${g.lane}` ); } }

		}
		// Nobody may jump from one place to another.
		if ( isChased( g ) && was === g.chaseSerial ) { const s = g.body, d = Math.hypot( s.x[ WATCHMAN ] - last[ 0 ], s.y[ WATCHMAN ] - last[ 1 ], s.z[ WATCHMAN ] - last[ 2 ] ); if ( d > 40 * H ) jumps ++; }
		was = g.chaseSerial;
		last.set( [ g.body.x[ WATCHMAN ], g.body.y[ WATCHMAN ], g.body.z[ WATCHMAN ] ] );

	}

}
// Caught: a second stumble inside the time. Crashed: they come up and stand beside the runner.
let caught = 0, held = 0, crashed = 0, came = 0;
for ( let seed = 1; seed <= 40; seed ++ ) {

	const g = newRun( seed );
	let t = 0;
	for ( ; t < 9 + seed * .37; t += H ) { pilot( g ); updateGame( g, H ); }
	while ( ! isFree( g.body, RUNNER ) ) { updateGame( g, H ); }
	trip( g );
	for ( let k = 0; k < 90; k ++ ) { pilot( g ); updateGame( g, H ); }
	// Shaken off in the meantime: another matter.
	if ( g.state !== STATE.RUN || g.shaky <= 0 ) continue;
	trip( g );
	if ( ! g.caught ) { if ( g.shaky > 0 && g.chaseMode !== MODE.LEAVE ) bad.push( `seed ${seed}: second stumble, not caught, shaky ${g.shaky.toFixed( 2 )}, act ${g.body.act[ RUNNER ]}, state ${g.state}` ); continue; }
	caught ++;
	for ( let k = 0; k < 110; k ++ ) updateGame( g, H );
	const a = g.body, b = a, d = Math.hypot( a.x[ WATCHMAN ] - b.x[ RUNNER ], a.z[ WATCHMAN ] - b.z[ RUNNER ] );
	if ( d < 1 && d > .45 && Math.abs( a.y[ WATCHMAN ] - b.y[ RUNNER ] ) < .4 && - b.vz[ RUNNER ] < .2 ) held ++; else if ( opt.verbose ) console.log( `  caught, seed ${seed}: ${d.toFixed( 2 )} m apart, heights ${a.y[ WATCHMAN ].toFixed( 2 )} ${b.y[ RUNNER ].toFixed( 2 )}, speed ${( - b.vz[ RUNNER ] ).toFixed( 2 )}` );

}
for ( let seed = 1; seed <= 60; seed ++ ) {

	const g = newRun( seed );
	const stop = 6 + seed * .5;
	for ( let t = 0; t < 120 && g.state === STATE.RUN; t += H ) { if ( t < stop ) pilot( g ); updateGame( g, H ); }
	if ( g.caught || g.state === STATE.RUN ) continue;
	crashed ++;
	for ( let k = 0; k < 100; k ++ ) updateGame( g, H );
	const a = g.body, b = a;
	if ( g.chaseMode === MODE.STAND ) { came ++; const d = Math.hypot( a.x[ WATCHMAN ] - b.x[ RUNNER ], a.z[ WATCHMAN ] - b.z[ RUNNER ] ); if ( d > 1.6 || inside( g ) >= 0 ) bad.push( `seed ${seed}: after a crash ${d.toFixed( 2 )} m away${inside( g ) >= 0 ? ', inside something' : ''}` ); }

}
const share = through / Math.max( seen, 1 ) * 100;
console.log( `${chases} stumbles in ${runs} runs: ${worst.toFixed( 2 )} m behind at worst after 0.6 s (${late} later than that), shaken off ${shaken} times, in view long after ${( afterSeen / Math.max( after, 1 ) * 100 ).toFixed( 1 )} % of the time` );
console.log( `at the start as close as ${startGap.toFixed( 2 )} m; inside something ${share.toFixed( 2 )} % of the pictures they are in: ${JSON.stringify( what )}; sudden moves ${jumps}` );
console.log( `caught ${caught}, held properly ${held}; crashed ${crashed}, came up ${came}` );
if ( share > .6 ) bad.push( 'runs through things' );
if ( late > chases * .04 ) bad.push( 'comes too late' );
if ( afterSeen > after * .02 ) bad.push( 'does not leave' );
if ( jumps ) bad.push( 'jumps about' );
if ( held < caught * .9 ) bad.push( 'does not hold on' );
bad.slice( 0, 12 ).forEach( ( l ) => console.log( '  ' + l ) );
console.log( bad.length ? 'FAILED' : 'ok' );
process.exit( bad.length ? 1 : 0 );
