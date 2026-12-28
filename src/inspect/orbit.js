// Turntable camera: drag to turn the object under the pointer, wheel to move in and out, right-drag or Shift-drag to slide.
import * as THREE from 'three/webgpu';

export function createOrbit( camera, dom ) {

	const now = { az: 0, el: .2, d: 5, t: new THREE.Vector3() }, to = { az: 0, el: .2, d: 5, t: new THREE.Vector3() };
	const pointers = new Map(), right = new THREE.Vector3(), up = new THREE.Vector3();
	let near = .2, far = 100, floor = 0, spin = 0, touchedAt = - 1e9;
	const touch = () => touchedAt = performance.now();

	dom.addEventListener( 'contextmenu', ( e ) => e.preventDefault() );
	dom.addEventListener( 'pointerdown', ( e ) => { dom.setPointerCapture( e.pointerId ); pointers.set( e.pointerId, [ e.clientX, e.clientY ] ); touch(); } );
	for ( const n of [ 'pointerup', 'pointercancel' ] ) dom.addEventListener( n, ( e ) => pointers.delete( e.pointerId ) );
	dom.addEventListener( 'pointermove', ( e ) => {

		const was = pointers.get( e.pointerId );
		if ( ! was ) return;
		const dx = e.clientX - was[ 0 ], dy = e.clientY - was[ 1 ];
		touch();
		if ( pointers.size === 2 ) {

			// Pinch.
			const [ a, b ] = [ ...pointers.entries() ].map( ( [ id, p ] ) => id === e.pointerId ? [ e.clientX, e.clientY ] : p ), [ c, d ] = [ ...pointers.values() ];
			to.d = THREE.MathUtils.clamp( to.d * Math.hypot( c[ 0 ] - d[ 0 ], c[ 1 ] - d[ 1 ] ) / Math.max( 1, Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] ) ), near, far );

		} else if ( e.buttons & 6 || e.shiftKey ) {

			const k = 2 * now.d * Math.tan( camera.fov * Math.PI / 360 ) / dom.clientHeight;
			right.setFromMatrixColumn( camera.matrixWorld, 0 );
			up.setFromMatrixColumn( camera.matrixWorld, 1 );
			to.t.addScaledVector( right, - dx * k ).addScaledVector( up, dy * k );

		} else {

			to.az -= dx * .006;
			to.el = THREE.MathUtils.clamp( to.el + dy * .005, - .35, 1.5 );

		}
		pointers.set( e.pointerId, [ e.clientX, e.clientY ] );

	} );
	dom.addEventListener( 'wheel', ( e ) => {

		e.preventDefault();
		touch();
		to.d = THREE.MathUtils.clamp( to.d * Math.exp( Math.sign( e.deltaY ) * Math.min( Math.abs( e.deltaY ), 120 ) * .0012 ), near, far );

	}, { passive: false } );

	return {
		set spin( v ) { spin = v ? .22 : 0; touchedAt = - 1e9; },
		/** Look at a box from an azimuth and elevation in degrees, filling the picture. */
		fit( box, az, el, floorY, jump = true, fill = 1 ) {

			const s = box.getSize( new THREE.Vector3() ), v = camera.fov * Math.PI / 360, h = Math.atan( Math.tan( v ) * camera.aspect );
			const a = az * Math.PI / 180, e = el * Math.PI / 180;
			// Extent of the box across and up the view, plus half its depth towards the camera.
			const across = Math.abs( s.x * Math.cos( a ) ) + Math.abs( s.z * Math.sin( a ) ), tall = s.y * Math.cos( e ) + ( Math.abs( s.x * Math.sin( a ) ) + Math.abs( s.z * Math.cos( a ) ) ) * Math.abs( Math.sin( e ) );
			const deep = ( Math.abs( s.x * Math.sin( a ) ) + Math.abs( s.z * Math.cos( a ) ) ) / 2;
			box.getCenter( to.t );
			to.d = ( Math.max( across / 2 / Math.tan( h ), tall / 2 / Math.tan( v ) ) * 1.12 + deep * .8 ) / fill;
			to.az = a;
			to.el = e;
			near = Math.max( .12, Math.min( s.x, s.y, s.z ) * .3 );
			far = Math.max( 12, to.d * 4 );
			floor = floorY;
			if ( jump ) now.az = to.az, now.el = to.el, now.d = to.d, now.t.copy( to.t );
			this.update( 0 );

		},
		/** Close-up: a point in the scene from an azimuth and elevation in degrees, at a distance. */
		look( point, az, el, d ) {

			now.t.copy( to.t.fromArray( point ) );
			now.az = to.az = az * Math.PI / 180;
			now.el = to.el = el * Math.PI / 180;
			now.d = to.d = d;
			this.update( 0 );

		},
		update( dt ) {

			const s = 1 - Math.exp( - dt * 11 );
			if ( spin && performance.now() - touchedAt > 2500 ) to.az += spin * dt;
			now.az += ( to.az - now.az ) * s;
			now.el += ( to.el - now.el ) * s;
			now.d *= Math.pow( to.d / now.d, s );
			now.t.lerp( to.t, s );
			camera.position.set( now.t.x + now.d * Math.sin( now.az ) * Math.cos( now.el ), now.t.y + now.d * Math.sin( now.el ), now.t.z + now.d * Math.cos( now.az ) * Math.cos( now.el ) );
			camera.position.y = Math.max( camera.position.y, floor + .12 );
			camera.lookAt( now.t );
			camera.updateMatrixWorld();

		}
	};

}
