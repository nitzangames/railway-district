// Flicker as the player sees it. node tools/flicker.mjs [--out=tag --w= --h= --q="..." --eval="..." --move=2] [cam ...]
// Runs the interactive page's own loop at a window size, holds the camera (or walks it at --move m/s), and records consecutive frames.
// Prints how much pixels change from frame to frame, by thirds of the screen, and saves a heat map (white = 40 levels or more).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { createServer } from 'vite';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const cams = args.filter( a => ! a.startsWith( '--' ) ), out = opt.out || 'flick', w = + ( opt.w || 2560 ), h = + ( opt.h || 1313 ), move = + ( opt.move || 0 );
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
let b = null;
for ( let s = 0; ! b && s < 4; s ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${s}`, defaultViewport: { width: w, height: h }, protocolTimeout: 100000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
let code = 0;
try {

	const p = await b.newPage();
	let said = 0;
	p.on( 'pageerror', e => { code = 1; console.log( 'PAGE ERROR', e.message ); } );
	p.on( 'console', m => { if ( m.type() === 'error' && said ++ < 3 ) code = 1, console.log( 'ERROR', m.text().slice( 0, 600 ) ); } );
	await p.goto( `${vite.resolvedUrls.local[ 0 ]}scene.html?${opt.q || ''}` );
	await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
	if ( opt.eval ) await p.evaluate( opt.eval );
	for ( const c of cams.length ? cams : [ 'hero' ] ) {

		const r = await p.evaluate( async ( c, move ) => {

			const { renderer, camera, THREE } = app, W = renderer.domElement.width, H = renderer.domElement.height, N = 12;
			const cv = new OffscreenCanvas( W, H ), g = cv.getContext( '2d', { willReadFrequently: true } );
			app.pipe.U.grain.value = 0;
			app.setCamera( c );
			const fwd = camera.getWorldDirection( new THREE.Vector3() ), raf = () => new Promise( r => requestAnimationFrame( r ) );
			let n = 0, done, prev = null; const sum = new Float32Array( W * H ), all = new Promise( r => done = r );
			renderer.setAnimationLoop( () => {

				if ( n > 80 + N ) return;
				camera.position.addScaledVector( fwd, move / 60 ); camera.updateMatrixWorld();
				app.frame( 1 / 60 );
				if ( n ++ < 80 ) return;
				g.drawImage( renderer.domElement, 0, 0 );
				const d = g.getImageData( 0, 0, W, H ).data;
				if ( prev ) for ( let i = 0, k = 1; i < sum.length; i ++, k += 4 ) sum[ i ] += Math.abs( d[ k ] - prev[ k ] );
				prev = d;
				if ( n > 80 + N ) done();

			} );
			await all;
			const img = g.getImageData( 0, 0, W, H ), rows = [ 0, 0, 0, 0, 0, 0, 0, 0, 0 ]; let bad = 0;
			for ( let i = 0; i < sum.length; i ++ ) { const v = sum[ i ] / N, x = i % W, y = ( i / W ) | 0; rows[ Math.floor( y * 3 / H ) * 3 + Math.floor( x * 3 / W ) ] += v; if ( v > 8 ) bad ++; const t = Math.min( 255, v * 6.4 ); img.data.set( [ t, t, t, 255 ], i * 4 ); }
			const url = async () => { const bl = await cv.convertToBlob( { type: 'image/png' } ), a = new Uint8Array( await bl.arrayBuffer() ); let s = ''; for ( let i = 0; i < a.length; i += 32768 ) s += String.fromCharCode( ...a.subarray( i, i + 32768 ) ); return btoa( s ); };
			const pic = await url(); g.putImageData( img, 0, 0 );
			return { W, H, rows: rows.map( v => + ( v / ( W * H / 9 ) ).toFixed( 2 ) ), bad: + ( 100 * bad / sum.length ).toFixed( 2 ), pic, heat: await url() };

		}, c, move );
		const tag = `shots/${out}_${c.replace( /[^\w-]+/g, '_' )}`;
		fs.writeFileSync( tag + '.png', Buffer.from( r.pic, 'base64' ) ); fs.writeFileSync( tag + '_heat.png', Buffer.from( r.heat, 'base64' ) );
		console.log( `${c} ${r.W}x${r.H}: change per frame, thirds  ${r.rows.slice( 0, 3 ).join( ' ' )} | ${r.rows.slice( 3, 6 ).join( ' ' )} | ${r.rows.slice( 6 ).join( ' ' )}   flickering ${r.bad} %` );

	}

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close(); await vite.close(); process.exit( code );
