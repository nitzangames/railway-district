// Phones: a few new things in every frame. Whatever is drawn for the first time costs time and memory (buffers, bindings, a place in the recordings), and
// the line consists of eighteen thousand meshes. Getting all of them ready before the start took a slow processor most of a minute. So the start only
// waits for what its first picture shows, and the rest is got ready here before it comes up: first what is down already, nearest first, then what
// is in store. A thing is got ready by drawing it. Nobody sees that: at any other distance than its own, a detail level leaves out all its pixels
// (`dissolve` in render/materials.js), and what is in store is drawn far below the ground. During a run most things come
// up a few at a time anyway. Only where a far copy is about to give way to hundreds of pieces, those are got ready while it still stands.
import { levelsAt, moveBlock, nearSlice, showBlock, untilNear } from './world.js';

const BELOW = - 3000, FEW = 6, MANY = 40;
/** Farther than this nothing is seen, so a detail level that would begin there never is. */
const HORIZON = 300;
/** During a run: how many metres before its far copy gives way a block is looked at, and meshes for one frame. */
const AHEAD = 45, RUNNING = 10;

export function createNursery( world ) {

	const { block: B, slice: S, chunk: C, blockCount, sliceCount, chunkCount } = world, blockOf = new Int32Array( sliceCount ), chunksOf = Array.from( { length: sliceCount }, () => [] ), born = new Uint8Array( chunkCount ), ready = new Uint8Array( sliceCount ), farReady = new Uint8Array( blockCount ), pieces = new Uint8Array( sliceCount );
	for ( let b = 0; b < blockCount; b ++ ) {

		for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) blockOf[ s ] = b;
		for ( let c = B.chunkFrom[ b ]; c < B.chunkTo[ b ]; c ++ ) chunksOf[ C.slice[ c ] ].push( c );
		if ( B.farAt[ b ] === 0 ) farReady[ b ] = 1;

	}
	const nursery = {
		/** Meshes at most in one frame. 0: none for now. Infinity: as many as go while the loading screen is up. */
		most: Infinity,
		few: FEW, left: sliceCount, blockOf, chunksOf, born, ready, farReady, pieces,
		shown: [], guest: - 1
	};
	return nursery;

}

/** Could this level of a chunk ever be seen? */
function needed( { chunk: C, reach }, c, level, room ) {

	if ( C.lock[ c ] >= 0 ) return level === C.lock[ c ];
	return level === 0 || C.at[ c * room + level - 1 ] * reach < HORIZON;

}

/** Before the world decides what to show: take back what was only shown to get it ready. */
export function tidyNursery( nursery, world ) {

	const { block: B, slice: S, chunk: C, chunkLevels, sliceGroup } = world, { shown } = nursery;
	for ( let i = 0; i < shown.length; i ++ ) {

		const c = shown[ i ], s = C.slice[ c ];
		if ( C.shown[ c ] > 0 ) S.live[ s ] --;
		C.shown[ c ] = - 1;
		for ( const l of chunkLevels[ c ] ) l.visible = false;
		sliceGroup[ s ].needsUpdate = true;

	}
	shown.length = 0;
	// (Unless it has been fetched from the store in the meantime.)
	if ( nursery.guest >= 0 && B.y[ nursery.guest ] === BELOW ) showBlock( world, nursery.guest, false );
	nursery.guest = - 1;

}

/** After that: show some of what has never been drawn. dt: how long the last frame took. */
export function rear( nursery, world, { x, y, z }, dt ) {

	if ( nursery.left === 0 || nursery.most === 0 ) return;
	const { block: B, blockCount, sliceCount } = world, { ready, farReady, blockOf } = nursery;
	nursery.few = dt > 1 / 28 ? Math.max( FEW, nursery.few * .8 ) : Math.min( MANY, nursery.few + .5 );
	let budget = nursery.most === Infinity ? 2 * MANY : Math.min( nursery.few, nursery.most );
	while ( budget > 0 ) {

		// The nearest of what is down.
		let best = - 1, least = Infinity;
		for ( let s = 0; s < sliceCount; s ++ ) {

			if ( ready[ s ] || B.on[ blockOf[ s ] ] === 0 ) continue;
			const d = nearSlice( world, s, x, y, z );
			if ( d < least ) { least = d; best = s; }

		}
		if ( best < 0 ) {

			for ( let b = 0; b < blockCount; b ++ ) if ( B.on[ b ] === 1 && ! farReady[ b ] ) { budget -= bringFar( nursery, world, b ); if ( budget <= 0 ) return; }
			// Then one block after another from the store, from the end, where the next one will be taken from.
			if ( nursery.guest >= 0 ) return;
			let b = blockCount - 1;
			for ( ; b >= 0; b -- ) if ( B.on[ b ] === 0 && ( ! farReady[ b ] || waits( nursery, world, b ) ) ) break;
			if ( b < 0 ) { if ( ! ready.includes( 0 ) && ! farReady.includes( 0 ) ) nursery.left = 0; return; }
			nursery.guest = b;
			moveBlock( world, b, 0, BELOW, 0 );
			showBlock( world, b, true );
			continue;

		}
		budget -= bring( nursery, world, best, budget );

	}

}

function waits( { ready }, { block: B }, b ) { for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) if ( ! ready[ s ] ) return true; return false; }

function bringFar( { farReady }, { farGroup }, b ) {

	const g = farGroup[ b ];
	farReady[ b ] = 1;
	if ( g.visible ) return 0;
	g.visible = g.needsUpdate = true;
	return g.children.length;

}

/** Instead of that during a run. */
export function rearAhead( nursery, world, { x, y, z } ) {

	if ( nursery.left === 0 ) return;
	const { block: B, blockCount } = world, { ready, pieces } = nursery;
	let budget = RUNNING;
	for ( let b = 0; b < blockCount; b ++ ) {

		if ( B.on[ b ] === 0 || B.farOn[ b ] === 0 || B.farAt[ b ] < 0 ) continue;
		const gap = untilNear( world, b, x, y, z );
		if ( gap > AHEAD ) continue;
		for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) {

			if ( ready[ s ] || pieces[ s ] ) continue;
			budget -= bring( nursery, world, s, budget, ( c ) => levelsAt( world, c, x, y, z, gap ) );
			if ( budget <= 0 ) return;

		}

	}

}

/** Up to so many meshes of a slice. Returns how many. only( chunk ): only these levels, one bit each. */
function bring( { born, ready, pieces, chunksOf, shown }, world, s, budget, only = null ) {

	const { chunk: C, chunkLevels, sliceGroup } = world, room = C.at.length / C.size, group = sliceGroup[ s ];
	let n = 0;
	for ( const c of chunksOf[ s ] ) {

		const levels = chunkLevels[ c ], those = only === null ? 255 : only( c );
		let some = false;
		for ( let i = 0; i < levels.length; i ++ ) {

			if ( born[ c ] >> i & 1 || ( those >> i & 1 ) === 0 ) continue;
			if ( n >= budget ) { if ( n > 0 ) group.visible = group.needsUpdate = true; return n; }
			born[ c ] |= 1 << i;
			if ( ! needed( world, c, i, room ) || group.visible && C.shown[ c ] > 0 && C.shown[ c ] >> i & 1 ) continue;
			levels[ i ].visible = true;
			n += levels[ i ].children.length;
			if ( ! some ) { some = true; shown.push( c ); }

		}

	}
	if ( only === null ) ready[ s ] = 1; else pieces[ s ] = 1;
	if ( n > 0 ) group.visible = group.needsUpdate = true;
	return n;

}
