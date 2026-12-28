// Turns a layout (asset id + transform + seed) into chunked, instanced, distance-LOD meshes.
// What `add` places is one block: it can be moved along the line, hidden and shown as a whole. Inside it, everything within 12 m of line forms
// a slice whose draws are recorded once (a render bundle) and replayed until a detail level changes.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { files } from '../files.js';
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

	const parts = lods[ Math.min( 1, lods.length - 1 ) ].filter( ( p ) => ! materials[ p.material ]?.userData.noShadow );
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
	g.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	g.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	return g;

}

/** All shadow shapes of one slice in a single mesh, so the shadow maps need one draw per slice. */
function mergedShadow( list ) {

	let nv = 0, ni = 0;
	for ( const { geometry: g, matrices } of list ) nv += g.attributes.position.count * matrices.length, ni += g.index.count * matrices.length;
	const pos = new Float32Array( nv * 3 ), idx = new Uint32Array( ni );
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

/** Pieces, each at its place, one after another in one geometry. pieces: { geometry, matrix, seed }. */
function mergedPieces( pieces ) {

	let nv = 0, ni = 0;
	for ( const { geometry: g } of pieces ) nv += g.attributes.position.count, ni += g.index.count;
	const out = new THREE.BufferGeometry(), idx = new Uint32Array( ni ), first = pieces[ 0 ].geometry.attributes;
	for ( const name in first ) {

		const like = first[ name ], turned = name === 'position' || name === 'normal', n = turned ? 3 : like.itemSize;
		const plain = ! turned && ! like.isInterleavedBufferAttribute && pieces.every( ( { geometry: g } ) => g.attributes[ name ]?.array.constructor === like.array.constructor && g.attributes[ name ].normalized === like.normalized );
		const a = plain ? new like.array.constructor( nv * n ) : new Float32Array( nv * n );
		let v = 0;
		for ( const { geometry: g, matrix: { elements: e } } of pieces ) {

			const q = g.attributes[ name ], count = g.attributes.position.count;
			if ( plain ) a.set( q.array, v * n );
			else if ( ! turned ) { if ( q ) for ( let i = 0; i < count; i ++ ) for ( let k = 0; k < n; k ++ ) a[ ( v + i ) * n + k ] = q.getComponent( i, k ); }
			else for ( let i = 0; i < count; i ++ ) {

				const x = q.getX( i ), y = q.getY( i ), z = q.getZ( i ), o = ( v + i ) * 3, w = name === 'position' ? 1 : 0;
				a[ o ] = e[ 0 ] * x + e[ 4 ] * y + e[ 8 ] * z + e[ 12 ] * w;
				a[ o + 1 ] = e[ 1 ] * x + e[ 5 ] * y + e[ 9 ] * z + e[ 13 ] * w;
				a[ o + 2 ] = e[ 2 ] * x + e[ 6 ] * y + e[ 10 ] * z + e[ 14 ] * w;

			}
			v += count;

		}
		out.setAttribute( name, new THREE.BufferAttribute( a, n, plain && like.normalized ) );

	}
	const seeds = new Float32Array( nv * 2 );
	let v = 0, i = 0;
	for ( const { geometry: g, seed } of pieces ) {

		const a = g.index.array, count = g.attributes.position.count;
		for ( let k = 0; k < a.length; k ++ ) idx[ i ++ ] = a[ k ] + v;
		for ( const end = v + count; v < end; v ++ ) seeds[ v * 2 ] = seed;

	}
	out.setAttribute( 'iSeed', new THREE.BufferAttribute( seeds, 2 ) );
	out.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	return out;

}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _f = new THREE.Frustum(), _i = new THREE.Matrix4();

export async function loadAssets( names, onLoaded = () => {} ) {

	const loader = new GLTFLoader();
	const out = {};
	await Promise.all( names.map( async ( n ) => {

		const g = await files.model( `mesh/${n}.glb` ).then( ( b ) => loader.parseAsync( b, '' ) ).catch( ( e ) => { throw new Error( `the model "${n}" did not load. ${files.advice( '.\\assets' )} (${e.message})` ); } );
		const lods = Object.assign( [], { distances: g.scene.userData.lods } );	// given for detail levels that were derived for them
		for ( const node of g.scene.children.length === 1 && ! /^LOD/.test( g.scene.children[ 0 ].name ) ? g.scene.children[ 0 ].children : g.scene.children ) {

			const i = parseInt( node.name.slice( 3 ) );
			const meshes = [];
			node.traverse( ( o ) => o.isMesh && meshes.push( { geometry: o.geometry, material: o.material.name } ) );
			lods[ i ] = meshes;

		}
		out[ n ] = lods;
		onLoaded();

	} ) );
	return out;

}

/** Draws of one material follow each other: switching costs more than drawing. What is seen through keeps its order by distance. */
const order = ( m ) => m.transparent ? 0 : m.id;

export class World {

	constructor( scene, assets, materials ) {

		this.scene = scene;
		this.assets = assets;
		this.materials = materials;
		pack( [ ...new Set( Object.values( assets ).flat().flatMap( ( l ) => l ?? [] ).map( ( p ) => p.geometry ) ) ] );
		this.blocks = [];
		/** Within this distance, stones and other dense things the camera does not see are left out piece by piece, not only by the slice. Every change
		 *  records them anew, so this is for a camera that mostly looks one way. 0: off. */
		this.trim = 0;
		/** All detail distances times this; for comparing pictures (tools/pops.mjs). */
		this.reach = 1;
		this.shadowGeo = {};
		this.stats = { instances: 0, draws: 0 };

	}

	/** Take everything out again and free what belongs to the placement; loaded assets stay. */
	clear() {

		for ( const b of this.blocks.splice( 0 ) ) for ( const o of b.placed ) {

			this.scene.remove( o );
			o.traverse( ( m ) => m.isMesh && ( m.dispose?.(), m.geometry.dispose() ) );

		}
		this.stats = { instances: 0, draws: 0 };

	}

	get chunks() { return this.blocks.flatMap( ( b ) => b.chunks ); }

	/** lodTable: distances in metres at which each asset class drops to its next level, and where it disappears. An item's own `lod` pins it to one level.
	 *  moving: it changes place every frame, so its uniforms are evaluated every frame. shadow: false for what is too far away to cast one.
	 *  always: it does not dissolve at the horizon.
	 *  far: from this distance on (metres) the whole block is drawn from a merged copy at the detail everything has there anyway. */
	add( layout, lodTable = {}, { moving = false, shadow = true, far = 0, always = false } = {} ) {

		const block = { on: true, moving, x: 0, y: 0, z: 0, moves: 0, yaw: 0, chunks: [], slices: [], placed: [] };

		const groups = new Map(), slices = new Map();
		const sliceOf = ( z, kind ) => {

			const n = kind in GRAIN ? `${kind} ${Math.floor( - z / Math.max( GRAIN[ kind ], kind === 'moss' ? CHUNK : 0 ) + 1e-4 )}` : Math.floor( - z / CHUNK ) + ( SMALL.test( kind ) ? .5 : 0 );
			let s = slices.get( n );
			if ( ! s ) slices.set( n, s = { group: new THREE.BundleGroup(), box: new THREE.Box3(), shadows: [], live: 0 } );
			return s;

		};
		for ( const it of layout ) {

			const key = it.a + '|' + Math.floor( - it.p[ 2 ] / CHUNK ) + '|' + Math.floor( - it.p[ 2 ] / ( GRAIN[ it.a.replace( /\d+$/, '' ) ] ?? CHUNK ) + 1e-4 ) + '|' + it.lod;
			let g = groups.get( key );
			if ( ! g ) groups.set( key, g = { asset: it.a, items: [] } );
			g.items.push( it );

		}

		for ( const { asset, items } of groups.values() ) {

			const lods = this.assets[ asset ];
			if ( ! lods ) {

				console.error( 'missing asset ' + asset );
				continue;

			}

			const kind = asset.replace( /\d+$/, '' ), fine = kind in GRAIN, box = new THREE.Box3(), slice = sliceOf( items[ 0 ].p[ 2 ], kind ), d = this.distances( asset, lodTable ), locked = items[ 0 ].lod !== undefined;
			const levels = lods.map( ( meshes, level ) => {

				const holder = new THREE.Group();
				holder.matrixAutoUpdate = false;
				// The seed, and between which distances this level is seen (see `dissolve` in render/materials.js).
				const metres = ( x ) => locked || x === undefined || x * this.reach > 127 ? 0 : Math.round( x * this.reach ), code = always ? - 128 : metres( level ? d[ level - 1 ] : undefined ) + 128 * metres( d[ level ] );
				const seeds = new THREE.InstancedBufferAttribute( new Float32Array( items.flatMap( ( i ) => [ i.s ?? 0, code ] ) ), 2 );
				for ( const { geometry, material } of meshes ) {

					const geo = drawable( geometry, seeds );
					const mat = this.materials[ material ];
					if ( ! mat ) console.error( `missing material ${material} (${asset})` );
					const mesh = new THREE.InstancedMesh( geo, mat || this.materials.concrete, items.length );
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

				}
				holder.visible = false;
				slice.group.add( holder );
				return holder;

			} );
			if ( shadow && ! NO_SHADOW.test( asset ) ) {

				const at = levels[ 0 ].children[ 0 ];
				slice.shadows.push( { geometry: this.shadowGeo[ asset ] ??= shadowGeometry( lods, this.materials ), matrices: items.map( ( _, i ) => { const m = new THREE.Matrix4(); at.getMatrixAt( i, m ); return m; } ) } );

			}
			slice.box.union( box );
			block.chunks.push( { asset, fine, levels, box, d, shown: - 1, lock: items[ 0 ].lod, slice } );
			this.stats.instances += items.length;

		}
		for ( const s of slices.values() ) {

			this.scene.add( s.group );
			block.placed.push( s.group );
			block.slices.push( s );
			if ( s.shadows.length ) {

				const m = new THREE.Mesh( mergedShadow( s.shadows ), shadowMaterial );
				m.name = 'slice:shadow';
				m.castShadow = true;
				m.frozen = ! moving;
				m.matrixAutoUpdate = false;
				m.layers.set( SHADOW_LAYER );
				this.scene.add( m );
				block.placed.push( m );
				s.shadow = m;

			}

		}
		if ( far ) {

			block.far = this.merged( layout, lodTable, far );
			this.scene.add( block.far.group );
			block.placed.push( block.far.group );

		}
		for ( const o of block.placed ) {

			o.matrixAutoUpdate = false;
			o.placed = true;
			o.updateMatrixWorld( true );

		}
		this.blocks.push( block );
		return block;

	}

	distances( asset, lodTable ) {

		const d = lodTable[ asset ] ?? lodTable[ asset.replace( /\d+$/, '' ) ] ?? this.assets[ asset ].distances ?? lodTable.default ?? [ 40 ];
		return LEAVES.test( asset ) ? d : d.slice( 0, this.assets[ asset ].length - 1 );

	}

	/** A layout as seen from `far` metres and beyond: one mesh per material, in a single recorded group. */
	merged( layout, lodTable, far ) {

		const group = new THREE.BundleGroup(), box = new THREE.Box3(), by = new Map(), own = new Map();
		for ( const it of layout ) {

			const lods = this.assets[ it.a ];
			if ( ! lods ) continue;
			const d = this.distances( it.a, lodTable );
			let level = d.filter( ( x ) => far > x ).length;
			if ( it.lod !== undefined ) level = Math.min( it.lod, lods.length - 1 );
			if ( ! lods[ level ] ) continue;
			_e.set( it.r?.[ 0 ] || 0, it.r?.[ 1 ] || 0, it.r?.[ 2 ] || 0, 'YXZ' );
			const k = it.k ?? 1, matrix = new THREE.Matrix4().compose( _p.fromArray( it.p ), _q.setFromEuler( _e ), Array.isArray( k ) ? _s.fromArray( k ) : _s.setScalar( k ) );
			lods[ level ].forEach( ( { geometry, material }, i ) => {

				// What takes its pattern from the object's own coordinates has to keep them, and what is large and frequent is better repeated than copied.
				const m = this.materials[ material ], keep = m?.userData.ownSpace || m?.transparent || geometry.index.count > 24000, to = keep ? own : by, key = keep ? `${it.a}|${level}|${i}` : material;
				if ( ! to.has( key ) ) to.set( key, Object.assign( [], { material: m, geometry } ) );
				to.get( key ).push( { geometry, matrix, seed: it.s ?? 0 } );

			} );

		}
		const place = ( m ) => { m.frozen = m.receiveShadow = true; m.matrixAutoUpdate = m.frustumCulled = m.castShadow = false; m.renderOrder = order( m.material ); group.add( m ); };
		// One geometry for all of it; each material draws its own run of triangles.
		const whole = mergedPieces( [ ...by.values() ].flat() );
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

			const m = new THREE.InstancedMesh( drawable( list.geometry, new THREE.InstancedBufferAttribute( Float32Array.from( list.flatMap( ( l ) => [ l.seed, 0 ] ) ), 2 ) ), list.material, list.length );
			list.forEach( ( l, i ) => m.setMatrixAt( i, l.matrix ) );
			m.computeBoundingBox();
			box.union( m.boundingBox );
			place( m );

		}
		group.visible = false;
		return { group, box, at: far, on: false };

	}

	/** Put a block somewhere else. */
	move( b, x, y, z ) {

		const dx = x - b.x, dy = y - b.y, dz = z - b.z;
		if ( dx === 0 && dy === 0 && dz === 0 ) return;
		b.x = x; b.y = y; b.z = z;
		b.moves ++;
		for ( const o of b.placed ) {

			o.position.set( x, y, z );
			o.updateMatrix();
			o.updateMatrixWorld( true );
			if ( ! b.moving ) o.traverse( ( m ) => { m.moved = b.moves; } );

		}
		_p.set( dx, dy, dz );
		for ( const s of b.slices ) s.box.translate( _p );
		for ( const c of b.chunks ) c.box.translate( _p );
		b.far?.box.translate( _p );

	}

	/** Turn a block round its own upright axis; it shows from the next `move`. */
	turn( b, yaw ) {

		if ( b.yaw === yaw ) return;
		b.yaw = yaw;
		_p.set( b.x, b.y, b.z );
		for ( const o of b.placed ) o.rotation.y = yaw;
		_m.makeRotationY( yaw ).setPosition( _p );
		for ( const s of b.slices ) s.box.copy( s.own ??= s.box.clone().translate( _s.copy( _p ).negate() ) ).applyMatrix4( _m );
		for ( const c of b.chunks ) c.box.copy( c.own ??= c.box.clone().translate( _s.copy( _p ).negate() ) ).applyMatrix4( _m );
		b.x += 1e-9;		// so that `move` does not think it is there already

	}

	/** Tip a block over, away from the runner; it shows from the next `move`. */
	tip( b, angle ) {

		if ( ( b.tipped || 0 ) === angle ) return;
		b.tipped = angle;
		for ( const o of b.placed ) o.rotation.x = - angle;
		b.x += 1e-9;

	}

	/** Whether a block is on its way somewhere (evaluated every frame) or stands still. */
	stir( b, moving ) {

		if ( b.moving === moving ) return;
		b.moving = moving;
		for ( const o of b.placed ) o.traverse( ( m ) => { if ( m.isMesh ) m.frozen = ! moving, m.moved = b.moves; } );

	}

	/**
	 * Show every detail level of everything, a part at a time, so that whatever is built on first sight is built while loading: first a few
	 * materials after another, since their shaders take longest, then whole blocks. Yields the share done.
	 */
	*all() {

		const was = this.blocks.map( ( b ) => b.on ), first = new Map();
		const open = ( b ) => {

			this.show( b, true );
			for ( const s of b.slices ) s.group.visible = s.group.needsUpdate = true;
			if ( b.far ) b.far.group.visible = b.far.group.needsUpdate = true;

		};
		for ( const b of this.blocks ) {

			this.show( b, false );
			for ( const c of b.chunks ) { for ( const l of c.levels ) l.visible = true; if ( c.shown > 0 ) c.slice.live --; c.shown = - 1; }
			for ( const o of b.placed ) o.traverse( ( m ) => {

				// Drawn in many places or in one, the same material makes two shaders.
				if ( ! m.isMesh ) return;
				const key = m.material.uuid + !! m.isInstancedMesh + m.castShadow;
				if ( ! first.has( key ) ) first.set( key, { b, m } );

			} );

		}
		const some = [ ...first.values() ], hidden = [ ...new Set( some.map( ( f ) => f.b ) ) ], all = [];
		for ( const b of hidden ) for ( const o of b.placed ) o.traverse( ( m ) => { if ( m.isMesh && m.visible ) all.push( m ), m.visible = false; } );
		for ( let i = 0; i < some.length; i += 6 ) {

			const now = some.slice( i, i + 6 );
			for ( const { b, m } of now ) open( b ), m.visible = true;
			yield .6 * Math.min( 1, ( i + 6 ) / some.length );
			for ( const { b, m } of now ) this.show( b, false ), m.visible = false;

		}
		for ( const m of all ) m.visible = true;
		let shown = [], n = 0;
		for ( const [ i, b ] of this.blocks.entries() ) {

			open( b );
			shown.push( b );
			for ( const o of b.placed ) o.traverse( () => n ++ );
			if ( n < 700 && i < this.blocks.length - 1 ) continue;
			yield .6 + .4 * ( i + 1 ) / this.blocks.length;
			for ( const s of shown ) this.show( s, false );
			shown = [];
			n = 0;

		}
		this.blocks.forEach( ( b, i ) => this.show( b, was[ i ] ) );

	}

	show( b, on ) {

		if ( b.on === on ) return;
		b.on = on;
		for ( const o of b.placed ) o.visible = on;

	}

	/** Show every detail level that some part of a chunk is close enough or far enough for; which pixels it gets is up to the material. */
	update( camPos, camera ) {

		if ( camera ) {

			_f.setFromProjectionMatrix( _m.multiplyMatrices( camera.projectionMatrix, _i.copy( camera.matrixWorld ).invert() ), camera.coordinateSystem, camera.reversedDepth );
			for ( const b of this.blocks ) if ( b.on ) {

				const F = b.far;
				if ( F ) {

					F.on = F.box.distanceToPoint( camPos ) > F.at * this.reach - ( F.on ? 2 : 0 );
					F.group.visible = F.on && _f.intersectsBox( F.box );

				}
				for ( const s of b.slices ) s.group.visible = ! F?.on && s.live > 0 && _f.intersectsBox( s.box );

			}

		}
		for ( const b of this.blocks ) if ( b.on && ! b.far?.on ) for ( const c of b.chunks ) {

			const dist = c.box.distanceToPoint( camPos ), out = c.fine && dist < this.trim && camera && ! _f.intersectsBox( c.box );
			let want = 0;
			if ( out ) want = 0;
			else if ( c.lock !== undefined ) want = 1 << Math.min( c.lock, c.levels.length - 1 );
			else {

				const { min, max } = c.box, far = Math.hypot( Math.max( camPos.x - min.x, max.x - camPos.x ), Math.max( camPos.y - min.y, max.y - camPos.y ), Math.max( camPos.z - min.z, max.z - camPos.z ) );
				for ( let i = 0; i < c.levels.length; i ++ ) if ( ( i >= c.d.length || dist < c.d[ i ] * this.reach ) && ( i === 0 || far > c.d[ i - 1 ] * this.reach * DISSOLVE ) ) want |= 1 << i;

			}
			if ( want === c.shown ) continue;
			for ( let i = 0; i < c.levels.length; i ++ ) c.levels[ i ].visible = ( want >> i & 1 ) === 1;
			// (What has nothing to show is not even looked at.)
			const s = c.slice, was = c.shown > 0;
			c.shown = want;
			s.group.needsUpdate = true;
			if ( was !== want > 0 && ( s.live += want > 0 ? 1 : - 1 ) === 1 && camera && ! b.far?.on ) s.group.visible = _f.intersectsBox( s.box );

		}

	}

}
