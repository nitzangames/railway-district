// Makes the small files of the published build out of public/gen. node tools/web/pack.mjs [--quality=88]
// Models: rounded to fractions of a millimetre and packed with meshoptimizer. Textures: ordinary pictures of the full-size recipe, turned
// into block compression on the visitor's graphics card (src/packed/bc.js). Phones get smaller ones of their own (src/phone.js). Result: .web/public/gen + .web/index.json. Next: node tools/web/build.mjs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import os from 'node:os';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { MeshoptEncoder } from 'meshoptimizer';
import { createServer } from 'vite';

const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => a.replace( /^--/, '' ).split( '=' ) ) );
const GEN = 'public/gen', WEB = '.web', OUT = `${WEB}/public/gen`, RAW = `${WEB}/raw`, quality = + opt.quality || 88;
const PY = process.env.BLENDER_PY || 'C:/Program Files/Blender Foundation/Blender 5.3/5.3/python/bin/python.exe';
const deflate = promisify( zlib.deflate );
fs.rmSync( OUT, { recursive: true, force: true } );
for ( const d of [ OUT, RAW ] ) fs.mkdirSync( d, { recursive: true } );
await MeshoptEncoder.ready;

// ---- what the game page loads
globalThis.location ??= { search: '' };
const vite = await createServer( { server: { middlewareMode: true, hmr: false, watch: null }, logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' } );
const [ seg, things, gear, dust, engine, person, mats, phone ] = await Promise.all( [ 'world/segments', 'game/things', 'game/gear', 'game/dust', 'engine', 'character/person', 'render/materials', 'phone' ].map( ( f ) => vite.ssrLoadModule( `/src/${f}.js` ) ) );
const models = [ ...new Set( [ ...seg.SEGMENT_ASSETS, ...things.THING_ASSETS, ...gear.GEAR_ASSETS, ...dust.DUST_ASSETS, 'coin' ] ) ].map( ( n ) => `mesh/${n}.glb` ).concat( 'human/play/runner.glb', 'human/play/watchman.glb' ).flatMap( ( k ) => [ k, k.replace( /^mesh|play/, 'phone' ) ] );
const surfaces = [ ...new Set( [ ...engine.SURFACES, ...person.PERSON_SURFACES, ...mats.PICKUP_SURFACES ] ) ];
await vite.close();

const index = { files: {}, phone: {}, json: {}, big: [] }, was = {}, now = {};		// phone: what they load instead. big: files over a megabyte
const json = ( p ) => JSON.parse( fs.readFileSync( `${GEN}/${p}`, 'utf8' ) );
function write( kind, key, data, before, to = index.files ) {

	// Named after the content, so a cache can never mix two versions.
	const name = `${path.basename( key ).replace( /\..*/, '' )}-${createHash( 'sha256' ).update( data ).digest( 'hex' ).slice( 0, 10 )}.bin`;
	fs.writeFileSync( `${OUT}/${name}`, data );
	to[ key ] = name;
	if ( data.length > 1e6 ) index.big.push( name );
	was[ kind ] = ( was[ kind ] ?? 0 ) + before;
	now[ kind ] = ( now[ kind ] ?? 0 ) + data.length;

}
function container( head, parts ) {

	const h = Buffer.from( JSON.stringify( head ) ), n = Buffer.alloc( 4 );
	n.writeUInt32LE( h.length );
	return Buffer.concat( [ n, h, ...parts ] );

}
const each = async ( list, many, f ) => { const todo = [ ...list ]; await Promise.all( Array.from( { length: many }, async () => { while ( todo.length ) await f( todo.shift() ); } ) ); };
const bytesOf = ( a ) => new Uint8Array( a.buffer, a.byteOffset, a.byteLength );
const pack = ( a, n, stride ) => Buffer.from( MeshoptEncoder.encodeVertexBufferLevel( bytesOf( a ), n, stride, 3, 1 ) );

// ---- models
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
async function model( key ) {

	const file = fs.readFileSync( `${GEN}/${key}` ), J = file.readUInt32LE( 12 ), gltf = JSON.parse( file.toString( 'utf8', 20, 20 + J ) ), bin = file.subarray( 28 + J );
	const human = key.startsWith( 'human' ), views = [], parts = [], store = [];
	const extent = Math.max( ...gltf.accessors.filter( ( a ) => a.max ).map( ( a ) => Math.max( ...a.max.map( ( v, i ) => v - a.min[ i ] ) ) ) );
	const fine = human || extent < 3 ? 2 ** - 16 : 2 ** - 14;	// 0.015 or 0.06 mm
	const GRID = { POSITION: fine, NORMAL: 2 ** - 10, TEXCOORD_0: human ? 2 ** - 16 : 2 ** - 14, TEXCOORD_1: 2 ** - 16 };
	let at = 0;
	const add = ( acc, data, info, stride ) => {

		const len = info.k === 'index' ? info.n * 4 : info.n * stride, v = gltf.bufferViews[ acc.bufferView ];
		views[ acc.bufferView ] = { ...v, byteOffset: at, byteLength: len };
		at += Math.ceil( len / 4 ) * 4;
		parts[ acc.bufferView ] = { ...info, size: data.length };
		store[ acc.bufferView ] = data;
		acc.count = info.n;

	};
	for ( const mesh of gltf.meshes ) for ( const p of mesh.primitives ) {

		// Neighbouring triangles get neighbouring corners, which is most of the saving.
		const ia = gltf.accessors[ p.indices ], iv = gltf.bufferViews[ ia.bufferView ];
		const idx = new Uint32Array( bin.buffer.slice( bin.byteOffset + iv.byteOffset, bin.byteOffset + iv.byteOffset + ia.count * 4 ) );
		const [ remap, used ] = MeshoptEncoder.reorderMesh( idx, true, true );
		add( ia, Buffer.from( MeshoptEncoder.encodeIndexBuffer( bytesOf( idx ), idx.length, 4 ) ), { k: 'index', n: idx.length } );
		const all = [ ...Object.entries( p.attributes ), ...( p.targets ?? [] ).flatMap( ( t ) => Object.entries( t ).map( ( [ k, v ] ) => [ k, v ] ) ) ];
		for ( const [ name, n ] of all ) {

			const acc = gltf.accessors[ n ], v = gltf.bufferViews[ acc.bufferView ], c = SIZE[ acc.type ], tight = c * BYTES[ acc.componentType ], stride = v.byteStride ?? tight;
			const src = bin.buffer.slice( bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + acc.count * stride ), count = acc.count;
			const NONE = 0xffffffff;
			if ( acc.componentType === 5126 ) {

				const f = new Float32Array( src ), o = new Int32Array( used * c ), g = GRID[ name ];
				if ( ! g ) throw new Error( `${key}: no grid for ${name}` );
				for ( let i = 0; i < count; i ++ ) if ( remap[ i ] !== NONE ) for ( let k = 0; k < c; k ++ ) o[ remap[ i ] * c + k ] = Math.round( f[ i * c + k ] / g );
				add( acc, pack( o, used, c * 4 ), { k: 'grid', n: used, s: c * 4, g }, c * 4 );

			} else if ( name === 'NORMAL' ) {

				const f = new Int16Array( src ), o = new Int16Array( used * 2 ), g = 2047;
				for ( let i = 0; i < count; i ++ ) if ( remap[ i ] !== NONE ) {

					let [ x, y, z ] = f.subarray( i * 4, i * 4 + 3 );
					const l = Math.abs( x ) + Math.abs( y ) + Math.abs( z ) || 1;
					x /= l; y /= l;
					if ( z < 0 ) [ x, y ] = [ ( 1 - Math.abs( y ) ) * ( x < 0 ? - 1 : 1 ), ( 1 - Math.abs( x ) ) * ( y < 0 ? - 1 : 1 ) ];
					o[ remap[ i ] * 2 ] = Math.round( x * g );
					o[ remap[ i ] * 2 + 1 ] = Math.round( y * g );

				}
				add( acc, pack( o, used, 4 ), { k: 'oct', n: used, s: 4, g }, 8 );

			} else {

				if ( stride % 4 ) throw new Error( `${key}: ${name} has a stride of ${stride}` );
				const f = new Uint8Array( src ), o = new Uint8Array( used * stride );
				for ( let i = 0; i < count; i ++ ) if ( remap[ i ] !== NONE ) o.set( f.subarray( i * stride, ( i + 1 ) * stride ), remap[ i ] * stride );
				add( acc, pack( o, used, stride ), { k: 'raw', n: used, s: stride }, stride );

			}

		}

	}
	if ( views.length !== gltf.bufferViews.length || views.includes( undefined ) ) throw new Error( `${key}: some data is not used by any mesh` );
	gltf.bufferViews = views;
	gltf.buffers = [ { byteLength: at } ];
	write( key.includes( 'phone' ) ? 'models for phones' : 'models', key, await deflate( container( { gltf, parts }, store ), { level: 9 } ), file.length );

}

// ---- light, sky, masks
async function block( key, stride, kind = 'light' ) {

	const b = fs.readFileSync( `${GEN}/${key}` ), body = stride ? pack( b, b.length / stride, stride ) : b;
	write( kind, key, await deflate( container( { stride, count: b.length / ( stride || 1 ), size: body.length }, [ body ] ), { level: 9 } ), b.length );

}

/** Baked light for phones: six binary digits of every number instead of ten. That is off by less than one percent, and a third smaller. Where they stand decides how well it packs. */
const CUT = 4;
async function light( key ) {

	const b = fs.readFileSync( `${GEN}/${key}` ), a = new Uint16Array( b.buffer.slice( b.byteOffset, b.byteOffset + b.length ) ).map( ( v ) => v + ( 1 << CUT - 1 ) >> CUT ), body = pack( a, b.length / 8, 8 );
	write( 'light for phones', key, await deflate( container( { stride: 8, count: b.length / 8, size: body.length, cut: CUT }, [ body ] ), { level: 9 } ), b.length, index.phone );

}

// ---- textures
// Cloth and skin are only ever seen a few hundred pixels high in the game.
const SMALL = new Set( person.PERSON_SURFACES );
async function texture( name ) {

	const meta = json( `tex/${name}.json` ), n = meta.size, raw = fs.readFileSync( `${RAW}/${name}.raw` );
	if ( raw.length !== n * n * 8 ) throw new Error( `${name}: the recipe gives another size than the texture that was built` );
	const parts = await Promise.all( [ 0, 1, 2, 3, 4, 5 ].map( ( i ) => {

		const at = i ? ( i + 2 ) * n * n : 0, channels = i ? 1 : 3;
		return sharp( raw.subarray( at, at + n * n * channels ), { raw: { width: n, height: n, channels } } ).webp( { quality: SMALL.has( name ) ? quality - 14 : quality, smartSubsample: true, effort: 5 } ).toBuffer();

	} ) );
	write( 'textures', `tex/${name}`, container( { meta, sizes: parts.map( ( p ) => p.length ) }, parts ), fs.statSync( `${GEN}/tex/${name}.bin` ).size );

}
/** The same for phones: a quarter of the size, averaged as light is, and what the normals lose by it becomes roughness (as in bc.js). */
const LIN = Float32Array.from( { length: 256 }, ( _, i ) => i / 255 <= .04045 ? i / 255 / 12.92 : ( ( i / 255 + .055 ) / 1.055 ) ** 2.4 ), BACK = Uint8Array.from( { length: 16385 }, ( _, i ) => { const c = i / 16384; return Math.round( 255 * ( c <= .0031308 ? c * 12.92 : 1.055 * c ** ( 1 / 2.4 ) - .055 ) ); } );
async function smaller( name ) {

	const meta = json( `tex/${name}.json` ), N = meta.size, halved = phone.HALVED, k = 1 << halved, n = N / k, raw = fs.readFileSync( `${RAW}/${name}.raw` ), all = 1 / ( k * k );
	const out = [ 3, 1, 1, 1, 1, 1 ].map( ( c ) => Buffer.alloc( n * n * c ) ), at = [ 0, 3, 4, 5, 6, 7 ].map( ( i ) => i * N * N );
	for ( let y = 0, o = 0; y < n; y ++ ) for ( let x = 0; x < n; x ++, o ++ ) {

		let r = 0, g = 0, b = 0, h = 0, nx = 0, ny = 0, nz = 0, rough = 0, ao = 0;
		for ( let v = 0; v < k; v ++ ) for ( let u = 0; u < k; u ++ ) {

			const i = ( y * k + v ) * N + x * k + u, a = raw[ at[ 2 ] + i ] / 127.5 - 1, c = raw[ at[ 3 ] + i ] / 127.5 - 1;
			r += LIN[ raw[ i * 3 ] ]; g += LIN[ raw[ i * 3 + 1 ] ]; b += LIN[ raw[ i * 3 + 2 ] ];
			h += raw[ at[ 1 ] + i ]; nx += a; ny += c; nz += Math.sqrt( Math.max( 0, 1 - a * a - c * c ) ); rough += raw[ at[ 4 ] + i ]; ao += raw[ at[ 5 ] + i ];

		}
		const l = Math.hypot( nx, ny, nz ) * all, spread = Math.min( .35, Math.max( 0, ( 1 - l ) / Math.max( l, 1e-3 ) ) );
		out[ 0 ][ o * 3 ] = BACK[ Math.round( r * all * 16384 ) ]; out[ 0 ][ o * 3 + 1 ] = BACK[ Math.round( g * all * 16384 ) ]; out[ 0 ][ o * 3 + 2 ] = BACK[ Math.round( b * all * 16384 ) ];
		out[ 1 ][ o ] = Math.round( h * all ); out[ 2 ][ o ] = Math.round( ( nx * all / l + 1 ) * 127.5 ); out[ 3 ][ o ] = Math.round( ( ny * all / l + 1 ) * 127.5 );
		out[ 4 ][ o ] = Math.round( 255 * Math.min( 1, ( rough * all / 255 ) ** 4 + 2 * spread ) ** .25 ); out[ 5 ][ o ] = Math.round( ao * all );

	}
	const parts = await Promise.all( out.map( ( d, i ) => sharp( d, { raw: { width: n, height: n, channels: i ? 1 : 3 } } ).webp( { quality: SMALL.has( name ) ? quality - 10 : quality, smartSubsample: true, effort: 5 } ).toBuffer() ) );
	const mips = meta.mips - halved, texels = Array.from( { length: mips }, ( _, i ) => ( n >> i ) ** 2 ).reduce( ( a, b ) => a + b );
	write( 'textures for phones', `tex/${name}`, container( { meta: { ...meta, size: n, mips, chunks: { c: 0, n: texels * 4 } }, sizes: parts.map( ( p ) => p.length ) }, parts ), fs.statSync( `${GEN}/tex/${name}.bin` ).size, index.phone );

}
const newer = ( a, b ) => fs.existsSync( a ) && fs.statSync( a ).mtimeMs > fs.statSync( b ).mtimeMs;
const stale = surfaces.filter( ( s ) => ! newer( `${RAW}/${s}.raw`, `${GEN}/tex/${s}.bin` ) );
if ( stale.length ) {

	console.log( 'making the full-size sources of', stale.join( ', ' ) );
	await Promise.all( [ 0, 1, 2 ].map( ( k ) => stale.filter( ( _, i ) => i % 3 === k ) ).filter( ( l ) => l.length ).map( ( list ) => new Promise( ( ok, no ) => spawn( PY, [ 'tools/web/sources.py', RAW, ...list ], { stdio: 'inherit' } ).on( 'exit', ( c ) => c ? no( new Error( 'sources.py failed' ) ) : ok() ) ) ) );

}

const kinds = json( 'gi/segments.json' );
for ( const p of [ 'gi/segments.json', 'sky.json', 'tex/masks.json', 'sound.json' ] ) index.json[ p ] = json( p );
await Promise.all( [ each( models, 3, model ), each( surfaces, 1, texture ), each( surfaces, 1, smaller ), ( async () => { for ( const k of kinds.kinds ) { await block( `gi/${k}.bin`, 8 ); await light( `gi/${k}.bin` ); } await block( 'sky.bin', 4 ); await block( 'tex/masks.bin', 0 ); await block( 'sound.bin', 0, 'sound' ); } )() ] );
fs.writeFileSync( `${WEB}/index.json`, JSON.stringify( index ) );
let a = 0, b = 0;
for ( const k in now ) { a += was[ k ]; b += now[ k ]; console.log( `${k.padEnd( 9 )} ${( was[ k ] / 1e6 ).toFixed( 1 ).padStart( 6 )} MB -> ${( now[ k ] / 1e6 ).toFixed( 1 ).padStart( 6 )} MB` ); }
console.log( `${Object.keys( index.files ).length} files, ${( a / 1e6 ).toFixed( 1 )} MB -> ${( b / 1e6 ).toFixed( 1 )} MB` );
