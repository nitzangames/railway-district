// Board: pictures of the coins: three meshes with one place in each for every coin that needs it. Coins near by have a milled edge, all have the full
// drawing on their faces; what differs further off is only the number of corners. A coin that is taken jumps up and is gone.
import * as THREE from 'three/webgpu';
import { MAX } from '../sim/balance.js';
import { COIN } from '../sim/gameData.js';
import { SHADOW_LAYER } from '../world/world.js';

/** Coins are there from FAR metres on, growing in over the last GROW of them. Those nearer than NEAR are drawn in full, those nearer than SHADE cast a shadow. */
const FAR = 255, GROW = 45, NEAR = 15, SHADE = 80, POPS = 14, POP = .26, NIL = 1e-4;

/** Places in one instanced mesh. The lowest free one goes first and nothing beyond the last taken one is drawn. A coin keeps its place as long as it is
 *  there: the renderer tells its motion by comparing the same place in two frames. */
function createPlaces( scene, geometry, material, size, shadow ) {

	const g = geometry.clone();
	g.setAttribute( 'iSeed', new THREE.InstancedBufferAttribute( new Float32Array( size * 2 ).map( ( v, i ) => i % 2 ? 0 : i * .618 % 1 ), 2 ) );
	const mesh = new THREE.InstancedMesh( g, material, size );
	mesh.frustumCulled = mesh.matrixAutoUpdate = false;
	mesh.castShadow = shadow;
	mesh.receiveShadow = ! shadow;
	if ( shadow ) mesh.layers.set( SHADOW_LAYER );
	scene.add( mesh );
	return { mesh, size, hidden: false, matrix: mesh.instanceMatrix.array, used: new Uint8Array( size ), at: new Int16Array( MAX.coins ) };		// at: place of each coin of the course

}

export function createCoins( { scene, assets, M } ) {

	const [ fine, plain, shape ] = assets.coin.map( ( l ) => l[ 0 ].geometry ), gold = M.lib.coinface;
	const far = createPlaces( scene, plain, gold, 200, false ), near = createPlaces( scene, fine, gold, 34 + POPS, false ), shade = createPlaces( scene, shape, new THREE.MeshBasicNodeMaterial(), 90, true ), f = () => new Float32Array( POPS );
	const coins = {
		far, near, shade, all: [ far, near, shade ],
		drawn: new Int16Array( MAX.coins ), drawnCount: 0,			// coins that have a place
		popX: f(), popY: f(), popZ: f(), popAge: f(), nextPop: 0		// coins being taken: place along the line, seconds since
	};
	clearCoins( coins );
	return coins;

}

export function clearCoins( coins ) {

	for ( const p of coins.all ) { p.used.fill( 0 ); p.at.fill( - 1 ); for ( let i = 0; i < p.size; i ++ ) put( p.matrix, i, 0, 0, 0, 0, 0 ); }
	coins.near.used.fill( 1, 0, POPS );						// the first ones are for coins being taken
	coins.popAge.fill( 9 );
	coins.drawnCount = 0;

}

export function popCoin( coins, x, y, z ) {

	const i = coins.nextPop ++ % POPS;
	coins.popX[ i ] = x; coins.popY[ i ] = y; coins.popZ[ i ] = z; coins.popAge[ i ] = 0;

}

/** Matrix number i: upright, turned by `angle` round its middle at x, y, z. */
function put( m, i, x, y, z, angle, size ) {

	const c = Math.cos( angle ) * size, s = Math.sin( angle ) * size, o = i * 16;
	m[ o ] = c; m[ o + 1 ] = 0; m[ o + 2 ] = - s; m[ o + 3 ] = 0;
	m[ o + 4 ] = 0; m[ o + 5 ] = size; m[ o + 6 ] = 0; m[ o + 7 ] = 0;
	m[ o + 8 ] = s; m[ o + 9 ] = 0; m[ o + 10 ] = c; m[ o + 11 ] = 0;
	m[ o + 12 ] = x; m[ o + 13 ] = y; m[ o + 14 ] = z; m[ o + 15 ] = 1;

}

/** The place of coin i, a new one if it has none; -1 when all are taken. */
function placeOf( { used, at }, i ) {

	if ( at[ i ] < 0 ) { const k = used.indexOf( 0 ); if ( k >= 0 ) { used[ k ] = 1; at[ i ] = k; } }
	return at[ i ];

}

function giveBack( { matrix, used, at }, i ) { const k = at[ i ]; if ( k >= 0 ) { put( matrix, k, 0, 0, 0, 0, 0 ); used[ k ] = 0; at[ i ] = - 1; } }

function finish( { mesh, used, hidden } ) {

	mesh.count = used.lastIndexOf( 1 ) + 1;
	mesh.visible = mesh.count > 0 && ! hidden;
	mesh.instanceMatrix.needsUpdate = true;

}

/** s: metres run; time: seconds on the clock; dt: since the last picture. */
export function updateCoins( coins, gd, s, shift, time, dt ) {

	const { far, near, shade, drawn, popX, popY, popZ, popAge } = coins, { coinLive, coinCount, coinState, coinX, coinY, coinZ } = gd;
	for ( let j = 0; j < coins.drawnCount; j ++ ) { const i = drawn[ j ]; if ( coinState[ i ] === COIN.NONE || - coinZ[ i ] - s > FAR ) { giveBack( far, i ); giveBack( near, i ); giveBack( shade, i ); } }
	let n = 0;
	for ( let j = 0; j < coinCount; j ++ ) {

		const i = coinLive[ j ], d = - coinZ[ i ] - s;
		if ( d > FAR ) continue;
		drawn[ n ++ ] = i;
		// Each a little behind the one before it, so that a wave runs along the trail.
		const x = coinX[ i ], y = coinY[ i ], z = coinZ[ i ] + shift, angle = time * 3.0 + coinZ[ i ] * .16, size = Math.min( 1, ( FAR - d ) / GROW ), full = d < NEAR && near.at[ i ] >= 0;
		// It takes its new place, too small to see, a little before it is shown there: then its motion is known when it matters.
		const a = placeOf( far, i ), b = d < NEAR + 2 ? placeOf( near, i ) : - 1, c = d < SHADE ? placeOf( shade, i ) : - 1;
		if ( a >= 0 ) put( far.matrix, a, x, y, z, angle, full ? NIL : size );
		if ( b >= 0 ) put( near.matrix, b, x, y, z, angle, full ? 1 : NIL );
		if ( c >= 0 ) put( shade.matrix, c, x, y, z, angle, 1 );

	}
	coins.drawnCount = n;
	for ( let i = 0; i < POPS; i ++ ) {

		if ( popAge[ i ] > POP + .1 ) continue;
		const t = popAge[ i ] += dt, u = Math.min( 1, t / POP );
		// Carried along with the runner while it goes.
		popZ[ i ] = Math.min( popZ[ i ], - s - .35 );
		if ( u < 1 ) put( near.matrix, i, popX[ i ], popY[ i ] + .75 * u * ( 2 - u ), popZ[ i ] + shift, t * 26, ( 1 - u * u ) * .85 );
		else put( near.matrix, i, 0, 0, 0, 0, 0 );

	}
	finish( far ); finish( near ); finish( shade );

}
