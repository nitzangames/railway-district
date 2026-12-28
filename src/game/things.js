// Pictures for what stands and moves on the course: a store of ready-made blocks for each kind of thing, handed out as things come up.
import * as THREE from 'three/webgpu';
import { PASS, THINGS } from '../sim/balance.js';
import { MAX } from '../sim/course.js';
import { LODS } from '../world/layout.js';

/** How many of each the course has out at once, with some to spare (tools/check-game.mjs counts them). */
const STORE = { block: 25, low_bar: 18, sleeper_stack: 10, trolley: 6, buffer_stop: 8, emu_cab: 13, emu_mid: 13, container_wagon: 22, tank_wagon: 10, tank_cream: 11, hopper: 10, loading_ramp: 4, magnet: 2, spring_boots: 2, double_badge: 2 };
export const THING_ASSETS = THINGS.map( ( t ) => t.name );
const FAR = 292;
const _m = new THREE.Matrix4(), _v = new THREE.Vector4();

export class Things {

	constructor( world ) {

		this.world = world;
		this.free = THINGS.map( ( t ) => Array.from( { length: STORE[ t.name ] }, ( _, i ) => this.make( t, i ) ) );
		this.shown = new Array( MAX ).fill( null );			// block of each slot of the course
		this.serial = new Uint32Array( MAX );
		this.kind = new Int8Array( MAX );
		this.area = [ 0, 1, 2 ].map( () => new THREE.Vector4() );

	}

	make( t, i ) {

		// Turned both ways, so that the same thing is not always seen from the same side.
		const b = this.world.add( [ { a: t.name, p: [ 0, 0, 0 ], s: ( i * .618 ) % 1 } ], LODS );
		this.world.show( b, false );
		return b;

	}

	clear() { for ( let i = 0; i < MAX; i ++ ) this.drop( i ); }

	drop( i ) {

		const b = this.shown[ i ];
		if ( ! b ) return;
		this.world.show( b, false );
		this.world.turn( b, 0 );
		this.free[ this.kind[ i ] ].push( b );
		this.shown[ i ] = null;

	}

	/** ahead: how far into the current step the picture is taken (seconds, negative). time: seconds on the clock. */
	update( course, s, shift, ahead, time ) {

		const { world } = this;
		for ( let i = 0; i < MAX; i ++ ) {

			const k = course.kind[ i ];
			if ( this.shown[ i ] && ( k < 0 || this.serial[ i ] !== course.serial[ i ] ) ) this.drop( i );
			if ( k < 0 || - course.z[ i ] - s > FAR ) continue;
			const t = THINGS[ k ], going = s > course.wake[ i ];
			let b = this.shown[ i ];
			if ( ! b ) {

				b = this.shown[ i ] = this.free[ k ].pop();
				if ( ! b ) { console.warn( 'made another ' + t.name ); b = this.shown[ i ] = this.make( t, i ); }
				this.serial[ i ] = course.serial[ i ];
				this.kind[ i ] = k;
				world.turn( b, course.turn[ i ] );
				world.show( b, true );

			}
			// What there is to take turns and floats.
			const gift = t.act === PASS.TAKE;
			if ( gift ) world.turn( b, time * 2.1 );
			world.stir( b, going || gift );
			world.move( b, course.x[ i ], course.y[ i ] + ( t.rail || 0 ) + ( gift ? Math.sin( time * 2.6 ) * .07 : 0 ), course.z[ i ] + ( going ? course.v[ i ] * ahead : 0 ) + shift );

		}

	}

	/** Tell the upscaler where trains and trolleys are moving on screen. Those that follow each other count as one. */
	cover( pipe, camera, course, s, shift ) {

		_m.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse );
		for ( let l = 0; l < 3; l ++ ) this.area[ l ].set( 2, 2, - 1, - 1 );
		for ( let i = 0; i < MAX; i ++ ) {

			const k = course.kind[ i ];
			if ( k < 0 || ! this.shown[ i ] || s <= course.wake[ i ] ) continue;
			const t = THINGS[ k ], q = this.area[ course.x[ i ] < - 1 ? 0 : course.x[ i ] > 1 ? 2 : 1 ];
			for ( let c = 0; c < 8; c ++ ) {

				_v.set( course.x[ i ] + ( c & 1 ? 1.1 : - 1.1 ) * t.w, course.y[ i ] + ( c & 2 ? t.y1 + .3 : - .1 ), course.z[ i ] + ( c & 4 ? 1 : - 1 ) * ( t.d + .3 ) + shift, 1 ).applyMatrix4( _m );
				if ( _v.w < .1 ) { if ( _v.w > - 2 * t.d ) q.set( Math.min( q.x, course.x[ i ] < camera.position.x ? 0 : .5 ), 0, Math.max( q.z, course.x[ i ] < camera.position.x ? .5 : 1 ), 1 ); continue; }
				const x = _v.x / _v.w * .5 + .5, y = .5 - _v.y / _v.w * .5;
				q.set( Math.min( q.x, x ), Math.min( q.y, y ), Math.max( q.z, x ), Math.max( q.w, y ) );

			}

		}
		for ( const q of this.area ) if ( q.z > q.x && q.z > 0 && q.x < 1 ) pipe.mover( q.x, q.y, q.z, q.w );

	}

}
