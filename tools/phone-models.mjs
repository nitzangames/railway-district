// Models for phones: public/gen/phone/<name>.glb out of public/gen/mesh. node tools/phone-models.mjs [names...]
// Without the finest level where there are others, the rest with fewer triangles, and one more level, FAR, for shadows and for what is far away.
// Points are only left out, never moved, so patterns, wear and dirt stay where they were built.
import fs from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { spared } from '../src/phone.js';

const FROM = 'public/gen/mesh', TO = 'public/gen/phone', SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, TYPES = { 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
/** Metres by which a surface may be off: at the level seen from close by, at the next ones, and far away. A pixel of a phone's picture is 6 mm wide at 5 m and 5 cm at 44 m. */
const OFF = [ .003, .010, .020, .030 ], OFF_FAR = .045;
/** What a point carries, and how many metres off a difference of 1 counts as. Texture coordinates are in metres already. */
const HEED = { NORMAL: [ 3, 32767, 1 ], TEXCOORD_0: [ 2, 1, .25 ], COLOR_0: [ 4, 255, 2 ], _EDGE: [ 4, 1024, .2 ] };
const names = process.argv.slice( 2 ).length ? process.argv.slice( 2 ) : fs.readdirSync( FROM ).filter( ( f ) => f.endsWith( '.glb' ) ).map( ( f ) => f.slice( 0, - 4 ) );
/** Made of many loose leaves, which are the thing itself and not trifles to leave out. */
const LEAFY = /^(ivy|tree|shrub|grass|weed|moss)/;
await MeshoptSimplifier.ready;
fs.mkdirSync( TO, { recursive: true } );
const total = [ 0, 0, 0, 0 ], notes = [];
for ( const name of names ) {

	const file = fs.readFileSync( `${FROM}/${name}.glb` ), J = file.readUInt32LE( 12 ), g = JSON.parse( file.toString( 'utf8', 20, 20 + J ) ), bin = file.subarray( 28 + J ), scene = g.scenes[ g.scene ?? 0 ];
	const read = ( i ) => { const a = g.accessors[ i ], v = g.bufferViews[ a.bufferView ], T = TYPES[ a.componentType ], n = SIZE[ a.type ], stride = ( v.byteStride ?? n * T.BYTES_PER_ELEMENT ) / T.BYTES_PER_ELEMENT, at = bin.byteOffset + ( v.byteOffset ?? 0 ) + ( a.byteOffset ?? 0 ); return { a, v, T, n, stride, src: new T( bin.buffer.slice( at, at + a.count * stride * T.BYTES_PER_ELEMENT ) ) }; };
	const count = ( l ) => l.reduce( ( s, m ) => s + g.meshes[ m ].primitives.reduce( ( q, p ) => q + g.accessors[ p.indices ].count / 3, 0 ), 0 );
	// The levels: which meshes each consists of. Nothing in these models is placed by its node.
	const root = scene.nodes.length === 1 && ! /^LOD/.test( g.nodes[ scene.nodes[ 0 ] ].name ?? '' ) ? g.nodes[ scene.nodes[ 0 ] ] : null, home = root ? root.children ?? [] : scene.nodes, levels = [];
	const meshesOf = ( n ) => { const o = g.nodes[ n ]; if ( o.translation || o.rotation || o.scale || o.matrix ) throw new Error( `${name}: a part is placed by its node` ); return [ o.mesh, ...( o.children ?? [] ).flatMap( meshesOf ) ].filter( ( m ) => m !== undefined ); };
	for ( const n of home ) { const q = /^LOD(\d)/.exec( g.nodes[ n ].name ?? '' ); if ( ! q ) throw new Error( `${name}: a part without a level` ); levels[ + q[ 1 ] ] = meshesOf( n ); }
	const out = { asset: g.asset, scene: 0, scenes: [ { ...scene, nodes: [] } ], nodes: [], meshes: [], materials: g.materials, accessors: [], bufferViews: [], buffers: [] }, data = [];
	let at = 0;
	const store = ( like, view, src, n, stride ) => {

		const b = Buffer.from( src.buffer, src.byteOffset, src.byteLength ), a = { ...like, bufferView: out.bufferViews.length, count: n };
		delete a.byteOffset;
		if ( a.min ) { const c = SIZE[ a.type ]; a.min = Array( c ).fill( Infinity ); a.max = Array( c ).fill( - Infinity ); for ( let i = 0; i < n; i ++ ) for ( let k = 0; k < c; k ++ ) { const x = src[ i * stride + k ]; if ( x < a.min[ k ] ) a.min[ k ] = x; if ( x > a.max[ k ] ) a.max[ k ] = x; } }
		out.bufferViews.push( { buffer: 0, byteOffset: at, byteLength: b.length, ...( view.target ? { target: view.target } : {} ), ...( view.byteStride ? { byteStride: view.byteStride } : {} ) } );
		data.push( b, Buffer.alloc( ( 4 - b.length % 4 ) % 4 ) );
		at += b.length + ( 4 - b.length % 4 ) % 4;
		return out.accessors.push( a ) - 1;

	};
	const add = ( label, meshes, off, prune ) => {

		const kids = [];
		let left = 0;
		for ( const m of meshes ) for ( const p of g.meshes[ m ].primitives ) {

			const idx = Uint32Array.from( read( p.indices ).src ), pos = read( p.attributes.POSITION ), n = pos.a.count, wide = [];
			for ( const k in HEED ) if ( k in p.attributes ) { const q = read( p.attributes[ k ] ), [ c, one, w ] = HEED[ k ]; for ( let j = 0; j < c; j ++ ) wide.push( [ q, j, one, w ] ); }
			const all = new Float32Array( n * wide.length ), heed = wide.map( ( [ , , , w ], j ) => wide[ j ][ 2 ] === 32767 ? off * 1.5 : w === 2 ? off * 4 : w );
			wide.forEach( ( [ q, j, one ], k ) => { for ( let i = 0; i < n; i ++ ) all[ i * wide.length + k ] = q.src[ i * q.stride + j ] / one; } );
			const flat = pos.stride === 3 ? pos.src : Float32Array.from( { length: n * 3 }, ( _, i ) => pos.src[ Math.floor( i / 3 ) * pos.stride + i % 3 ] );
			const [ res ] = MeshoptSimplifier.simplifyWithAttributes( idx, flat, 3, all, wide.length, heed, null, 0, off, [ 'ErrorAbsolute', ...( prune ? [ 'Prune' ] : [] ) ] );
			if ( ! res.length ) continue;
			const map = new Int32Array( n ).fill( - 1 ), used = [], small = Uint32Array.from( res, ( i ) => map[ i ] < 0 ? ( map[ i ] = used.push( i ) - 1 ) : map[ i ] ), attributes = {};
			for ( const k in p.attributes ) {

				const { a, v, src, stride, T } = read( p.attributes[ k ] ), o = new T( used.length * stride );
				used.forEach( ( from, to ) => { for ( let j = 0; j < stride; j ++ ) o[ to * stride + j ] = src[ from * stride + j ]; } );
				attributes[ k ] = store( a, v, o, used.length, stride );

			}
			const ia = read( p.indices );
			const mesh = out.meshes.push( { name: g.meshes[ m ].name, primitives: [ { ...p, attributes, indices: store( { ...ia.a, componentType: 5125 }, ia.v, small, small.length, 1 ) } ] } ) - 1;
			kids.push( out.nodes.push( { name: `${label}_${mesh}`, mesh } ) - 1 );
			left += small.length / 3;

		}
		if ( kids.length ) out.scenes[ 0 ].nodes.push( out.nodes.push( { name: label, children: kids } ) - 1 );
		return left;

	};
	const first = spared( levels.map( count ) ) ? 1 : 0, was = levels.map( count ), now = [];
	levels.forEach( ( l, i ) => { if ( i >= first ) now.push( add( `LOD${i}`, l, OFF[ i - first ] ?? OFF.at( - 1 ), false ) ); } );
	const far = add( 'FAR', levels.at( - 1 ), OFF_FAR, ! LEAFY.test( name ) );
	// (What a root node said about the distances stays with the scene.)
	if ( root?.extras ) out.scenes[ 0 ].extras = { ...scene.extras, ...root.extras };
	total[ 0 ] += was.slice( first ).reduce( ( a, b ) => a + b ); total[ 1 ] += now.reduce( ( a, b ) => a + b ); total[ 2 ] += was.at( - 1 ); total[ 3 ] += far;
	const k = ( x ) => ( x / 1000 ).toFixed( 1 );
	if ( was.at( - 1 ) > 4000 || names.length < 9 ) notes.push( `${name} ${was.map( k ).join( '/' )} > ${now.map( k ).join( '/' )}, far ${k( far )}` );
	out.buffers.push( { byteLength: at } );
	let head = Buffer.from( JSON.stringify( out ) );
	head = Buffer.concat( [ head, Buffer.alloc( ( 4 - head.length % 4 ) % 4, 32 ) ] );
	const h = Buffer.alloc( 20 ), b = Buffer.alloc( 8 );
	h.writeUInt32LE( 0x46546c67, 0 ); h.writeUInt32LE( 2, 4 ); h.writeUInt32LE( 28 + head.length + at, 8 ); h.writeUInt32LE( head.length, 12 ); h.writeUInt32LE( 0x4e4f534a, 16 );
	b.writeUInt32LE( at, 0 ); b.writeUInt32LE( 0x4e4942, 4 );
	fs.writeFileSync( `${TO}/${name}.glb`, Buffer.concat( [ h, head, b, ...data ] ) );

}
console.log( notes.join( ' | ' ) );
console.log( `${names.length} models; thousand triangles in the levels kept: ${total.slice( 0, 2 ).map( ( x ) => ( x / 1000 ).toFixed( 0 ) ).join( ' > ' )}; far away: ${total.slice( 2 ).map( ( x ) => ( x / 1000 ).toFixed( 0 ) ).join( ' > ' )}` );
