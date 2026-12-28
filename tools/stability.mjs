// What movement does to the picture. node tools/stability.mjs [--out=tag --q="..."] [cam ...]
// Walks each camera forward at 2 m/s, then compares two consecutive moving frames with settled stills taken from the same two positions.
// detail: texture contrast kept while moving (100 % = as crisp as standing still). error: mean difference from the still (0..255).
// flicker: frame-to-frame change that the stills do not have, i.e. shimmer. sparkle: share of pixels off by more than 40.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { createServer } from 'vite';
import { read } from './png.mjs';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const cams = args.filter( a => ! a.startsWith( '--' ) ), out = opt.out || 'stab', w = 1920, h = 1080;
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
let b = null;
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: w, height: h }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
let code = 0;
try {

	const p = await b.newPage();
	p.on( 'pageerror', e => { code = 1; console.log( 'PAGE ERROR', e.message ); } );
	let said = 0;
	p.on( 'console', m => { if ( m.type() === 'error' && said ++ < 3 ) code = 1, console.log( 'ERROR', m.text().slice( 0, 900 ) ); } );
	await p.goto( `${vite.resolvedUrls.local[ 0 ]}scene.html?auto&w=${w}&h=${h}&${opt.q || ''}` );
	await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
	if ( opt.eval ) await p.evaluate( opt.eval );
	for ( const c of cams.length ? cams : [ 'hero', 'high', 'right', 'left' ] ) {

		const tag = `shots/${out}_${c.replace( /[^\w-]+/g, '_' )}`;
		const step = ( n ) => p.evaluate( async ( n ) => { for ( let i = 0; i < n; i ++ ) { app.camera.position.add( fwd ); app.camera.updateMatrixWorld(); app.frame( 1 / 60 ); await new Promise( r => requestAnimationFrame( r ) ); } await app.renderer.backend.device.queue.onSubmittedWorkDone(); }, n );
		const hold = ( back ) => p.evaluate( async ( back ) => { app.camera.position.addScaledVector( fwd, back ); app.camera.updateMatrixWorld(); await app.frames( 48 ); }, back );
		const snap = async ( k ) => { await p.screenshot( { path: `${tag}_${k}.png` } ); return read( `${tag}_${k}.png` ); };
		await p.evaluate( ( c ) => { app.setCamera( c ); window.fwd = app.camera.getWorldDirection( new app.THREE.Vector3() ).multiplyScalar( 2 / 60 ); app.camera.position.addScaledVector( fwd, - 41 ); }, c );
		await step( 40 );
		const A = await snap( 'move0' );
		await step( 1 );
		const B = await snap( 'move' );
		await hold( 0 );
		const D = await snap( 'still' );
		await hold( - 1 );
		const C = await snap( 'still0' );
		let gm = 0, gs = 0, err = 0, fl = 0, sp = 0, mid = 0, nm = 0;
		const q = A.c, W = A.w * q;
		for ( let y = 1; y < h - 1; y ++ ) for ( let x = 1; x < w - 1; x ++ ) {

			const k = y * W + x * q + 1, lap = ( I ) => Math.abs( 4 * I.d[ k ] - I.d[ k - q ] - I.d[ k + q ] - I.d[ k - W ] - I.d[ k + W ] ), e = Math.abs( B.d[ k ] - D.d[ k ] );
			gm += lap( B ); gs += lap( D ); err += e; if ( e > 40 ) sp ++;
			const f = Math.abs( ( B.d[ k ] - A.d[ k ] ) - ( D.d[ k ] - C.d[ k ] ) );
			fl += f;
			if ( x > w * .3 && x < w * .7 && y > h * .25 && y < h * .65 ) mid += f, nm ++;

		}
		const n = ( w - 2 ) * ( h - 2 );
		console.log( `${c}: detail ${( 100 * gm / gs ).toFixed( 0 )} %  error ${( err / n ).toFixed( 2 )}  flicker ${( fl / n ).toFixed( 2 )} (middle ${( mid / nm ).toFixed( 2 )})  sparkle ${( 100 * sp / n ).toFixed( 2 )} %   (contrast moving ${( gm / n ).toFixed( 2 )}, still ${( gs / n ).toFixed( 2 )})` );

	}

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close();
await vite.close();
process.exit( code );
