// Does the short way of render/submit.js send everything the long way would? Plays, and after every replayed recording has three evaluate each of its draws in
// full: every number and texture must be on the card already. node tools/check-submit.mjs [--url=http://localhost:5199/] [run:300,3 ...]
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
let url = process.argv.find( ( a ) => a.startsWith( '--url=' ) )?.slice( 6 ), vite = null, b = null, bad = 0;
const at = process.argv.slice( 2 ).filter( ( a ) => ! a.startsWith( '--' ) );
if ( ! url ) { vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 960, height: 540 }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
try {

	const p = await b.newPage();
	p.on( 'pageerror', ( e ) => { bad ++; console.log( 'PAGE ERROR', e.message ); } );
	p.on( 'console', ( m ) => { if ( /error|warn/.test( m.type() ) ) { bad ++; console.log( m.type(), m.text().slice( 0, 300 ) ); } } );
	await p.goto( `${url}?auto&seed=3&w=960&h=540`, { waitUntil: 'load' } );
	await Promise.race( [ p.waitForFunction( 'window.ready === true', { timeout: 80000 } ), new Promise( ( _, no ) => p.on( 'pageerror', () => no( new Error( 'the page stopped' ) ) ) ) ] );
	for ( const a of at.length ? at : [ 'run:300,3', 'run:900,5' ] ) {

		const r = await p.evaluate( async ( a ) => {

			const R = app.renderer, nodes = R._nodes, ours = R._renderBundle, missed = {}, n = { frames: 0, replays: 0, draws: 0, numbers: 0, full: 0, moved: 0, common: 0 };
			app.setCamera( a );
			for ( let i = 0; i < 12; i ++ ) app.frame( 1 / 60 );
			const note = ( ro, what ) => { const k = `${ro.object.name || ro.material.name} ${ro.object.frozen ? 'still' : 'moving'}: ${what}`; missed[ k ] = ( missed[ k ] || 0 ) + 1; };
			R._renderBundle = ( bundle, scene, lights ) => {

				const data = R.backend.get( R._bundles.get( bundle.bundleGroup, bundle.camera, R._currentRenderContext ) ), replay = ! R._bundleNeedsUpdate( bundle.bundleGroup, data );
				ours( bundle, scene, lights );
				if ( ! replay ) return;
				n.replays ++;
				for ( const ro of data.renderObjects ) {

					n.draws ++;
					nodes.updateForRender( ro );
					for ( const g of ro.getBindings() ) for ( const q of g.bindings ) {

						// (Groups of camera, sun and frame numbers belong to many draws. Asking whether they differ is all that is done here.)
						if ( q.isUniformBuffer ) { n.numbers += q.byteLength / 4; if ( q.update() ) { note( ro, 'numbers in ' + q.name ); R.backend.updateBinding( q ); } }
						else if ( q.isSampledTexture && q.update() && q.generation !== R._textures.get( q.texture ).generation ) note( ro, 'texture ' + q.name );

					}

				}

			};
			const before = { ...app.submit };
			for ( let i = 0; i < 90 && app.gd.state === 1; i ++ ) { app.frame( 1 / 60 ); n.frames ++; await R.backend.device.queue.onSubmittedWorkDone(); }
			R._renderBundle = ours;
			for ( const k of [ 'full', 'moved', 'common' ] ) n[ k ] = ( app.submit[ k ] - before[ k ] ) / n.frames;
			return { n, missed };

		}, a ), { n } = r, wrong = Object.entries( r.missed );
		bad += wrong.length;
		console.log( `${a}: ${n.frames} frames, ${( n.replays / n.frames ).toFixed( 0 )} recordings with ${( n.draws / n.frames ).toFixed( 0 )} draws replayed in each, ${( n.numbers / 1e6 ).toFixed( 1 )} million numbers compared; per frame ${n.full.toFixed( 1 )} draws in full, ${n.moved.toFixed( 1 )} only moved, ${n.common.toFixed( 1 )} for what is common; ${wrong.length ? 'MISSED ' + JSON.stringify( wrong.slice( 0, 12 ) ) : 'nothing missed'}` );

	}

} catch ( e ) { bad ++; console.log( 'FAILED', e.message ); }
await b.close(); await vite?.close(); process.exit( bad ? 1 : 0 );
