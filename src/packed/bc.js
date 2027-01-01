// Turns downloaded pictures into the block-compressed texture sets that tools/gen/textures.py writes: BC7 colour + height, BC5 normal,
// BC5 roughness + occlusion, each with all its smaller sizes. A port of textures.py and kit/bc.py to a compute shader; it takes
// milliseconds per set, and saves shipping data that hardly compresses any further. Phones have other block formats, so they get the same
// picture with four bytes per texel: colour + height, and normal + roughness + occlusion.
const COMMON = /* wgsl */`
@group(0) @binding(0) var A : texture_2d<f32>;	// linear colour, height
@group(0) @binding(1) var B : texture_2d<f32>;	// normal, averaged, not normalised
@group(0) @binding(2) var C : texture_2d<f32>;	// roughness, occlusion
`;
const TARGETS = ( first ) => [ 'oA', 'oB', 'oC' ].map( ( n, i ) => `@group(0) @binding(${first + i}) var ${n} : texture_storage_2d<rgba16float, write>;` ).join( '\n' );
const START = /* wgsl */`
${[ 'rgb', 'height', 'nx', 'ny', 'rough', 'ao' ].map( ( n, i ) => `@group(0) @binding(${i}) var i_${n} : texture_2d<f32>;` ).join( '\n' )}
${TARGETS( 6 )}
fn lin( c : vec3f ) -> vec3f { return select( pow( ( c + .055 ) / 1.055, vec3f( 2.4 ) ), c / 12.92, c <= vec3f( .04045 ) ); }
@compute @workgroup_size( 8, 8 ) fn main( @builtin( global_invocation_id ) id : vec3u ) {
	let p = id.xy;
	if ( any( p >= textureDimensions( oA ) ) ) { return; }
	textureStore( oA, p, vec4f( lin( textureLoad( i_rgb, p, 0 ).rgb ), textureLoad( i_height, p, 0 ).r ) );
	let n = vec2f( textureLoad( i_nx, p, 0 ).r, textureLoad( i_ny, p, 0 ).r ) * 2. - 1.;
	textureStore( oB, p, vec4f( n, sqrt( clamp( 1. - dot( n, n ), 0., 1. ) ), 0. ) );
	textureStore( oC, p, vec4f( textureLoad( i_rough, p, 0 ).r, textureLoad( i_ao, p, 0 ).r, 0., 0. ) );
}`;
const HALF = /* wgsl */`
${COMMON}
${TARGETS( 3 )}
@compute @workgroup_size( 8, 8 ) fn main( @builtin( global_invocation_id ) id : vec3u ) {
	if ( any( id.xy >= textureDimensions( oA ) ) ) { return; }
	var a = vec4f( 0. ); var b = vec4f( 0. ); var c = vec4f( 0. );
	for ( var i = 0u; i < 4u; i ++ ) { let p = id.xy * 2u + vec2u( i & 1u, i >> 1u ); a += textureLoad( A, p, 0 ); b += textureLoad( B, p, 0 ); c += textureLoad( C, p, 0 ); }
	textureStore( oA, id.xy, a / 4. ); textureStore( oB, id.xy, b / 4. ); textureStore( oC, id.xy, c / 4. );
}`;
const OUT = ( type ) => /* wgsl */`
${COMMON}
struct At { c : u32, n : u32, r : u32, pad : u32 }
@group(0) @binding(3) var<storage, read_write> out : array<${type}>;
@group(0) @binding(4) var<uniform> at : At;
fn srgb( c : vec3f ) -> vec3f { return select( 1.055 * pow( max( c, vec3f( 1e-9 ) ), vec3f( 1. / 2.4 ) ) - .055, c * 12.92, c <= vec3f( .0031308 ) ); }
// Normal variance lost to filtering becomes roughness, which stops distant specular shimmer. l: length of the averaged normal.
fn rougher( r : f32, l : f32 ) -> f32 {
	let spread = clamp( ( 1. - l ) / max( l, 1e-3 ), 0., .35 );
	return sqrt( sqrt( clamp( pow( r, 4. ) + 2. * spread, 0., 1. ) ) );
}
`;
const TEXELS = /* wgsl */`
${OUT( 'u32' )}
@compute @workgroup_size( 8, 8 ) fn main( @builtin( global_invocation_id ) id : vec3u ) {
	let wide = textureDimensions( A ).x;
	if ( any( id.xy >= vec2u( wide ) ) ) { return; }
	let to = id.y * wide + id.x; let c = textureLoad( A, id.xy, 0 ); let n = textureLoad( B, id.xy, 0 ).xyz; let l = length( n ); let q = textureLoad( C, id.xy, 0 );
	out[ at.c + to ] = pack4x8unorm( vec4f( srgb( c.rgb ), c.a ) );
	out[ at.n + to ] = pack4x8unorm( vec4f( n.xy / max( l, 1e-4 ) * .5 + .5, rougher( q.r, l ), q.g ) );
}`;
const BLOCKS = /* wgsl */`
${OUT( 'vec4u' )}

var<private> bits : array<u32, 4>;
fn put( pos : u32, v : u32 ) {	// at most 16 bits
	let w = pos / 32u; let s = pos % 32u;
	bits[ w ] |= v << s;
	if ( s > 16u ) { bits[ w + 1u ] |= v >> ( 32u - s ); }
}
fn u8( x : f32 ) -> f32 { return round( clamp( x, 0., 1. ) * 255. ); }

fn bc4( x : array<f32, 16>, first : u32 ) {
	var lo = 255.; var hi = 0.;
	for ( var i = 0u; i < 16u; i ++ ) { lo = min( lo, x[ i ] ); hi = max( hi, x[ i ] ); }
	if ( hi - lo < 1. ) { hi = min( lo + 1., 255. ); lo = hi - 1.; }
	put( first, u32( hi ) | ( u32( lo ) << 8u ) );
	for ( var i = 0u; i < 16u; i ++ ) {
		let t = u32( clamp( round( ( hi - x[ i ] ) / ( hi - lo ) * 7. ), 0., 7. ) );
		put( first + 16u + 3u * i, select( select( t + 1u, 1u, t == 7u ), 0u, t == 0u ) );
	}
}

const W = vec4f( 1., 1.1832159566, .8944271910, .7071067812 );	// square roots of 1, 1.4, .8, .5
const W4 = array<f32, 16>( 0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64. );
struct End { q : vec4f, p : f32 }
fn quant( e : vec4f ) -> End {
	let q0 = clamp( round( e / 2. ), vec4f( 0. ), vec4f( 127. ) ); let d0 = ( q0 * 2. - e ) * W;
	let q1 = clamp( round( ( e - 1. ) / 2. ), vec4f( 0. ), vec4f( 127. ) ); let d1 = ( q1 * 2. + 1. - e ) * W;
	if ( dot( d1, d1 ) < dot( d0, d0 ) ) { return End( q1, 1. ); }
	return End( q0, 0. );
}
fn bc7( x : array<vec4f, 16> ) {
	var mean = vec4f( 0. );
	for ( var i = 0u; i < 16u; i ++ ) { mean += x[ i ] * W; }
	mean /= 16.;
	var cov = mat4x4f();
	for ( var i = 0u; i < 16u; i ++ ) { let d = x[ i ] * W - mean; cov += mat4x4f( d * d.x, d * d.y, d * d.z, d * d.w ); }
	var v = vec4f( .5 );
	for ( var i = 0u; i < 8u; i ++ ) { v = cov * v; v /= length( v ) + 1e-6; }
	var lo = 1e9; var hi = -1e9;
	for ( var i = 0u; i < 16u; i ++ ) { let t = dot( x[ i ] * W - mean, v ); lo = min( lo, t ); hi = max( hi, t ); }
	let inset = ( hi - lo ) / 48.;
	var e0 = ( mean + v * ( lo + inset ) ) / W;
	var e1 = ( mean + v * ( hi - inset ) ) / W;
	var a : End; var b : End; var idx : array<u32, 16>;
	for ( var it = 0u; it < 2u; it ++ ) {
		a = quant( clamp( e0, vec4f( 0. ), vec4f( 255. ) ) );
		b = quant( clamp( e1, vec4f( 0. ), vec4f( 255. ) ) );
		let c0 = a.q * 2. + a.p; let c1 = b.q * 2. + b.p;
		let ax = ( c1 - c0 ) * W; let len = dot( ax, ax ) + 1e-6;
		for ( var i = 0u; i < 16u; i ++ ) {
			let s = dot( ( x[ i ] - c0 ) * W, ax ) / len;
			var n = 0u;
			for ( var k = 0u; k < 15u; k ++ ) { n += select( 0u, 1u, s > ( W4[ k ] + W4[ k + 1u ] ) / 128. ); }
			idx[ i ] = n;
		}
		if ( it == 0u ) {	// fit the ends again to the steps chosen
			var aa = 0.; var bb = 0.; var ab = 0.; var xa = vec4f( 0. ); var xb = vec4f( 0. );
			for ( var i = 0u; i < 16u; i ++ ) { let q = W4[ idx[ i ] ] / 64.; let p = 1. - q; aa += p * p; bb += q * q; ab += p * q; xa += p * x[ i ]; xb += q * x[ i ]; }
			let det = aa * bb - ab * ab;
			if ( det > 1e-3 ) { e0 = ( xa * bb - xb * ab ) / det; e1 = ( xb * aa - xa * ab ) / det; }
		}
	}
	if ( idx[ 0 ] > 7u ) { for ( var i = 0u; i < 16u; i ++ ) { idx[ i ] = 15u - idx[ i ]; } let t = a; a = b; b = t; }	// the first step has no top bit
	bits = array<u32, 4>();
	put( 6u, 1u );
	for ( var c = 0u; c < 4u; c ++ ) { put( 7u + 14u * c, u32( a.q[ c ] ) ); put( 14u + 14u * c, u32( b.q[ c ] ) ); }
	put( 63u, u32( a.p ) ); put( 64u, u32( b.p ) );
	put( 65u, idx[ 0 ] );
	for ( var i = 1u; i < 16u; i ++ ) { put( 64u + 4u * i, idx[ i ] ); }
}
fn word() -> vec4u { return vec4u( bits[ 0 ], bits[ 1 ], bits[ 2 ], bits[ 3 ] ); }

@compute @workgroup_size( 8, 8 ) fn main( @builtin( global_invocation_id ) id : vec3u ) {
	let wide = textureDimensions( A ).x / 4u;
	if ( any( id.xy >= vec2u( wide ) ) ) { return; }
	let to = id.y * wide + id.x;
	var col : array<vec4f, 16>; var x : array<f32, 16>; var y : array<f32, 16>; var r : array<f32, 16>; var o : array<f32, 16>;
	for ( var i = 0u; i < 16u; i ++ ) {
		let p = id.xy * 4u + vec2u( i & 3u, i >> 2u );
		let c = textureLoad( A, p, 0 ); let s = srgb( c.rgb );
		col[ i ] = vec4f( u8( s.r ), u8( s.g ), u8( s.b ), u8( c.a ) );
		let n = textureLoad( B, p, 0 ).xyz; let l = length( n );
		x[ i ] = u8( n.x / max( l, 1e-4 ) * .5 + .5 ); y[ i ] = u8( n.y / max( l, 1e-4 ) * .5 + .5 );
		let q = textureLoad( C, p, 0 );
		r[ i ] = u8( rougher( q.r, l ) ); o[ i ] = u8( q.g );
	}
	bc7( col ); out[ at.c + to ] = word();
	bits = array<u32, 4>(); bc4( x, 0u ); bc4( y, 64u ); out[ at.n + to ] = word();
	bits = array<u32, 4>(); bc4( r, 0u ); bc4( o, 64u ); out[ at.r + to ] = word();
}`;

