// The runner on the station platform, for judging movement in the real scene: a fixed run with a camera going along. Not the game yet.
import * as THREE from 'three/webgpu';
import { LEGS } from '../sim/balance.js';
import { allocateBodies } from '../sim/gameData.js';
import { jump, placeBody, slide, updateBody } from '../sim/bodyLogic.js';
import { coverPerson, createPerson, resetPerson, updatePerson } from './person.js';

const ME = 0, START = [ 7.02, 9.5 ], DECK = 1.10;		// platform walkway, clear of the train and the canopy posts

// What the runner does once past a point on the way (z), in order. Before that: stand, then walk off.
const ROUTE = [
	[ 6.6, ( r ) => { r.goal[ ME ] = 5.8; } ], [ - 12, ( r ) => { r.goal[ ME ] = 8.2; } ], [ - 21, ( r ) => { r.lane[ ME ] = START[ 0 ] - .35; } ], [ - 25, ( r ) => jump( r, ME, LEGS ) ], [ - 32, ( r ) => { r.lane[ ME ] = START[ 0 ]; } ],
	[ - 38, ( r ) => slide( r, ME, LEGS ) ], [ - 49, ( r ) => { r.goal[ ME ] = 3.2; } ], [ - 55, ( r ) => { r.goal[ ME ] = 1.3; } ], [ - 58, ( r ) => { r.goal[ ME ] = 0; } ]
];

// Camera places relative to the runner: position, point looked at, field of view at rest and how much a sprint adds, how tightly it follows.
export const SHOTS = {
	chase: { p: [ - .05, 1.78, 3.9 ], t: [ - .1, 1.12, - 3.2 ], fov: 50, more: 9, k: 9 },
	beside: { p: [ 2.35, 1.1, - .7 ], t: [ 0, .92, - .3 ], fov: 40, more: 3, k: 14 },
	ahead: { p: [ 2.4, 1.2, - 1.9 ], t: [ 0, .97, - .1 ], fov: 40, more: 3, k: 12 }
};

export function createRide( engine, loaded ) {

	const { scene, camera, pipe, sun, M } = engine, ground = () => DECK;
	const S = allocateBodies( 1 ), person = createPerson( scene, loaded, M, { ground } );
	const at = new THREE.Vector3(), aim = new THREE.Vector3(), want = new THREE.Vector3();
	let running = false, next = 0, idle = 0, speed = 0, shot = 'chase', live = false, held = false;

	function begin() {

		placeBody( S, ME, START[ 0 ], DECK, START[ 1 ] );
		resetPerson( person );
		running = true;
		next = idle = speed = 0;
		held = true;

	}

	function step( dt ) {

		idle += dt;
		if ( next === 0 && idle > 1 && S.goal[ ME ] === 0 ) S.goal[ ME ] = 1.5;
		while ( next < ROUTE.length && S.z[ ME ] < ROUTE[ next ][ 0 ] ) { ROUTE[ next ++ ][ 1 ]( S ); idle = 0; }
		updateBody( S, ME, LEGS, dt, ground );
		updatePerson( person, dt, S, ME );
		return next === ROUTE.length && idle > 4;

	}

	function follow( dt ) {

		const c = SHOTS[ shot ], k = held ? 1 : 1 - Math.exp( - dt * c.k );
		speed += ( Math.min( 1, - S.vz[ ME ] / 9 ) - speed ) * ( held ? 1 : 1 - Math.exp( - dt * 2.2 ) );
		// Height follows the ground and only part of a jump, so the horizon stays calm.
		want.set( S.x[ ME ], S.ground[ ME ] + ( S.y[ ME ] - S.ground[ ME ] ) * .35, S.z[ ME ] );
		if ( held ) at.copy( want );
		at.x += ( want.x - at.x ) * k;
		at.y += ( want.y - at.y ) * k;
		at.z = want.z + speed * ( c.p[ 2 ] > 0 ? .35 : 0 );
		held = false;
		camera.position.set( at.x + c.p[ 0 ], at.y + c.p[ 1 ], at.z + c.p[ 2 ] );
		camera.lookAt( aim.set( at.x + c.t[ 0 ], at.y + c.t[ 1 ], at.z + c.t[ 2 ] ) );
		camera.fov = c.fov + c.more * speed;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();

	}

	const ride = {
		person, SHOTS,
		/** The camera goes along. */
		get on() { return live; },
		get body() { return running ? S : null; },
		start( name = 'chase', seconds = 0 ) {

			shot = name in SHOTS ? name : 'chase';
			begin();
			for ( let t = 0; t < seconds; t += 1 / 60 ) step( 1 / 60 );
			live = held = person.group.visible = true;
			follow( 0 );
			pipe.cut();

		},
		/** From one camera to the next, without interrupting the run. */
		change() {

			const n = Object.keys( SHOTS );
			shot = n[ ( n.indexOf( shot ) + 1 ) % n.length ];
			held = true;
			follow( 0 );
			pipe.cut();

		},
		/** Leave the camera to someone else; the runner carries on. */
		release() { live = false; },
		stop() { live = person.group.visible = false; running = false; },
		/** Before every frame. */
		update( dt ) {

			if ( ! running ) return;
			if ( step( dt ) ) { begin(); if ( live ) { follow( 0 ); pipe.cut(); } }
			if ( live ) follow( dt );
			coverPerson( person, pipe, camera, sun.position );

		}
	};
	return ride;

}
