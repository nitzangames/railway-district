// Cut and enlarge regions so pixel-level faults can be judged, stacked side by side. node tools/crop.mjs out.png x,y,w,h,zoom a.png [b.png ...]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { read } from './png.mjs';
const [ out, rect, ...files ] = process.argv.slice( 2 ), [ x0, y0, w, h, k ] = rect.split( ',' ).map( Number ), n = files.length;
const W = ( w * k + 4 ) * n, H = h * k, raw = Buffer.alloc( ( W * 3 + 1 ) * H );
files.forEach( ( f, i ) => {

	const A = read( f );
	for ( let y = 0; y < H; y ++ ) for ( let x = 0; x < w * k; x ++ ) for ( let c = 0; c < 3; c ++ ) raw[ y * ( W * 3 + 1 ) + 1 + ( i * ( w * k + 4 ) + x ) * 3 + c ] = A.d[ ( ( y0 + Math.floor( y / k ) ) * A.w + x0 + Math.floor( x / k ) ) * A.c + c ];

} );
const chunk = ( t, d ) => { const b = Buffer.alloc( 12 + d.length ); b.writeUInt32BE( d.length ); b.write( t, 4, 'latin1' ); d.copy( b, 8 ); b.writeUInt32BE( zlib.crc32( b.subarray( 4, 8 + d.length ) ), 8 + d.length ); return b; };
const hd = Buffer.alloc( 13 ); hd.writeUInt32BE( W ); hd.writeUInt32BE( H, 4 ); hd[ 8 ] = 8; hd[ 9 ] = 2;
fs.writeFileSync( out, Buffer.concat( [ Buffer.from( '89504e470d0a1a0a', 'hex' ), chunk( 'IHDR', hd ), chunk( 'IDAT', zlib.deflateSync( raw, { level: 3 } ) ), chunk( 'IEND', Buffer.alloc( 0 ) ) ] ) );
