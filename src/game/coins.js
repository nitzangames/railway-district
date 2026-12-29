// Board: pictures of the coins: three meshes with one place in each for every coin that needs it. Coins near by have a milled edge, all have the full
// drawing on their faces; what differs further off is only the number of corners. A coin that is taken swings round the runner and shrinks into their chest.
import * as THREE from 'three/webgpu';
import { MAX } from '../sim/balance.js';
import { COIN } from '../sim/gameData.js';
import { SHADOW_LAYER } from '../world/world.js';

/** Coins are there from FAR metres on, growing in over the last GROW of them. Those nearer than NEAR are drawn in full, those nearer than SHADE cast a shadow. */
const FAR = 255, GROW = 45, NEAR = 15, SHADE = 80, POPS = 14, POP = .34, GO = .35, NIL = 1e-4;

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
		keep: 1,													// how much is left of all of them, once the runner is caught
		shift: 0,													// of the line, in the last picture
		popAt: new Int16Array( POPS ), popX: f(), popY: f(), popZ: f(), popTurn: f(), popSide: f(), popAge: f(), nextPop: 0		// coins being taken: their place among the near ones, or -1; where from, seen from the runner's chest; angle; how far out to the side; seconds since
	};
	clearCoins( coins );
	return coins;

}

export function clearCoins( coins ) {

	for ( const p of coins.all ) { p.used.fill( 0 ); p.at.fill( - 1 ); for ( let i = 0; i < p.size; i ++ ) put( p.matrix, i, 0, 0, 0, 0, 0 ); }
	coins.popAt.fill( - 1 );
	coins.drawnCount = 0;
	coins.keep = 1;

}

/** Coin i is taken. It keeps its place in the mesh, so that its motion goes on without a jump, and starts from where it was last seen. cx, cy, cz: the runner's chest, in the last picture's place along the line. */
function popCoin( coins, i, cx, cy, cz ) {

	const { near, popX, popY, popZ, popAt } = coins, m = near.matrix, k = near.at[ i ], o = k * 16, x = m[ o + 12 ] - cx, y = m[ o + 13 ] - cy, z = m[ o + 14 ] - cz, n = coins.nextPop ++, j = n % POPS;
	if ( popAt[ j ] >= 0 ) endPop( coins, j );
	near.at[ i ] = - 1;
	popAt[ j ] = k; popX[ j ] = x; popY[ j ] = y; popZ[ j ] = z;
	coins.popTurn[ j ] = Math.atan2( - m[ o + 2 ], m[ o ] );
	// One that the magnet has brought all the way has no need to go round.
	coins.popSide[ j ] = ( Math.abs( x ) > .2 ? Math.sign( x ) : n % 2 ? 1 : - 1 ) * .38 * Math.min( 1, Math.hypot( x, y, z ) / .8 );
	coins.popAge[ j ] = 0;

}

function endPop( { near, popAt }, j ) { put( near.matrix, popAt[ j ], 0, 0, 0, 0, 0 ); near.used[ popAt[ j ] ] = 0; popAt[ j ] = - 1; }

const angleAt = ( z, time ) => time * 3.0 + z * .16;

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

/** After the runner, a person on screen, has moved. s: metres run; time: seconds on the clock; dt: since the last picture. */
export function updateCoins( coins, gd, s, shift, { rig, group }, time, dt ) {

	const { far, near, shade, drawn, popAt, popX, popY, popZ, popTurn, popSide, popAge } = coins, at = rig.id.chest * 3, cx = group.position.x + rig.P[ at ], cy = group.position.y + rig.P[ at + 1 ], cz = group.position.z + rig.P[ at + 2 ], moved = shift - coins.shift, { coinLive, coinCount, coinState, coinX, coinY, coinZ } = gd;
	for ( let j = 0; j < coins.drawnCount; j ++ ) {

		const i = drawn[ j ];
		if ( coinState[ i ] !== COIN.NONE && - coinZ[ i ] - s <= FAR ) continue;
		// Gone, or already another one far ahead. If it was seen beside the runner, they took it; others are cleared away far behind.
		if ( near.at[ i ] >= 0 && Math.abs( near.matrix[ near.at[ i ] * 16 + 14 ] + moved - cz ) < 3 ) popCoin( coins, i, cx, cy, cz - moved );
		giveBack( far, i ); giveBack( near, i ); giveBack( shade, i );

	}
	// Once the runner is caught the camera turns round in front of them, where the next coins would hang before its lens.
	coins.keep = gd.caught ? Math.max( NIL, coins.keep - dt / GO ) : 1;
	const keep = coins.keep;
	let n = 0;
	for ( let j = 0; j < coinCount; j ++ ) {

		const i = coinLive[ j ], d = - coinZ[ i ] - s;
		if ( d > FAR ) continue;
		drawn[ n ++ ] = i;
		// Each a little behind the one before it, so that a wave runs along the trail.
		const x = coinX[ i ], y = coinY[ i ], z = coinZ[ i ] + shift, angle = angleAt( coinZ[ i ], time ), size = Math.min( 1, ( FAR - d ) / GROW ) * keep, full = d < NEAR && near.at[ i ] >= 0;
		// It takes its new place, too small to see, a little before it is shown there: then its motion is known when it matters.
		const a = placeOf( far, i ), b = d < NEAR + 2 ? placeOf( near, i ) : - 1, c = d < SHADE ? placeOf( shade, i ) : - 1;
		if ( a >= 0 ) put( far.matrix, a, x, y, z, angle, full ? NIL : size );
		if ( b >= 0 ) put( near.matrix, b, x, y, z, angle, full ? keep : NIL );
		if ( c >= 0 ) put( shade.matrix, c, x, y, z, angle, keep );

	}
	coins.drawnCount = n;
	for ( let i = 0; i < POPS; i ++ ) {

		if ( popAt[ i ] < 0 ) continue;
		// Round the runner's side, where one sees it from behind, and into the chest: smaller all the way, faster and faster at the end.
		const t = popAge[ i ] += dt, u = Math.min( 1, t / POP ), left = 1 - u * u * ( 3 - 2 * u ), out = Math.sin( Math.PI * u );
		if ( u < 1 ) put( near.matrix, popAt[ i ], cx + popX[ i ] * left + popSide[ i ] * out, cy + popY[ i ] * left + .16 * out, cz + popZ[ i ] * left + .12 * out, popTurn[ i ] + t * ( 3 + 34 * t ), ( 1 - .92 * u ** 1.3 ) * keep );
		else endPop( coins, i );

	}
	coins.shift = shift;
	finish( far ); finish( near ); finish( shade );

}
