// Turns a layout (asset id + transform + seed) into chunked, instanced, distance-LOD meshes.
// What `addBlock` places is one block: it can be moved along the line, hidden and shown as a whole. Inside it, everything within 12 m of line forms
// a slice whose draws are recorded once (a render bundle, see render/submit.js) and replayed until a detail level changes. Everything of one kind in
// a slice is a chunk, which has one mask of detail levels.
// Blocks, slices and chunks are numbers. What is looked at every frame is in typed arrays, one per property; three's objects are only touched when
// something about them changes.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { files } from '../files.js';
import { PHONE } from '../phone.js';
import { DISSOLVE, LEAVES } from './layout.js';

export const CHUNK = 12;
/** Metres of line within which everything of a kind shares one detail level, where 12 is too coarse: dense things underfoot. They change level so often
 *  that they are recorded apart from the rest of their slice. */
const GRAIN = { ballast: 2.4, moss: 4 };
/** Small things along the track. They change level often too, so they do not share a recording with buildings and masts. */
const SMALL = /^(sleeper_(concrete|timber)|fishplate|grass|weed|litter|ground|turnout)\d*$/;

// Sun shadows are drawn from merged, position-only stand-ins that live on their own layer: one draw per chunk.
export const SHADOW_LAYER = 1;
const NO_SHADOW = /^(ballast|grass|weed|ground|litter|moss|poster|graf|tag|apron|ghost_sign|sleeper_(concrete|timber)|fishplate|catenary|wh_band)/;
const shadowMaterial = new THREE.MeshBasicNodeMaterial( { side: THREE.DoubleSide } );

function shadowGeometry( lods, materials ) {

	const parts = ( lods.far ?? lods[ Math.min( 1, lods.length - 1 ) ] ).filter( ( p ) => ! materials[ p.material ]?.userData.noShadow );
	let nv = 0, ni = 0;
	for ( const { geometry: g } of parts ) nv += g.attributes.position.count, ni += g.index.count;
	const pos = new Float32Array( nv * 3 ), idx = new Uint32Array( ni );
	let v = 0, i = 0;
	for ( const { geometry: g } of parts ) {

		const p = g.attributes.position, a = g.index.array;
		pos.set( p.array.length === p.count * 3 ? p.array : Float32Array.from( { length: p.count * 3 }, ( _, k ) => p.getComponent( Math.floor( k / 3 ), k % 3 ) ), v * 3 );
		for ( let k = 0; k < a.length; k ++ ) idx[ i ++ ] = a[ k ] + v;
		v += p.count;

	}
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.BufferAttribute( welded( pos, idx ), 3 ) );
	g.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	return g;

}

/** Corners at the very same place become one. Models have several there, for textures and shading, which shadows know nothing of. Returns the places left; idx is changed. */
function welded( pos, idx ) {

	const n = pos.length / 3, bits = new Uint32Array( pos.buffer, pos.byteOffset, pos.length ), size = 2 ** Math.ceil( Math.log2( n * 2 + 2 ) ), table = new Int32Array( size ).fill( - 1 ), to = new Uint32Array( n );
	let left = 0;
	for ( let v = 0; v < n; v ++ ) {

		const x = pos[ v * 3 ] + 0, y = pos[ v * 3 + 1 ] + 0, z = pos[ v * 3 + 2 ] + 0;
		let h = ( Math.imul( bits[ v * 3 ], 73856093 ) ^ Math.imul( bits[ v * 3 + 1 ], 19349663 ) ^ Math.imul( bits[ v * 3 + 2 ], 83492791 ) ) >>> 0;
		h = ( h ^ h >>> 15 ) & size - 1;
		for ( ; ; h = h + 1 & size - 1 ) {

			const o = table[ h ];
			if ( o < 0 ) { table[ h ] = left; to[ v ] = left; pos[ left * 3 ] = x; pos[ left * 3 + 1 ] = y; pos[ left * 3 + 2 ] = z; left ++; break; }
			if ( pos[ o * 3 ] === x && pos[ o * 3 + 1 ] === y && pos[ o * 3 + 2 ] === z ) { to[ v ] = o; break; }

		}

	}
	for ( let i = 0; i < idx.length; i ++ ) idx[ i ] = to[ idx[ i ] ];
	return pos.slice( 0, left * 3 );

}

/** All shadow shapes of one slice in a single mesh, so the shadow maps need one draw per slice. */
function mergedShadow( list ) {

	let nv = 0, ni = 0;
	for ( const { geometry: g, matrices } of list ) nv += g.attributes.position.count * matrices.length, ni += g.index.count * matrices.length;
	const pos = new Float32Array( nv * 3 ), idx = nv > 65535 ? new Uint32Array( ni ) : new Uint16Array( ni );
	let v = 0, i = 0;
	for ( const { geometry: g, matrices } of list ) for ( const m of matrices ) {

		const p = g.attributes.position.array, a = g.index.array, e = m.elements;
		for ( let k = 0; k < a.length; k ++ ) idx[ i ++ ] = a[ k ] + v;
		for ( let k = 0; k < p.length; k += 3 ) {

			const x = p[ k ], y = p[ k + 1 ], z = p[ k + 2 ], o = v * 3 + k;
			pos[ o ] = e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z + e[ 12 ];
			pos[ o + 1 ] = e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z + e[ 13 ];
			pos[ o + 2 ] = e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z + e[ 14 ];

		}
		v += p.length / 3;

	}
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	g.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	g.computeBoundingBox();
	g.computeBoundingSphere();
	return g;

}

