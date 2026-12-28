// The watchman on screen: the simulation (sim/watchman.js) says where they run, here they get a body, an outstretched hand, a torch to shake and eyes for the runner.
import { Person } from '../character/person.js';
import { A } from '../character/channels.js';
import { ease, RAD, clamp } from '../character/quat.js';
import { R } from '../sim/runner.js';
import { MODE } from '../sim/watchman.js';

const RIGHT = 0, LEFT = 1;
/** Arms for what is not running. Degrees. */
const SHAKE = { flex: 128, out: 26, turn: 8, elbow: 66, palm: 10, wrist: 0, wristSide: 0, curl: 62, shrug: 10, reach: 6 };
const POINT = { flex: 34, out: 12, turn: 26, elbow: 62, palm: 10, wrist: 0, wristSide: - 12, curl: 62, shrug: 2, reach: 4 };
const HIP = { flex: - 26, out: 42, turn: 46, elbow: 96, palm: - 10, wrist: 24, wristSide: 0, curl: 46, shrug: 2, reach: - 4 };
const put = ( o, pose ) => { for ( const k in pose ) o[ A[ k ] ] = pose[ k ] * RAD; };

export class Chaser {

	constructor( { scene, M }, loaded, game, runner ) {

		this.game = game;
		this.runner = runner;
		this.person = new Person( scene, loaded, M, { ground: ( x, z ) => game.course.ground( x, z, game.watchman.view[ R.Y ] ) } );
		this.person.group.visible = false;
		this.clear();

	}

	clear() { this.serial = - 1; this.shake = this.point = this.grab = this.stoop = 0; this.person.group.visible = this.forced ?? false; }

	/** Visible, for building pipelines ahead of time. */
	all( on ) { this.forced = on; this.person.group.visible = on; }

	/** After the runner has moved. */
	update( dt, shift, time ) {

		const { game, person, runner } = this, w = game.watchman, group = person.group, fresh = this.serial !== w.serial;
		group.visible = this.forced || w.on;
		if ( ! w.on ) return;
		if ( fresh ) { person.reset(); this.serial = w.serial; this.opening = game.time < 1; this.shake = this.point = this.grab = this.stoop = 0; }
		const m = person.motion, S = w.view, rig = person.rig, his = runner.rig, stand = w.mode === MODE.STAND, held = w.mode === MODE.CATCH, slow = - S[ R.VZ ] < 2.5;
		const to = ( now, want, rate ) => now + ( want - now ) * ( 1 - Math.exp( - dt * rate ) );

		// A shout and a shaken torch at the start; over someone on the ground, the torch points at them and the other hand is on the hip.
		this.shake = to( this.shake, this.opening && w.age > .15 && w.age < 1.7 ? 1 : 0, 9 );
		this.point = to( this.point, stand && slow ? 1 : 0, 6 );
		this.stoop = to( this.stoop, stand && slow ? .30 : 0, 5 );
		put( m.arm[ RIGHT ], this.point > this.shake ? POINT : SHAKE );
		m.arm[ RIGHT ][ A.elbow ] += Math.sin( time * 17 ) * .34 * this.shake;
		m.arm[ RIGHT ][ A.flex ] += Math.sin( time * 17 + .8 ) * .13 * this.shake;
		m.armW[ RIGHT ] = Math.max( this.shake, this.point );
		put( m.arm[ LEFT ], HIP );
		m.armW[ LEFT ] = this.point;
		m.fist[ RIGHT ] = 1;
		m.stoop = this.stoop;

		// The free hand goes for the hood: almost, while they are close; for good once the runner is caught.
		const almost = w.mode === MODE.CHASE ? ease( 2.6, 1.8, w.gap ) * ( .62 + .30 * Math.sin( time * 5.2 ) ) : 0;
		this.grab = to( this.grab, held ? ease( 1.6, .9, w.gap ) : almost, held ? 16 : 7 );
		const n = his.id.hood >= 0 ? his.id.hood : his.id.neck, g = runner.group.position, t = m.touch[ LEFT ];
		t.w = this.grab;
		t.at[ 0 ] = g.x + his.P[ n * 3 ]; t.at[ 1 ] = g.y + his.P[ n * 3 + 1 ] - .02; t.at[ 2 ] = g.z - shift + his.P[ n * 3 + 2 ] + .07;

		// Eyes on them.
		const h = his.id.head, dx = g.x + his.P[ h * 3 ] - S[ R.X ], dy = g.y + his.P[ h * 3 + 1 ] - ( rig.P[ rig.id.head * 3 + 1 ] || S[ R.Y ] + 1.6 ), dz = g.z - shift + his.P[ h * 3 + 2 ] - S[ R.Z ], far = Math.hypot( dx, dz );
		m.look[ 0 ] = to( m.look[ 0 ], far > .3 ? clamp( Math.atan2( - dx, - dz ) - S[ R.YAW ], - 1.1, 1.1 ) : 0, 8 );
		m.look[ 1 ] = to( m.look[ 1 ], clamp( Math.atan2( - dy, Math.max( far, .4 ) ), - .3, .85 ) * ( stand ? 1 : .6 ), 8 );
		person.update( dt, S );
		group.position.z += shift;

		// The runner looks round at the shouting, and at whoever has got hold of them.
		const l = runner.motion.look, back = w.side * ( this.opening && w.age > .55 && w.age < 1.35 ? 1 : held && runner.motion.act >= 9 ? .8 : 0 );
		l[ 0 ] = to( l[ 0 ], - back, 7 );

	}

	cover( pipe, camera, sun ) { if ( this.person.group.visible && this.game.watchman.on ) this.person.cover( pipe, camera, sun ); }

}
