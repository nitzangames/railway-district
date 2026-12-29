// The short silent film a shop shows when somebody points at the game: filmed in the real game, on the running dev server -> release/preview.mp4
// node tools/preview.mjs [--slot=0] [--look]     --look: only a sheet of pictures, shots/preview.png
// PlayHarmony takes at most 1 MiB, 16:9. So: small, thirty pictures a second, and as many bits as fit.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
const args = process.argv.slice( 2 ), look = args.includes( '--look' ), slot = args.find( ( a ) => a.startsWith( '--slot=' ) )?.slice( 7 ) ?? 0, url = 'http://localhost:5199/';
const W = 640, H = 360, FPS = 30, MOST = 1024 * 1024 - 6000;
/** In the order they are shown. play: as the player sees it, [ line, metres ]. shot: one of the trailer's, from second `from` on. */
const CLIPS = [
	{ play: [ 14, 38 ], seconds: 2.1 },
	{ shot: 'slide', from: .75, seconds: 1.2 },
	{ play: [ 6, 278 ], seconds: 1.9 },
	{ shot: 'side', from: .3, seconds: 1.1 },
	{ play: [ 11, 800 ], seconds: 1.3 },
	{ shot: 'leap6', from: .9, seconds: 1.3 }
];
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1280, height: 720 }, protocolTimeout: 110000, args: [ '--enable-unsafe-webgpu', '--window-size=1280,720' ] } );
let code = 0;
try {

	const p = await b.newPage();
	p.on( 'pageerror', ( e ) => { code = 1; console.log( 'PAGE ERROR', e.message ); } );
	await p.goto( `${url}?auto&w=1280&h=720&scale=1&dof=1&full` );
	await p.waitForFunction( 'window.ready === true', { timeout: 90000 } );
	const frames = await p.evaluate( async ( { CLIPS, W, H, FPS } ) => {

		const S = await import( '/tools/trailer/stage.js?' + Date.now() ), done = () => app.renderer.backend.device.queue.onSubmittedWorkDone(), film = window.film = CLIPS.map( () => [] );
		const grab = async ( i ) => { const c = new OffscreenCanvas( W, H ), g = c.getContext( '2d', { alpha: false } ); g.imageSmoothingQuality = 'high'; g.drawImage( app.renderer.domElement, 0, 0, W, H ); film[ i ].push( c ); if ( film[ i ].length % 4 === 0 ) await done(); };
		// The game's own view first: the trailer's shots change how things are seen.
		for ( const [ i, { play, shot, from, seconds } ] of [ ...CLIPS.entries() ].sort( ( a, b ) => !! a[ 1 ].shot - !! b[ 1 ].shot ) ) {

			let next;
			if ( play ) {

				app.setCamera( `run:${play[ 1 ]},${play[ 0 ]}` );
				for ( let k = 0; k < 24; k ++ ) { app.frame( 1e-6 ); await done(); }
				next = () => app.frame( 1 / 60 );

			} else {

				const s = S.stage( app, S.SHOTS.find( ( s ) => s.id === shot ) );
				for ( let k = 0; k < 24; k ++ ) { s.settle(); await done(); }
				next = () => s.next();
				for ( let k = 0; k < from * 60; k ++ ) { next(); if ( k % 4 === 0 ) await done(); }

			}
			for ( let k = 0; k < seconds * FPS; k ++ ) { next(); next(); await grab( i ); }

		}
		return film.map( ( f ) => f.length );

	}, { CLIPS, W, H, FPS } );
	console.log( 'filmed', frames.join( ' + ' ), 'pictures' );
	if ( look ) {

		const jpg = await p.evaluate( () => { const n = 6, w = 320, h = 180, c = document.createElement( 'canvas' ); c.width = w * n; c.height = h * film.length; const g = c.getContext( '2d' ); film.forEach( ( f, y ) => { for ( let x = 0; x < n; x ++ ) g.drawImage( f[ Math.round( ( f.length - 1 ) * x / ( n - 1 ) ) ], x * w, y * h, w, h ); } ); return c.toDataURL( 'image/jpeg', .9 ).split( ',' )[ 1 ]; } );
		fs.writeFileSync( 'shots/preview.jpg', Buffer.from( jpg, 'base64' ) );

	} else {

		const total = frames.reduce( ( a, v ) => a + v, 0 ), seconds = total / FPS;
		let best = null;
		// The encoder does not keep to the number it is given: come closer to the limit from what came out.
		for ( let i = 0, rate = MOST * 8 / seconds; i < 5; i ++ ) {

			const made = await p.evaluate( async ( { W, H, FPS, rate } ) => {

				const out = []; let config = null;
				const e = new VideoEncoder( { error: ( x ) => { throw x; }, output: ( c, meta ) => {

					if ( meta?.decoderConfig ) config = { ...meta.decoderConfig, description: btoa( String.fromCharCode( ...new Uint8Array( meta.decoderConfig.description ) ) ) };
					const d = new Uint8Array( c.byteLength ); c.copyTo( d );
					let t = ''; for ( let k = 0; k < d.length; k += 32768 ) t += String.fromCharCode( ...d.subarray( k, k + 32768 ) );
					out.push( [ c.type, c.timestamp, c.duration, btoa( t ) ] );

				} } );
				e.configure( { codec: 'avc1.64001F', width: W, height: H, bitrate: Math.round( rate ), framerate: FPS, bitrateMode: 'variable', latencyMode: 'quality', avc: { format: 'avc' } } );
				let n = 0;
				// A cut is a new picture altogether.
				for ( const f of film ) for ( const [ k, c ] of f.entries() ) { const v = new VideoFrame( c, { timestamp: Math.round( n * 1e6 / FPS ), duration: Math.round( 1e6 / FPS ) } ); e.encode( v, { keyFrame: k === 0 } ); v.close(); n ++; if ( e.encodeQueueSize > 8 ) await new Promise( ( r ) => setTimeout( r, 4 ) ); }
				await e.flush(); e.close();
				return { out, config };

			}, { W, H, FPS, rate } );
			const output = new Output( { format: new Mp4OutputFormat( { fastStart: 'in-memory' } ), target: new BufferTarget() } ), track = new EncodedVideoPacketSource( 'avc' );
			output.addVideoTrack( track, { frameRate: FPS } );
			await output.start();
			const meta = { decoderConfig: { ...made.config, description: Buffer.from( made.config.description, 'base64' ) } };
			for ( const [ i, [ type, at, long, data ] ] of made.out.entries() ) await track.add( new EncodedPacket( new Uint8Array( Buffer.from( data, 'base64' ) ), type, at / 1e6, long / 1e6 ), i ? undefined : meta );
			await output.finalize();
			const size = output.target.buffer.byteLength;
			console.log( `at ${( rate / 1000 ).toFixed( 0 )} kbit/s: ${size} bytes` );
			if ( size <= MOST && size > ( best?.byteLength ?? 0 ) ) best = output.target.buffer;
			if ( size <= MOST && size > MOST * .97 ) break;
			rate *= MOST * .985 / size;

		}
		if ( ! best ) throw new Error( 'does not fit' );
		fs.writeFileSync( 'release/preview.mp4', Buffer.from( best ) );
		console.log( `release/preview.mp4: ${seconds.toFixed( 1 )} s, ${W} x ${H}, ${best.byteLength} bytes` );

	}

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close(); process.exit( code );
