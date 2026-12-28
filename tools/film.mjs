// Filmstrips of the movement studio, from the real page: one row per view, time running to the right.
// node tools/film.mjs [--speed=5.6 --act="jump()" --at=1 --from=.9 --to=1.8 --n=8 --w=300 --h=460 --out=run --q=...] view...
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) ), views = args.filter( a => ! a.startsWith( '--' ) );
const o = { speed: + ( opt.speed ?? 5.6 ), script: ( opt.do || ( opt.act ? `${opt.at ?? 1}:${opt.act}` : '' ) ).split( ';' ).filter( Boolean ).map( s => { const i = s.indexOf( ':' ); return [ + s.slice( 0, i ), s.slice( i + 1 ) ]; } ), from: + ( opt.from ?? 1 ), to: + ( opt.to ?? 1.62 ), n: + ( opt.n ?? 8 ), w: + ( opt.w ?? 300 ), h: + ( opt.h ?? 460 ), views: views.length ? views : [ 'side' ], cam: opt.cam ? opt.cam.split( ',' ).map( Number ) : null };
if ( o.cam ) o.views = o.views.length ? o.views : [ 'side' ];
let url = opt.url, vite = null;
if ( ! url ) { vite = await createServer( { server: { port: 0, strictPort: false, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
let b = null;
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: o.w * o.n, height: o.h * o.views.length }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
let code = 0;
try {

	const p = await b.newPage(), seen = new Set();
	const say = ( s ) => { const k = s.slice( 0, 500 ); if ( ! seen.has( k ) && seen.size < 12 ) { seen.add( k ); console.log( '  ' + k ); } };
	p.on( 'console', m => /error|warn/.test( m.type() ) && say( `${m.type()}: ${m.text()}` ) );
	let broke;
	const broken = new Promise( ( _, no ) => { broke = no; } );
	broken.catch( () => {} );
	p.on( 'pageerror', e => { code = 1; broke( new Error( 'the page stopped' ) ); say( 'PAGE ERROR ' + ( e.stack || e.message ) ); } );
	await p.goto( `${url}character.html?auto&w=${o.w}&h=${o.h}&${opt.q || ''}` );
	await Promise.race( [ p.waitForFunction( 'window.ready === true', { timeout: 80000 } ), broken ] );
	await p.evaluate( async ( o ) => {

		const sheet = document.createElement( 'canvas' );
		sheet.width = o.w * o.n; sheet.height = o.h * o.views.length;
		sheet.style.cssText = 'position:fixed;inset:0;z-index:99';
		document.body.append( sheet );
		const c = sheet.getContext( '2d' ), rest = () => new Promise( r => requestAnimationFrame( r ) );
		// Timed instructions for the runner: --do="1:fall();3:rise()", or --act="jump()" --at=1 for a single one. app.… reaches the page itself.
		const script = o.script.map( ( [ t, s ] ) => [ t, new Function( 'r', /^app\./.test( s ) ? s : `r.${s}` ) ] );
		for ( let row = 0; row < o.views.length; row ++ ) {

			app.reset( o.speed );
			// --cam=height,azimuth,elevation,distance,field of view
			if ( o.cam ) app.VIEWS[ o.views[ row ] ] = { at: [ 0, o.cam[ 0 ], 0 ], az: o.cam[ 1 ], el: o.cam[ 2 ], d: o.cam[ 3 ], fov: o.cam[ 4 ] ?? 28 };
			app.look( o.views[ row ] );
			let next = 0, k = 0;
			for ( let f = 0; k < o.n; f ++ ) {

				const t = f / 60;
				while ( next < script.length && t >= script[ next ][ 0 ] ) script[ next ++ ][ 1 ]( app.runner );
				app.advance( 1 / 60 );
				// Only the last half second before the first picture needs drawing.
				if ( t < o.from - .5 ) continue;
				app.draw( 1 / 60 );
				if ( t >= o.from + ( o.to - o.from ) * k / Math.max( o.n - 1, 1 ) - 1e-6 ) { c.drawImage( app.renderer.domElement, k * o.w, row * o.h ); k ++; }
				await rest();

			}

		}
		await rest();

	}, o );
	const f = `shots/${opt.out || 'film'}.png`;
	await p.screenshot( { path: f } );
	console.log( f );

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close();
await vite?.close();
process.exit( code );
