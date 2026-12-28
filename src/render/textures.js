// Loads tool-time textures: BC7 colour+height, BC5 normal XY, BC5 roughness+occlusion, each with a full mip chain.
import * as THREE from 'three/webgpu';
import { files } from '../files.js';

function compressed( buffer, offset, meta, format, srgb ) {

	const mips = [];
	let size = meta.size;
	for ( let i = 0; i < meta.mips; i ++ ) {

		const bytes = ( size / 4 ) * ( size / 4 ) * 16;
		mips.push( { data: new Uint8Array( buffer, offset, bytes ), width: size, height: size } );
		offset += bytes;
		size >>= 1;

	}

	const t = new THREE.CompressedTexture( mips, meta.size, meta.size, format );
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.magFilter = THREE.LinearFilter;
	t.anisotropy = 16;
	t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
	t.needsUpdate = true;
	return t;

}

export async function loadSurface( name ) {

	const { meta, buffer } = await files.surface( name );
	const { c, n, r } = meta.chunks;
	return {
		name,
		metres: meta.metres,
		color: compressed( buffer, c, meta, THREE.RGBA_BPTC_Format, true ),
		normal: compressed( buffer, n, meta, THREE.RED_GREEN_RGTC2_Format, false ),
		rough: compressed( buffer, r, meta, THREE.RED_GREEN_RGTC2_Format, false )
	};

}

export async function loadRaw( name ) {

	const [ meta, buffer ] = await Promise.all( [ files.json( `${name}.json` ), files.bytes( `${name}.bin` ) ] );
	return { meta, buffer };

}

export async function loadSky() {

	const { meta, buffer } = await loadRaw( 'sky' );
	const t = new THREE.DataTexture( new Uint32Array( buffer ), meta.w, meta.h, THREE.RGBFormat, THREE.UnsignedInt5999Type );
	t.mapping = THREE.EquirectangularReflectionMapping;
	t.wrapS = THREE.RepeatWrapping;
	t.minFilter = t.magFilter = THREE.LinearFilter;
	t.colorSpace = THREE.LinearSRGBColorSpace;
	t.needsUpdate = true;
	return { texture: t, meta };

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
