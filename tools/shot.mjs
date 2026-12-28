// Capture review views from the real app. node tools/shot.mjs [--page=scene.html --w=1600 --h=900 --q="ssr=0" --out=tag --frames=48 --perf] cam...
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import fs from 'node:fs';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const cams = args.filter( a => ! a.startsWith( '--' ) );
const w = + opt.w || 1600, h = + opt.h || 900, out = opt.out || 'cur';
fs.mkdirSync( 'shots', { recursive: true } );
const T = Date.now(), el = () => ( ( Date.now() - T ) / 1000 ).toFixed( 1 ) + 's';
const vite = await createServer( { server: { port: 0, strictPort: false, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
// Cameras named run:… and at:… belong to the game, which is the main page; all others to the review scene.
const page_ = opt.page ?? ( cams.some( ( c ) => /^(run|at):/.test( c ) ) ? '' : 'scene.html' );
const url = vite.resolvedUrls.local[ 0 ];
const launch = ( slot ) => puppeteer.launch( {
	executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`,
	defaultViewport: { width: w, height: h }, protocolTimeout: 120000,
	args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling' ]
} );
// Each profile keeps its own shader cache; parallel captures take the next free one.
let browser = null;
for ( let slot = 0; ! browser && slot < 4; slot ++ ) browser = await launch( slot ).catch( e => { if ( slot === 3 || ! /already running/.test( e.message ) ) throw e; } );
let code = 0;
try {

	const page = await browser.newPage();
	const seen = new Set();
	const say = ( s ) => { const k = s.slice( 0, 400 ); if ( ! seen.has( k ) && seen.size < 30 ) { seen.add( k ); console.log( '  ' + k ); } };
	page.on( 'console', m => ( m.type() !== 'debug' ) && ! /vite|DevTools/.test( m.text() ) && say( `${m.type()}: ${m.text()}` ) );
	page.on( 'pageerror', e => { code = 1; say( 'PAGE ERROR ' + ( e.stack || e.message ) ); } );
	await page.goto( `${url}${page_}?auto&w=${w}&h=${h}&${opt.q || ''}`, { waitUntil: 'load' } );
	await page.waitForFunction( 'window.ready === true', { timeout: 60000 } );
	console.log( 'ready', el() );
	if ( opt.eval ) console.log( 'eval', JSON.stringify( await page.evaluate( opt.eval ) ) );
	for ( const c of cams.length ? cams : [ 'hero' ] ) {

		await page.evaluate( async ( c, n ) => { app.setCamera( c ); await app.frames( n ); }, c, + opt.frames || 48 );
		const f = `shots/${out}_${c.replace( /[^\w-]+/g, '_' )}.png`;
		await page.screenshot( { path: f } );
		const info = await page.evaluate( () => app.info() );
		const perf = opt.perf ? await page.evaluate( () => app.gpu() ) : null;
		console.log( f, el(), JSON.stringify( info ), perf ? `GPU ${perf.median.toFixed( 2 )} ms (p90 ${perf.p90.toFixed( 2 )})` : '' );

	}

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await browser.close();
await vite.close();
process.exit( code );
