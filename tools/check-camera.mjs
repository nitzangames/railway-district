// Follows many whole runs with the game camera, without drawing: does it ever snap, enter something, or lose the runner?
// node tools/check-camera.mjs [--runs=24 --seconds=90 --first=1 --list]
import * as THREE from 'three/webgpu';
import { newRun } from './sim.mjs';
import { STATE } from '../src/sim/gameData.js';
import { isChased, trip as stumble, updateGame } from '../src/sim/gameLogic.js';
import { isFree } from '../src/sim/bodyLogic.js';
import { ceilingAt, topOf } from '../src/sim/courseLogic.js';
import { pilot } from '../src/sim/pilot.js';
import { MAX, PASS, RUNNER, THINGS, WATCHMAN } from '../src/sim/balance.js';
import { createGameCamera, updateCamera } from '../src/game/camera.js';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => a.replace( /^--/, '' ).split( '=' ) ).map( ( [ k, v ] ) => [ k, v ?? '1' ] ) ), runs = + opt.runs || 24, seconds = + opt.seconds || 90, first = + opt.first || 1, dt = 1 / 60;
const camera = new THREE.PerspectiveCamera( 60, 16 / 9, .1, 1000 ), p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), f = new THREE.Vector3(), g0 = new THREE.Vector3();
const worst = { snap: [ 0 ], turn: [ 0 ], inside: [ 0 ], lost: [ 0 ], low: [ 0 ], hidden: [ 0 ] }, count = { inside: 0, lost: 0, frames: 0, snap: 0, hidden: 0, chased: 0 };
const note = ( k, v, seed, s, more = '' ) => { if ( v > worst[ k ][ 0 ] ) worst[ k ] = [ v, `seed ${seed} at ${s.toFixed( 0 )} m ${more}` ]; };
for ( let seed = first; seed < first + runs; seed ++ ) {

	const g = newRun( seed ), cam = createGameCamera( camera );
	// --clumsy: they stumble every so often, and at last twice in a row; the camera is followed until the end panel comes.
	let trip = 6, after = 0;
	for ( let t = 0, n = 0; t < seconds && ( g.state === STATE.RUN || opt.clumsy && ( after += dt ) < 2.4 ); t += dt, n ++ ) {

		if ( opt.clumsy && t > trip && isFree( g.body, RUNNER ) && g.state === STATE.RUN ) { stumble( g ); trip = t > seconds * .6 && trip % 1 === 0 ? t + 1.03 : Math.ceil( t ) + 8; }

		pilot( g ); updateGame( g, dt ); updateCamera( cam, g, dt, 0, t );
		const v = g.view, s = - v.z[ RUNNER ];
		p.copy( camera.position ); p.z -= v.z[ RUNNER ];
		camera.getWorldDirection( f );
		if ( n > 90 ) {

			count.frames ++;
			// Change of velocity from one frame to the next, relative to the runner; metres a second.
			const jerk = Math.hypot( p.x - 2 * a.x + b.x, p.y - 2 * a.y + b.y, p.z - 2 * a.z + b.z ) / dt, turn = f.angleTo( g0 ) * 57.3;
			note( 'snap', jerk, seed, s, `x ${b.x.toFixed( 2 )} ${a.x.toFixed( 2 )} ${p.x.toFixed( 2 )}, y ${b.y.toFixed( 2 )} ${a.y.toFixed( 2 )} ${p.y.toFixed( 2 )}` ); note( 'turn', turn, seed, s );
			if ( jerk > 3 ) { count.snap ++; if ( opt.list ) console.log( seed, s.toFixed( 0 ), jerk.toFixed( 1 ), ( p.x - 2 * a.x + b.x ).toFixed( 3 ), ( p.y - 2 * a.y + b.y ).toFixed( 3 ), ( p.z - 2 * a.z + b.z ).toFixed( 3 ) ); }
			for ( let i = 0; i < MAX.things; i ++ ) {

				const k = g.thingKind[ i ]; if ( k < 0 || THINGS[ k ].act === PASS.TAKE ) continue;
				const T = THINGS[ k ], c = camera.position, dz = Math.abs( c.z - g.thingZ[ i ] ) - T.d, dx = Math.abs( c.x - g.thingX[ i ] ) - T.w, top = T.ramp ? topOf( g, i, c.z ) : g.thingY[ i ] + T.y1;
				const depth = Math.min( .15 - dz, .15 - dx, top + .15 - c.y );
				if ( depth > 0 && c.y > g.thingY[ i ] + T.y0 - .1 ) { count.inside ++; note( 'inside', depth, seed, s, `${T.name} at camera y ${c.y.toFixed( 2 )}, x ${c.x.toFixed( 2 )}` ); }

			}
			const head = new THREE.Vector3( v.x[ RUNNER ], v.y[ RUNNER ] + 1.0, v.z[ RUNNER ] ).project( camera ), out = Math.max( Math.abs( head.x ) - .8, Math.abs( head.y ) - .85 );
			if ( out > 0 ) { count.lost ++; note( 'lost', out, seed, s, `screen ${head.x.toFixed( 2 )}, ${head.y.toFixed( 2 )}, height ${v.y[ RUNNER ].toFixed( 1 )}` ); }
			// The watchman may stand beside the runner in the picture, not in front of them.
			if ( isChased( g ) && g.chaseGap < 5 && g.state === STATE.RUN ) {

				count.chased ++;
				const chest = new THREE.Vector3( v.x[ WATCHMAN ], v.y[ WATCHMAN ] + 1.2, v.z[ WATCHMAN ] ).project( camera ), size = .34 / ( Math.tan( camera.fov * Math.PI / 360 ) * camera.aspect * Math.max( .3, camera.position.z - v.z[ WATCHMAN ] ) ), cover = size + .03 - Math.abs( chest.x - head.x );
				if ( cover > 0 && camera.position.z > v.z[ WATCHMAN ] ) { count.hidden ++; note( 'hidden', cover, seed, s, `gap ${g.chaseGap.toFixed( 1 )}` ); }

			}
			const over = camera.position.y - ( ceilingAt( g, s - ( camera.position.z - v.z[ RUNNER ] ) ) - .15 );
			if ( over > 0 ) note( 'low', over, seed, s );

		}
		b.copy( a ); a.copy( p ); g0.copy( f );

	}

}
console.log( `${runs} runs, ${count.frames} frames` );
console.log( `hardest change of speed in one frame ${worst.snap[ 0 ].toFixed( 1 )} m/s, ${worst.snap[ 1 ]}; ${count.snap} frames above 3` );
console.log( `fastest turn ${worst.turn[ 0 ].toFixed( 2 )} degrees in a frame, ${worst.turn[ 1 ] ?? ''}` );
console.log( `inside something in ${count.inside} frames${worst.inside[ 1 ] ? `, worst ${worst.inside[ 0 ].toFixed( 2 )} m: ${worst.inside[ 1 ]}` : ''}` );
console.log( `runner out of the picture in ${count.lost} frames${worst.lost[ 1 ] ? `, worst: ${worst.lost[ 1 ]}` : ''}` );
if ( count.chased ) console.log( `watchman near in ${count.chased} frames, in front of the runner in ${( count.hidden / count.chased * 100 ).toFixed( 1 )} %${worst.hidden[ 1 ] ? `, most: ${worst.hidden[ 1 ]}` : ''}` );
console.log( `under bridges: ${worst.low[ 1 ] ? `into the ceiling by ${worst.low[ 0 ].toFixed( 2 )} m, ${worst.low[ 1 ]}` : 'fits' }` );
process.exit( worst.snap[ 0 ] > ( opt.clumsy ? 3.6 : 3 ) || count.inside || count.lost || worst.low[ 0 ] > 0 ? 1 : 0 );
