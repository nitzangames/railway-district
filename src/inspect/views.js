// Stand-in materials that show what the geometry carries, independent of the finished surface.
import * as THREE from 'three/webgpu';
import { attribute, float, floor, fract, mix, min, sin, smoothstep, vec3, vec4 } from 'three/tsl';

export const VIEWS = [
	[ 'lit', 'Finished', 'Final materials' ],
	[ 'clay', 'Clay', 'Shape only, one grey material' ],
	[ 'wire', 'Wireframe', 'Triangles of the level on show' ],
	[ 'edges', 'Edges', 'Distance to the nearest edge, which steers chipped paint and wear' ],
	[ 'occlusion', 'Occlusion', 'Baked shading in corners and recesses' ],
	[ 'parts', 'Parts', 'One colour per part, which steers colour variation' ]
];

export function createViews() {

	const col = attribute( 'color', 'vec4' ), e4 = attribute( '_edge', 'vec4' ).mul( 64 ), edge = min( min( e4.x, e4.y ), min( e4.z, e4.w ) );
	const lit = ( color, ao = col.r, rough = .75 ) => {

		const m = new THREE.MeshStandardNodeMaterial();
		m.colorNode = vec4( color, 1 );
		m.roughnessNode = float( rough );
		m.metalnessNode = float( 0 );
		m.aoNode = ao;
		return m;

	};
	const hue = ( k ) => sin( vec3( k, k.add( .33 ), k.add( .67 ) ).mul( 6.2832 ) ).mul( .5 ).add( .5 );
	const id = fract( sin( floor( col.b.mul( 4096 ) ).mul( 12.9898 ) ).mul( 43758.5453 ) );
	const wire = new THREE.MeshBasicNodeMaterial( { wireframe: true } );
	wire.colorNode = vec4( .75, .78, .72, 1 );
	const mats = {
		clay: lit( vec3( .42, .41, .39 ) ),
		wire,
		// Warm within a centimetre of an edge, cooling off over ten.
		edges: lit( mix( mix( vec3( .95, .55, .10 ), vec3( .32, .10, .10 ), smoothstep( 0, .012, edge ) ), vec3( .06, .09, .13 ), smoothstep( .012, .10, edge ) ), float( 1 ) ),
		occlusion: lit( vec3( col.r.mul( col.r ).mul( .8 ) ), float( 1 ) ),
		parts: lit( hue( id ).mul( .5 ).add( .06 ) )
	};
	for ( const m of Object.values( mats ) ) m.side = THREE.DoubleSide;
	/** A lookup that answers every material name with the stand-in, or null for the finished look. */
	return ( view ) => mats[ view ] ? new Proxy( {}, { get: ( _, k ) => typeof k === 'string' && k !== 'then' ? mats[ view ] : undefined } ) : null;

}
