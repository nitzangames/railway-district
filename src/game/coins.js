// Pictures of the coins: three meshes with one place in each for every coin that needs it. Coins near by have a milled edge, all have the full
// drawing on their faces; what differs further off is only the number of corners. A coin that is taken jumps up and is gone.
import * as THREE from 'three/webgpu';
import { COIN, COINS } from '../sim/course.js';
import { SHADOW_LAYER } from '../world/world.js';

/** Coins are there from FAR metres on, growing in over the last GROW of them. Those nearer than NEAR are drawn in full, those nearer than SHADE cast a shadow. */
const FAR = 255, GROW = 45, NEAR = 15, SHADE = 80, POPS = 14, POP = .26, NIL = 1e-4;
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), UP = new THREE.Vector3( 0, 1, 0 );

/** Places in one instanced mesh. The lowest free one goes first and nothing beyond the last taken one is drawn. A coin keeps its place as long as it is there:
 *  the renderer tells its motion by comparing the same place in two frames. */
class Places {

	constructor( scene, geometry, material, size, shadow ) {

		const g = geometry.clone();
		g.setAttribute( 'iSeed', new THREE.InstancedBufferAttribute( new Float32Array( size * 2 ).map( ( v, i ) => i % 2 ? 0 : i * .618 % 1 ), 2 ) );
		const m = this.mesh = new THREE.InstancedMesh( g, material, size );
		m.frustumCulled = m.matrixAutoUpdate = false;
		m.castShadow = shadow;
		m.receiveShadow = ! shadow;
		if ( shadow ) m.layers.set( SHADOW_LAYER );
		scene.add( m );
		this.size = size;
		this.used = new Uint8Array( size );
		this.at = new Int16Array( COINS ).fill( - 1 );		// place of each coin of the course
		this.clear();

	}

	clear() {

		this.used.fill( 0 );
		this.at.fill( - 1 );
		_m.makeScale( 0, 0, 0 );
		for ( let i = 0; i < this.size; i ++ ) this.mesh.setMatrixAt( i, _m );

	}

	/** The place of coin i, a new one if it has none; -1 when all are taken. */
	of( i ) {

		if ( this.at[ i ] < 0 ) { const k = this.used.indexOf( 0 ); if ( k < 0 ) return - 1; this.used[ k ] = 1; this.at[ i ] = k; }
		return this.at[ i ];

	}

	drop( i ) {

		const k = this.at[ i ];
		if ( k < 0 ) return;
		this.mesh.setMatrixAt( k, _m.makeScale( 0, 0, 0 ) );
		this.used[ k ] = 0;
		this.at[ i ] = - 1;

	}

	done() {

		this.mesh.count = this.used.lastIndexOf( 1 ) + 1;
		this.mesh.visible = this.mesh.count > 0 && ! this.hidden;
		this.mesh.instanceMatrix.needsUpdate = true;

	}

}

export class Coins {

	constructor( { scene, assets, M } ) {

		const [ fine, plain, shape ] = assets.coin.map( ( l ) => l[ 0 ].geometry ), gold = M.lib.coinface;
		this.far = new Places( scene, plain, gold, 200, false );
		this.near = new Places( scene, fine, gold, 34 + POPS, false );
		this.shade = new Places( scene, shape, new THREE.MeshBasicNodeMaterial(), 90, true );
		this.all = [ this.far, this.near, this.shade ];
		this.pops = new Float32Array( POPS * 4 );				// x, y, z along the line, seconds since it was taken
		this.nextPop = 0;
		this.clear();

	}

	clear() {

		for ( const p of this.all ) p.clear();
		this.near.used.fill( 1, 0, POPS );						// the first ones are for coins being taken
		this.pops.fill( 9 );

	}

	pop( x, y, z ) { this.pops.set( [ x, y, z, 0 ], this.nextPop ++ % POPS * 4 ); }

	/** s: metres run; time: seconds on the clock; dt: since the last picture. */
	update( course, s, shift, time, dt ) {

		const { far, near, shade } = this;
		for ( let i = 0; i < COINS; i ++ ) {

			const d = - course.cz[ i ] - s;
			if ( course.cs[ i ] === COIN.NONE || d > FAR ) { for ( const p of this.all ) p.drop( i ); continue; }
			// Each a little behind the one before it, so that a wave runs along the trail.
			_p.set( course.cx[ i ], course.cy[ i ], course.cz[ i ] + shift );
			_q.setFromAxisAngle( UP, time * 3.0 + course.cz[ i ] * .16 );
			const size = Math.min( 1, ( FAR - d ) / GROW ), full = d < NEAR && near.at[ i ] >= 0;
			// It takes its new place, too small to see, a little before it is shown there: then its motion is known when it matters.
			let k = far.of( i );
			if ( k >= 0 ) far.mesh.setMatrixAt( k, _m.compose( _p, _q, _s.setScalar( full ? NIL : size ) ) );
			if ( d < NEAR + 2 && ( k = near.of( i ) ) >= 0 ) near.mesh.setMatrixAt( k, _m.compose( _p, _q, _s.setScalar( full ? 1 : NIL ) ) );
			if ( d < SHADE && ( k = shade.of( i ) ) >= 0 ) shade.mesh.setMatrixAt( k, _m.compose( _p, _q, _s.setScalar( 1 ) ) );

		}
		const P = this.pops;
		for ( let i = 0; i < POPS; i ++ ) {

			if ( P[ i * 4 + 3 ] > POP + .1 ) continue;
			const t = P[ i * 4 + 3 ] += dt, u = Math.min( 1, t / POP );
			// Carried along with the runner while it goes.
			P[ i * 4 + 2 ] = Math.min( P[ i * 4 + 2 ], - s - .35 );
			near.mesh.setMatrixAt( i, u >= 1 ? _m.makeScale( 0, 0, 0 ) : _m.compose( _p.set( P[ i * 4 ], P[ i * 4 + 1 ] + .75 * u * ( 2 - u ), P[ i * 4 + 2 ] + shift ), _q.setFromAxisAngle( UP, t * 26 ), _s.setScalar( ( 1 - u * u ) * .85 ) ) );

		}
		for ( const p of this.all ) p.done();

	}

}
