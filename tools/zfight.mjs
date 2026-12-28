// Finds z-fighting without relying on the eye: for every pixel, the visible surface and the next different surface behind it.
// Pairs that face the same way and lie closer together than the depth buffer can resolve are listed with their gap.
// node tools/zfight.mjs [--q="near=.08" --min=60 --mask] [cam ...]   --mask saves shots/zf_<cam>.png with the faults in red.
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import fs from 'node:fs';
import zlib from 'node:zlib';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
let cams = args.filter( a => ! a.startsWith( '--' ) );
// The review views, then a walk down the corridor looking ahead, to both sides and back, at eye height and from above.
if ( ! cams.length ) {

	cams = [ 'hero', 'track', 'macro', 'high', 'left', 'right', 'far' ];
	for ( const z of [ - 5, - 25, - 45, - 65, - 90, - 115 ] ) for ( const az of [ 180, 90, 270 ] ) cams.push( `orbit:${az},3,.5,2,60,0,${z}` );
	for ( const z of [ - 20, - 60, - 100 ] ) cams.push( `orbit:200,25,14,2,60,2,${z}`, `orbit:20,25,14,2,60,2,${z}` );

}
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: 'shots/.chrome1', defaultViewport: { width: 640, height: 360 }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } );
let code = 0;
try {

	const p = await b.newPage();
	p.on( 'pageerror', e => { code = 1; console.log( 'PAGE ERROR', e.message ); } );
	p.on( 'console', m => m.type() === 'error' && console.log( m.text().slice( 0, 300 ) ) );
	await p.goto( `${vite.resolvedUrls.local[ 0 ]}scene.html?auto&w=640&h=360&freeze=0&gi=0&ao=0&ssr=0&fog=0&aa=0&bloom=0&blur=0&${opt.q || ''}` );
	await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
	const { rows, masks } = await p.evaluate( async ( cams, minPx, mask ) => {

		const { renderer, scene, camera, world, THREE } = app, T = THREE.TSL, w = 1280, h = 720;
		const rt = () => { const t = new THREE.RenderTarget( w, h, { type: THREE.FloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter } ); t.depthTexture = new THREE.DepthTexture( w, h, renderer.reversedDepthBuffer ? THREE.FloatType : THREE.UnsignedIntType ); return t; };
		const A = rt(), B = rt(), meshes = [];
		const id = T.uniform( 0, 'float' ).onObjectUpdate( ( { object } ) => object.userData.zid || 0 );
		const inst = T.varying( T.float( T.instanceIndex ) );
		const part = T.floor( T.attribute( 'color', 'vec4' ).b.mul( 255 ).add( .5 ) ).add( T.floor( inst.add( .5 ) ).mul( 256 ) );
		const n = T.normalWorldGeometry, enc = T.floor( n.x.mul( .5 ).add( .5 ).mul( 1000 ).add( .5 ) ).add( T.floor( n.y.mul( .5 ).add( .5 ).mul( 1000 ).add( .5 ) ).mul( 1001 ) ).add( n.z.greaterThan( 0 ).select( T.float( 2e6 ), T.float( 0 ) ) );
		const out = T.vec4( id, part, T.positionView.z.negate(), enc );
		const make = ( side, peel ) => {

			const m = new THREE.MeshBasicNodeMaterial( { side } );
			m.fragmentNode = peel ? T.Fn( () => {

				const f = T.textureLoad( A.texture, T.ivec2( T.screenCoordinate.xy ) );
				f.x.sub( id ).abs().lessThan( .5 ).and( f.y.sub( part ).abs().lessThan( .5 ) ).discard();
				return out;

			} )() : out;
			return m;

		};
		const mats = [ 0, 1 ].map( k => ( { [ THREE.FrontSide ]: make( THREE.FrontSide, k ), [ THREE.DoubleSide ]: make( THREE.DoubleSide, k ) } ) );
		scene.traverse( o => { if ( o.isMesh && o.layers.mask === 1 ) { meshes.push( o ); o.userData.zid = meshes.length; o.userData.side = o.material.side; o.userData.off = o.material.polygonOffset ? o.material.polygonOffsetUnits : 0; } } );
		scene.backgroundNode = null;
		renderer.setClearColor( 0, 0 );
		for ( const l of scene.children ) if ( l.isLight ) l.castShadow = false;
		const dec = v => { const s = v >= 2e6 ? 1 : - 1, k = v - ( s > 0 ? 2e6 : 0 ), y = Math.floor( k / 1001 ), x = k - y * 1001, nx = x / 500 - 1, ny = y / 500 - 1; return [ nx, ny, s * Math.sqrt( Math.max( 0, 1 - nx * nx - ny * ny ) ) ]; };
		const tab = new Map(), masks = {};
		for ( const c of cams ) {

			app.setCamera( c );
			camera.aspect = w / h; camera.updateProjectionMatrix();
			( await import( '/src/world/world.js' ) ).updateWorld( world, camera.position );
			for ( const [ k, t ] of [ A, B ].entries() ) {

				for ( const m of meshes ) m.material = mats[ k ][ m.userData.side ];
				renderer.setRenderTarget( t );
				renderer.clear();
				renderer.render( scene, camera );

			}
			renderer.setRenderTarget( null );
			const g = new Uint8Array( w * h );
			const a = await renderer.readRenderTargetPixelsAsync( A, 0, 0, w, h ), q = await renderer.readRenderTargetPixelsAsync( B, 0, 0, w, h );
			for ( let i = 0; i < w * h * 4; i += 4 ) {

				if ( a[ i ] ) { const m = dec( a[ i + 3 ] ); g[ i >> 2 ] = 1 + Math.round( 200 * Math.max( 0, .45 + .3 * m[ 1 ] + .25 * m[ 0 ] ) * ( .55 + .45 * Math.exp( - a[ i + 2 ] / 60 ) ) ); }

				if ( ! a[ i ] || ! q[ i ] ) continue;
				const z = a[ i + 2 ], gap = Math.abs( q[ i + 2 ] - z );
				// Smallest step the depth buffer can hold at this distance, and a little for vertex rounding.
				const ulp = renderer.reversedDepthBuffer ? z * 1.2e-7 : z * z / camera.near * 6e-8;
				if ( gap > Math.max( 3 * ulp, 2e-4 ) ) continue;
				const m = dec( a[ i + 3 ] ), k = dec( q[ i + 3 ] );
				if ( m[ 0 ] * k[ 0 ] + m[ 1 ] * k[ 1 ] + m[ 2 ] * k[ 2 ] < .995 ) continue;
				const x = meshes[ Math.round( a[ i ] ) - 1 ], y = meshes[ Math.round( q[ i ] ) - 1 ], off = Math.abs( x.userData.off - y.userData.off );
				const key = [ x.name, y.name ].sort().join( '  /  ' ) + ( off ? `  (paint offset ${off})` : '' );
				let r = tab.get( key );
				if ( ! r ) tab.set( key, r = { key, px: 0, near: 1e9, exact: 0, gaps: [], views: {} } );
				g[ i >> 2 ] = 255; r.px ++; r.near = Math.min( r.near, z ); if ( gap < 2e-4 ) r.exact ++;
				if ( r.gaps.length < 4000 ) r.gaps.push( gap );
				r.views[ c ] = ( r.views[ c ] || 0 ) + 1;

			}
			if ( mask ) masks[ c ] = btoa( Array.from( { length: h }, ( _, y ) => String.fromCharCode( ...g.subarray( y * w, y * w + w ) ) ).join( '' ) );

		}
		return { masks, rows: [ ...tab.values() ].filter( r => r.px >= minPx ).sort( ( x, y ) => y.px - x.px ).map( r => ( { key: r.key, px: r.px, near: + r.near.toFixed( 1 ), exact: Math.round( 100 * r.exact / r.px ), gap: + ( 1000 * r.gaps.sort( ( x, y ) => x - y )[ r.gaps.length >> 1 ] ).toFixed( 2 ), view: Object.entries( r.views ).sort( ( x, y ) => y[ 1 ] - x[ 1 ] )[ 0 ].join( ' = ' ) } ) ) };

	}, cams, + opt.min || 60, !! opt.mask );
	console.log( `${cams.length} views, ${rows.length} pairs, ${rows.reduce( ( s, r ) => s + r.px, 0 )} px` );
	for ( const r of rows ) console.log( `${String( r.px ).padStart( 7 )} px  coplanar ${String( r.exact ).padStart( 3 )}%  gap ${String( r.gap ).padStart( 6 )} mm  from ${String( r.near ).padStart( 5 )} m  ${r.key}   [${r.view}]` );

	const chunk = ( t, d ) => { const c = Buffer.alloc( 12 + d.length ); c.writeUInt32BE( d.length ); c.write( t, 4, 'latin1' ); d.copy( c, 8 ); c.writeUInt32BE( zlib.crc32( c.subarray( 4, 8 + d.length ) ), 8 + d.length ); return c; };
	for ( const [ c, m ] of Object.entries( masks ) ) {

		const g = Buffer.from( m, 'base64' ), w = 1280, h = 720, raw = Buffer.alloc( ( w * 3 + 1 ) * h ), hd = Buffer.alloc( 13 );
		for ( let y = 0; y < h; y ++ ) for ( let x = 0; x < w; x ++ ) { const v = g[ y * w + x ], o = y * ( w * 3 + 1 ) + 1 + x * 3; raw[ o ] = v; raw[ o + 1 ] = raw[ o + 2 ] = v === 255 ? 0 : v; }
		hd.writeUInt32BE( w ); hd.writeUInt32BE( h, 4 ); hd[ 8 ] = 8; hd[ 9 ] = 2;
		fs.writeFileSync( `shots/zf_${c.replace( /[^\w-]+/g, '_' )}.png`, Buffer.concat( [ Buffer.from( '89504e470d0a1a0a', 'hex' ), chunk( 'IHDR', hd ), chunk( 'IDAT', zlib.deflateSync( raw, { level: 3 } ) ), chunk( 'IEND', Buffer.alloc( 0 ) ) ] ) );

	}

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close();
await vite.close();
process.exit( code );
