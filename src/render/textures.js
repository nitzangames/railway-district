// Loads tool-time textures: BC7 colour+height, BC5 normal XY, BC5 roughness+occlusion, each with a full mip chain.
import * as THREE from 'three/webgpu';
import { files } from '../files.js';
import { HALVED, LIGHTER, PHONE } from '../phone.js';

/** leave: how many of the largest sizes to leave out. */
function compressed( buffer, offset, meta, format, srgb, leave = 0 ) {

	const mips = [];
	let size = meta.size;
	for ( let i = 0; i < meta.mips; i ++ ) {

		const bytes = ( size / 4 ) * ( size / 4 ) * 16;
		mips.push( { data: new Uint8Array( buffer, offset, bytes ), width: size, height: size } );
		offset += bytes;
		size >>= 1;

	}
	mips.splice( 0, leave );
	return tiled( new THREE.CompressedTexture( mips, mips[ 0 ].width, mips[ 0 ].width, format ), srgb );

}

/** Four bytes per texel, for phones, which have other block formats than computers. On a second try without the largest size. */
function plainTexels( buffer, offset, meta, srgb ) {

	const mips = [];
	for ( let i = 0, size = meta.size; i < meta.mips; i ++, size >>= 1 ) {

		mips.push( { data: new Uint8Array( buffer, offset, size * size * 4 ), width: size, height: size } );
		offset += size * size * 4;

	}
	if ( LIGHTER ) mips.shift();
	const t = new THREE.DataTexture( mips[ 0 ].data, mips[ 0 ].width, mips[ 0 ].width, THREE.RGBAFormat );
	t.mipmaps = mips;
	return tiled( t, srgb );

}

function tiled( t, srgb ) {

	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.magFilter = THREE.LinearFilter;
	t.anisotropy = PHONE ? 4 : 16;
	t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
	t.needsUpdate = true;
	return t;

}

/** rough is null if normal has roughness and occlusion in its third and fourth channel. */
export async function loadSurface( name ) {

	const { meta, buffer, texels } = await files.surface( name, PHONE );
	const { c, n, r } = meta.chunks, { metres } = meta, leave = PHONE ? HALVED : 0;
	if ( texels ) return { name, metres, color: plainTexels( buffer, c, meta, true ), normal: plainTexels( buffer, n, meta, false ), rough: null };
	return {
		name, metres,
		color: compressed( buffer, c, meta, THREE.RGBA_BPTC_Format, true, leave ),
		normal: compressed( buffer, n, meta, THREE.RED_GREEN_RGTC2_Format, false, leave ),
		rough: compressed( buffer, r, meta, THREE.RED_GREEN_RGTC2_Format, false, leave )
	};

}

/** Put a surface on the graphics card and drop the page's own copy. */
export function letGoOfSurface( s, send ) {

	for ( const t of [ s.color, s.normal, s.rough ] ) {

		if ( ! t ) continue;
		send( t );
		for ( const m of t.mipmaps ) m.data = null;
		if ( t.isDataTexture ) t.image.data = null;

	}

}

export async function loadRaw( name ) {

	const [ meta, buffer ] = await Promise.all( [ files.json( `${name}.json` ), files.bytes( `${name}.bin` ) ] );
	return { meta, buffer };

}

export async function loadSky() {

	const { meta, buffer } = await loadRaw( 'sky' );
	const texture = skyTexture( new Uint32Array( buffer ), meta.w, meta.h );
	return { texture, mirrored: PHONE ? halfSky( texture ) : texture, meta };

}

function skyTexture( data, w, h ) {

	const t = new THREE.DataTexture( data, w, h, THREE.RGBFormat, THREE.UnsignedInt5999Type );
	t.mapping = THREE.EquirectangularReflectionMapping;
	t.wrapS = THREE.RepeatWrapping;
	t.minFilter = t.magFilter = THREE.LinearFilter;
	t.colorSpace = THREE.LinearSRGBColorSpace;
	t.needsUpdate = true;
	return t;

}

/** What one step of a shared-exponent number is worth, by its exponent. */
const UNIT = Float64Array.from( { length: 33 }, ( _, e ) => 2 ** ( e - 24 ) );

/** The sky at half the size, for what only mirrors it. Phones: the reflections made from it take four times what it takes itself. */
export function halfSky( { image: { data, width: W, height: H } } ) {

	// (A million and more of them. Every shortcut here is felt at the start.)
	const w = W >> 1, h = H >> 1, out = new Uint32Array( w * h );
	for ( let y = 0, i = 0, j = 0; y < h; y ++, j += W ) for ( let x = 0; x < w; x ++, i ++, j += 2 ) {

		const a = data[ j ], b = data[ j + 1 ], c = data[ j + W ], d = data[ j + W + 1 ], ka = UNIT[ a >>> 27 ], kb = UNIT[ b >>> 27 ], kc = UNIT[ c >>> 27 ], kd = UNIT[ d >>> 27 ];
		const red = ( a & 511 ) * ka + ( b & 511 ) * kb + ( c & 511 ) * kc + ( d & 511 ) * kd;
		const green = ( a >>> 9 & 511 ) * ka + ( b >>> 9 & 511 ) * kb + ( c >>> 9 & 511 ) * kc + ( d >>> 9 & 511 ) * kd;
		const blue = ( a >>> 18 & 511 ) * ka + ( b >>> 18 & 511 ) * kb + ( c >>> 18 & 511 ) * kc + ( d >>> 18 & 511 ) * kd;
		const most = Math.max( red, green, blue ) / 4;
		let e = Math.max( a >>> 27, b >>> 27, c >>> 27, d >>> 27 );
		while ( e > 0 && most < 256 * UNIT[ e ] ) e --;
		if ( Math.round( most / UNIT[ e ] ) > 511 ) e ++;
		const k = .25 / UNIT[ e ];
		out[ i ] = ( e << 27 | Math.round( blue * k ) << 18 | Math.round( green * k ) << 9 | Math.round( red * k ) ) >>> 0;

	}
	return skyTexture( out, w, h );

}

/** RGBA8 weathering masks: R broad drifts, G mid breakup, B vertical runs, A fine speckle. */
export async function loadMasks() {

	const { meta, buffer } = await loadRaw( 'tex/masks' );
	const t = new THREE.DataTexture( new Uint8Array( buffer ), meta.size, meta.size, THREE.RGBAFormat );
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.generateMipmaps = true;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.magFilter = THREE.LinearFilter;
	t.anisotropy = 8;
	t.needsUpdate = true;
	return t;

}
