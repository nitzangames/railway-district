// Contact sheets of what feet do to the ground (src/game/dust.js), from the running server. node tools/kicks.mjs out name...   name: jump|slide|vault|land|roof|stumble|crash|run, or side|sideslide|sidejump seen from beside [,from metres,seed,every nth picture,how many,who: 0 or 1,which time]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const [ out, ...names ] = process.argv.slice( 2 );
let b = null;
for ( let slot = 0; ! b && slot < 2; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1280, height: 720 }, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
try {
	const p = await b.newPage();
	p.on( 'pageerror', ( e ) => console.log( 'PAGE ERROR', e.message ) );
	p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && console.log( m.type(), m.text().slice( 0, 600 ) ) );
	await p.goto( 'http://localhost:5199/?auto&w=1920&h=1080' );
	await p.waitForFunction( 'window.ready === true', { timeout: 90000 } );
	for ( const name of names ) {
		const r = await p.evaluate( async ( name ) => {
			const { R, ACT } = await import( '/src/sim/runner.js' ), { STATE } = await import( '/src/sim/game.js' );
			const G = app.game, next = () => new Promise( ( r ) => requestAnimationFrame( r ) );
			const [ what, from = 60, seed = 3, every = 2, n = 12, he = 0, time = 1 ] = name.split( ',' ).map( ( v, i ) => i ? + v : v );
			const begin = () => { app.reset( seed ); app.setCamera( `run:${from},${seed}` ); if ( /crash|stumble|vault/.test( what ) ) app.play( () => {} ); };
			const view = () => he ? G.watchman.view : G.view, want = { jump: ACT.AIR, slide: ACT.SLIDE, sideslide: ACT.SLIDE, sidejump: ACT.AIR, vault: ACT.VAULT, stumble: ACT.STUMBLE, crash: ACT.CRASH, caught: ACT.CAUGHT }[ what ];
			if ( what.startsWith( 'side' ) ) app.cam.update = () => { const v = view(), c = app.camera; c.position.set( v[ R.X ] + 2.6, 1.1 + v[ R.GROUND ], v[ R.Z ] + app.line.shift + 1.6 ); c.lookAt( v[ R.X ], .55 + v[ R.GROUND ], v[ R.Z ] + app.line.shift - .5 ); c.fov = 50; c.updateProjectionMatrix(); c.updateMatrixWorld(); };
			begin();
			let was = - 1, i = 0, seen = 0, found = - 1;
			for ( ; i < 3000 && G.state !== STATE.OVER; i ++ ) {
				const a = he && ! G.watchman.on ? - 1 : view()[ R.ACT ];
				if ( /^side$|run/.test( what ) ? i > 20 : /land|roof/.test( what ) ? was === ACT.AIR && a !== ACT.AIR && a >= 0 && ( what !== 'roof' || view()[ R.Y ] > 3 ) : a === want && was !== want ) if ( ++ seen >= time ) { found = i; break; }
				was = a;
				if ( /stumble|vault/.test( what ) && i === 40 ) app.game.runner[ what ]();
				app.step( 1 / 60 );
			}
			if ( G.state === STATE.OVER && found < 0 ) found = i;
			if ( found < 0 ) return { steps: i };
			begin();
			for ( i = 0; i < found - 12; i ++ ) { if ( /stumble|vault/.test( what ) && i === 40 ) app.game.runner[ what ](); app.step( 1 / 60 ); }
			app.pipe.cut();
			const cols = 3, cw = 800, ch = 600, cv = Object.assign( document.createElement( 'canvas' ), { width: cw * cols, height: ch * Math.ceil( n / cols ) } ), g = cv.getContext( '2d' );
			for ( ; i < found - 1; i ++ ) { if ( /stumble|vault/.test( what ) && i === 40 ) app.game.runner[ what ](); app.frame( 1 / 60 ); await next(); }
			let k = 0, most = 0, grains = 0;
			for ( let f = 0; k < n; f ++ ) {
				if ( f === 0 && /stumble|vault/.test( what ) ) app.game.runner[ what ]();
				app.frame( 1 / 60 ); most = Math.max( most, app.dust.cloud.g.instanceCount ); grains = Math.max( grains, app.dust.spray.g.instanceCount );
				if ( f % every === 0 ) {
					// Around the one it is about.
					const v = new app.THREE.Vector3( view()[ R.X ], view()[ R.Y ] + .7, view()[ R.Z ] + app.line.shift ).project( app.camera ), x = Math.max( 0, Math.min( 1920 - 800, ( v.x * .5 + .5 ) * 1920 - 400 ) ), y = Math.max( 0, Math.min( 1080 - 600, ( .5 - v.y * .5 ) * 1080 - 270 ) );
					g.drawImage( app.renderer.domElement, x, y, 800, 600, k % cols * cw, Math.floor( k / cols ) * ch, cw, ch ); k ++;
				}
				await next();
			}
			return { png: cv.toDataURL( 'image/jpeg', .9 ), steps: found, at: G.distance, most, grains };
		}, name );
		if ( ! r.png ) { console.log( name, 'did not happen in', r.steps ); continue; }
		const f = `shots/${out}_${name.split( ',' )[ 0 ]}${name.split( ',' )[ 5 ] === '1' ? '_w' : ''}.jpg`;
		fs.writeFileSync( f, Buffer.from( r.png.split( ',' )[ 1 ], 'base64' ) );
		console.log( f, r.steps, r.at.toFixed( 0 ) + ' m', 'puffs', r.most, 'grains', r.grains );
	}
} catch ( e ) { console.log( 'FAILED', e.message ); }
await b.close();
