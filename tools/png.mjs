// Minimal PNG reader and writer for captures (8-bit; reads RGB and RGBA, writes RGB).
import fs from 'node:fs';
import zlib from 'node:zlib';
export function read( path ) {

	const b = fs.readFileSync( path ), w = b.readUInt32BE( 16 ), h = b.readUInt32BE( 20 ), c = { 2: 3, 6: 4 }[ b[ 25 ] ], parts = [];
	for ( let i = 8; i < b.length; ) {

		const n = b.readUInt32BE( i );
		if ( b.toString( 'latin1', i + 4, i + 8 ) === 'IDAT' ) parts.push( b.subarray( i + 8, i + 8 + n ) );
		i += 12 + n;

	}
	const z = zlib.inflateSync( Buffer.concat( parts ) ), s = w * c, d = new Uint8Array( s * h );
	for ( let y = 0; y < h; y ++ ) {

		const f = z[ y * ( s + 1 ) ], o = y * s;
		for ( let x = 0; x < s; x ++ ) {

			const a = x >= c ? d[ o + x - c ] : 0, u = y ? d[ o + x - s ] : 0, q = x >= c && y ? d[ o + x - s - c ] : 0;
			let p = 0;
			if ( f === 1 ) p = a;
			else if ( f === 2 ) p = u;
			else if ( f === 3 ) p = ( a + u ) >> 1;
			else if ( f === 4 ) { const e = a + u - q, pa = Math.abs( e - a ), pb = Math.abs( e - u ), pc = Math.abs( e - q ); p = pa <= pb && pa <= pc ? a : pb <= pc ? u : q; }
			d[ o + x ] = z[ y * ( s + 1 ) + 1 + x ] + p;

		}

	}
	return { w, h, c, d };

}

/** RGB bytes to a PNG buffer. */
export function write( w, h, rgb ) {

	const raw = Buffer.alloc( h * ( w * 3 + 1 ) );
	for ( let y = 0; y < h; y ++ ) raw.set( rgb.subarray( y * w * 3, ( y + 1 ) * w * 3 ), y * ( w * 3 + 1 ) + 1 );
	const chunk = ( t, d ) => { const b = Buffer.alloc( d.length + 12 ); b.writeUInt32BE( d.length, 0 ); b.write( t, 4, 'latin1' ); b.set( d, 8 ); b.writeUInt32BE( zlib.crc32( b.subarray( 4, 8 + d.length ) ), 8 + d.length ); return b; };
	const head = Buffer.alloc( 13 );
	head.writeUInt32BE( w, 0 ); head.writeUInt32BE( h, 4 ); head[ 8 ] = 8; head[ 9 ] = 2;
	return Buffer.concat( [ Buffer.from( [ 137, 80, 78, 71, 13, 10, 26, 10 ] ), chunk( 'IHDR', head ), chunk( 'IDAT', zlib.deflateSync( raw, { level: 4 } ) ), chunk( 'IEND', Buffer.alloc( 0 ) ) ] );

}
