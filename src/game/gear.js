// Power-ups as the runner wears them, for as long as they last: springs strapped under the shoes, the magnet in the right hand.
// The springs are real ones, in small: they give under the runner's weight, stretch as the foot leaves, and quiver in the air.
import * as THREE from 'three/webgpu';
import { SHADOW_LAYER } from '../world/world.js';
import { OUTFITS } from '../character/materials.js';
import { STANCE } from '../character/motion.js';
import { A, ARMS, L, NA } from '../character/channels.js';
import { SIGN } from '../character/rig.js';
import { axis, clamp, mix } from '../character/quat.js';
import { ACT, R } from '../sim/runner.js';
import { POWER } from '../sim/balance.js';

export const GEAR_ASSETS = [ 'boot_plate', 'boot_coil', 'boot_pad', 'magnet' ];

/** The boots were modelled 1.28 times life size, as pickups are. In that size: height of the sole, middle of the shoe behind the ankle, both ends of the coil. */
const SIZE = 1 / 1.28, SOLE = .306, MIDDLE = - .087, LOW = .044, HIGH = .279, LENGTH = .235;
/** Metres for a person 1.76 m tall. free: from sole to ground with nothing on it; stand: with someone on it; give: how much more in the middle of a step. */
const SPRING = { free: .205, stand: .160, give: .045, w: 52, damp: .20 };
/** Seconds to put on, and to vanish at the end. */
const ON = .18, OFF = .22;
/** Colours of the boots that were picked up (materials.js), sRGB. */
const BOOTS = { shoe: [ .13, .50, .20 ], panel: [ .80, .79, .74 ], flash: [ .80, .79, .74 ], sole: [ .93, .92, .89 ], lace: [ .86, .85, .80 ] };
const MAGNET = .36;

const _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4();
const UP = new THREE.Vector3( 0, 1, 0 );
/** Magnet to hand: its bend lies across the palm, its poles point on past the knuckles. */
const HOLD = new THREE.Matrix4().makeBasis( new THREE.Vector3( 0, 0, - 1 ), new THREE.Vector3( 0, 1, 0 ), new THREE.Vector3( 1, 0, 0 ) );

export class Gear {

	constructor( { assets, M }, person ) {

		this.person = person;
		const part = ( name, level = 0 ) => {

			const g = new THREE.Group();
			g.matrixAutoUpdate = false;
			for ( const { geometry, material } of assets[ name ][ level ] ) {

				const own = geometry.clone(), m = new THREE.Mesh( own, M.lib[ material ] );
				own.setAttribute( 'iSeed', new THREE.BufferAttribute( new Float32Array( own.attributes.position.count * 2 ), 2 ) );
				m.frustumCulled = false;
				m.castShadow = m.receiveShadow = true;
				m.layers.enable( SHADOW_LAYER );
				g.add( m );

			}
			person.group.add( g );
			return g;

		};
		this.feet = [ 0, 1 ].map( ( s ) => ( { s, plate: part( 'boot_plate' ), coil: part( 'boot_coil' ), pad: part( 'boot_pad' ), d: new THREE.Vector3(), v: new THREE.Vector3(), at: new THREE.Vector3(), turn: new THREE.Quaternion(), down: false } ) );
		this.magnet = part( 'magnet', 1 );
		this.worn = OUTFITS[ person.outfit ];
		this.clear();

	}

	clear() {

		this.boots = this.pull = this.raise = 0;
		for ( const f of this.feet ) { f.d.set( 0, - 1, 0 ).multiplyScalar( SPRING.free ); f.v.set( 0, 0, 0 ); f.down = false; f.turn.identity(); }
		this.colour( 0 );
		this.show();

	}

	/** Everything visible, for building pipelines ahead of time. */
	all( on ) { this.forced = on; this.show(); }

	show() {

		const b = this.forced || this.boots > 0;
		for ( const f of this.feet ) f.plate.visible = f.coil.visible = f.pad.visible = b;
		this.magnet.visible = this.forced || this.pull > 0;

	}

	colour( t ) {

		if ( t === this.dyed ) return;
		this.dyed = t;
		for ( const k in BOOTS ) this.person.materials.set( { [ k ]: this.worn[ k ].map( ( c, i ) => mix( c, BOOTS[ k ][ i ], t ) ) } );

	}

