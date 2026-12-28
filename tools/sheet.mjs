// Contact sheet of inspection scenes, for reviewing many assets or materials at once.
// node tools/sheet.mjs [--out=tag --cols=4 --w=640 --h=440 --view=clay --row=lods --lod=1 --turn=0 --cam=az,el,fill | az,el,distance,x,y,z --frames=40 --materials] name|family ...
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import fs from 'node:fs';
import { write } from './png.mjs';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const pick = args.filter( a => ! a.startsWith( '--' ) ), w = + opt.w || 640, h = + opt.h || 440, cols = + opt.cols || 4;
const vite = await createServer( { server: { port: 0, strictPort: false, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
let b = null;
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: w, height: h }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling' ] } ).catch( () => null );
const p = await b.newPage(), errs = new Set();
// A page that breaks while starting never becomes ready: report it at once instead of waiting.
const broken = new Promise( r => p.on( 'pageerror', e => { errs.add( e.stack?.slice( 0, 600 ) ?? e.message ); r( true ); } ) );
p.on( 'console', m => /error|warn/.test( m.type() ) && errs.add( m.text().slice( 0, 200 ) ) );
const T = Date.now();
await p.goto( `${vite.resolvedUrls.local[ 0 ]}inspect.html?auto&w=${w}&h=${h}&${opt.q || ''}` );
await p.addStyleTag( { content: 'body{display:block}aside,#bar,#busy,#loading{display:none!important}' } );
if ( await Promise.race( [ broken, p.waitForFunction( 'window.ready===true', { timeout: 60000 } ).then( () => false, () => true ) ] ) ) { console.log( 'The page did not start:', [ ...errs ].join( ' | ' ) ); await b.close(); process.exit( 1 ); }
const names = await p.evaluate( ( pick, mat ) => mat ? app.MATERIALS.filter( n => ! pick.length || pick.some( q => new RegExp( '^' + q.replace( /\*/g, '.*' ) + '$' ).test( n ) ) ) : Object.keys( app.catalog.assets ).filter( n => { const f = app.catalog.generators[ app.catalog.assets[ n ].generator ].family; return pick.length ? pick.some( q => q === f || new RegExp( '^' + q.replace( /\*/g, '.*' ) + '$' ).test( n ) ) : f !== 'stage' && n !== 'apron'; } ), pick, !! opt.materials );
const rows = Math.ceil( names.length / cols ), out = new Uint8Array( rows * h * cols * w * 3 );
const cam = opt.cam ? opt.cam.split( ',' ).map( Number ) : null;
for ( const [ i, n ] of names.entries() ) {

	const px = await p.evaluate( async ( n, mat, st, cam, frames ) => {

		await app.set( { ...( mat ? { material: n } : { asset: n, material: null } ), ...st }, cam );
		await app.frames( frames );
		const c = app.renderer.domElement, o = new OffscreenCanvas( c.width, c.height ), g = o.getContext( '2d' );
		app.frame( 1 / 60 );
		g.drawImage( c, 0, 0 );
		g.font = '600 15px system-ui';
		g.fillStyle = '#000a';
		g.fillRect( 0, 0, g.measureText( n ).width + 16, 25 );
		g.fillStyle = '#fff';
		g.fillText( n, 8, 18 );
		const d = g.getImageData( 0, 0, c.width, c.height ).data;
		let s = '';
		for ( let i = 0; i < d.length; i += 32768 ) s += String.fromCharCode( ...d.subarray( i, i + 32768 ) );
		return btoa( s );

	}, n, !! opt.materials, { view: opt.view || 'lit', row: opt.row || 'one', lod: + opt.lod || 0, ...( opt.turn ? { turn: + opt.turn } : {} ) }, cam, + opt.frames || 40 );
	const d = Buffer.from( px, 'base64' ), x0 = i % cols * w, y0 = Math.floor( i / cols ) * h;
	for ( let y = 0; y < h; y ++ ) for ( let x = 0; x < w; x ++ ) for ( let k = 0; k < 3; k ++ ) out[ ( ( y0 + y ) * cols * w + x0 + x ) * 3 + k ] = d[ ( y * w + x ) * 4 + k ];

}
const f = `shots/${opt.out || 'sheet'}.png`;
fs.writeFileSync( f, write( cols * w, rows * h, out ) );
console.log( f, names.length, 'shown', ( ( Date.now() - T ) / 1000 ).toFixed( 0 ) + 's', [ ...errs ].join( ' | ' ) );
await b.close();
await vite.close();
process.exit( errs.size ? 1 : 0 );
