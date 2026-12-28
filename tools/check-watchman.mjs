// Plays with a clumsy player and watches the watchman, without graphics. node tools/check-watchman.mjs [--runs=60 --seconds=120 --verbose]
// Close behind for as long as a stumble is the end, gone afterwards, never through anything solid, and there when somebody is caught or has crashed.
import { Game, STATE } from '../src/sim/game.js';
import { ACT, R } from '../src/sim/runner.js';
import { CHASE, GAME, PASS, THINGS } from '../src/sim/balance.js';
import { MAX } from '../src/sim/course.js';
import { MODE } from '../src/sim/watchman.js';
import { pilot } from '../src/sim/pilot.js';
import { rand } from '../src/world/layout.js';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, v = true ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v ]; } ) ), runs = + ( opt.runs || 60 ), seconds = + ( opt.seconds || 120 ), H = 1 / 60;

/** The solid thing they are inside of, or -1. */
const inside = ( g ) => {

	const c = g.course, s = g.watchman.runner.s, act = s[ R.ACT ], top = s[ R.Y ] + ( act === ACT.SLIDE ? .8 : 1.5 );
	for ( let i = 0; i < MAX; i ++ ) {

		if ( c.kind[ i ] < 0 ) continue;
		const t = THINGS[ c.kind[ i ] ];
		if ( t.act === PASS.TAKE || Math.abs( s[ R.X ] - c.x[ i ] ) > t.w + .1 || Math.abs( s[ R.Z ] - c.z[ i ] ) > t.d + .05 ) continue;
		if ( s[ R.Y ] < ( t.step ? c.top( i, s[ R.Z ] ) - .35 : c.y[ i ] + t.y1 - .25 ) && top > c.y[ i ] + t.y0 && act !== ACT.VAULT ) return i;

	}
	return - 1;

};
const bad = [], what = {};
let chases = 0, seen = 0, through = 0, shaken = 0, worst = 0, late = 0, startGap = 9, after = 0, afterSeen = 0, jumps = 0;
for ( let seed = 1; seed <= runs; seed ++ ) {

	const g = new Game( { seed } ), r = rand( seed * 77 + 5 );
	g.start();
	let next = 7 + r() * 5, since = 99, last = new Float64Array( 3 ), was = 0, clip = false;
	for ( let t = 0; t < seconds && g.state === STATE.RUN; t += H ) {

		pilot( g );
		if ( t > next && g.shaky <= 0 && g.runner.free ) { g.trip(); next = t + 9 + r() * 6; since = 0; chases ++; clip = false; }
		const danger = g.shaky;
		g.update( H );
		since += H;
		const w = g.watchman;
		if ( t < 2.5 ) startGap = Math.min( startGap, w.gap );
		if ( danger > 0 && g.shaky === 0 && since < 4 ) shaken ++;
		if ( since > .6 && since < .65 ) { if ( w.gap > 2.4 ) { late ++; if ( opt.verbose ) console.log( `  late: seed ${seed} t ${t.toFixed( 2 )} gap ${w.gap.toFixed( 2 )} mode ${w.mode} act ${w.runner.s[ R.ACT ]}/${g.runner.s[ R.ACT ]} speed ${( - w.runner.s[ R.VZ ] ).toFixed( 1 )}/${( - g.runner.s[ R.VZ ] ).toFixed( 1 )} shaky ${g.shaky.toFixed( 2 )} lane ${w.lane}/${g.lane} y ${w.runner.s[ R.Y ].toFixed( 2 )}/${g.runner.s[ R.Y ].toFixed( 2 )}` ); } worst = Math.max( worst, w.gap ); }
		if ( since > 6 && since < 8 ) { after ++; if ( w.on && w.gap < 3.4 ) afterSeen ++; }
		if ( w.on && w.gap < 3.6 && w.mode === MODE.CHASE ) {

			seen ++;
			const i = inside( g );
			if ( i >= 0 ) { through ++; if ( ! clip ) { clip = true; const n = THINGS[ g.course.kind[ i ] ].name; what[ n ] = ( what[ n ] ?? 0 ) + 1; if ( opt.verbose ) console.log( `  seed ${seed} t ${t.toFixed( 2 )} in ${n} act ${w.runner.s[ R.ACT ]} y ${w.runner.s[ R.Y ].toFixed( 2 )} runner y ${g.runner.s[ R.Y ].toFixed( 2 )} gap ${w.gap.toFixed( 2 )} lane ${w.lane}/${g.lane}` ); } }

		}
		// Nobody may jump from one place to another.
		if ( w.on && was === w.serial ) { const s = w.runner.s, d = Math.hypot( s[ R.X ] - last[ 0 ], s[ R.Y ] - last[ 1 ], s[ R.Z ] - last[ 2 ] ); if ( d > 40 * H ) jumps ++; }
		was = w.serial;
		last.set( [ w.runner.s[ R.X ], w.runner.s[ R.Y ], w.runner.s[ R.Z ] ] );

	}

}
// Caught: a second stumble inside the time. Crashed: they come up and stand beside the runner.
let caught = 0, held = 0, crashed = 0, came = 0;
for ( let seed = 1; seed <= 40; seed ++ ) {

	const g = new Game( { seed } );
	g.start();
	let t = 0;
	for ( ; t < 9 + seed * .37; t += H ) { pilot( g ); g.update( H ); }
	while ( ! g.runner.free ) { g.update( H ); }
	g.trip();
	for ( let k = 0; k < 90; k ++ ) { pilot( g ); g.update( H ); }
	// Shaken off in the meantime: another matter.
	if ( g.state !== STATE.RUN || g.shaky <= 0 ) continue;
	g.trip();
	if ( ! g.caught ) { if ( g.shaky > 0 && g.watchman.mode !== MODE.LEAVE ) bad.push( `seed ${seed}: second stumble, not caught, shaky ${g.shaky.toFixed( 2 )}, act ${g.runner.s[ R.ACT ]}, state ${g.state}` ); continue; }
	caught ++;
	for ( let k = 0; k < 110; k ++ ) g.update( H );
	const a = g.watchman.runner.s, b = g.runner.s, d = Math.hypot( a[ R.X ] - b[ R.X ], a[ R.Z ] - b[ R.Z ] );
	if ( d < 1 && d > .45 && Math.abs( a[ R.Y ] - b[ R.Y ] ) < .4 && - b[ R.VZ ] < .2 ) held ++; else if ( opt.verbose ) console.log( `  caught, seed ${seed}: ${d.toFixed( 2 )} m apart, heights ${a[ R.Y ].toFixed( 2 )} ${b[ R.Y ].toFixed( 2 )}, speed ${( - b[ R.VZ ] ).toFixed( 2 )}` );

}
for ( let seed = 1; seed <= 60; seed ++ ) {

	const g = new Game( { seed } );
	g.start();
	const stop = 6 + seed * .5;
	for ( let t = 0; t < 120 && g.state === STATE.RUN; t += H ) { if ( t < stop ) pilot( g ); g.update( H ); }
	if ( g.caught || g.state === STATE.RUN ) continue;
	crashed ++;
	for ( let k = 0; k < 100; k ++ ) g.update( H );
	const a = g.watchman.runner.s, b = g.runner.s;
	if ( g.watchman.mode === MODE.STAND ) { came ++; const d = Math.hypot( a[ R.X ] - b[ R.X ], a[ R.Z ] - b[ R.Z ] ); if ( d > 1.6 || inside( g ) >= 0 ) bad.push( `seed ${seed}: after a crash ${d.toFixed( 2 )} m away${inside( g ) >= 0 ? ', inside something' : ''}` ); }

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
void [ CHASE, GAME ];