	/** After the person has moved. S: the runner's state; power: seconds left of each power-up. */
	update( dt, S, power ) {

		const { rig, motion } = this.person, towards = ( now, left ) => left > OFF ? Math.min( 1, now + dt / ON ) : Math.max( 0, now - dt / OFF );
		this.boots = towards( this.boots, power[ POWER.SPRING ] );
		this.pull = towards( this.pull, power[ POWER.MAGNET ] );
		this.show();
		this.colour( this.boots );
		const feet = S[ R.ACT ] === ACT.RUN || S[ R.ACT ] === ACT.STUMBLE || S[ R.ACT ] === ACT.AIR, k = rig.k;
		this.raise += ( ( feet ? SPRING.stand * k * this.boots : 0 ) - this.raise ) * ( 1 - Math.exp( - dt * 16 ) );
		if ( ! this.boots ) this.raise = 0;
		const give = feet && S[ R.ACT ] !== ACT.AIR ? SPRING.give * k * this.boots * Math.max( motion.legs[ 0 ].load, motion.legs[ 1 ].load ) : 0;
		this.person.lift( Math.max( 0, this.raise - give ) );
		if ( this.boots ) for ( const f of this.feet ) this.spring( f, dt, S, feet );
		if ( this.pull ) this.hold();

	}

	spring( f, dt, S, feet ) {

		const { rig, motion, group, ground } = this.person, b = rig.side[ f.s ], leg = motion.legs[ f.s ], k = rig.k, size = SIZE * k * ( .4 + .6 * this.boots ), Q = rig.Q, P = rig.P, i = b.foot;
		// A plate under the shoe does not bend with the toes.
		axis( rig.q, b.toe * 4, 1, 0, 0, leg.a[ L.toe ] * ( 1 - this.boots ) );
		rig.forward( b.toe, b.toe + 1 );
		_q.set( Q[ i * 4 ], Q[ i * 4 + 1 ], Q[ i * 4 + 2 ], Q[ i * 4 + 3 ] );
		// The plate's frame: its origin lies SOLE below the sole, as in the model.
		_p.set( 0, - rig.ankle - SOLE * size, MIDDLE * k ).applyQuaternion( _q );
		_p.x += P[ i * 3 ]; _p.y += P[ i * 3 + 1 ]; _p.z += P[ i * 3 + 2 ];
		_s.setScalar( size );
		f.plate.matrix.compose( _p, _q, _s );
		_a.set( 0, HIGH, 0 ).applyMatrix4( f.plate.matrix );			// upper end of the coil
		// Lower end: held by the ground, or swinging about its place below the plate. Heights count from the lifted group.
		const lift = group.position.y, floor = ground( S[ R.X ] + _a.x, S[ R.Z ] + _a.z ) - lift + LOW * size, stands = feet && leg.mode === STANCE;
		const rest = ( SPRING.free * k - ( SOLE - HIGH ) * size ) * this.boots;
		if ( stands ) {

			if ( ! f.down ) f.at.set( S[ R.X ] + _a.x, 0, S[ R.Z ] + _a.z );
			f.down = true;
			_b.set( f.at.x - S[ R.X ], floor, f.at.z - S[ R.Z ] ).sub( _a );
			const t = 1 - Math.exp( - dt / .018 );
			_x.copy( f.d );
			f.d.lerp( _b, t );
			if ( dt > 0 ) f.v.copy( f.d ).sub( _x ).divideScalar( dt ).clampLength( 0, 2.5 );

		} else {

			f.down = false;
			_b.set( 0, - rest, 0 ).applyQuaternion( _q );
			for ( let n = Math.ceil( dt / .006 ), h = dt / Math.max( n, 1 ); n > 0; n -- ) {

				_x.copy( f.d ).sub( _b );
				f.v.addScaledVector( _x, - SPRING.w * SPRING.w * h ).multiplyScalar( Math.exp( - 2 * SPRING.damp * SPRING.w * h ) );
				f.d.addScaledVector( f.v, h );

			}

		}
		if ( f.d.lengthSq() < 1e-6 ) f.d.set( 0, - .001, 0 );
		_b.copy( _a ).add( f.d );
		if ( _b.y < floor ) { _b.y = floor; f.d.copy( _b ).sub( _a ); }
		// The pad lies flat on the ground and square to the spring in the air.
		_z.set( 0, 0, 1 ).applyQuaternion( _q );
		_x.copy( f.d ).normalize().negate();
		if ( _b.y < floor + .02 ) _x.copy( UP );
		_p.crossVectors( _x, _z ).normalize();
		_z.crossVectors( _p, _x );
		_n.makeBasis( _p, _x, _z );
		f.turn.slerp( _q.setFromRotationMatrix( _n ), 1 - Math.exp( - dt / .03 ) );
		_p.set( 0, - LOW * size, 0 ).applyQuaternion( f.turn ).add( _b );
		f.pad.matrix.compose( _p, f.turn, _s );
		// The coil runs from one to the other, leaning over if it must.
		const e = f.plate.matrix.elements;
		_x.set( e[ 0 ], e[ 1 ], e[ 2 ] ).normalize().add( _p.set( 1, 0, 0 ).applyQuaternion( f.turn ) ).normalize().multiplyScalar( size );
		_z.set( e[ 8 ], e[ 9 ], e[ 10 ] ).normalize().add( _p.set( 0, 0, 1 ).applyQuaternion( f.turn ) ).normalize().multiplyScalar( size );
		_a.sub( _b ).divideScalar( LENGTH );
		if ( _a.lengthSq() < 1e-6 ) _a.set( 0, .001, 0 );
		// Tipped too far for its ends to stay parallel to both: square to its own length instead. It must never turn inside out,
		// not even for a frame: that needs another pipeline, which takes the driver long enough to see.
		_p.crossVectors( _z, _x ).normalize();
		if ( _p.dot( _a ) < .35 * _a.length() || _x.lengthSq() < .5 * size * size || _z.lengthSq() < .5 * size * size ) {

			_p.copy( _a ).normalize();
			_z.set( e[ 8 ], e[ 9 ], e[ 10 ] ).normalize();
			if ( Math.abs( _z.dot( _p ) ) > .9 ) _z.set( - e[ 4 ], - e[ 5 ], - e[ 6 ] ).normalize();
			_x.crossVectors( _p, _z ).normalize();
			_z.crossVectors( _x, _p ).multiplyScalar( size );
			_x.multiplyScalar( size );

		}
		f.coil.matrix.makeBasis( _x, _a, _z ).setPosition( _b );
		for ( const g of [ f.plate, f.coil, f.pad ] ) g.matrixWorldNeedsUpdate = true;

	}

