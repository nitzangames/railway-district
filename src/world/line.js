// The endless line: one block of world for each kind of stretch, put down ahead of the runner and picked up again behind them.
// Nothing is created or freed while running; a stretch that comes round again is the same block somewhere else.
import { buildSegment, buildSkyline } from './segments.js';
import { LODS } from './layout.js';
import { addBlock, moveBlock, showBlock } from './world.js';
import { BEFORE, STRETCH, STRETCHES } from '../sim/balance.js';
import { stretchAt } from '../sim/routeLogic.js';

export const SLOTS = 6;
const BEHIND = 1, FIRST = - BEFORE.length;
/** Beyond this, every asset of a stretch is at its last detail level or gone (see LODS). */
const FAR = 72;
/** Numbers on the card lose precision far from zero, so the drawn world jumps back by this much now and then. A whole number of stretches, and of
 *  repeats of every ground texture laid out in world coordinates. */
export const REBASE = 1800;

/** blocks: one for each kind of stretch, by its number. from: the first stretch that is down. shift: drawn z = z along the line + shift. */
export function createLine( { world, gi, renderer } ) {

	const line = { world, gi, renderer, blocks: STRETCHES.map( ( k ) => addBlock( world, buildSegment( k ), LODS, { far: FAR } ) ), sky: addBlock( world, buildSkyline(), LODS, { moving: true, shadow: false, always: true, far: FAR, whole: true } ), from: - 99, shift: 0 };
	resetLine( line );
	return line;

}

/** Back to the start. */
export function resetLine( line ) {

	line.from = - 99;
	line.shift = 0;
	line.gi.uMin.value.z = 0;
	for ( let k = 0; k < line.blocks.length; k ++ ) showBlock( line.world, line.blocks[ k ], false );

}

/** Put down stretch n. */
function putDown( line, gd, n, first ) {

	const kind = stretchAt( gd, n ), b = line.blocks[ kind ];
	moveBlock( line.world, b, 0, 0, line.shift - n * STRETCH );
	showBlock( line.world, b, true );
	line.gi.data.place( n, STRETCHES[ kind ], first ? null : STRETCHES[ stretchAt( gd, n - 1 ) ], line.renderer );

}

/** The camera has turned round: put down stretch n, behind those that are there. The joint with the next one is made anew. */
function putBehind( line, gd, n ) {

	putDown( line, gd, n, n <= FIRST );
	line.gi.data.place( n + 1, STRETCHES[ stretchAt( gd, n + 1 ) ], STRETCHES[ stretchAt( gd, n ) ], line.renderer );

}

/** z: where the runner is along the line (falling); a little back for somebody who looks back. True when the drawn world has jumped and history on screen is worthless. */
export function updateLine( line, gd, z, cameraZ ) {

	const n = Math.max( FIRST, Math.floor( - z / STRETCH ) - BEHIND );
	let jumped = false;
	if ( n !== line.from ) {

		const old = line.from, fresh = Math.abs( n - old ) >= SLOTS;
		if ( - z + line.shift * - 1 >= REBASE + STRETCH * 2 ) {

			line.shift = Math.floor( ( - z - STRETCH ) / REBASE ) * REBASE;
			line.gi.uMin.value.z = line.shift % ( STRETCH * SLOTS );
			for ( let i = Math.max( old, n ); i < old + SLOTS; i ++ ) moveBlock( line.world, line.blocks[ stretchAt( gd, i ) ], 0, 0, line.shift - i * STRETCH );
			jumped = true;

		}
		if ( fresh ) for ( let k = 0; k < line.blocks.length; k ++ ) showBlock( line.world, line.blocks[ k ], false );
		else {

			for ( let i = old; i < n; i ++ ) showBlock( line.world, line.blocks[ stretchAt( gd, i ) ], false );
			for ( let i = n + SLOTS; i < old + SLOTS; i ++ ) showBlock( line.world, line.blocks[ stretchAt( gd, i ) ], false );
			for ( let i = old - 1; i >= n; i -- ) putBehind( line, gd, i );

		}
		for ( let i = fresh ? n : old + SLOTS; i < n + SLOTS; i ++ ) putDown( line, gd, i, i === FIRST || ( fresh && i === n ) );
		line.from = n;

	}
	moveBlock( line.world, line.sky, 0, 0, cameraZ );
	return jumped;

}
