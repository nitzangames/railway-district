// Board: keys, swipes and gamepads become the same few commands. They are only written down here, in order; the game asks for them once per frame.
import { KEY } from '../sim/gameData.js';

/** A command is one of KEY, or GO (start, again, carry on), or both: then the key counts if there was nothing to start. TAP: a GO that may become a swipe. */
export const GO = 8, PAUSE = 16, TAP = 32, SOUND = 64, ANY_KEY = 7;
const KEYS = { ArrowLeft: KEY.LEFT, KeyA: KEY.LEFT, ArrowRight: KEY.RIGHT, KeyD: KEY.RIGHT, ArrowUp: KEY.UP | GO, KeyW: KEY.UP | GO, Space: KEY.UP | GO, ArrowDown: KEY.DOWN, KeyS: KEY.DOWN, Enter: GO, KeyM: SOUND, Escape: PAUSE, KeyP: PAUSE };
const MOST = 16, SWIPE = 28;		// commands per frame; pixels
/** Gamepad: a bit for each command, and what it stands for. */
const PAD = [ KEY.LEFT, KEY.RIGHT, KEY.UP | GO, KEY.DOWN, PAUSE ];

export function createInput() {

	const input = {
		commands: new Uint8Array( MOST ), count: 0,
		swiping: false, fromX: 0, fromY: 0,
		pads: 0, held: 0							// gamepads there are, and which of the bits above were down last time
	};
	addEventListener( 'keydown', ( e ) => {

		const c = KEYS[ e.code ];
		if ( ! c || e.repeat || e.ctrlKey || e.altKey || e.metaKey ) return;
		e.preventDefault();
		stage( input, c );

	} );
	addEventListener( 'pointerdown', ( e ) => {

		if ( e.target.closest?.( 'button, a' ) ) return;
		input.swiping = true; input.fromX = e.clientX; input.fromY = e.clientY;
		stage( input, GO | TAP );

	} );
	addEventListener( 'pointermove', ( e ) => {

		const dx = e.clientX - input.fromX, dy = e.clientY - input.fromY, across = Math.abs( dx ) > Math.abs( dy );
		if ( ! input.swiping || Math.max( Math.abs( dx ), Math.abs( dy ) ) < SWIPE ) return;
		input.swiping = false;
		stage( input, across ? ( dx < 0 ? KEY.LEFT : KEY.RIGHT ) : dy < 0 ? KEY.UP : KEY.DOWN );

	} );
	for ( const e of [ 'pointerup', 'pointercancel' ] ) addEventListener( e, () => { input.swiping = false; } );
	// A long press is no wish for a menu.
	addEventListener( 'contextmenu', ( e ) => { if ( e.pointerType !== 'mouse' ) e.preventDefault(); } );
	addEventListener( 'gamepadconnected', () => { input.pads ++; } );
	addEventListener( 'gamepaddisconnected', () => { input.pads --; } );
	return input;

}

function stage( input, c ) { if ( input.count < MOST ) input.commands[ input.count ++ ] = c; }

/** Gamepads do not call: they have to be asked. Once per frame, before the commands are read. */
export function pollPads( input ) {

	if ( input.pads < 1 ) return;
	const pads = navigator.getGamepads();
	let now = 0;
	for ( let i = 0; i < pads.length; i ++ ) {

		const p = pads[ i ];
		if ( ! p?.connected ) continue;
		const b = p.buttons, x = p.axes[ 0 ] ?? 0, y = p.axes[ 1 ] ?? 0;
		now |= ( b[ 14 ]?.pressed || x < - .55 ? 1 : 0 ) | ( b[ 15 ]?.pressed || x > .55 ? 2 : 0 ) | ( b[ 12 ]?.pressed || b[ 0 ]?.pressed || y < - .65 ? 4 : 0 ) | ( b[ 13 ]?.pressed || b[ 1 ]?.pressed || y > .65 ? 8 : 0 ) | ( b[ 9 ]?.pressed ? 16 : 0 );

	}
	const hit = now & ~ input.held;
	for ( let k = 0; k < PAD.length; k ++ ) if ( hit & 1 << k ) stage( input, PAD[ k ] );
	input.held = now;

}
