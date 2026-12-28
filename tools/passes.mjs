// Where the graphics card's time goes, pass by pass, while playing. node tools/passes.mjs [--at=120,300,520 --seed=3 --n=40 --w=2560 --h=1440 --q=]
// Every render pass gets its own pair of time stamps. Passes of the same name and size are added up.
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, ...v ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const w = + opt.w || 2560, h = + opt.h || 1440, at = ( opt.at || '120,300,520' ).split( ',' ).map( Number );
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
const browser = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: 'shots/.chrome0', defaultViewport: { width: w, height: h }, protocolTimeout: 180000,
	args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling', '--enable-dawn-features=allow_unsafe_apis' ] } );
let code = 0;
try {

	const page = await browser.newPage();
	page.on( 'pageerror', ( e ) => { code = 1; console.log( 'PAGE ERROR', e.message ); } );
	await page.evaluateOnNewDocument( () => {

		const S = window.stamps = { on: false, set: null, n: 0, names: [], views: new WeakMap() }, tex = GPUTexture.prototype.createView, begin = GPUCommandEncoder.prototype.beginRenderPass;
		GPUTexture.prototype.createView = function ( d ) { const v = tex.call( this, d ); S.views.set( v, this ); return v; };
		GPUCommandEncoder.prototype.beginRenderPass = function ( d ) {

			if ( ! S.on || S.n > 500 ) return begin.call( this, d );
			const many = [ ...d.colorAttachments ].filter( Boolean ).length, c = [ ...d.colorAttachments ].find( Boolean ), t = S.views.get( ( c ?? d.depthStencilAttachment )?.view );
			S.names.push( `${d.label || t?.label || '?'} ${t ? `${t.width}x${t.height}` : ''}${c ? many > 1 ? ` ${many} images` : '' : ' depth'}` );
			return begin.call( this, { ...d, timestampWrites: { querySet: S.set, beginningOfPassWriteIndex: S.n ++, endOfPassWriteIndex: S.n ++ } } );

		};

	} );
	await page.goto( `${vite.resolvedUrls.local[ 0 ]}?auto&w=${w}&h=${h}&${opt.q || ''}`, { waitUntil: 'load' } );
	await page.waitForFunction( 'window.ready === true', { timeout: 90000 } );
	const total = new Map(), sums = [];
	for ( const m of at ) {

		const r = await page.evaluate( async ( cam, n ) => {

			const d = app.renderer.backend.device, S = window.stamps;
			S.set ??= d.createQuerySet( { type: 'timestamp', count: 512 } );
			const res = d.createBuffer( { size: 4096, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC } ), out = d.createBuffer( { size: 4096, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ } );
			app.setCamera( cam );
			await app.frames( 24 );
			const all = [];
			let tris = 0, calls = 0;
			for ( let i = 0; i < n; i ++ ) {

				S.n = 0; S.names = []; S.on = true;
				app.frame( 1 / 60 );
				S.on = false;
				tris += app.renderer.info.render.triangles / n; calls += app.renderer.info.render.drawCalls / n;
				const e = d.createCommandEncoder();
				e.resolveQuerySet( S.set, 0, S.n, res, 0 );
				e.copyBufferToBuffer( res, 0, out, 0, S.n * 8 );
				d.queue.submit( [ e.finish() ] );
				await out.mapAsync( GPUMapMode.READ );
				const t = new BigUint64Array( out.getMappedRange().slice( 0, S.n * 8 ) );
				out.unmap();
				all.push( S.names.map( ( name, k ) => [ name, Number( t[ k * 2 + 1 ] - t[ k * 2 ] ) / 1e6 ] ) );

			}
			return { all, tris, calls };

		}, `run:${m},${opt.seed || 3}`, + opt.n || 40 );
		// Median over the frames, of the sum per name.
		const per = r.all.map( ( f ) => { const o = {}; for ( const [ k, v ] of f ) o[ k ] = ( o[ k ] || 0 ) + v; return o; } ), names = [ ...new Set( per.flatMap( Object.keys ) ) ];
		let sum = 0;
		for ( const k of names ) { const v = per.map( ( o ) => o[ k ] || 0 ).sort( ( a, b ) => a - b )[ per.length >> 1 ]; sum += v; total.set( k, [ ...( total.get( k ) || [] ), v ] ); }
		sums.push( `${m} m: ${sum.toFixed( 1 )} ms, ${( r.tris / 1e6 ).toFixed( 1 )} M triangles, ${r.calls.toFixed( 0 )} draws` );

	}
	console.log( sums.join( '\n' ) );
	for ( const [ k, v ] of [ ...total ].sort( ( a, b ) => b[ 1 ].reduce( ( x, y ) => x + y ) - a[ 1 ].reduce( ( x, y ) => x + y ) ).slice( 0, 24 ) ) console.log( '  ' + v.map( ( x ) => x.toFixed( 2 ).padStart( 6 ) ).join( ' ' ), ' ', k );

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await browser.close();
await vite.close();
process.exit( code );