/**
 * Every model in one set of buffers, so that going from one to the next costs the graphics driver nothing. Each geometry learns where its own
 * triangles are; its attributes become windows into the common arrays.
 */
function pack( list ) {

	const total = { v: 0, i: 0 };
	for ( const g of list ) total.v += g.attributes.position.count, total.i += g.index.count;
	const kinds = { position: [ Float32Array, 3 ], normal: [ Int16Array, 4, true ], uv: [ Float32Array, 2 ], color: [ Uint8Array, 4, true ], _edge: [ Uint16Array, 4, true ] };
	const common = {}, index = new THREE.BufferAttribute( new Uint32Array( total.i ), 1 );
	for ( const k in kinds ) common[ k ] = new THREE.BufferAttribute( new kinds[ k ][ 0 ]( total.v * kinds[ k ][ 1 ] ), kinds[ k ][ 1 ], kinds[ k ][ 2 ] );
	let v = 0, i = 0;
	for ( const g of list ) {

		const count = g.attributes.position.count, src = g.index.array;
		g.computeBoundingBox();
		g.computeBoundingSphere();
		for ( const k in kinds ) {

			const [ Type, n, norm ] = kinds[ k ], a = g.attributes[ k ], to = common[ k ].array.subarray( v * n, ( v + count ) * n );
			const from = a.isInterleavedBufferAttribute ? a.data.array : a.array, step = a.isInterleavedBufferAttribute ? a.data.stride : a.itemSize, off = a.offset || 0;
			if ( from.constructor !== Type || !! a.normalized !== !! norm ) throw new Error( `unexpected format of ${k}` );
			if ( step === n && ! off && from.length === to.length ) to.set( from );
			else for ( let j = 0, m = Math.min( n, a.itemSize ); j < count; j ++ ) for ( let q = 0; q < m; q ++ ) to[ j * n + q ] = from[ off + j * step + q ];
			g.setAttribute( k, new THREE.BufferAttribute( to, n, norm ) );

		}
		for ( let j = 0; j < src.length; j ++ ) index.array[ i + j ] = src[ j ] + v;
		g.userData.at = { common, index, start: i, count: src.length };
		v += count;
		i += src.length;

	}

}

/** A geometry to draw with: the common buffers and this model's part of them. A model that was loaded later gets buffers of its own. */
function drawable( geometry, seeds ) {

	if ( ! geometry.userData.at ) pack( [ geometry ] );
	const { common, index, start, count } = geometry.userData.at, g = new THREE.BufferGeometry();
	for ( const k in common ) g.setAttribute( k, common[ k ] );
	g.setIndex( index );
	g.setDrawRange( start, count );
	g.setAttribute( 'iSeed', seeds );
	g.boundingBox = geometry.boundingBox;
	g.boundingSphere = geometry.boundingSphere;
	return g;

}

/**
 * Pieces, each at its place, one after another in one geometry. pieces: { geometry, matrix, seed }; code: see `addBlock`. Phones have little memory for
 * it: there directions take a third, and seeds and distances to edges half as much. All this is only seen from afar.
 */
