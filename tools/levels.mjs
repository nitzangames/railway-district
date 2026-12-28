// Mean tone of each detail level of an asset at the same places in the game, all else at full detail, so that levels can be matched.
// node tools/levels.mjs ballast [sleeper_concrete …] [--at=150,-2.1;304,-2.1;60,6.4] [--shots]
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( ( a ) => a.startsWith( '--' ) ).map( ( a ) => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const kinds = args.filter( ( a ) => ! a.startsWith( '--' ) ), at = String( opt.at || '150,-2.1;304,-2.1;60,6.4' ).split( ';' );
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: 'shots/.chrome0', defaultViewport: { width: 1600, height: 900 }, protocolTimeout: 180000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } );
const p = await b.newPage();
p.on( 'pageerror', ( e ) => { console.log( 'PAGE ERROR', e.message ); process.exit( 1 ); } );
await p.goto( `${vite.resolvedUrls.local[ 0 ]}?auto&w=1600&h=900&seed=3&reach=1000&blur=0` );
await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
for ( const kind of kinds ) for ( const spot of at ) {

	const [ s, x ] = spot.split( ',' );
	// Looking down as the game camera does on the ground 5 m ahead, 10 m, and 25 m.
	const r = await p.evaluate( async ( kind, s, x ) => {

		const world = app.worlds[ 0 ], own = [], o = [];
		for ( let c = 0; c < world.chunkCount; c ++ ) if ( world.chunkAsset[ c ].replace( /\d+$/, '' ) === kind ) own.push( c );
		const c = new OffscreenCanvas( 160, 90 ), g = c.getContext( '2d', { willReadFrequently: true } );
		for ( const [ down, fov ] of [ [ 35, 16 ], [ 18, 9 ], [ 7, 5 ] ] ) {

			const row = [];
			for ( let level = 0; level < world.chunk.levels[ own[ 0 ] ]; level ++ ) {

				for ( const c of own ) world.chunk.lock[ c ] = level;
				app.setCamera( `at:${s},${x},3.4,0,${down},${fov}` );
				await app.frames( 50 );
				const sum = [ 0, 0, 0 ];
				for ( let k = 0; k < 6; k ++ ) {

					await new Promise( ( r ) => requestAnimationFrame( r ) );
					app.frame( 1 / 60 );
					g.drawImage( app.renderer.domElement, 0, 0, 160, 90 );
					const d = g.getImageData( 40, 20, 80, 50 ).data;
					for ( let i = 0; i < d.length; i += 4 ) for ( let j = 0; j < 3; j ++ ) sum[ j ] += d[ i + j ] / ( d.length / 4 ) / 6;

				}
				row.push( sum.map( ( v ) => v.toFixed( 1 ) ).join( ' ' ) );

			}
			o.push( row );

		}
		for ( const c of own ) delete c.lock;
		return o;

	}, kind, s, x );
	r.forEach( ( row, i ) => console.log( `${kind} at ${spot}, ${[ 5, 10, 25 ][ i ]} m ahead: ${row.map( ( v, l ) => `L${l} ${v}` ).join( ' | ' )}` ) );

}
await b.close();
await vite.close();
process.exit( 0 );
