// Free camera for looking around the benchmark scene. Not part of the game.
// Drag: look, towards the pointer's movement. WASD: move, Q/E: down/up, Shift: faster. 1-7: review views, 8: along with the runner (again: next camera). H: hide the help line.
import * as THREE from 'three/webgpu';
import { CAMERAS } from './cameras.js';

export function createFlycam( camera, dom, setCamera, ride ) {

	const keys = new Set(), names = Object.keys( CAMERAS ), vel = new THREE.Vector3(), want = new THREE.Vector3(), e = new THREE.Euler( 0, 0, 0, 'YXZ' );
	let yaw = 0, pitch = 0, tyaw = 0, tpitch = 0;
	const sync = () => {

		e.setFromQuaternion( camera.quaternion, 'YXZ' );
		yaw = tyaw = e.y;
		pitch = tpitch = e.x;
		vel.set( 0, 0, 0 );

	};
	const help = document.createElement( 'div' );
	help.textContent = `drag look · WASD move · Q/E down/up · Shift fast · 1-${names.length} views · ${names.length + 1} runner (again: next camera) · H hide`;
	help.style.cssText = 'position:fixed;left:16px;bottom:12px;font:12px system-ui,sans-serif;color:#fffc;text-shadow:0 1px 2px #000a;pointer-events:none';
	for ( const [ to, text ] of [ [ 'character.html', 'Movement studio' ], [ 'inspect.html', 'Assets' ] ] ) {

		const a = document.createElement( 'a' );
		a.href = to;
		a.textContent = text;
		a.style.cssText = 'color:#fff;margin-left:12px;pointer-events:auto';
		help.appendChild( a );

	}
	document.body.appendChild( help );

	addEventListener( 'keydown', ( ev ) => {

		if ( ev.ctrlKey || ev.metaKey || ev.altKey ) return;
		const n = ev.code.startsWith( 'Digit' ) ? + ev.code.slice( 5 ) : 0;
		if ( n >= 1 && n <= names.length ) setCamera( names[ n - 1 ] ), sync();
		else if ( n === names.length + 1 ) ride.on ? ride.change() : setCamera( 'ride' );
		else if ( ev.code === 'KeyH' ) help.hidden = ! help.hidden;
		else { keys.add( ev.code ); if ( /^Key[WASDQE]$/.test( ev.code ) ) leave(); }

	} );
	// Taking the controls lets the runner go on alone.
	const leave = () => { if ( ride.on ) { ride.release(); sync(); } };
	addEventListener( 'keyup', ( ev ) => keys.delete( ev.code ) );
	addEventListener( 'blur', () => keys.clear() );
	dom.addEventListener( 'pointerdown', ( ev ) => { dom.setPointerCapture( ev.pointerId ); leave(); } );
	dom.addEventListener( 'pointermove', ( ev ) => {

		if ( ! dom.hasPointerCapture( ev.pointerId ) ) return;
		const k = camera.fov / 50 * .0024;
		tyaw -= ev.movementX * k;
		tpitch = THREE.MathUtils.clamp( tpitch - ev.movementY * k, - 1.5, 1.5 );

	} );
	sync();

	const axis = ( a, b ) => ( keys.has( a ) ? 1 : 0 ) - ( keys.has( b ) ? 1 : 0 );
	return ( dt ) => {

		if ( ride.on ) return;
		const s = 1 - Math.exp( - dt * 14 );
		yaw += ( tyaw - yaw ) * s;
		pitch += ( tpitch - pitch ) * s;
		camera.quaternion.setFromEuler( e.set( pitch, yaw, 0, 'YXZ' ) );
		want.set( axis( 'KeyD', 'KeyA' ), 0, axis( 'KeyS', 'KeyW' ) ).applyQuaternion( camera.quaternion );
		want.y += axis( 'KeyE', 'KeyQ' );
		want.multiplyScalar( keys.has( 'ShiftLeft' ) || keys.has( 'ShiftRight' ) ? 14 : 4 );
		camera.position.addScaledVector( vel.lerp( want, 1 - Math.exp( - dt * 6 ) ), dt );
		camera.position.y = Math.max( camera.position.y, .15 );
		camera.updateMatrixWorld();

	};

}
