// The endless line jumps back towards zero now and then, because numbers on the card lose precision far out. Camera and world move together, so the
// picture stays the same; but everything that compares with the last frame would think that all of it has flown by. For that one frame, the matrices
// remembered from the last one are moved along too, and no history has to be thrown away.
// Uses internals of three's motion vectors and reprojection: checked against three 0.188.0, which package.json pins.
import { velocity } from 'three/tsl';

/** effects: nodes that keep a `_reprojection` of their own. */
export function createShift( effects ) {

	let dz = 0;
	const kept = effects.map( ( e ) => e?._reprojection ).filter( Boolean ), update = velocity.update;
	/** A view matrix for the world before the jump, made to fit the world after it. */
	const view = ( m ) => { const e = m.elements; for ( let i = 0; i < 3; i ++ ) e[ 12 + i ] -= dz * e[ 8 + i ]; };
	velocity.update = function ( frame ) {

		const r = update.call( this, frame );
		if ( dz ) { this.previousModelWorldMatrix.value.elements[ 14 ] += dz; view( this.previousCameraViewMatrix.value ); }
		return r;

	};
	return {
		by( metres ) {

			dz = metres;
			for ( const k of kept ) { k.previousCameraWorldMatrix.value.elements[ 14 ] += dz; view( k.previousCameraViewMatrix.value ); }

		},
		done() { dz = 0; }
	};

}