function mergedPieces( pieces, code ) {

	let nv = 0, ni = 0;
	for ( const { geometry: g } of pieces ) nv += g.attributes.position.count, ni += g.index.count;
	const out = new THREE.BufferGeometry(), idx = new Uint32Array( ni ), first = pieces[ 0 ].geometry.attributes;
	for ( const name in first ) {

		const like = first[ name ], turned = name === 'position' || name === 'normal', n = turned ? 3 : like.itemSize;
		const plain = ! turned && ! like.isInterleavedBufferAttribute && pieces.every( ( { geometry: g } ) => g.attributes[ name ]?.array.constructor === like.array.constructor && g.attributes[ name ].normalized === like.normalized );
		const coarse = PHONE && ( name === 'normal' || name === '_edge' && plain && like.array instanceof Uint16Array ), a = coarse ? name === 'normal' ? new Int8Array( nv * 4 ) : new Uint8Array( nv * 4 ) : plain ? new like.array.constructor( nv * n ) : new Float32Array( nv * n );
		let v = 0;
		for ( const { geometry: g, matrix: { elements: e } } of pieces ) {

			const q = g.attributes[ name ], count = g.attributes.position.count;
			if ( coarse && name === '_edge' ) { const s = q.array; for ( let i = 0, o = v * 4; i < count * 4; i ++ ) a[ o + i ] = Math.ceil( s[ i ] / 257 ); }
			else if ( plain ) a.set( q.array, v * n );
			else if ( coarse ) for ( let i = 0; i < count; i ++ ) {

				const x = q.getX( i ), y = q.getY( i ), z = q.getZ( i ), o = ( v + i ) * 4, nx = e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z, ny = e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z, nz = e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z, l = 127 / ( Math.hypot( nx, ny, nz ) || 1 );
				a[ o ] = Math.round( nx * l ); a[ o + 1 ] = Math.round( ny * l ); a[ o + 2 ] = Math.round( nz * l );

			}
			else if ( ! turned ) { if ( q ) for ( let i = 0; i < count; i ++ ) for ( let k = 0; k < n; k ++ ) a[ ( v + i ) * n + k ] = q.getComponent( i, k ); }
			else for ( let i = 0; i < count; i ++ ) {

				const x = q.getX( i ), y = q.getY( i ), z = q.getZ( i ), o = ( v + i ) * 3, w = name === 'position' ? 1 : 0;
				a[ o ] = e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z + e[ 12 ] * w;
				a[ o + 1 ] = e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z + e[ 13 ] * w;
				a[ o + 2 ] = e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z + e[ 14 ] * w;

			}
			v += count;

		}
		out.setAttribute( name, new THREE.BufferAttribute( a, coarse ? 4 : n, coarse || plain && like.normalized ) );

	}
	// (A short number holds a seed exactly if it is one of the 1024 that materials tell apart.)
	const short = PHONE && typeof Float16Array !== 'undefined', seeds = new ( short ? Float16Array : Float32Array )( nv * 2 );
	let v = 0, i = 0;
	for ( const { geometry: g, seed } of pieces ) {

		const a = g.index.array, count = g.attributes.position.count;
		for ( let k = 0; k < a.length; k ++ ) idx[ i ++ ] = a[ k ] + v;
		const s = short ? Math.floor( seed * 1024 + .5 ) / 1024 : seed;
		for ( const end = v + count; v < end; v ++ ) { seeds[ v * 2 ] = s; seeds[ v * 2 + 1 ] = code; }

	}
	out.setAttribute( 'iSeed', new THREE.BufferAttribute( seeds, 2 ) );
	out.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	return out;

}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _f = new THREE.Frustum(), _i = new THREE.Matrix4(), _b = new THREE.Box3(), _o = new THREE.Object3D();

export async function loadAssets( names, onLoaded = () => {} ) {

	const loader = new GLTFLoader();
	const out = {};
	await Promise.all( names.map( async ( n ) => {

		const g = await files.model( `${PHONE ? 'phone' : 'mesh'}/${n}.glb` ).then( ( b ) => loader.parseAsync( b, '' ) ).catch( ( e ) => { throw new Error( `the model "${n}" did not load. ${files.advice( '.\\assets' )} (${e.message})` ); } );
		const lods = Object.assign( [], { distances: g.scene.userData.lods } );	// given for detail levels that were derived for them
		for ( const node of g.scene.children.length === 1 && ! /^LOD/.test( g.scene.children[ 0 ].name ) ? g.scene.children[ 0 ].children : g.scene.children ) {

			const i = parseInt( node.name.slice( 3 ) );
			const meshes = [];
			node.traverse( ( o ) => o.isMesh && meshes.push( { geometry: o.geometry, material: o.material.name } ) );
			if ( node.name === 'FAR' ) lods.far = meshes; else lods[ i ] = meshes;

		}
		// Models for phones (tools/phone-models.mjs) have no finest level if they have others, but one for shadows and the distance.
		lods[ 0 ] ??= lods[ 1 ];
		out[ n ] = lods;
		onLoaded();

	} ) );
	return out;

}

/** Draws of one material follow each other: switching costs more than drawing. What is seen through keeps its order by distance. */
const order = ( m ) => m.transparent ? 0 : m.id;

/** Most detail levels an asset has. */
const LEVELS = 6;
/** Properties of blocks, slices and chunks. Boxes are min x, y, z, max x, y, z. */
const BLOCK = {
	on: Uint8Array, moving: Uint8Array, x: Float64Array, y: Float64Array, z: Float64Array, yaw: Float64Array,
	moves: Uint32Array,							// how often it was put somewhere else
	chunkFrom: Int32Array, chunkTo: Int32Array, sliceFrom: Int32Array, sliceTo: Int32Array,
	farAt: Float64Array, farOn: Uint8Array, farBox: [ Float64Array, 6 ]			// metres from which the merged copy takes over (0: there is none, -1: always)
};
const SLICE = { box: [ Float64Array, 6 ], own: [ Float64Array, 6 ], live: Int32Array };			// own: as placed, not turned. live: chunks with something to show
const CHUNK_ = {
	box: [ Float64Array, 6 ], own: [ Float64Array, 6 ], slice: Int32Array,
	fine: Uint8Array, lock: Int8Array,			// it can be left out piece by piece; the one level it is pinned to, or -1
	levels: Uint8Array, steps: Uint8Array, at: [ Float64Array, LEVELS ],		// number of levels; metres at which each gives way to the next, and how many of those there are
	shown: Int16Array							// levels on show, one bit each; -1: not known yet
};

