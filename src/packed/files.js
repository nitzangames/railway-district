// Reads the packed files of the published build and turns them back into what the loaders expect.
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import index from 'virtual:packed-index';
import { createEncoder } from './bc.js';
import { PHONE } from '../phone.js';

const LOST = 'Please check your connection and reload the page.';
let ready, encoder = new Promise( ( r ) => { ready = r; } );

/** Downloads on their way at the same time. The rest waits in line, the lowest rank first, and what is not urgent does not crowd out what is. */
const MANY = 10, FEW = 3;
const line = [];
let under = 0, soon = false;
function next() {

	soon = false;
	while ( line.length > 0 && under < ( line[ 0 ].rank > 0 ? FEW : MANY ) ) { under ++; line.shift().go(); }

}
/** Resolves when it is this one's turn. (Not before everybody who asks at the same moment has asked.) */
const turn = ( rank ) => new Promise( ( go ) => {

	const i = line.findIndex( ( l ) => l.rank > rank );
	line.splice( i < 0 ? line.length : i, 0, { rank, go } );
	if ( ! soon ) soon = true, setTimeout( next );

} );

/** rank: 0 for what the scene cannot be built without, more for what can follow. */
async function get( path, rank = 0 ) {

	const f = PHONE && index.phone[ path ] || index.files[ path ];
	if ( ! f ) throw new Error( `${path} is not part of this build` );
	// Of those that are equally urgent the biggest go first. At the end they would be waited for alone.
	await turn( index.big.includes( f ) ? rank - .5 : rank );
	try { return await load( f, path ); } finally { under --; next(); }

}
/** Network trouble is common on a download this size, so every file gets a few tries. */
async function load( f, path ) {

	for ( let n = 0; ; n ++ ) try {

		const r = await fetch( `gen/${f}` );
		if ( ! r.ok ) throw new Error( `${r.status} for ${path}` );
		return await r.arrayBuffer();

	} catch ( e ) {

		if ( n === 3 ) throw new Error( `A file could not be downloaded. ${LOST} (${e.message})` );
		await new Promise( ( r ) => setTimeout( r, 700 * 3 ** n ) );

	}

}
const inflate = ( b ) => new Response( new Blob( [ b ] ).stream().pipeThrough( new DecompressionStream( 'deflate' ) ) ).arrayBuffer();

/** u32 length of the header, header as JSON, parts. */
function open( buffer ) {

	const n = new Uint32Array( buffer, 0, 1 )[ 0 ], head = JSON.parse( new TextDecoder().decode( new Uint8Array( buffer, 4, n ) ) );
	let at = 4 + n;
	return { head, part: ( size ) => new Uint8Array( buffer, ( at += size ) - size, size ) };

}

/** Undo what pack.mjs did to one block of vertex data. out: where the original bytes go. */
const UNDO = {
	raw( src, v, out ) { out.set( src ); },
	grid( src, v, out ) {

		const a = new Int32Array( src.buffer, src.byteOffset, src.byteLength / 4 ), o = new Float32Array( out.buffer, out.byteOffset, a.length );
		for ( let i = 0; i < a.length; i ++ ) o[ i ] = a[ i ] * v.g;

	},
	oct( src, v, out ) {

		const a = new Int16Array( src.buffer, src.byteOffset, src.byteLength / 2 ), o = new Int16Array( out.buffer, out.byteOffset, a.length * 2 );
		for ( let i = 0, k = 0; i < a.length; i += 2, k += 4 ) {

			let x = a[ i ] / v.g, y = a[ i + 1 ] / v.g;
			const z = 1 - Math.abs( x ) - Math.abs( y ), t = Math.max( - z, 0 );
			x += x >= 0 ? - t : t;
			y += y >= 0 ? - t : t;
			const s = 32767 / Math.hypot( x, y, z );
			o[ k ] = Math.round( x * s );
			o[ k + 1 ] = Math.round( y * s );
			o[ k + 2 ] = Math.round( z * s );

		}

	}
};

export const files = {
	device( d ) { ready( createEncoder( d, PHONE ) ); },
	json: async ( path ) => index.json[ path ],
	async bytes( path, rank ) {

		const [ b ] = await Promise.all( [ get( path, rank ).then( inflate ), MeshoptDecoder.ready ] ), { head, part } = open( b );
		if ( ! head.stride ) return part( head.size ).slice().buffer;
		const out = new Uint8Array( head.count * head.stride );
		MeshoptDecoder.decodeVertexBuffer( out, head.count, head.stride, part( head.size ) );
		if ( head.cut ) { const v = new Uint16Array( out.buffer ); for ( let i = 0; i < v.length; i ++ ) v[ i ] <<= head.cut; }
		return out.buffer;

	},
	async surface( name ) {

		const { head, part } = open( await get( `tex/${name}` ) );
		const pictures = await Promise.all( head.sizes.map( ( n ) => createImageBitmap( new Blob( [ part( n ) ], { type: 'image/webp' } ), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } ) ) );
		return { meta: head.meta, buffer: await ( await encoder )( pictures, head.meta ), texels: PHONE };

	},
	async model( path ) {

		const [ b ] = await Promise.all( [ get( path ).then( inflate ), MeshoptDecoder.ready ] ), { head, part } = open( b );
		// The same GLB as the original: 12 bytes of header, the JSON chunk, the binary chunk.
		const text = new TextEncoder().encode( JSON.stringify( head.gltf ) ), J = Math.ceil( text.length / 4 ) * 4, B = head.gltf.buffers[ 0 ].byteLength;
		const out = new ArrayBuffer( 28 + J + B ), u = new Uint32Array( out, 0, 5 ), bytes = new Uint8Array( out );
		u.set( [ 0x46546c67, 2, out.byteLength, J, 0x4e4f534a ] );
		bytes.fill( 32, 20, 20 + J ).set( text, 20 );
		new Uint32Array( out, 20 + J, 2 ).set( [ B, 0x4e4942 ] );
		head.parts.forEach( ( v, i ) => {

			const w = head.gltf.bufferViews[ i ], to = bytes.subarray( 28 + J + w.byteOffset, 28 + J + w.byteOffset + w.byteLength );
			if ( v.k === 'index' ) return MeshoptDecoder.decodeIndexBuffer( to, v.n, 4, part( v.size ) );
			const raw = new Uint8Array( v.n * v.s );
			MeshoptDecoder.decodeVertexBuffer( raw, v.n, v.s, part( v.size ) );
			UNDO[ v.k ]( raw, v, to );

		} );
		return out;

	},
	advice: () => LOST
};
