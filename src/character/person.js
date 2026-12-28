// A person on screen: the generated body and clothes, moved by motion.js.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { files } from '../files.js';
import { SHADOW_LAYER } from '../world/world.js';
import { Motion, Rig } from './motion.js';
import { createPersonMaterials } from './materials.js';
import { R } from '../sim/runner.js';

const _m = new THREE.Matrix4(), _v = new THREE.Vector4();

export const PERSON_SURFACES = [ 'jersey', 'ribknit', 'meshknit', 'skin' ];

/** Bone matrices straight from the rig; three keeps last frame's copy for motion vectors. */
class RigSkeleton extends THREE.Skeleton {

	constructor( rig ) {

		super( Array.from( { length: rig.count }, () => new THREE.Bone() ), Array.from( { length: rig.count }, () => new THREE.Matrix4() ) );
		this.rig = rig;

	}

	update() {

		if ( ! this.rig ) return;
		this.rig.matrices( this.boneMatrices );
		if ( this.boneTexture ) this.boneTexture.needsUpdate = true;

	}

}

/** light: with fewer triangles, for play (tools/lighter.mjs). */
export async function loadPerson( name = 'runner', light = false ) {

	const g = await files.model( `human/${light ? 'play/' : ''}${name}.glb` ).then( ( b ) => new GLTFLoader().parseAsync( b, '' ) ).catch( ( e ) => { throw new Error( `the person "${name}" did not load. ${files.advice( '.\\person' )} (${e.message})` ); } );
	const parts = [];
	g.scene.traverse( ( o ) => o.isMesh && parts.push( o ) );
	return { name, data: g.scene.userData, parts };

}

export class Person {

	constructor( scene, loaded, M, { ground, outfit = 'ember', tone } = {} ) {

		this.outfit = outfit;
		this.rig = new Rig( loaded.data );
		this.ground = ground;
		this.reset();
		const uniform = loaded.parts.some( ( p ) => p.material.name === 'vest' );
		this.materials = createPersonMaterials( M, { outfit: uniform ? 'watch' : outfit, tone: tone ?? ( uniform ? 'weathered' : 'light' ), uniform } );
		this.group = new THREE.Group();
		this.skeleton = new RigSkeleton( this.rig );
		this.folds = [];
		const eye = new THREE.Matrix4();
		for ( const p of loaded.parts ) {

			const m = new THREE.SkinnedMesh( p.geometry, this.materials.lib[ p.material.name ] );
			m.name = p.material.name;
			m.bindMode = THREE.DetachedBindMode;
			m.bind( this.skeleton, eye );
			m.frustumCulled = false;
			m.castShadow = m.receiveShadow = true;
			if ( ! /^(eye|hair|label|eyelet|aglet|tee|tongue)$/.test( m.name ) ) m.layers.enable( SHADOW_LAYER );
			if ( p.morphTargetDictionary ) {

				m.morphTargetDictionary = p.morphTargetDictionary;
				m.morphTargetInfluences = p.morphTargetInfluences.slice();
				[ 'elbow_r', 'elbow_l', 'knee_r', 'knee_l', 'hip_r', 'hip_l', 'back_r', 'back_l' ].forEach( ( n, i ) => { if ( n in m.morphTargetDictionary ) this.folds.push( [ m.morphTargetInfluences, m.morphTargetDictionary[ n ], i ] ); } );

			}
			this.group.add( m );

		}
		this.seen = new Float32Array( [ 2, 2, - 1, - 1 ] );
		this.stats = { triangles: loaded.parts.reduce( ( n, p ) => n + p.geometry.index.count / 3, 0 ), parts: loaded.parts.length };
		scene.add( this.group );

	}

	/** Forget all movement: standing, both feet down. */
	reset() { this.motion = new Motion( this.rig, { ground: this.ground } ); }

	/** S: the runner's state (sim/runner.js), already advanced by dt. */
	update( dt, S ) {

		this.motion.update( dt, S );
		this.group.position.set( S[ R.X ], 0, S[ R.Z ] );
		const f = this.motion.morph;
		for ( const [ w, i, k ] of this.folds ) w[ i ] = f[ k ];

	}

	/** Stand h metres above where the feet are, on something. Holds until the next update. */
	lift( h ) { this.group.position.y = h; }

	/** Tell the upscaler where on screen this person and their shadow are, and were a frame ago. sun: direction towards it, any length. */
	cover( pipe, camera, sun ) {

		const P = this.rig.P, { x: X, y: Y, z: Z } = this.group.position, e = camera.projectionMatrix.elements, s = this.seen;
		let x0 = 2, y0 = 2, x1 = - 1, y1 = - 1;
		_m.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse.copy( camera.matrixWorld ).invert() );
		for ( let i = 0; i < P.length; i += 3 ) for ( let k = 0; k < 2; k ++ ) {

			const h = P[ i + 1 ] + Y, t = k * h / sun.y;
			_v.set( P[ i ] + X - sun.x * t, h - sun.y * t, P[ i + 2 ] + Z - sun.z * t, 1 ).applyMatrix4( _m );
			if ( _v.w < .05 ) { x0 = y0 = 0; x1 = y1 = 1; continue; }
			const w = .22 / _v.w, x = _v.x / _v.w * .5 + .5, y = .5 - _v.y / _v.w * .5;
			x0 = Math.min( x0, x - w * e[ 0 ] ); x1 = Math.max( x1, x + w * e[ 0 ] );
			y0 = Math.min( y0, y - w * e[ 5 ] ); y1 = Math.max( y1, y + w * e[ 5 ] );

		}
		pipe.mover( Math.min( x0, s[ 0 ] ), Math.min( y0, s[ 1 ] ), Math.max( x1, s[ 2 ] ), Math.max( y1, s[ 3 ] ) );
		s[ 0 ] = x0; s[ 1 ] = y0; s[ 2 ] = x1; s[ 3 ] = y1;

	}

}
