// Phones: a few new things in every frame. Whatever is drawn for the first time costs time and memory (bindings, a place in the recordings), and the
// line consists of eighteen thousand meshes. So the start only waits for what its first picture shows, and even that comes a part at a time. On the
// title screen what is near gets ready, nearest first. A thing is got ready by drawing it. Nobody sees that: at any other distance than its own, a
// detail level leaves out all its pixels (`dissolve` in render/materials.js). During a run most things come up a few at a time anyway. Only where a
// far copy is about to give way to hundreds of pieces, those are got ready while it still stands.
import { levelsAt, nearSlice, untilNear } from './world.js';

const FEW = 6, MANY = 40;
/** Farther than this nothing is seen, so a detail level that would begin there never is. */
const HORIZON = 300;
/** Metres around the start in which everything is got ready. Beyond that it is not worth the memory. */
const NEARBY = 100;
/** During a run: how many metres before its far copy gives way a block is looked at, and meshes for one frame. */
const AHEAD = 45, RUNNING = 10;
/** Behind the loading screen: meshes that may come on show for the first time in one frame. */
const FIRST = 120;

export function createNursery( world ) {

	const { block: B, chunk: C, blockCount, sliceCount, chunkCount } = world, blockOf = new Int32Array( sliceCount ), chunksOf = Array.from( { length: sliceCount }, () => [] );
	for ( let b = 0; b < blockCount; b ++ ) {

		for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) blockOf[ s ] = b;
		for ( let c = B.chunkFrom[ b ]; c < B.chunkTo[ b ]; c ++ ) chunksOf[ C.slice[ c ] ].push( c );

	}
	return {
		/** Meshes at most in one frame. 0: none for now. Infinity: as many as go while the loading screen is up. */
		most: Infinity,
		/** Everything nearby is ready. */
		idle: false,
		/** Something is not on show yet that should be. */
		held: true,
		few: FEW, blockOf, chunksOf,
		born: new Uint8Array( chunkCount ),			// levels that have been drawn, one bit each
		ready: new Uint8Array( sliceCount ), pieces: new Uint8Array( sliceCount ), seen: new Uint8Array( sliceCount ), farSeen: new Uint8Array( blockCount ),
		shown: []									// chunks that are only on show to get them ready
	};

}

/** Could this level of a chunk ever be seen? */
function needed( { chunk: C, reach }, c, level, room ) {

	if ( C.lock[ c ] >= 0 ) return level === C.lock[ c ];
	return level === 0 || C.at[ c * room + level - 1 ] * reach < HORIZON;

}

/** Before the world decides what to show: take back what was only shown to get it ready. */
export function tidyNursery( { shown }, world ) {

	const { slice: S, chunk: C, chunkLevels, sliceGroup } = world;
	for ( let i = 0; i < shown.length; i ++ ) {

		const c = shown[ i ], s = C.slice[ c ];
		if ( C.shown[ c ] > 0 ) S.live[ s ] --;
		C.shown[ c ] = - 1;
		for ( const l of chunkLevels[ c ] ) l.visible = false;
		sliceGroup[ s ].needsUpdate = true;

	}
	shown.length = 0;

}

/** Behind the loading screen, after the world has decided: let only a part of what is new be drawn. Returns whether something had to wait. */
export function holdBack( nursery, { block: B, chunk: C, blockCount, sliceGroup, farGroup, chunkLevels } ) {

	const { seen, farSeen, chunksOf } = nursery;
	let budget = FIRST;
	nursery.held = false;
	const pass = ( done, i, group, count ) => {

		if ( done[ i ] === 1 || group === undefined || ! group.visible ) return;
		if ( budget > 0 ) { done[ i ] = 1; budget -= count(); } else { group.visible = false; nursery.held = true; }

	};
	for ( let b = 0; b < blockCount; b ++ ) {

		if ( B.on[ b ] === 0 ) continue;
		pass( farSeen, b, farGroup[ b ], () => farGroup[ b ].children.length );
		for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) pass( seen, s, sliceGroup[ s ], () => chunksOf[ s ].reduce( ( n, c ) => n + chunkLevels[ c ].reduce( ( k, l ) => k + ( l.visible ? l.children.length : 0 ), 0 ), 0 ) );

	}
	return nursery.held;

}

/** Show some of what has never been drawn, nearest first. dt: how long the last frame took. */
export function rear( nursery, world, { x, y, z }, dt ) {

	const { block: B, sliceCount } = world, { ready, blockOf } = nursery;
	nursery.few = dt > 1 / 28 ? Math.max( FEW, nursery.few * .8 ) : Math.min( MANY, nursery.few + .5 );
	let budget = Math.min( nursery.few, nursery.most );
	while ( budget > 0 ) {

		let best = - 1, least = NEARBY;
		for ( let s = 0; s < sliceCount; s ++ ) {

			if ( ready[ s ] || B.on[ blockOf[ s ] ] === 0 ) continue;
			const d = nearSlice( world, s, x, y, z );
			if ( d < least ) { least = d; best = s; }

		}
		nursery.idle = best < 0;
		if ( best < 0 ) return;
		budget -= bring( nursery, world, best, budget );

	}

}

/** Instead of that during a run. */
export function rearAhead( nursery, world, { x, y, z } ) {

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