	hold() {

		const { rig, motion } = this.person, s = 0, b = rig.side[ s ], m = SIGN[ s ], k = rig.k, w = this.pull;
		// The fingers close round the bar.
		const curl = mix( motion.now[ ARMS + s * NA + A.curl ], 1.12, w );
		for ( let f = 0; f < 5; f ++ ) {

			const F = b.fingers[ f ];
			for ( let j = 0; j < 3; j ++ ) { axis( rig.q, F.bones[ j ] * 4, ...F.axis, curl * ( f ? .86 + .06 * f : .55 ) * ( j === 1 ? 1.25 : j ? .8 : .95 ) ); rig.forward( F.bones[ j ], F.bones[ j ] + 1 ); }

		}
		const i = b.hand, Q = rig.Q, P = rig.P, size = MAGNET * k * clamp( w );
		_q.set( Q[ i * 4 ], Q[ i * 4 + 1 ], Q[ i * 4 + 2 ], Q[ i * 4 + 3 ] );
		// Middle of the bend: .26 above the magnet's origin; middle of the fist: below the wrist, on the palm's side.
		_p.set( - m * .036 * k, - .088 * k, .008 * k ).applyQuaternion( _q );
		_p.x += P[ i * 3 ]; _p.y += P[ i * 3 + 1 ]; _p.z += P[ i * 3 + 2 ];
		this.magnet.matrix.compose( _p, _q, _s.setScalar( Math.max( size, 1e-4 ) ) ).multiply( HOLD ).multiply( _m.makeTranslation( 0, - .26, 0 ) );
		this.magnet.matrixWorldNeedsUpdate = true;

	}

}