function columns( kinds, size ) {

	const c = { size };
	for ( const k in kinds ) { const [ Type, n ] = [ kinds[ k ] ].flat(); c[ k ] = new Type( size * ( n ?? 1 ) ); }
	return c;

}

/** Room for n of them. Only while placing things, never while playing. */
function room( c, kinds, n ) {

	if ( n <= c.size ) return;
	const more = columns( kinds, Math.max( n, c.size * 2 ) );
	for ( const k in kinds ) more[ k ].set( c[ k ] );
	Object.assign( c, more );

}

export function createWorld( scene, assets, materials ) {

	pack( [ ...new Set( Object.values( assets ).flat().flatMap( ( l ) => l ?? [] ).map( ( p ) => p.geometry ) ) ] );
	return {
		scene, assets, materials,
		blockCount: 0, sliceCount: 0, chunkCount: 0,
		block: columns( BLOCK, 128 ), slice: columns( SLICE, 256 ), chunk: columns( CHUNK_, 1024 ),
		// three's objects, by the same numbers. placed: what of a block is in the scene; meshes: all it draws; matrix: the one all of them share.
		placed: [], meshes: [], matrix: [], farGroup: [], sliceGroup: [], chunkLevels: [], chunkAsset: [],
		/** Within this distance, stones and other dense things the camera does not see are left out piece by piece, not only by the slice. Every change
		 *  records them anew, so this is for a camera that mostly looks one way. 0: off. */
		trim: 0,
		/** All detail distances times this; for comparing pictures (tools/pops.mjs). */
		reach: 1,
		planes: new Float64Array( 24 ),			// of what the camera sees
		shadowGeo: {},
		stats: { instances: 0, draws: 0 }
	};

}

/** Take everything out again and free what belongs to the placement; loaded assets stay. */
export function clearWorld( world ) {

	for ( let b = 0; b < world.blockCount; b ++ ) {

		for ( const o of world.placed[ b ] ) world.scene.remove( o );
		for ( const m of world.meshes[ b ] ) m.dispose?.(), m.geometry.dispose();

	}
	for ( const k of [ 'placed', 'meshes', 'matrix', 'farGroup', 'sliceGroup', 'chunkLevels', 'chunkAsset' ] ) world[ k ].length = 0;
	world.blockCount = world.sliceCount = world.chunkCount = 0;
	world.stats = { instances: 0, draws: 0 };

}

// --- boxes ---------------------------------------------------------------------------------------------------------------

function writeBox( a, i, { min, max } ) { const o = i * 6; a[ o ] = min.x; a[ o + 1 ] = min.y; a[ o + 2 ] = min.z; a[ o + 3 ] = max.x; a[ o + 4 ] = max.y; a[ o + 5 ] = max.z; }
function shiftBox( a, i, dx, dy, dz ) { const o = i * 6; a[ o ] += dx; a[ o + 1 ] += dy; a[ o + 2 ] += dz; a[ o + 3 ] += dx; a[ o + 4 ] += dy; a[ o + 5 ] += dz; }
/** Box i of `from`, turned and put in its place. */
function turnBox( a, from, i, matrix ) { const o = i * 6; _b.min.fromArray( from, o ); _b.max.fromArray( from, o + 3 ); writeBox( a, i, _b.applyMatrix4( matrix ) ); }

/** Metres from a point to the nearest part of box i. */
function near( a, i, x, y, z ) {

	const o = i * 6, dx = Math.max( a[ o ], Math.min( a[ o + 3 ], x ) ) - x, dy = Math.max( a[ o + 1 ], Math.min( a[ o + 4 ], y ) ) - y, dz = Math.max( a[ o + 2 ], Math.min( a[ o + 5 ], z ) ) - z;
	return Math.sqrt( dx * dx + dy * dy + dz * dz );

}

/** Metres to its farthest corner. */
function farthest( a, i, x, y, z ) {

	const o = i * 6;
	return Math.hypot( Math.max( x - a[ o ], a[ o + 3 ] - x ), Math.max( y - a[ o + 1 ], a[ o + 4 ] - y ), Math.max( z - a[ o + 2 ], a[ o + 5 ] - z ) );

}

/** Metres from a point to a slice. */
export const nearSlice = ( world, s, x, y, z ) => near( world.slice.box, s, x, y, z );
/** Metres until a block's far copy gives way to its pieces. */
export const untilNear = ( { block: B, reach }, b, x, y, z ) => near( B.farBox, b, x, y, z ) - B.farAt[ b ] * reach;
/** Which levels of a chunk are on show from there, one bit each. closer: metres that both its ends are nearer than they are now. */
export function levelsAt( { chunk: C, reach }, c, x, y, z, closer = 0 ) {

	if ( C.lock[ c ] >= 0 ) return 1 << C.lock[ c ];
	const d = near( C.box, c, x, y, z ) - closer, far = farthest( C.box, c, x, y, z ) - closer, at = c * LEVELS, n = C.levels[ c ], steps = C.steps[ c ];
	let want = 0;
	for ( let i = 0; i < n; i ++ ) if ( ( i >= steps || d < C.at[ at + i ] * reach ) && ( i === 0 || far > C.at[ at + i - 1 ] * reach * DISSOLVE ) ) want |= 1 << i;
	return want;

}

