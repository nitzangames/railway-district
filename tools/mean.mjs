// Mean colour of image regions: node tools/mean.mjs img.png x0,y0,x1,y1 [more regions]. Used to match tone between detail levels.
import fs from 'node:fs';
import zlib from 'node:zlib';
const [ file, ...regs ] = process.argv.slice( 2 ), b = fs.readFileSync( file ), w = b.readUInt32BE( 16 ), h = b.readUInt32BE( 20 ), c = { 2: 3, 6: 4 }[ b[ 25 ] ], parts = [];
for ( let i = 8; i < b.length; ) { const n = b.readUInt32BE( i ); if ( b.toString( 'latin1', i + 4, i + 8 ) === 'IDAT' ) parts.push( b.subarray( i + 8, i + 8 + n ) ); i += 12 + n; }
const z = zlib.inflateSync( Buffer.concat( parts ) ), s = w * c, d = new Uint8Array( s * h );
for ( let y = 0; y < h; y ++ ) for ( let x = 0, f = z[ y * ( s + 1 ) ], o = y * s; x < s; x ++ ) {

	const a = x >= c ? d[ o + x - c ] : 0, u = y ? d[ o + x - s ] : 0, q = x >= c && y ? d[ o + x - s - c ] : 0;
	let p = f === 1 ? a : f === 2 ? u : f === 3 ? ( a + u ) >> 1 : 0;
	if ( f === 4 ) { const e = a + u - q, pa = Math.abs( e - a ), pb = Math.abs( e - u ), pc = Math.abs( e - q ); p = pa <= pb && pa <= pc ? a : pb <= pc ? u : q; }
	d[ o + x ] = z[ y * ( s + 1 ) + 1 + x ] + p;

}
for ( const r of regs ) {

	const [ x0, y0, x1, y1 ] = r.split( ',' ).map( Number ), m = [ 0, 0, 0 ];
	for ( let y = y0; y < y1; y ++ ) for ( let x = x0; x < x1; x ++ ) for ( let k = 0; k < 3; k ++ ) m[ k ] += d[ y * s + x * c + k ];
	console.log( r, m.map( v => ( v / ( x1 - x0 ) / ( y1 - y0 ) ).toFixed( 1 ) ).join( ' ' ) );

}