/** Returns encode( pictures: colour, height, normal x, normal y, roughness, occlusion; meta ), which resolves to the bytes of the .bin file. texels: without blocks. */
export function createEncoder( device, texels = false ) {

	const pipe = [ START, HALF, texels ? TEXELS : BLOCKS ].map( ( code ) => device.createComputePipeline( { layout: 'auto', compute: { module: device.createShaderModule( { code } ), entryPoint: 'main' } } ) );
	const U = GPUTextureUsage, one = ( t, level ) => t.createView( { baseMipLevel: level, mipLevelCount: 1 } );
	let queue = Promise.resolve(), waiting = 0, kit = null;

	/**
	 * All it takes for pictures of one size. It is used again for the next ones: Safari keeps a texture that has been thrown away for as long as there is a
	 * bind group with it, which is until the page's rubbish is collected. A set for each came to almost a gigabyte.
	 */
	function createKit( count, { size, mips, chunks } ) {

		const bin = [], keep = ( x ) => ( bin.push( x ), x );
		const input = Array.from( { length: count }, () => keep( device.createTexture( { size: [ size, size ], format: 'rgba8unorm', usage: U.TEXTURE_BINDING | U.COPY_DST | U.RENDER_ATTACHMENT } ) ) );
		const maps = [ 0, 1, 2 ].map( () => keep( device.createTexture( { size: [ size, size ], mipLevelCount: mips, format: 'rgba16float', usage: U.TEXTURE_BINDING | U.STORAGE_BINDING } ) ) );
		// What is written at a time: a block of 4 x 4 texels, 16 bytes for each of three textures, or one texel, 4 bytes for each of two.
		const down = texels ? 0 : 2, unit = texels ? 4 : 16;
		let blocks = 0;
		for ( let i = 0; i < mips; i ++ ) blocks += ( size >> i + down ) ** 2;
		const bytes = blocks * unit * ( texels ? 2 : 3 );
		const out = keep( device.createBuffer( { size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC } ) ), back = keep( device.createBuffer( { size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ } ) );
		const steps = [], run = ( n, resources, w ) => steps.push( { n, n8: Math.ceil( w / 8 ), group: device.createBindGroup( { layout: pipe[ n ].getBindGroupLayout( 0 ), entries: resources.map( ( resource, binding ) => ( { binding, resource } ) ) } ) } );
		run( 0, [ ...input.map( ( t ) => t.createView() ), ...maps.map( ( t ) => one( t, 0 ) ) ], size );
		for ( let i = 1; i < mips; i ++ ) run( 1, [ ...maps.map( ( t ) => one( t, i - 1 ) ), ...maps.map( ( t ) => one( t, i ) ) ], size >> i );
		for ( let i = 0, at = 0; i < mips; at += ( size >> i + down ) ** 2, i ++ ) {

			const u = keep( device.createBuffer( { size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST } ) );
			device.queue.writeBuffer( u, 0, new Uint32Array( [ chunks.c / unit + at, chunks.n / unit + at, ( chunks.r ?? 0 ) / unit + at, 0 ] ) );
			run( 2, [ ...maps.map( ( t ) => one( t, i ) ), { buffer: out }, { buffer: u } ], size >> i + down );

		}
		return { name: [ count, size, mips, chunks.c, chunks.n, chunks.r ].join(), input, steps, out, back, bytes, destroy() { for ( const x of bin ) x.destroy(); } };

	}

	async function encode( pictures, meta ) {

		const { size, mips, chunks } = meta;
		if ( kit?.name !== [ pictures.length, size, mips, chunks.c, chunks.n, chunks.r ].join() ) { kit?.destroy(); kit = createKit( pictures.length, meta ); }
		const { input, steps, out, back, bytes } = kit;
		pictures.forEach( ( p, i ) => { device.queue.copyExternalImageToTexture( { source: p }, { texture: input[ i ] }, [ size, size ] ); p.close(); } );
		const enc = device.createCommandEncoder(), pass = enc.beginComputePass();
		for ( const { n, n8, group } of steps ) { pass.setPipeline( pipe[ n ] ); pass.setBindGroup( 0, group ); pass.dispatchWorkgroups( n8, n8 ); }
		pass.end();
		enc.copyBufferToBuffer( out, 0, back, 0, bytes );
		device.queue.submit( [ enc.finish() ] );
		await back.mapAsync( GPUMapMode.READ );
		const result = back.getMappedRange().slice( 0 );
		back.unmap();
		return result;

	}
	// One set at a time: each needs some 250 MB of the card while it is being made.
	return ( pictures, meta ) => { waiting ++; return queue = queue.then( () => encode( pictures, meta ) ).finally( () => { if ( -- waiting === 0 ) { kit?.destroy(); kit = null; } } ); };

}
