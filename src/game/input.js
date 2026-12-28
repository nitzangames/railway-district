// Keys, swipes and gamepads become the same five commands.
import { KEY } from '../sim/game.js';

const KEYS = { ArrowLeft: KEY.LEFT, KeyA: KEY.LEFT, ArrowRight: KEY.RIGHT, KeyD: KEY.RIGHT, ArrowUp: KEY.UP, KeyW: KEY.UP, Space: KEY.UP, ArrowDown: KEY.DOWN, KeyS: KEY.DOWN };
const GO = [ 'Space', 'Enter', 'ArrowUp', 'KeyW' ];

/** on: { move( KEY ), go(), pause() }. go: start, again, carry on; it returns true if the key meant that. */
export function createInput( on ) {

	addEventListener( 'keydown', ( e ) => {

		if ( e.repeat || e.ctrlKey || e.altKey || e.metaKey ) return;
		if ( e.code === 'Escape' || e.code === 'KeyP' ) { on.pause(); return e.preventDefault(); }
		if ( e.code in KEYS || e.code === 'Enter' ) e.preventDefault();
		if ( GO.includes( e.code ) && on.go() ) return;
		if ( e.code in KEYS ) on.move( KEYS[ e.code ] );

	} );
	let from = null;
	addEventListener( 'pointerdown', ( e ) => { if ( e.target.closest?.( 'button, a' ) ) return; from = on.go() ? null : [ e.clientX, e.clientY ]; } );
	addEventListener( 'pointermove', ( e ) => {

		if ( ! from ) return;
		const dx = e.clientX - from[ 0 ], dy = e.clientY - from[ 1 ];
		if ( Math.max( Math.abs( dx ), Math.abs( dy ) ) < 28 ) return;
		from = null;
		on.move( Math.abs( dx ) > Math.abs( dy ) ? ( dx < 0 ? KEY.LEFT : KEY.RIGHT ) : dy < 0 ? KEY.UP : KEY.DOWN );

	} );
	addEventListener( 'pointerup', () => { from = null; } );

	const held = {};
	/** Once per frame: gamepads have to be asked. */
	return function poll() {

		const pad = navigator.getGamepads?.().find( ( p ) => p?.connected );
		if ( ! pad ) return;
		const b = ( i ) => pad.buttons[ i ]?.pressed, [ x = 0, y = 0 ] = pad.axes;
		const now = { left: b( 14 ) || x < - .55, right: b( 15 ) || x > .55, up: b( 12 ) || b( 0 ) || y < - .65, down: b( 13 ) || b( 1 ) || y > .65, menu: b( 9 ) };
		const hit = ( k ) => now[ k ] && ! held[ k ];
		if ( hit( 'menu' ) ) on.pause();
		if ( hit( 'up' ) && ! on.go() ) on.move( KEY.UP );
		if ( hit( 'left' ) ) on.move( KEY.LEFT );
		if ( hit( 'right' ) ) on.move( KEY.RIGHT );
		if ( hit( 'down' ) ) on.move( KEY.DOWN );
		Object.assign( held, now );

	};

}
