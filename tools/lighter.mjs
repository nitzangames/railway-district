// A person with fewer triangles for play, where they are never closer than three metres: public/gen/human/play/<name>.glb,
// and one with fewer still for phones: public/gen/human/phone/<name>.glb. node tools/lighter.mjs runner watchman
// Points are only left out, never moved, so weights, fold shapes and patterns stay as they were built. --error: millimetres the surface may be off.
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

const args = process.argv.slice( 2 ), names = args.filter( ( a ) => ! a.startsWith( '--' ) ), opt = Object.fromEntries( args.filter( ( a ) => a.startsWith( '--' ) ).map( ( a ) => { const [ k, v = true ] = a.slice( 2 ).split( '=' ); return [ k, v ]; } ) );
/** For whom, how many metres the surface may be off, and what share of the KEEP below is enough. */
const KINDS = [ [ 'play', + ( opt.error || 1.3 ) / 1000, 1 ], [ 'phone', .003, .45 ] ];
const DIR = 'public/gen/human', SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, TYPES = { 5121: Uint8Array, 5122: Int16Array, 5125: Uint32Array, 5126: Float32Array };
/** Share of the triangles to keep at least, and how much more the surface may be off. Faces and hands are what one looks at. */
const KEEP = { skin: [ .40, .25 ], face: [ .30, .22 ], mouth: [ .30, .35 ], eye: [ .25, .5 ], hair: [ 1, 0 ], label: [ 1, 0 ], lens: [ 1, 0 ], helmet: [ .20, .5 ] };
const LOOKS = [ 'half', 'shut', 'open', 'wide', 'smile', 'round', 'knit' ];
await MeshoptSimplifier.ready;
for ( const [ to ] of KINDS ) fs.mkdirSync( `${DIR}/${to}`, { recursive: true } );
for ( const name of names ) for ( const [ to, error, share ] of KINDS ) {

	const file = fs.readFileSync( `${DIR}/${name}.glb` ), J = file.readUInt32LE( 12 ), g = JSON.parse( file.toString( 'utf8', 20, 20 + J ) ), bin = file.subarray( 28 + J ), out = [], views = [], report = [];
	let at = 0, before = 0, after = 0;
	const read = ( i ) => { const a = g.accessors[ i ], v = g.bufferViews[ a.bufferView ], T = TYPES[ a.componentType ], n = SIZE[ a.type ], stride = ( v.byteStride ?? n * T.BYTES_PER_ELEMENT ) / T.BYTES_PER_ELEMENT, src = new T( bin.buffer.slice( bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + a.count * stride * T.BYTES_PER_ELEMENT ) ); return { a, src, n, stride, T }; };
	const store = ( i, data, count, stride ) => {

		const a = g.accessors[ i ], v = g.bufferViews[ a.bufferView ], b = Buffer.from( data.buffer, data.byteOffset, data.byteLength );
		views.push( { buffer: 0, byteOffset: at, byteLength: b.length, target: v.target, ...( v.byteStride ? { byteStride: v.byteStride } : {} ) } );
		a.bufferView = views.length - 1; a.count = count;
		if ( a.min ) { const n = SIZE[ a.type ]; a.min = Array( n ).fill( Infinity ); a.max = Array( n ).fill( - Infinity ); for ( let k = 0; k < count; k ++ ) for ( let j = 0; j < n; j ++ ) { const x = data[ k * stride + j ]; if ( x < a.min[ j ] ) a.min[ j ] = x; if ( x > a.max[ j ] ) a.max[ j ] = x; } }
		out.push( b, Buffer.alloc( ( 4 - b.length % 4 ) % 4 ) );
		at += b.length + ( 4 - b.length % 4 ) % 4;

	};
	for ( const mesh of g.meshes ) for ( const p of mesh.primitives ) {

		const idx = read( p.indices ).src, pos = read( p.attributes.POSITION ), n = pos.a.count, nor = read( p.attributes.NORMAL ), col = read( p.attributes.COLOR_0 ), sm = read( p.attributes.TEXCOORD_1 ), [ least, more ] = KEEP[ mesh.name ] ?? [ .10, 1 ];
		// What a point carries besides its place: direction, dirt and markings, distance to the seam.
		const carry = new Float32Array( n * 8 );
		for ( let i = 0; i < n; i ++ ) {

			for ( let k = 0; k < 3; k ++ ) carry[ i * 8 + k ] = nor.src[ i * nor.stride + k ] / 32767;
			for ( let k = 0; k < 4; k ++ ) carry[ i * 8 + 3 + k ] = col.src[ i * col.stride + k ] / 255;
			carry[ i * 8 + 7 ] = Math.min( .05, Math.max( - .05, sm.src[ i * sm.stride ] ) ) * 20;

		}
		// Where an expression moves a point, in metres: what is flat at rest need not be with the eyes shut.
		const looks = ( mesh.extras?.targetNames ?? [] ).map( ( t, i ) => LOOKS.includes( t ) ? read( p.targets[ i ].POSITION ) : null ).filter( Boolean ), wide = 8 + 3 * looks.length;
		const all = new Float32Array( n * wide );
		for ( let i = 0; i < n; i ++ ) { all.set( carry.subarray( i * 8, i * 8 + 8 ), i * wide ); looks.forEach( ( q, j ) => { for ( let k = 0; k < 3; k ++ ) all[ i * wide + 8 + j * 3 + k ] = q.src[ i * q.stride + k ]; } ); }
		const heed = [ .012, .012, .012, .010, .006, .03, .03, .012 ].map( ( w ) => w * .35 ).concat( Array( 3 * looks.length ).fill( .55 ) );
		const flat = pos.stride === 3 ? pos.src : Float32Array.from( { length: n * 3 }, ( _, i ) => pos.src[ Math.floor( i / 3 ) * pos.stride + i % 3 ] );
		const [ res ] = more ? MeshoptSimplifier.simplifyWithAttributes( idx, flat, 3, all, wide, heed, null, Math.floor( idx.length / 3 * least * share ) * 3, error * more, [ 'ErrorAbsolute' ] ) : [ idx ];
		const map = new Int32Array( n ).fill( - 1 ), used = [];
		const small = Uint32Array.from( res, ( i ) => map[ i ] < 0 ? ( map[ i ] = used.push( i ) - 1 ) : map[ i ] );
		before += idx.length / 3; after += small.length / 3;
		report.push( `${mesh.name} ${( idx.length / 3000 ).toFixed( 1 )}>${( small.length / 3000 ).toFixed( 1 )}` );
		store( p.indices, small, small.length, 1 );
		for ( const i of [ ...Object.values( p.attributes ), ...( p.targets ?? [] ).flatMap( ( t ) => Object.values( t ) ) ] ) {

			const { src, stride, T } = read( i ), o = new T( used.length * stride );
			used.forEach( ( from, to ) => { for ( let k = 0; k < stride; k ++ ) o[ to * stride + k ] = src[ from * stride + k ]; } );
			store( i, o, used.length, stride );

		}

	}
	g.bufferViews = views;
	g.buffers = [ { byteLength: at } ];
	let j = Buffer.from( JSON.stringify( g ) );
	j = Buffer.concat( [ j, Buffer.alloc( ( 4 - j.length % 4 ) % 4, 32 ) ] );
	const head = Buffer.alloc( 20 ), mid = Buffer.alloc( 8 );
	head.write( 'glTF' ); head.writeUInt32LE( 2, 4 ); head.writeUInt32LE( 28 + j.length + at, 8 ); head.writeUInt32LE( j.length, 12 ); head.write( 'JSON', 16 );
	mid.writeUInt32LE( at, 0 ); mid.write( 'BIN\0', 4 );
	fs.writeFileSync( `${DIR}/${to}/${name}.glb`, Buffer.concat( [ head, j, mid, ...out ] ) );
	console.log( `LIGHTER ${name} for ${to}: ${before} > ${after} triangles, ${( file.length / 1e6 ).toFixed( 1 )} > ${( ( 28 + j.length + at ) / 1e6 ).toFixed( 1 )} MB${opt.verbose ? '\n  ' + report.join( ', ' ) : ''}` );

}
