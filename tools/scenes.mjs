// Filmstrips of the running game, from the real page: one row per scene, time running to the right.
// node tools/scenes.mjs [--seed=1 --w=640 --h=360 --n=6 --out=scenes --url=http://localhost:5199/ --big] scene[:metres[:from:to]] ...
// Scenes: start (the first seconds), stumble (one stumble), caught (two), crash (head-on), away (from a stumble until they have given up).
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const DEFAULT = { start: [ 0, .2, 3.4 ], stumble: [ 60, .1, 1.9 ], caught: [ 60, .8, 3.0 ], crash: [ 60, .1, 2.2 ], away: [ 60, 1.5, 7 ] };
const o = { seed: + opt.seed || 1, w: + opt.w || 640, h: + opt.h || 360, n: + opt.n || 6, scenes: args.filter( a => ! a.startsWith( '--' ) ).map( s => { const [ what, ...v ] = s.split( ':' ), d = DEFAULT[ what ]; return [ what, + ( v[ 0 ] || d[ 0 ] ), + ( v[ 1 ] ?? d[ 1 ] ), + ( v[ 2 ] ?? d[ 2 ] ) ]; } ) };
let url = opt.url, vite = null;
if ( ! url ) { vite = await createServer( { server: { port: 0, strictPort: false, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
let b = null;
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: o.w * o.n, height: o.h * o.scenes.length }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling' ] } ).catch( ( e ) => { if ( slot === 3 || ! /already running/.test( e.message ) ) throw e; } );
let code = 0;
try {

	const p = await b.newPage(), seen = new Set();
	const say = ( s ) => { const k = s.slice( 0, 500 ); if ( ! seen.has( k ) && seen.size < 12 ) { seen.add( k ); console.log( '  ' + k ); } };
	p.on( 'console', m => /error|warn/.test( m.type() ) && say( `${m.type()}: ${m.text()}` ) );
	p.on( 'pageerror', e => { code = 1; say( 'PAGE ERROR ' + ( e.stack || e.message ) ); } );
	await p.goto( `${url}?auto&w=${o.w}&h=${o.h}&${opt.q || ''}` );
	await p.waitForFunction( 'window.ready === true', { timeout: 80000 } );
	const log = await p.evaluate( async ( o ) => {

		const sheet = document.createElement( 'canvas' ), log = [];
		sheet.width = o.w * o.n; sheet.height = o.h * o.scenes.length;
		sheet.style.cssText = 'position:fixed;inset:0;z-index:99';
		document.body.append( sheet );
		const c = sheet.getContext( '2d' ), rest = () => new Promise( r => requestAnimationFrame( r ) ), { game } = app;
		for ( let row = 0; row < o.scenes.length; row ++ ) {

			const [ what, metres, from, to ] = o.scenes[ row ];
			app.setCamera( 'run:0,' + o.seed );
			if ( metres > 0 ) app.setCamera( `run:${metres},${o.seed}` );
			else app.go();
			// A stumble needs an obstacle; here it just happens.
			const trip = () => { game.trip(); };
			const script = { stumble: [ [ 0, trip ] ], away: [ [ 0, trip ] ], caught: [ [ 0, trip ], [ .9, trip ] ]}[ what ] ?? [];
			// Nobody at the controls: sooner or later they run into something.
			if ( what === 'crash' ) { app.play( null ); for ( let i = 0; i < 1800 && game.state === 1; i ++ ) app.step( 1 / 60 ); }
			let next = 0, k = 0;
			for ( let f = 0; k < o.n; f ++ ) {

				const t = f / 60;
				while ( next < script.length && t >= script[ next ][ 0 ] ) script[ next ++ ][ 1 ]();
				app.frame( 1 / 60 );
				if ( t >= from + ( to - from ) * k / Math.max( o.n - 1, 1 ) - 1e-6 ) { c.drawImage( app.renderer.domElement, 0, 0, o.w, o.h, k * o.w, row * o.h, o.w, o.h ); log.push( `${what} ${t.toFixed( 2 )}s gap ${game.watchman.gap.toFixed( 2 )} mode ${game.watchman.mode} act ${game.view[ app.R?.ACT ?? 8 ]} state ${game.state}` ); k ++; }
				await rest();

			}

		}
		await rest();
		return log;

	}, o );
	if ( opt.verbose ) console.log( log.join( '\n' ) );
	const f = `shots/${opt.out || 'scenes'}.png`;
	await p.screenshot( { path: f } );
	console.log( f );

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close();
await vite?.close();
process.exit( code );
