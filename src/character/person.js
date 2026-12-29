// A person on screen: the generated body and clothes, moved by motionLogic.js.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { files } from '../files.js';
import { PHONE } from '../phone.js';
import { SHADOW_LAYER } from '../world/world.js';
import { allocateMotion } from './motionData.js';
import { resetMotion, updateMotion } from './motionLogic.js';
import { allocateFace } from './faceData.js';
import { resetFace, updateFace } from './faceLogic.js';
import { SHAPES } from './moods.js';
import { createRig, matrices } from './rig.js';
import { createPersonMaterials } from './materials.js';

const _m = new THREE.Matrix4(), _v = new THREE.Vector4();

export const PERSON_SURFACES = [ 'jersey', 'ribknit', 'meshknit', 'skin' ];

/** Bone matrices straight from the rig; three keeps last frame's copy for motion vectors. A class because three calls its update. */
class RigSkeleton extends THREE.Skeleton {

	constructor( rig ) {

		super( Array.from( { length: rig.count }, () => new THREE.Bone() ), Array.from( { length: rig.count }, () => new THREE.Matrix4() ) );
		this.rig = rig;

	}

	update() {

		if ( ! this.rig ) return;
		matrices( this.rig, this.boneMatrices );
		if ( this.boneTexture ) this.boneTexture.needsUpdate = true;

	}

}

/** light: with fewer triangles, for play (tools/lighter.mjs). */
export async function loadPerson( name = 'runner', light = false ) {

	const g = await files.model( `human/${light ? PHONE ? 'phone/' : 'play/' : ''}${name}.glb` ).then( ( b ) => new GLTFLoader().parseAsync( b, '' ) ).catch( ( e ) => { throw new Error( `the person "${name}" did not load. ${files.advice( '.\\person' )} (${e.message})` ); } );
	const parts = [];
	g.scene.traverse( ( o ) => o.isMesh && parts.push( o ) );
	return { name, data: g.scene.userData, parts };

}

/** ground( x, z ): height of the ground there. */
export function createPerson( scene, loaded, M, { ground, outfit = 'ember', tone } = {} ) {

	const rig = createRig( loaded.data ), person = { outfit, rig, ground, motion: resetMotion( allocateMotion( rig, ground ) ), face: resetFace( allocateFace( loaded.data.settings?.seed ?? 1 ) ), materials: null, group: new THREE.Group(), skeleton: new RigSkeleton( rig ), folds: [], looks: [], seen: new Float32Array( [ 2, 2, - 1, - 1 ] ), stats: null };
	const uniform = loaded.parts.some( ( p ) => p.material.name === 'vest' );
	person.materials = createPersonMaterials( M, { outfit: uniform ? 'watch' : outfit, tone: tone ?? ( uniform ? 'weathered' : 'light' ), uniform } );
	const eye = new THREE.Matrix4();
	for ( const p of loaded.parts ) {

		const m = new THREE.SkinnedMesh( p.geometry, person.materials.lib[ p.material.name ] );
		m.name = p.material.name;
		m.bindMode = THREE.DetachedBindMode;
		m.bind( person.skeleton, eye );
		m.frustumCulled = false;
		m.castShadow = m.receiveShadow = true;
		if ( ! /^(eye|mouth|hair|label|eyelet|aglet|tee|tongue)$/.test( m.name ) ) m.layers.enable( SHADOW_LAYER );
		if ( p.morphTargetDictionary ) {

			m.morphTargetDictionary = p.morphTargetDictionary;
			m.morphTargetInfluences = p.morphTargetInfluences.slice();
			[ 'elbow_r', 'elbow_l', 'knee_r', 'knee_l', 'hip_r', 'hip_l', 'back_r', 'back_l', 'high_r', 'high_l' ].forEach( ( n, i ) => { if ( n in m.morphTargetDictionary ) person.folds.push( { weights: m.morphTargetInfluences, at: m.morphTargetDictionary[ n ], by: i } ); } );
			SHAPES.forEach( ( n, i ) => { if ( n in m.morphTargetDictionary ) person.looks.push( { weights: m.morphTargetInfluences, at: m.morphTargetDictionary[ n ], by: i } ); } );

		}
		person.group.add( m );

	}
	person.stats = { triangles: loaded.parts.reduce( ( n, p ) => n + p.geometry.index.count / 3, 0 ), parts: loaded.parts.length };
	scene.add( person.group );
	return person;

}

/** Forget all movement: standing, both feet down. */
export function resetPerson( person ) { resetMotion( person.motion ); resetFace( person.face ); }

/** S, me: bodies (sim/gameData.js) and which of them this is, already advanced by dt. */
export function updatePerson( person, dt, S, me ) {

	updateMotion( person.motion, dt, S, me );
	person.group.position.set( S.x[ me ], 0, S.z[ me ] );
	updateFace( person.face, person.motion, dt, S, me );
	const f = person.motion.morph, w = person.face.weights, { folds, looks } = person;
	for ( let j = 0; j < folds.length; j ++ ) folds[ j ].weights[ folds[ j ].at ] = f[ folds[ j ].by ];
	for ( let j = 0; j < looks.length; j ++ ) looks[ j ].weights[ looks[ j ].at ] = w[ looks[ j ].by ];
	// The lids are the head's, the shade they throw is drawn on the eye.
	person.materials.look.set( Math.sin( person.face.eyes[ 1 ] ), .62 * Math.max( 0, person.face.lid ) );

}

/** Stand h metres above where the feet are, on something. Holds until the next update. */
export function liftPerson( person, h ) { person.group.position.y = h; }

/** Tell the upscaler where on screen this person and their shadow are, and were a frame ago. sun: direction towards it, any length. */
export function coverPerson( person, pipe, camera, sun ) {

	const P = person.rig.P, { x: X, y: Y, z: Z } = person.group.position, e = camera.projectionMatrix.elements, s = person.seen;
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