function look( planes, camera ) {

	_f.setFromProjectionMatrix( _m.multiplyMatrices( camera.projectionMatrix, _i.copy( camera.matrixWorld ).invert() ), camera.coordinateSystem, camera.reversedDepth );
	for ( let k = 0; k < 6; k ++ ) { const { normal: n, constant } = _f.planes[ k ], o = k * 4; planes[ o ] = n.x; planes[ o + 1 ] = n.y; planes[ o + 2 ] = n.z; planes[ o + 3 ] = constant; }

}

function inView( planes, a, i ) {

	const o = i * 6;
	for ( let k = 0; k < 24; k += 4 ) {

		const x = planes[ k ], y = planes[ k + 1 ], z = planes[ k + 2 ];
		if ( x * a[ x > 0 ? o + 3 : o ] + y * a[ y > 0 ? o + 4 : o + 1 ] + z * a[ z > 0 ? o + 5 : o + 2 ] + planes[ k + 3 ] < 0 ) return false;

	}
	return true;

}

// --- placing -------------------------------------------------------------------------------------------------------------

/** Gives back the block's number. lodTable: distances in metres at which each asset class drops to its next level, and where it disappears. An item's own `lod` pins it to one level.
 *  moving: it changes place every frame, so its uniforms are evaluated every frame. shadow: false for what is too far away to cast one.
 *  always: it does not dissolve at the horizon.
 *  far: from this distance on (metres) the whole block is drawn from a merged copy at the detail everything has there anyway. whole: always from that copy. */
