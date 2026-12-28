// Do detail levels show when they change? Plays the same stretch twice, frame by frame: as it is, and with everything at its finest level.
// Where the two pictures come apart from one frame to the next, a player sees something pop.
// node tools/pops.mjs [--from=150 --seed=3 --n=70 --w=1600 --h=900 --q= --out=pops --keep=path for the raw grey pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { createServer } from 'vite';
import { write } from './png.mjs';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, ...v ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const w = + opt.w || 1600, h = + opt.h || 900, n = + opt.n || 70, out = opt.out || 'pops', B = 20, bw = Math.floor( w / B ), bh = Math.floor( h / B );
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
const film = async ( q, slot ) => {

	const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: w, height: h }, protocolTimeout: 180000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } );
	try {

		const p = await b.newPage();
		p.on( 'pageerror', ( e ) => console.log( 'PAGE ERROR', e.message ) );
		p.on( 'console', ( m ) => m.type() === 'error' && console.log( 'ERROR', m.text().slice( 0, 300 ) ) );
		await p.goto( `${vite.resolvedUrls.local[ 0 ]}?auto&w=${w}&h=${h}&${opt.q || ''}&${q}` );
		await p.waitForFunction( 'window.ready === true', { timeout: 100000 } );
		await p.evaluate( async ( cam, w, h ) => {

			const c = Object.assign( document.createElement( 'canvas' ), { width: w, height: h } ), g = c.getContext( '2d', { willReadFrequently: true } );
			app.setCamera( cam );
			// Let the picture settle in motion before the first one counts.
			await app.frames( 24 );
			window.next = async () => {

				// The picture is only there until the page hands it over: read it straight after drawing.
				await new Promise( ( r ) => requestAnimationFrame( r ) );
				app.frame( 1 / 60 );
				g.drawImage( app.renderer.domElement, 0, 0 );
				const d = g.getImageData( 0, 0, w, h ).data, l = new Uint8Array( w * h );
				for ( let i = 0; i < l.length; i ++ ) l[ i ] = ( d[ i * 4 ] * 54 + d[ i * 4 + 1 ] * 183 + d[ i * 4 + 2 ] * 19 ) >> 8;
				let s = '';
				for ( let i = 0; i < l.length; i += 32768 ) s += String.fromCharCode( ...l.subarray( i, i + 32768 ) );
				return btoa( s );

			};

		}, `run:${opt.from || 150},${opt.seed || 3}`, w, h );
		const f = [];
		for ( let i = 0; i < n; i ++ ) f.push( Buffer.from( await p.evaluate( 'next()' ), 'base64' ) );
		return f;

	} finally { await b.close(); }

};
let code = 0;
try {

	const [ a, b ] = await Promise.all( [ film( '', 0 ), film( 'reach=1000', 1 ) ] );
	// Mean difference in blocks of 20 pixels, and how much of it arrives within three frames.
	const E = a.map( ( x, t ) => { const e = new Float32Array( bw * bh ); for ( let y = 0; y < bh * B; y ++ ) for ( let i = 0; i < bw * B; i ++ ) e[ Math.floor( y / B ) * bw + Math.floor( i / B ) ] += Math.abs( x[ y * w + i ] - b[ t ][ y * w + i ] ) / ( B * B ); return e; } );
	if ( opt.keep ) { fs.writeFileSync( `${opt.keep}_a.bin`, Buffer.concat( a ) ); fs.writeFileSync( `${opt.keep}_b.bin`, Buffer.concat( b ) ); }
	const heat = new Float32Array( bw * bh ), per = [];
	let mean = 0;
	for ( const e of E ) for ( const v of e ) mean += v / ( bw * bh * n );
	for ( let t = 3; t < n; t ++ ) { let c = 0; for ( let i = 0; i < heat.length; i ++ ) { const j = E[ t ][ i ] - E[ t - 3 ][ i ]; if ( j > 3 ) c ++; heat[ i ] = Math.max( heat[ i ], j ); } per.push( c ); }
	if ( a[ 0 ].every( ( v ) => v === 0 ) ) throw new Error( 'the pictures are black' );
	const seen = heat.reduce( ( s, v ) => s + ( v > 3 ), 0 ) / heat.length * 100, strong = heat.reduce( ( s, v ) => s + ( v > 8 ), 0 ) / heat.length * 100;
	console.log( `from ${opt.from || 150} m, seed ${opt.seed || 3}, ${n} frames: ${seen.toFixed( 1 )} % of the picture popped at least once, ${strong.toFixed( 1 )} % strongly; blocks popping per frame ${( per.reduce( ( x, y ) => x + y, 0 ) / per.length ).toFixed( 1 )}, worst ${Math.max( ...per )} at frame ${per.indexOf( Math.max( ...per ) ) + 3}; mean difference ${mean.toFixed( 2 )}` );
	// Fine detail that slides past also counts above, more so the faster one runs. What the eye catches is a change of tone: the mean over 40 pixels.
	const T = 2 * B, tw = Math.floor( w / T ), th = Math.floor( h / T ), tone = ( t ) => { const e = new Float32Array( tw * th ); for ( let y = 0; y < th * T; y ++ ) for ( let i = 0; i < tw * T; i ++ ) e[ Math.floor( y / T ) * tw + Math.floor( i / T ) ] += ( a[ t ][ y * w + i ] - b[ t ][ y * w + i ] ) / ( T * T ); return e; };
	const tones = a.map( ( _, t ) => tone( t ) ), jump = new Float32Array( tw * th );
	for ( let t = 3; t < n; t ++ ) for ( let i = 0; i < jump.length; i ++ ) jump[ i ] = Math.max( jump[ i ], Math.abs( tones[ t ][ i ] - tones[ t - 3 ][ i ] ) );
	const top = [ ...jump ].map( ( v, i ) => [ v, i ] ).sort( ( x, y ) => y[ 0 ] - x[ 0 ] ).slice( 0, 5 );
	console.log( `tone: ${( jump.reduce( ( s, v ) => s + ( v > 4 ), 0 ) / jump.length * 100 ).toFixed( 1 )} % of the picture changed by more than 4 of 255 within three frames; most at ${top.map( ( [ v, i ] ) => `${i % tw * T},${Math.floor( i / tw ) * T}: ${v.toFixed( 0 )}` ).join( '  ' )}` );
	const img = Buffer.alloc( w * h * 3 ), base = a[ n >> 1 ];
	for ( let y = 0; y < h; y ++ ) for ( let x = 0; x < w; x ++ ) { const v = heat[ Math.min( bh - 1, Math.floor( y / B ) ) * bw + Math.min( bw - 1, Math.floor( x / B ) ) ], i = ( y * w + x ) * 3, g = base[ y * w + x ] * .5, r = Math.min( 1, v / 16 ); img[ i ] = g + ( 255 - g ) * r; img[ i + 1 ] = g * ( 1 - r * .7 ); img[ i + 2 ] = g * ( 1 - r ); }
	fs.writeFileSync( `shots/${out}.png`, write( w, h, img ) );

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await vite.close();
process.exit( code );
