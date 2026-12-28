// Lettering for cloth: the stroke letters of the signs (tools/gen/kit/parts.py) as a small field of distances, so that edges stay sharp at any size.
import * as THREE from 'three/webgpu';

/** Strokes on a grid 4 wide and 6 high. */
const GLYPHS = { R: ["0,0 0,6 3,6 4,5 4,4 3,3 0,3", "2.2,3 4,0"], A: ["0,0 1.7,6 2.3,6 4,0", ".75,2 3.25,2"], I: ["2,0 2,6"], L: ["0,6 0,0 4,0"], W: ["0,6 1,0 2,4 3,0 4,6"], Y: ["0,6 2,3 4,6", "2,3 2,0"], S: ["4,5 3,6 1,6 0,5 0,4 1,3 3,3 4,2 4,1 3,0 1,0 0,1"], E: ["4,0 0,0 0,6 4,6", "0,3 3,3"], C: ["4,5 3,6 1,6 0,5 0,1 1,0 3,0 4,1"], U: ["0,6 0,1 1,0 3,0 4,1 4,6"], T: ["2,0 2,6", "0,6 4,6"] };

/** lines: top to bottom. Returns a texture of distances, 0.5 at the middle of a stroke's edge, and its proportions. weight and reach in units of the grid. */
export function lettering( lines, { weight = .62, reach = 1.2, gap = 2.6, spacing = 1.5, px = 9 } = {} ) {

	const cols = Math.max( ...lines.map( ( l ) => l.length ) ), W = cols * ( 4 + spacing ) - spacing + 2 * reach, H = lines.length * ( 6 + gap ) - gap + 2 * reach, w = Math.ceil( W * px / 4 ) * 4, h = Math.ceil( H * px / 4 ) * 4, data = new Uint8Array( w * h ), seg = [];
	lines.forEach( ( l, row ) => [ ...l ].forEach( ( c, i ) => {

		const x0 = W / 2 - ( l.length * ( 4 + spacing ) - spacing ) / 2 + i * ( 4 + spacing ), y0 = reach + ( lines.length - 1 - row ) * ( 6 + gap );
		for ( const s of GLYPHS[ c ] ?? [] ) { const p = s.split( ' ' ).map( ( q ) => q.split( ',' ).map( Number ) ); for ( let k = 1; k < p.length; k ++ ) seg.push( [ x0 + p[ k - 1 ][ 0 ], y0 + p[ k - 1 ][ 1 ], x0 + p[ k ][ 0 ], y0 + p[ k ][ 1 ] ] ); }

	} ) );
	for ( let j = 0; j < h; j ++ ) for ( let i = 0; i < w; i ++ ) {

		const x = ( i + .5 ) / w * W, y = ( j + .5 ) / h * H;
		let d = 9;
		for ( const [ a, b, c, e ] of seg ) { const ex = c - a, ey = e - b, t = Math.min( 1, Math.max( 0, ( ( x - a ) * ex + ( y - b ) * ey ) / ( ex * ex + ey * ey || 1 ) ) ); d = Math.min( d, Math.hypot( x - a - ex * t, y - b - ey * t ) ); }
		data[ j * w + i ] = Math.round( 255 * Math.min( 1, Math.max( 0, .5 + ( weight - d ) / reach / 2 ) ) );

	}
	const t = new THREE.DataTexture( data, w, h, THREE.RedFormat );
	t.magFilter = THREE.LinearFilter;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.generateMipmaps = true;
	t.anisotropy = 8;
	t.needsUpdate = true;
	return { texture: t, aspect: W / H };

}