export function addBlock( world, layout, lodTable = {}, { moving = false, shadow = true, far = 0, always = false, whole = false } = {} ) {

	const b = world.blockCount ++, { block: B, slice: S, chunk: C } = world, matrix = new THREE.Matrix4(), placed = [], meshes = [];
	room( B, BLOCK, b + 1 );
	B.on[ b ] = 1; B.moving[ b ] = moving ? 1 : 0;
	B.x[ b ] = B.y[ b ] = B.z[ b ] = B.yaw[ b ] = B.moves[ b ] = B.farAt[ b ] = B.farOn[ b ] = 0;
	B.chunkFrom[ b ] = world.chunkCount; B.sliceFrom[ b ] = world.sliceCount;
	// Seen as the merged copy at any distance: there is nothing else to it.
	const all = layout;
	if ( whole ) layout = [];
	const groups = new Map(), slices = new Map();
	const sliceOf = ( z, kind ) => {

		const n = kind in GRAIN ? `${kind} ${Math.floor( - z / Math.max( GRAIN[ kind ], kind === 'moss' ? CHUNK : 0 ) + 1e-4 )}` : Math.floor( - z / CHUNK ) + ( SMALL.test( kind ) ? .5 : 0 );
		let s = slices.get( n );
		if ( ! s ) slices.set( n, s = { i: world.sliceCount ++, group: new THREE.BundleGroup(), box: new THREE.Box3(), shadows: [] } );
		return s;

	};
	for ( const it of layout ) {

		const key = it.a + '|' + Math.floor( - it.p[ 2 ] / CHUNK ) + '|' + Math.floor( - it.p[ 2 ] / ( GRAIN[ it.a.replace( /\d+$/, '' ) ] ?? CHUNK ) + 1e-4 ) + '|' + it.lod;
		let g = groups.get( key );
		if ( ! g ) groups.set( key, g = { asset: it.a, items: [] } );
		g.items.push( it );

	}

	for ( const { asset, items } of groups.values() ) {

		const lods = world.assets[ asset ];
		if ( ! lods ) {

			console.error( 'missing asset ' + asset );
			continue;

		}

		const kind = asset.replace( /\d+$/, '' ), fine = kind in GRAIN, box = new THREE.Box3(), slice = sliceOf( items[ 0 ].p[ 2 ], kind ), d = distances( world, asset, lodTable ), locked = items[ 0 ].lod !== undefined;
		const levels = lods.map( ( parts, level ) => {

			const holder = new THREE.Group();
			holder.matrixAutoUpdate = false;
			// The seed, and between which distances this level is seen (see `dissolve` in render/materials.js).
			const metres = ( x ) => locked || x === undefined || x * world.reach > 127 ? 0 : Math.round( x * world.reach ), code = always ? - 128 : metres( level ? d[ level - 1 ] : undefined ) + 128 * metres( d[ level ] );
			const seeds = new THREE.InstancedBufferAttribute( new Float32Array( items.flatMap( ( i ) => [ i.s ?? 0, code ] ) ), 2 );
			for ( const { geometry, material } of parts ) {

				const geo = drawable( geometry, seeds );
				const mat = world.materials[ material ];
				if ( ! mat ) console.error( `missing material ${material} (${asset})` );
				const mesh = new THREE.InstancedMesh( geo, mat || world.materials.concrete, items.length );
				mesh.name = `${asset}:${material}`;
				items.forEach( ( it, i ) => {

					_e.set( it.r?.[ 0 ] || 0, it.r?.[ 1 ] || 0, it.r?.[ 2 ] || 0, 'YXZ' );
					const k = it.k ?? 1;
					mesh.setMatrixAt( i, _m.compose( _p.fromArray( it.p ), _q.setFromEuler( _e ), Array.isArray( k ) ? _s.fromArray( k ) : _s.setScalar( k ) ) );

				} );
				mesh.castShadow = false;
				mesh.frozen = ! moving;
				mesh.receiveShadow = true;
				mesh.matrixAutoUpdate = false;
				mesh.frustumCulled = false;
				mesh.renderOrder = order( mesh.material );
				mesh.computeBoundingBox();
				mesh.computeBoundingSphere();
				box.union( mesh.boundingBox );
				holder.add( mesh );
				meshes.push( mesh );

			}
			holder.visible = false;
			slice.group.add( holder );
			return holder;

		} );
		if ( shadow && ! NO_SHADOW.test( asset ) ) {

			const at = levels[ 0 ].children[ 0 ];
			slice.shadows.push( { geometry: world.shadowGeo[ asset ] ??= shadowGeometry( lods, world.materials ), matrices: items.map( ( _, i ) => { const m = new THREE.Matrix4(); at.getMatrixAt( i, m ); return m; } ) } );

		}
		slice.box.union( box );
		const c = world.chunkCount ++;
		room( C, CHUNK_, c + 1 );
		if ( levels.length > LEVELS ) throw new Error( `${asset} has ${levels.length} detail levels, there is room for ${LEVELS}` );
		writeBox( C.box, c, box ); writeBox( C.own, c, box );
		C.slice[ c ] = slice.i; C.fine[ c ] = fine ? 1 : 0; C.lock[ c ] = items[ 0 ].lod === undefined ? - 1 : Math.min( items[ 0 ].lod, levels.length - 1 );
		C.levels[ c ] = levels.length; C.steps[ c ] = d.length; C.shown[ c ] = - 1;
		d.forEach( ( x, i ) => { if ( i < LEVELS ) C.at[ c * LEVELS + i ] = x; } );
		world.chunkLevels[ c ] = levels; world.chunkAsset[ c ] = asset;
		world.stats.instances += items.length;

	}
	for ( const s of slices.values() ) {

		world.scene.add( s.group );
		placed.push( s.group );
		room( S, SLICE, s.i + 1 );
		writeBox( S.box, s.i, s.box ); writeBox( S.own, s.i, s.box );
		S.live[ s.i ] = 0;
		world.sliceGroup[ s.i ] = s.group;
		if ( s.shadows.length ) {

			const m = new THREE.Mesh( mergedShadow( s.shadows ), shadowMaterial );
			m.name = 'slice:shadow';
			m.castShadow = true;
			m.frozen = ! moving;
			m.matrixAutoUpdate = false;
			m.layers.set( SHADOW_LAYER );
			world.scene.add( m );
			placed.push( m );
			meshes.push( m );

		}

	}
	if ( far ) {

		const copy = mergedCopy( world, all, lodTable, far, always ? - 128 : 0, moving );
		world.scene.add( copy.group );
		placed.push( copy.group );
		meshes.push( ...copy.meshes );
		writeBox( B.farBox, b, copy.box );
		B.farAt[ b ] = whole ? - 1 : far;
		world.farGroup[ b ] = copy.group;

	}
	// Everything in a block is where the block is.
	for ( const o of placed ) {

		o.placed = true;
		o.moves = 0; o.moving = moving;
		o.matrixAutoUpdate = false;
		o.traverse( ( q ) => { q.matrixWorld = matrix; } );

	}
	B.chunkTo[ b ] = world.chunkCount; B.sliceTo[ b ] = world.sliceCount;
	world.placed[ b ] = placed; world.meshes[ b ] = meshes; world.matrix[ b ] = matrix;
	return b;

}

function distances( { assets }, asset, lodTable ) {

	const d = lodTable[ asset ] ?? lodTable[ asset.replace( /\d+$/, '' ) ] ?? assets[ asset ].distances ?? lodTable.default ?? [ 40 ];
	return LEAVES.test( asset ) ? d : d.slice( 0, assets[ asset ].length - 1 );

}

