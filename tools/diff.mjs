// Mean absolute difference between captures, overall and per 4x4 cell. node tools/diff.mjs a.png b.png [c.png d.png ...]
import { read } from './png.mjs';
const args = process.argv.slice( 2 );
for ( let k = 0; k + 1 < args.length; k += 2 ) {

	const A = read( args[ k ] ), B = read( args[ k + 1 ] ), cell = new Float64Array( 16 ), n = new Float64Array( 16 );
	if ( A.w !== B.w || A.h !== B.h ) throw new Error( 'size mismatch' );
	for ( let y = 0; y < A.h; y ++ ) for ( let x = 0; x < A.w; x ++ ) {

		const g = Math.floor( y * 4 / A.h ) * 4 + Math.floor( x * 4 / A.w );
		for ( let i = 0; i < 3; i ++ ) cell[ g ] += Math.abs( A.d[ ( y * A.w + x ) * A.c + i ] - B.d[ ( y * B.w + x ) * B.c + i ] );
		n[ g ] += 3;

	}
	const sum = cell.reduce( ( a, b ) => a + b ), tot = n.reduce( ( a, b ) => a + b );
	console.log( `${args[ k ]} vs ${args[ k + 1 ]}: mean ${( sum / tot ).toFixed( 2 )}` );
	for ( let r = 0; r < 4; r ++ ) console.log( '   ' + [ 0, 1, 2, 3 ].map( i => ( cell[ r * 4 + i ] / n[ r * 4 + i ] ).toFixed( 1 ).padStart( 5 ) ).join( ' ' ) );

}
