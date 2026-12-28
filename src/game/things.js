// Board: pictures for what stands and moves on the course: a store of ready-made blocks for each kind of thing, handed out as things come up.
import * as THREE from 'three/webgpu';
import { KIND_ACT, KIND_D, KIND_RAIL, KIND_W, KIND_Y1, MAX, PASS, THINGS } from '../sim/balance.js';
import { LODS } from '../world/layout.js';
import { addBlock, moveBlock, showBlock, stirBlock, turnBlock } from '../world/world.js';

/** How many of each the course has out at once, with some to spare (tools/check-game.mjs counts them). */
const STORE = { block: 25, low_bar: 18, sleeper_stack: 10, trolley: 6, buffer_stop: 8, emu_cab: 13, emu_mid: 13, container_wagon: 22, tank_wagon: 10, tank_cream: 11, hopper: 10, loading_ramp: 4, magnet: 2, spring_boots: 2, double_badge: 2 };
export const THING_ASSETS = THINGS.map( ( t ) => t.name );
const FAR = 292;
const _m = new THREE.Matrix4(), _v = new THREE.Vector4();

export function createThings( world ) {

	const things = {
		world,
		free: THINGS.map( () => [] ),			// blocks of the world that are in store, for each kind
		shown: new Int16Array( MAX.things ).fill( - 1 ),		// block of each slot of the course, or -1
		serial: new Uint32Array( MAX.things ), kind: new Int8Array( MAX.things ),
		area: new Float64Array( 3 * 4 )			// where on screen something moves, for each lane: left, top, right, bottom
	};
	THINGS.forEach( ( t, k ) => { for ( let i = 0; i < STORE[ t.name ]; i ++ ) things.free[ k ].push( make( things, k, i ) ); } );
	return things;

}

function make( { world }, k, i ) {

	// Turned both ways, so that the same thing is not always seen from the same side.
	const b = addBlock( world, [ { a: THINGS[ k ].name, p: [ 0, 0, 0 ], s: ( i * .618 ) % 1 } ], LODS );
	showBlock( world, b, false );
	return b;

}

export function clearThings( things ) { for ( let i = 0; i < MAX.things; i ++ ) if ( things.shown[ i ] >= 0 ) drop( things, i ); }

function drop( { world, free, shown, kind }, i ) {

	const b = shown[ i ];
	showBlock( world, b, false );
	turnBlock( world, b, 0 );
	free[ kind[ i ] ].push( shown[ i ] );
	shown[ i ] = - 1;

}

/** s: metres run. ahead: how far into the current step the picture is taken (seconds, negative). time: seconds on the clock. */
export function updateThings( things, gd, s, shift, ahead, time ) {

	const { world, free, shown, serial, kind } = things, { thingKind, thingSerial, thingX, thingY, thingZ, thingV, thingWake, thingTurn } = gd;
	// All slots, not only the live ones: those that have ended have a block to give back. Which block goes where depends on this order.
	for ( let i = 0; i < MAX.things; i ++ ) {

		const k = thingKind[ i ];
		if ( shown[ i ] >= 0 && ( k < 0 || serial[ i ] !== thingSerial[ i ] ) ) drop( things, i );
		if ( k < 0 || - thingZ[ i ] - s > FAR ) continue;
		if ( shown[ i ] < 0 ) {

			if ( free[ k ].length === 0 ) { console.warn( 'made another ' + THINGS[ k ].name ); free[ k ].push( make( things, k, i ) ); }
			shown[ i ] = free[ k ].pop();
			serial[ i ] = thingSerial[ i ];
			kind[ i ] = k;
			turnBlock( world, shown[ i ], thingTurn[ i ] );
			showBlock( world, shown[ i ], true );

		}
		// What there is to take turns and floats.
		const b = shown[ i ], going = s > thingWake[ i ], gift = KIND_ACT[ k ] === PASS.TAKE;
		if ( gift ) turnBlock( world, b, time * 2.1 );
		stirBlock( world, b, going || gift );
		moveBlock( world, b, thingX[ i ], thingY[ i ] + KIND_RAIL[ k ] + ( gift ? Math.sin( time * 2.6 ) * .07 : 0 ), thingZ[ i ] + ( going ? thingV[ i ] * ahead : 0 ) + shift );

	}

}

/** Tell the upscaler where trains and trolleys are moving on screen. Those that follow each other count as one. */
export function coverThings( { shown, area }, gd, pipe, camera, s, shift ) {

	const { movers, moverCount, thingKind, thingX, thingY, thingZ, thingWake } = gd;
	_m.multiplyMatrices( camera.projectionMatrix, camera.matrixWorldInverse );
	for ( let a = 0; a < 12; a += 4 ) { area[ a ] = area[ a + 1 ] = 2; area[ a + 2 ] = area[ a + 3 ] = - 1; }
	for ( let j = 0; j < moverCount; j ++ ) {

		const i = movers[ j ], x = thingX[ i ], k = thingKind[ i ], d = KIND_D[ k ], a = x < - 1 ? 0 : x > 1 ? 8 : 4, left = x < camera.position.x;
		if ( shown[ i ] < 0 || s <= thingWake[ i ] ) continue;
		for ( let c = 0; c < 8; c ++ ) {

			_v.set( x + ( c & 1 ? 1.1 : - 1.1 ) * KIND_W[ k ], thingY[ i ] + ( c & 2 ? KIND_Y1[ k ] + .3 : - .1 ), thingZ[ i ] + ( c & 4 ? 1 : - 1 ) * ( d + .3 ) + shift, 1 ).applyMatrix4( _m );
			const near = _v.w < .1, u = _v.x / _v.w * .5 + .5, v = .5 - _v.y / _v.w * .5;
			if ( near && _v.w <= - 2 * d ) continue;
			area[ a ] = Math.min( area[ a ], near ? ( left ? 0 : .5 ) : u ); area[ a + 1 ] = near ? 0 : Math.min( area[ a + 1 ], v );
			area[ a + 2 ] = Math.max( area[ a + 2 ], near ? ( left ? .5 : 1 ) : u ); area[ a + 3 ] = near ? 1 : Math.max( area[ a + 3 ], v );

		}

	}
	for ( let a = 0; a < 12; a += 4 ) if ( area[ a + 2 ] > area[ a ] && area[ a + 2 ] > 0 && area[ a ] < 1 ) pipe.mover( area[ a ], area[ a + 1 ], area[ a + 2 ], area[ a + 3 ] );

}