/** A layout as seen from `far` metres and beyond: one mesh per material, in a single recorded group. */
function mergedCopy( world, layout, lodTable, far, code, moving ) {

	const group = new THREE.BundleGroup(), meshes = [], box = new THREE.Box3(), by = new Map(), own = new Map();
	for ( const it of layout ) {

		const lods = world.assets[ it.a ];
		if ( ! lods ) continue;
		const d = distances( world, it.a, lodTable );
		let level = d.filter( ( x ) => far > x ).length;
		if ( it.lod !== undefined ) level = Math.min( it.lod, lods.length - 1 );
		if ( ! lods[ level ] ) continue;
		_e.set( it.r?.[ 0 ] || 0, it.r?.[ 1 ] || 0, it.r?.[ 2 ] || 0, 'YXZ' );
		const k = it.k ?? 1, matrix = new THREE.Matrix4().compose( _p.fromArray( it.p ), _q.setFromEuler( _e ), Array.isArray( k ) ? _s.fromArray( k ) : _s.setScalar( k ) );
		( lods.far ?? lods[ level ] ).forEach( ( { geometry, material }, i ) => {

			// What takes its pattern from the object's own coordinates has to keep them, and what is large and frequent is better repeated than copied.
			const m = world.materials[ material ], keep = m?.userData.ownSpace || m?.transparent || geometry.index.count > 24000, to = keep ? own : by, key = keep ? `${it.a}|${level}|${i}` : material;
			if ( ! to.has( key ) ) to.set( key, Object.assign( [], { material: m, geometry } ) );
			to.get( key ).push( { geometry, matrix, seed: it.s ?? 0 } );

		} );

	}
	const place = ( m ) => { m.frozen = ! moving; m.receiveShadow = true; m.matrixAutoUpdate = m.frustumCulled = m.castShadow = false; m.renderOrder = order( m.material ); group.add( m ); meshes.push( m ); };
	// One geometry for all of it; each material draws its own run of triangles.
	const whole = mergedPieces( [ ...by.values() ].flat(), code );
	whole.computeBoundingBox();
	whole.computeBoundingSphere();
	box.union( whole.boundingBox );
	let start = 0;
	for ( const list of by.values() ) {

		const g = new THREE.BufferGeometry(), count = list.reduce( ( n, l ) => n + l.geometry.index.count, 0 );
		for ( const k in whole.attributes ) g.setAttribute( k, whole.attributes[ k ] );
		g.setIndex( whole.index );
		g.setDrawRange( start, count );
		g.boundingBox = whole.boundingBox;
		g.boundingSphere = whole.boundingSphere;
		start += count;
		place( new THREE.Mesh( g, list.material ) );

	}
	for ( const list of own.values() ) {

		const m = new THREE.InstancedMesh( drawable( list.geometry, new THREE.InstancedBufferAttribute( Float32Array.from( list.flatMap( ( l ) => [ l.seed, code ] ) ), 2 ) ), list.material, list.length );
		list.forEach( ( l, i ) => m.setMatrixAt( i, l.matrix ) );
		m.computeBoundingBox();
		box.union( m.boundingBox );
		place( m );

	}
	group.visible = false;
	return { group, box, meshes };

}

// --- moving --------------------------------------------------------------------------------------------------------------

/** Put a block somewhere else. */
export function moveBlock( world, b, x, y, z ) {

	const { block: B, slice: S, chunk: C } = world, dx = x - B.x[ b ], dy = y - B.y[ b ], dz = z - B.z[ b ];
	if ( dx === 0 && dy === 0 && dz === 0 ) return;
	B.x[ b ] = x; B.y[ b ] = y; B.z[ b ] = z;
	const n = ++ B.moves[ b ];
	_o.position.set( x, y, z );
	_o.rotation.y = B.yaw[ b ];
	_o.updateMatrix();
	world.matrix[ b ].copy( _o.matrix );
	if ( ! B.moving[ b ] ) for ( const o of world.placed[ b ] ) o.moves = n;
	for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) shiftBox( S.box, s, dx, dy, dz );
	for ( let c = B.chunkFrom[ b ]; c < B.chunkTo[ b ]; c ++ ) shiftBox( C.box, c, dx, dy, dz );
	if ( B.farAt[ b ] !== 0 ) shiftBox( B.farBox, b, dx, dy, dz );

}

/** Turn a block round its own upright axis; it shows from the next `moveBlock`. */
export function turnBlock( world, b, yaw ) {

	const { block: B, slice: S, chunk: C } = world;
	if ( B.yaw[ b ] === yaw ) return;
	B.yaw[ b ] = yaw;
	_m.makeRotationY( yaw ).setPosition( B.x[ b ], B.y[ b ], B.z[ b ] );
	for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) turnBox( S.box, S.own, s, _m );
	for ( let c = B.chunkFrom[ b ]; c < B.chunkTo[ b ]; c ++ ) turnBox( C.box, C.own, c, _m );
	B.x[ b ] += 1e-9;		// so that it is not thought to be there already

}

/** Whether a block is on its way somewhere (evaluated every frame) or stands still. */
export function stirBlock( world, b, moving ) {

	const { block: B } = world;
	if ( B.moving[ b ] === ( moving ? 1 : 0 ) ) return;
	B.moving[ b ] = moving ? 1 : 0;
	for ( const o of world.placed[ b ] ) { o.moving = moving; o.moves = B.moves[ b ]; }
	for ( const m of world.meshes[ b ] ) m.frozen = ! moving;

}

export function showBlock( world, b, on ) {

	if ( world.block.on[ b ] === ( on ? 1 : 0 ) ) return;
	world.block.on[ b ] = on ? 1 : 0;
	for ( const o of world.placed[ b ] ) o.visible = on;

}

