// Gets the runner caught in many places and follows the camera round to the front of them, without drawing: does it snap, enter something, lose them, or
// end up where one cannot see their faces? And does anything on the line drive through the two of them?
// node tools/check-caught.mjs [--runs=360 --first=1 --list]
import * as THREE from 'three/webgpu';
import { newRun } from './sim.mjs';
import { STATE } from '../src/sim/gameData.js';
import { trip, updateGame } from '../src/sim/gameLogic.js';
import { isFree } from '../src/sim/bodyLogic.js';
import { ceilingAt, topOf } from '../src/sim/courseLogic.js';
import { pilot } from '../src/sim/pilot.js';
import { KIND_ACT, KIND_D, KIND_W, KIND_Y0, PASS, RUNNER, THINGS } from '../src/sim/balance.js';
import { createGameCamera, updateCamera } from '../src/game/camera.js';

const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, v = true ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v ]; } ) ), runs = + ( opt.runs || 360 ), first = + ( opt.first || 1 ), H = 1 / 60;
const camera = new THREE.PerspectiveCamera( 60, 16 / 9, .1, 1000 ), look = new THREE.Vector3(), before = new THREE.Vector3(), head = new THREE.Vector3();
const found = { inside: [], lost: [], snap: [], turn: [], low: [], through: [] };
let caught = 0, front = 0, hardest = 0, fastest = 0, slowest = 0;
for ( let seed = first; seed < first + runs; seed ++ ) {

	const g = newRun( seed ), cam = createGameCamera( camera );
	let next = 5 + seed * 1.7 % 70, time = 0;
	// Two stumbles in a row, the second one wherever they are by then: in the air, on a roof, between two tracks.
	for ( ; time < 100 && g.state === STATE.RUN; time += H ) {

		pilot( g );
		if ( time > next && ( isFree( g.body, RUNNER ) || g.shaky > 0 && time > next + .1 ) ) { trip( g ); next = time + 1.1 + seed % 7 * .2; }
		updateGame( g, H ); updateCamera( cam, g, H, 0, time );

	}
	if ( ! g.caught ) continue;
	caught ++;
	const seen = new Set(), say = ( k, more ) => { if ( ! seen.has( k ) ) { seen.add( k ); found[ k ].push( `seed ${seed}, after ${more}` ); } };
	const p = [ camera.position.clone(), camera.position.clone(), camera.position.clone() ];
	camera.getWorldDirection( before );
	let there = 0;
	for ( let t = 0; t < 5; t += H ) {

		updateGame( g, H ); updateCamera( cam, g, H, 0, time += H );
		const c = camera.position, v = g.view, x = v.x[ RUNNER ], y = v.y[ RUNNER ], z = v.z[ RUNNER ], at = `${t.toFixed( 2 )} s: `;
		p.shift(); p.push( c.clone() );
		camera.getWorldDirection( look );
		const turn = look.angleTo( before ) * 180 / Math.PI, jerk = t > H * 1.5 ? Math.hypot( p[ 2 ].x - 2 * p[ 1 ].x + p[ 0 ].x, p[ 2 ].y - 2 * p[ 1 ].y + p[ 0 ].y, p[ 2 ].z - 2 * p[ 1 ].z + p[ 0 ].z ) / H : 0;
		before.copy( look );
		hardest = Math.max( hardest, jerk ); fastest = Math.max( fastest, turn );
		if ( jerk > 5 ) say( 'snap', at + jerk.toFixed( 1 ) + ' m/s' );
		if ( turn > 8 ) say( 'turn', at + turn.toFixed( 1 ) + ' degrees' );
		for ( let j = 0; j < g.liveCount; j ++ ) {

			const i = g.live[ j ], k = g.thingKind[ i ];
			if ( KIND_ACT[ k ] === PASS.TAKE ) continue;
			const far = Math.abs( c.z - g.thingZ[ i ] ) - KIND_D[ k ];
			if ( far < .15 && Math.abs( c.x - g.thingX[ i ] ) < KIND_W[ k ] + .15 && c.y < topOf( g, i, c.z ) + .15 && c.y > g.thingY[ i ] + KIND_Y0[ k ] - .1 ) say( 'inside', at + THINGS[ k ].name );
			if ( t > 1.2 && g.thingV[ i ] > 0 && Math.abs( z - g.thingZ[ i ] ) < KIND_D[ k ] + .2 && Math.abs( x - g.thingX[ i ] ) < KIND_W[ k ] + .1 && topOf( g, i, z ) > y + .3 ) say( 'through', at + THINGS[ k ].name );

		}
		if ( c.y > ceilingAt( g, - c.z ) - .15 ) say( 'low', at );
		head.set( x, y + 1.3, z ).project( camera );
		if ( Math.abs( head.x ) > .8 || Math.abs( head.y ) > .9 || head.z > 1 ) say( 'lost', at + `at ${head.x.toFixed( 2 )}, ${head.y.toFixed( 2 )}` );
		if ( ! there && c.z < z - 1.2 ) there = t;

	}
	if ( there ) { front ++; slowest = Math.max( slowest, there ); }

}
const share = ( k ) => found[ k ].length / Math.max( 1, caught ), bad = [];
console.log( `caught ${caught} times; in front of them ${( front / caught * 100 ).toFixed( 1 )} % of the time, after ${slowest.toFixed( 2 )} s at the latest` );
console.log( `hardest change of speed in one frame ${hardest.toFixed( 1 )} m/s, fastest turn ${fastest.toFixed( 1 )} degrees in a frame` );
console.log( Object.entries( found ).map( ( [ k, l ] ) => `${k} ${l.length}` ).join( ', ' ) );
for ( const k in found ) for ( const l of found[ k ].slice( 0, opt.list ? 99 : 3 ) ) console.log( `  ${k}: ${l}` );
if ( front < caught * .9 ) bad.push( 'too seldom in front of them' );
for ( const k of [ 'inside', 'low' ] ) if ( found[ k ].length ) bad.push( k );
if ( share( 'snap' ) > .015 ) bad.push( 'snaps' );
if ( share( 'turn' ) > .01 ) bad.push( 'turns too fast' );
if ( share( 'lost' ) > .005 ) bad.push( 'loses them' );
if ( share( 'through' ) > .01 ) bad.push( 'traffic drives through them' );
console.log( bad.length ? `FAILED: ${bad.join( ', ' )}` : 'ok' );
process.exit( bad.length ? 1 : 0 );
