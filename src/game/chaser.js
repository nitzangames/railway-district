// The watchman on screen: the simulation (sim/watchmanLogic.js) says where they run, here they get a body, an outstretched hand, a torch to shake and eyes for the runner.
import { hush } from '../character/faceLogic.js';
import { coverPerson, createPerson, resetPerson, updatePerson } from '../character/person.js';
import { A, NA } from '../character/channels.js';
import { ease, RAD, clamp } from '../character/quat.js';
import { WATCHMAN } from '../sim/balance.js';
import { ACT, MODE } from '../sim/gameData.js';
import { groundAt } from '../sim/courseLogic.js';

const RIGHT = 0, LEFT = 1;
/** Arms for what is not running, given in degrees. */
const pose = ( p ) => { const o = new Float64Array( NA ); for ( const k in p ) o[ A[ k ] ] = p[ k ] * RAD; return o; };
const SHAKE = pose( { flex: 128, out: 26, turn: 8, elbow: 66, palm: 10, wrist: 0, wristSide: 0, curl: 62, shrug: 10, reach: 6 } );
const POINT = pose( { flex: 34, out: 12, turn: 26, elbow: 62, palm: 10, wrist: 0, wristSide: - 12, curl: 62, shrug: 2, reach: 4 } );
const HIP = pose( { flex: - 26, out: 42, turn: 46, elbow: 96, palm: - 10, wrist: 24, wristSide: 0, curl: 46, shrug: 2, reach: - 4 } );

/** runner: the person they are after. shake, point, grab, stoop: how much of each there is, 0 to 1. */
export function createChaser( { scene, M }, loaded, gd, runner ) {

	const chaser = { person: createPerson( scene, loaded, M, { ground: ( x, z ) => groundAt( gd, x, z, gd.view.y[ WATCHMAN ] ) } ), runner, serial: - 1, opening: false, shake: 0, point: 0, grab: 0, stoop: 0, forced: false };
	chaser.person.group.visible = false;
	chaser.person.face.temper = 1;
	return chaser;

}

const to = ( now, want, rate, dt ) => now + ( want - now ) * ( 1 - Math.exp( - dt * rate ) );

export function clearChaser( chaser ) { hush( chaser.person.face ); chaser.serial = - 1; chaser.shake = chaser.point = chaser.grab = chaser.stoop = 0; chaser.person.group.visible = chaser.forced; }

/** Visible, for building pipelines ahead of time. */
export function showChaser( chaser, on ) { chaser.forced = on; chaser.person.group.visible = on; }

/** After the runner has moved. */
export function updateChaser( chaser, gd, dt, shift, time ) {

	const { person, runner } = chaser, { chaseMode: mode, chaseAge: age, chaseGap: gap } = gd, group = person.group, on = mode !== MODE.AWAY;
	group.visible = chaser.forced || on;
	if ( ! on ) return;
	if ( chaser.serial !== gd.chaseSerial ) { resetPerson( person ); chaser.serial = gd.chaseSerial; chaser.opening = gd.time < 1; chaser.shake = chaser.point = chaser.grab = chaser.stoop = 0; }
	const m = person.motion, S = gd.view, rig = person.rig, his = runner.rig, stand = mode === MODE.STAND, held = mode === MODE.CATCH, slow = - S.vz[ WATCHMAN ] < 2.5;

	// A shout and a shaken torch at the start; over someone on the ground, the torch points at them and the other hand is on the hip.
	chaser.shake = to( chaser.shake, chaser.opening && age > .15 && age < 1.7 ? 1 : 0, 9, dt );
	chaser.point = to( chaser.point, stand && slow ? 1 : 0, 6, dt );
	chaser.stoop = to( chaser.stoop, stand && slow ? .30 : 0, 5, dt );
	m.arm[ RIGHT ].set( chaser.point > chaser.shake ? POINT : SHAKE );
	m.arm[ RIGHT ][ A.elbow ] += Math.sin( time * 17 ) * .34 * chaser.shake;
	m.arm[ RIGHT ][ A.flex ] += Math.sin( time * 17 + .8 ) * .13 * chaser.shake;
	m.armW[ RIGHT ] = Math.max( chaser.shake, chaser.point );
	m.arm[ LEFT ].set( HIP );
	m.armW[ LEFT ] = chaser.point;
	m.fist[ RIGHT ] = 1;
	m.stoop = chaser.stoop;

	// The free hand goes for the hood: almost, while they are close; for good once the runner is caught.
	const almost = mode === MODE.CHASE ? ease( 2.6, 1.8, gap ) * ( .62 + .30 * Math.sin( time * 5.2 ) ) : 0;
	chaser.grab = to( chaser.grab, held ? ease( 1.6, .9, gap ) : almost, held ? 16 : 7, dt );
	const n = his.id.hood >= 0 ? his.id.hood : his.id.neck, g = runner.group.position, t = m.touchAt[ LEFT ];
	m.touchW[ LEFT ] = chaser.grab;
	t[ 0 ] = g.x + his.P[ n * 3 ]; t[ 1 ] = g.y + his.P[ n * 3 + 1 ] - .02; t[ 2 ] = g.z - shift + his.P[ n * 3 + 2 ] + .07;

	// Eyes on them.
	const h = his.id.head, dx = g.x + his.P[ h * 3 ] - S.x[ WATCHMAN ], dy = g.y + his.P[ h * 3 + 1 ] - ( rig.P[ rig.id.head * 3 + 1 ] || S.y[ WATCHMAN ] + 1.6 ), dz = g.z - shift + his.P[ h * 3 + 2 ] - S.z[ WATCHMAN ], far = Math.hypot( dx, dz );
	m.look[ 0 ] = to( m.look[ 0 ], far > .3 ? clamp( Math.atan2( - dx, - dz ) - S.yaw[ WATCHMAN ], - 1.1, 1.1 ) : 0, 8, dt );
	m.look[ 1 ] = to( m.look[ 1 ], clamp( Math.atan2( - dy, Math.max( far, .4 ) ), - .3, .85 ) * ( stand ? 1 : .6 ), 8, dt );
	updatePerson( person, dt, S, WATCHMAN );
	group.position.z += shift;

	// The runner looks round at the shouting, and at whoever has got hold of them.
	const l = runner.motion.look, back = gd.chaseSide * ( chaser.opening && age > .55 && age < 1.35 ? 1 : held && runner.motion.act >= ACT.CAUGHT ? .8 : 0 );
	l[ 0 ] = to( l[ 0 ], - back, 7, dt );

}

export function coverChaser( chaser, gd, pipe, camera, sun ) { if ( chaser.person.group.visible && gd.chaseMode !== MODE.AWAY ) coverPerson( chaser.person, pipe, camera, sun ); }