// --- every frame ---------------------------------------------------------------------------------------------------------

/** Show every detail level that some part of a chunk is close enough or far enough for; which pixels it gets is up to the material. */
export function updateWorld( world, { x, y, z }, camera ) {

	const { block: B, slice: S, chunk: C, planes, sliceGroup, farGroup, chunkLevels, reach, trim } = world, seen = camera !== undefined;
	if ( seen ) look( planes, camera );
	for ( let b = 0; b < world.blockCount; b ++ ) {

		if ( B.on[ b ] === 0 ) continue;
		if ( seen ) {

			if ( B.farAt[ b ] !== 0 ) {

				B.farOn[ b ] = near( B.farBox, b, x, y, z ) > B.farAt[ b ] * reach - ( B.farOn[ b ] ? 2 : 0 ) ? 1 : 0;
				farGroup[ b ].visible = B.farOn[ b ] === 1 && inView( planes, B.farBox, b );

			}
			for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) sliceGroup[ s ].visible = B.farOn[ b ] === 0 && S.live[ s ] > 0 && inView( planes, S.box, s );

		}
		if ( B.farOn[ b ] === 1 ) continue;
		for ( let c = B.chunkFrom[ b ]; c < B.chunkTo[ b ]; c ++ ) {

			const n = C.levels[ c ], want = seen && C.fine[ c ] === 1 && near( C.box, c, x, y, z ) < trim && ! inView( planes, C.box, c ) ? 0 : levelsAt( world, c, x, y, z );
			const was = C.shown[ c ];
			if ( want === was ) continue;
			C.shown[ c ] = want;
			const levels = chunkLevels[ c ], s = C.slice[ c ];
			for ( let i = 0; i < n; i ++ ) levels[ i ].visible = ( want >> i & 1 ) === 1;
			sliceGroup[ s ].needsUpdate = true;
			// (What has nothing to show is not even looked at.)
			if ( was > 0 === want > 0 ) continue;
			S.live[ s ] += want > 0 ? 1 : - 1;
			if ( S.live[ s ] === 1 && seen ) sliceGroup[ s ].visible = inView( planes, S.box, s );

		}

	}

}

// --- before the first frame ----------------------------------------------------------------------------------------------

/**
 * Show every detail level of everything, a part at a time, so that whatever is built on first sight is built while loading: first a few
 * materials after another, since their shaders take longest, then whole blocks. Yields the share done. blocks: false for the shaders only.
 */
export function *everyLevel( world, blocks = true ) {

	const { block: B, slice: S, chunk: C, meshes, sliceGroup, farGroup, chunkLevels, blockCount } = world, was = B.on.slice( 0, blockCount ), first = new Map();
	const open = ( b ) => {

		showBlock( world, b, true );
		for ( let s = B.sliceFrom[ b ]; s < B.sliceTo[ b ]; s ++ ) sliceGroup[ s ].visible = sliceGroup[ s ].needsUpdate = true;
		if ( farGroup[ b ] ) farGroup[ b ].visible = farGroup[ b ].needsUpdate = true;

	};
	for ( let b = 0; b < blockCount; b ++ ) {

		showBlock( world, b, false );
		for ( let c = B.chunkFrom[ b ]; c < B.chunkTo[ b ]; c ++ ) { for ( const l of chunkLevels[ c ] ) l.visible = true; if ( C.shown[ c ] > 0 ) S.live[ C.slice[ c ] ] --; C.shown[ c ] = - 1; }
		for ( const m of meshes[ b ] ) {

			// Drawn in many places or in one, the same material makes two shaders.
			const key = m.material.uuid + !! m.isInstancedMesh + m.castShadow;
			if ( ! first.has( key ) ) first.set( key, { b, m } );

		}

	}
	const some = [ ...first.values() ], all = [ ...new Set( some.map( ( f ) => f.b ) ) ].flatMap( ( b ) => meshes[ b ].filter( ( m ) => m.visible ) );
	for ( const m of all ) m.visible = false;
	for ( let i = 0; i < some.length; i += 6 ) {

		const now = some.slice( i, i + 6 );
		for ( const { b, m } of now ) open( b ), m.visible = true;
		yield ( blocks ? .6 : 1 ) * Math.min( 1, ( i + 6 ) / some.length );
		for ( const { b, m } of now ) showBlock( world, b, false ), m.visible = false;

	}
	for ( const m of all ) m.visible = true;
	for ( let b = 0, from = 0, n = 0; blocks && b < blockCount; b ++ ) {

		open( b );
		world.placed[ b ].forEach( ( o ) => o.traverse( () => n ++ ) );
		if ( n < 700 && b < blockCount - 1 ) continue;
		yield .6 + .4 * ( b + 1 ) / blockCount;
		for ( n = 0; from <= b; from ++ ) showBlock( world, from, false );

	}
	for ( let b = 0; b < blockCount; b ++ ) showBlock( world, b, was[ b ] === 1 );

}
