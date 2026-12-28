// How long frames of the running game take. node tools/profile.mjs [--w=2560 --h=1440 --seconds=20 --from=0 --seed=3 --q=] [--passes] [--cpu] [--live]
// --live: the page as a player gets it, script and card working side by side, no waiting: how often a new picture really comes.
// Otherwise: plays with the pilot, fixed 1/60 s steps, and waits for the graphics card after every frame: script time, whole time, and what the slowest frames were doing.
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, ...v ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const w = + opt.w || 2560, h = + opt.h || 1440;
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
const browser = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: 'shots/.chrome0', defaultViewport: { width: w, height: h }, protocolTimeout: 180000,
	args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...( opt.passes ? [ '--enable-dawn-features=allow_unsafe_apis' ] : [] ) ] } );
let code = 0;
try {

	const page = await browser.newPage();
	page.on( 'pageerror', ( e ) => { code = 1; console.log( 'PAGE ERROR', e.message ); } );
	page.on( 'console', ( m ) => /error|warn/.test( m.type() ) && console.log( m.type(), m.text().slice( 0, 300 ) ) );
	await page.goto( `${vite.resolvedUrls.local[ 0 ]}?${opt.live ? `pilot&seed=${opt.seed || 3}` : 'auto'}&w=${w}&h=${h}&${opt.q || ''}`, { waitUntil: 'load' } );
	await page.waitForFunction( 'window.ready === true', { timeout: 90000 } );
	if ( opt.live ) {

		await new Promise( ( f ) => setTimeout( f, 2500 ) );
		await page.bringToFront();
		await page.keyboard.press( 'Space' );
		const v = await page.evaluate( ( seconds ) => new Promise( ( done ) => {

			const t = [], end = performance.now() + seconds * 1000;
			let last = 0;
			requestAnimationFrame( function f( now ) { if ( last ) t.push( now - last ); last = now; if ( performance.now() < end ) requestAnimationFrame( f ); else done( { t, far: app.game.distance, state: app.game.state } ); } );

		} ), + opt.seconds || 20 );
		const s = v.t.slice().sort( ( a, b ) => a - b ), at = ( p ) => s[ Math.floor( ( s.length - 1 ) * p ) ].toFixed( 1 );
		console.log( `${w}x${h} live: ${v.t.length} pictures over ${v.far.toFixed( 0 )} m${v.state === 1 ? '' : ' (not running at the end)'}, ${( v.t.length / v.t.reduce( ( a, b ) => a + b, 0 ) * 1000 ).toFixed( 0 )} a second; time between them: median ${at( .5 )}  95% ${at( .95 )}  99% ${at( .99 )}  worst ${at( 1 )} ms` );
		await browser.close(); await vite.close(); process.exit( code );

	}
	const cdp = opt.cpu && await page.createCDPSession();
	// In this kind of page the first frames after loading still send everything to the card; the page of a player has that behind it.
	await page.evaluate( async ( from, seed ) => {

		app.setCamera( `run:${from},${seed}` );
		if ( app.game.state === 0 ) { app.go(); app.play( ( await import( '/src/sim/pilot.js' ) ).pilot ); }
		await app.frames( 60 );

	}, + opt.from || 0, + opt.seed || 3 );
	if ( cdp ) { await cdp.send( 'Profiler.enable' ); await cdp.send( 'Profiler.setSamplingInterval', { interval: 500 } ); await cdp.send( 'Profiler.start' ); }
	const r = await page.evaluate( async ( seconds ) => {

		const q = app.renderer.backend.device.queue, out = [], end = performance.now() + seconds * 1000;
		while ( performance.now() < end && app.game.state === 1 ) {

			const from = app.line.from, a = performance.now();
			app.frame( 1 / 60 );
			const b = performance.now();
			await q.onSubmittedWorkDone();
			const c = performance.now();
			out.push( [ b - a, c - a, app.game.distance, app.line.from !== from ? 1 : 0, app.renderer.info.render.drawCalls, app.renderer.info.render.triangles ] );
			await new Promise( ( f ) => { const m = new MessageChannel(); m.port1.onmessage = f; m.port2.postMessage( 0 ); } );

		}
		return { out, over: app.game.state, kinds: Array.from( { length: 40 }, ( _, i ) => app.game.route.at( i ) ) };

	}, + opt.seconds || 20 );
	if ( cdp ) {

		// Where the script's time goes: own time, and time including what is called.
		const { profile: P } = await cdp.send( 'Profiler.stop' ), own = new Map(), all = new Map(), node = new Map( P.nodes.map( ( n ) => [ n.id, n ] ) ), up = new Map();
		for ( const n of P.nodes ) for ( const c of n.children || [] ) up.set( c, n.id );
		const name = ( n ) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split( '/' ).pop().split( '?' )[ 0 ]}:${n.callFrame.lineNumber + 1}`;
		P.samples.forEach( ( id, i ) => {

			const t = P.timeDeltas[ i ] / 1000, seen = new Set();
			own.set( name( node.get( id ) ), ( own.get( name( node.get( id ) ) ) || 0 ) + t );
			for ( let k = id; k; k = up.get( k ) ) { const m = name( node.get( k ) ); if ( ! seen.has( m ) ) { seen.add( m ); all.set( m, ( all.get( m ) || 0 ) + t ); } }

		} );
		const top = ( m, n ) => [ ...m ].sort( ( a, b ) => b[ 1 ] - a[ 1 ] ).slice( 0, n ).map( ( [ k, v ] ) => `  ${( v / r.out.length ).toFixed( 2 ).padStart( 6 )} ms  ${k}` ).join( '\n' );
		console.log( 'own time per frame\n' + top( own, 26 ) + '\nwith callees\n' + top( all, 60 ) );

	}
	const pct = ( i, p ) => { const v = r.out.map( ( o ) => o[ i ] ).sort( ( a, b ) => a - b ); return v[ Math.min( v.length - 1, Math.floor( v.length * p ) ) ].toFixed( 1 ); };
	console.log( `${w}x${h}, ${r.out.length} frames over ${( r.out.at( - 1 )[ 2 ] - r.out[ 0 ][ 2 ] ).toFixed( 0 )} m${r.over === 2 ? ' (fell)' : ''}` );
	console.log( `script  median ${pct( 0, .5 )}  95% ${pct( 0, .95 )}  99% ${pct( 0, .99 )}  worst ${pct( 0, 1 )} ms` );
	console.log( `frame   median ${pct( 1, .5 )}  95% ${pct( 1, .95 )}  99% ${pct( 1, .99 )}  worst ${pct( 1, 1 )} ms  = ${( 1000 / pct( 1, .5 ) ).toFixed( 0 )} fps` );
	const by = {};
	for ( const o of r.out ) { const k = r.kinds[ Math.floor( ( o[ 2 ] + 82 ) / 72 ) ]; ( by[ k ] ??= [] ).push( o[ 1 ] ); }
	console.log( 'by stretch  ' + Object.entries( by ).map( ( [ k, v ] ) => `${k} ${v.sort( ( a, b ) => a - b )[ v.length >> 1 ].toFixed( 1 )}` ).join( '  ' ) );
	console.log( 'slowest     ' + r.out.map( ( o, i ) => [ i, ...o ] ).sort( ( a, b ) => b[ 2 ] - a[ 2 ] ).slice( 0, 8 ).map( ( o ) => `#${o[ 0 ]} ${o[ 1 ].toFixed( 0 )}/${o[ 2 ].toFixed( 0 )} ms at ${o[ 3 ].toFixed( 0 )} m${o[ 4 ] ? ' (new stretch)' : ''}` ).join( ', ' ) );

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await browser.close();
await vite.close();
process.exit( code );
