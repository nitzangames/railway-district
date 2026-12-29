// Films the trailer's shots in the real game, on the running dev server.
// Look:  node tools/trailer/film.mjs --look [--n=5 --w=640 --out=trailer] shot...     one row of pictures per shot -> shots/<out>.png
// Film:  node tools/trailer/film.mjs [--slot=0] shot...                               -> shots/trailer/<shot>.film (all shots if none are named)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const args = process.argv.slice( 2 ), opt = Object.fromEntries( args.filter( a => a.startsWith( '--' ) ).map( a => { const [ k, ...v ] = a.slice( 2 ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) ), names = args.filter( a => ! a.startsWith( '--' ) );
/** The picture is 2.39 times as wide as high. Two versions come out of one pass: one to keep and one for a web page. */
export const SIZES = [ { name: 'master', w: 2560, h: 1072, codec: 'avc1.640033', bitrate: 45e6 }, { name: 'web', w: 1600, h: 670, codec: 'avc1.64002A', bitrate: 4.6e6 } ];
const look = !! opt.look, w = look ? 1280 : SIZES[ 0 ].w, h = look ? 536 : SIZES[ 0 ].h, url = opt.url || 'http://localhost:5199/', n = + opt.n || 5, cell = + opt.w || 640;
fs.mkdirSync( 'shots/trailer', { recursive: true } );
let b = null;
for ( let slot = + opt.slot || 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1280, height: 720 }, protocolTimeout: 300000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling' ] } ).catch( ( e ) => { if ( slot === 3 || ! /already running/.test( e.message ) ) throw e; } );
let code = 0;
try {

	const p = await b.newPage(), seen = new Set(), files = {};
	const say = ( s ) => { const k = s.slice( 0, 400 ); if ( ! seen.has( k ) && seen.size < 12 ) { seen.add( k ); console.log( '  ' + k ); } };
	p.on( 'console', m => /error|warn/.test( m.type() ) && say( `${m.type()}: ${m.text()}` ) );
	p.on( 'pageerror', e => { code = 1; say( 'PAGE ERROR ' + ( e.stack || e.message ) ); } );
	await p.exposeFunction( 'chunk', ( shot, size, key, base64 ) => { ( files[ shot ] ??= {} )[ size ] ??= []; files[ shot ][ size ].push( [ key, base64 ] ); } );
	await p.goto( `${url}?auto&w=${w}&h=${h}&scale=1&dof=1&full&${opt.q || ''}` );
	await p.waitForFunction( 'window.ready === true', { timeout: 90000 } );
	const list = await p.evaluate( async () => { window.S = await import( '/tools/trailer/stage.js?' + Date.now() ); return S.SHOTS.map( ( s ) => s.id ); } ), wanted = names.length ? names : list;
	if ( look ) {

		await p.setViewport( { width: cell * n, height: Math.round( cell * h / w ) * wanted.length } );
		await p.evaluate( async ( { wanted, n, cell, w, h } ) => {

			const sheet = document.createElement( 'canvas' ), H = Math.round( cell * h / w ), rest = () => new Promise( r => requestAnimationFrame( r ) );
			sheet.width = cell * n; sheet.height = H * wanted.length;
			sheet.style.cssText = 'position:fixed;inset:0;z-index:99';
			document.body.append( sheet );
			const g = sheet.getContext( '2d' );
			for ( const [ row, id ] of wanted.entries() ) {

				const s = S.stage( app, S.SHOTS.find( ( s ) => s.id === id ) );
				for ( let i = 0; i < 10; i ++ ) { s.settle(); if ( i % 3 === 2 ) await rest(); }
				for ( let f = 0, k = 0; f < s.frames; f ++ ) {

					s.next();
					if ( f === Math.round( ( s.frames - 1 ) * k / ( n - 1 ) ) ) {

						g.save(); g.translate( k * cell, row * H ); g.beginPath(); g.rect( 0, 0, cell, H ); g.clip();
						g.drawImage( app.renderer.domElement, 0, 0, cell, H );
						s.paint( g, cell, H );
						g.restore();
						g.fillStyle = '#fff'; g.font = '13px sans-serif'; g.fillText( `${id} ${( f / 60 ).toFixed( 2 )}s`, k * cell + 6, row * H + 16 );
						k ++;

					}
					if ( f % 3 === 0 ) await rest();

				}
				if ( s.inside.length ) console.warn( `${id}: camera inside something in ${s.inside.length} frames, ${s.inside[ 0 ]} to ${s.inside.at( - 1 )}` );

			}
			await rest();

		}, { wanted, n, cell, w, h } );
		await p.screenshot( { path: `shots/${opt.out || 'trailer'}.png` } );

	} else for ( const id of wanted ) {

		const t = Date.now();
		const info = await p.evaluate( async ( { id, SIZES } ) => {

			const shot = S.SHOTS.find( ( s ) => s.id === id ), s = S.stage( app, shot ), canvas = SIZES.map( ( z ) => new OffscreenCanvas( z.w, z.h ) ), ctx = canvas.map( ( c ) => { const g = c.getContext( '2d', { alpha: false } ); g.imageSmoothingQuality = 'high'; return g; } ), sent = [], config = {};
			const enc = SIZES.map( ( z, i ) => {

				const e = new VideoEncoder( { error: ( x ) => { throw x; }, output: ( c, meta ) => {

					if ( meta?.decoderConfig ) config[ z.name ] = { ...meta.decoderConfig, description: btoa( String.fromCharCode( ...new Uint8Array( meta.decoderConfig.description ) ) ) };
					const d = new Uint8Array( c.byteLength );
					c.copyTo( d );
					let t = '';
					for ( let k = 0; k < d.length; k += 32768 ) t += String.fromCharCode( ...d.subarray( k, k + 32768 ) );
					sent.push( chunk( id, z.name, c.type === 'key', btoa( t ) ) );

				} } );
				e.configure( { codec: z.codec, width: z.w, height: z.h, bitrate: z.bitrate, framerate: 60, bitrateMode: 'variable', latencyMode: 'quality', avc: { format: 'avc' } } );
				return e;

			} );
			for ( let i = 0; i < 24; i ++ ) { s.settle(); await app.renderer.backend.device.queue.onSubmittedWorkDone(); }
			for ( let f = 0; f < s.frames; f ++ ) {

				s.next();
				ctx[ 0 ].drawImage( app.renderer.domElement, 0, 0, SIZES[ 0 ].w, SIZES[ 0 ].h );
				s.paint( ctx[ 0 ], SIZES[ 0 ].w, SIZES[ 0 ].h );
				for ( let i = 1; i < ctx.length; i ++ ) ctx[ i ].drawImage( canvas[ 0 ], 0, 0, SIZES[ i ].w, SIZES[ i ].h );
				enc.forEach( ( e, i ) => { const v = new VideoFrame( canvas[ i ], { timestamp: Math.round( f * 1e6 / 60 ), duration: Math.round( 1e6 / 60 ) } ); e.encode( v, { keyFrame: f % 120 === 0 } ); v.close(); } );
				while ( enc.some( ( e ) => e.encodeQueueSize > 6 ) ) await new Promise( ( r ) => setTimeout( r, 2 ) );

			}
			for ( const e of enc ) { await e.flush(); e.close(); }
			await Promise.all( sent );
			return { id, frames: s.frames, config, sounds: s.sounds, inside: s.inside };

		}, { id, SIZES } );
		const out = { ...info, video: files[ id ] };
		delete files[ id ];
		fs.writeFileSync( `shots/trailer/${id}.film`, JSON.stringify( out ) );
		if ( info.inside.length ) { code = 1; console.log( `${id}: THE CAMERA IS INSIDE SOMETHING in ${info.inside.length} frames: ${info.inside[ 0 ]} to ${info.inside.at( - 1 )}` ); }
		console.log( `${id}: ${info.frames} frames in ${( ( Date.now() - t ) / 1000 ).toFixed( 0 )} s, ${SIZES.map( ( z ) => ( out.video[ z.name ].reduce( ( a, c ) => a + c[ 1 ].length * .75, 0 ) / 1e6 ).toFixed( 1 ) + ' MB' ).join( ' and ' )}` );

	}

} catch ( e ) { code = 1; console.log( 'FAILED', e.message ); }
await b.close();
// For sound.py: the shots in order, with their length in beats and the speed they end up at.
if ( ! look ) { const { SHOTS } = await import( './shots.js' ); fs.writeFileSync( 'shots/trailer/order.json', JSON.stringify( SHOTS.map( ( s ) => [ s.id, s.beats, typeof s.speed === 'function' ? s.speed( 99 ) : s.speed ?? 1 ] ) ) ); }
process.exit( code );
