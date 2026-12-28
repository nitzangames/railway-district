// Does the player see the endless line being put together? Two checks that tools/pops.mjs cannot make, since both of its films share these moments.
//  1. A new stretch is put down far ahead: settled stills just before and after, against two stills with nothing in between.
//  2. The drawn world jumps back towards zero: how much the picture changes from frame to frame in play, at the jump and around it.
//  3. A whole stretch changes over to its merged far copy: the same spot with the copy held off and on.
// node tools/seams.mjs [--w=1600 --h=900 --q= --seed=3 --stretches=3,5,8,12]
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => { const [ k, ...v ] = a.replace( /^--/, '' ).split( '=' ); return [ k, v.join( '=' ) || true ]; } ) );
const w = + opt.w || 1600, h = + opt.h || 900, seed = + opt.seed || 3, places = String( opt.stretches || '3,5,8,12' ).split( ',' ).map( Number );
const vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } );
await vite.listen();
let bad = 0;
const page = async ( slot, job ) => {

	const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: w, height: h }, protocolTimeout: 180000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } );
	try {

		const p = await b.newPage(), wrong = new Promise( ( _, no ) => p.on( 'pageerror', ( e ) => no( new Error( 'PAGE ERROR ' + e.message ) ) ) );
		await p.goto( `${vite.resolvedUrls.local[ 0 ]}?auto&w=${w}&h=${h}&seed=${seed}&${opt.q || ''}` );
		await Promise.race( [ wrong, p.waitForFunction( 'window.ready === true', { timeout: 60000 } ) ] );
		await p.evaluate( ( w, h ) => {

			const c = new OffscreenCanvas( w, h ), g = c.getContext( '2d', { willReadFrequently: true } );
			/** The picture straight after drawing, as brightness. */
			window.grab = async () => {

				await new Promise( ( r ) => requestAnimationFrame( r ) );
				app.frame( 1 / 60 );
				g.drawImage( app.renderer.domElement, 0, 0 );
				const d = g.getImageData( 0, 0, w, h ).data, l = new Float32Array( w * h );
				for ( let i = 0; i < l.length; i ++ ) l[ i ] = d[ i * 4 ] * .21 + d[ i * 4 + 1 ] * .72 + d[ i * 4 + 2 ] * .07;
				return l;

			};
			/** Mean of the last few settled frames, so that dither and jitter drop out. */
			window.still = async ( cam ) => {

				if ( cam ) app.setCamera( cam );
				await app.frames( 40 );
				const sum = new Float32Array( w * h );
				for ( let k = 0; k < 8; k ++ ) { const l = await grab(); for ( let i = 0; i < l.length; i ++ ) sum[ i ] += l[ i ] / 8; }
				return sum;

			};
			/** Blocks of 8 x 8: how many changed by more than 4 of 255, the most, and where. */
			window.compare = ( a, b ) => {

				const bw = w >> 3, bh = h >> 3;
				let n = 0, most = 0, at = '';
				for ( let y = 0; y < bh; y ++ ) for ( let x = 0; x < bw; x ++ ) {

					let s = 0;
					for ( let j = 0; j < 8; j ++ ) for ( let i = 0; i < 8; i ++ ) { const o = ( y * 8 + j ) * w + x * 8 + i; s += b[ o ] - a[ o ]; }
					s = Math.abs( s / 64 );
					if ( s > 4 ) n ++;
					if ( s > most ) most = s, at = `${x * 8},${y * 8}`;

				}
				return { n, most: + most.toFixed( 1 ), at };

			};

		}, w, h );
		return await Promise.race( [ wrong, job( p ) ] );

	} catch ( e ) { bad ++; console.log( 'FAILED', e.message ); } finally { await b.close(); }

};
/** With the fade at the horizon switched off (--q=horizon=0) a stretch shows as 8 to 10 blocks changing by 20 or more. */
const seen = ( r ) => r.seam.n > r.quiet.n + 20 || r.seam.most > r.quiet.most + 8;
const say = ( o ) => `${String( o.n ).padStart( 5 )} blocks, most ${o.most} at ${o.at}`;
await Promise.all( [
	page( 0, async ( p ) => {

		// High enough to see over trains, and low as in play.
		for ( const k of places ) for ( const y of [ 3.2, 8 ] ) {

			const r = await p.evaluate( async ( s, y ) => {

				// The camera stays where it is; only the runner crosses the line that brings the next stretch.
				const eye = ( app.setCamera( `at:${s - .01},0,${y},0,2,62` ), app.camera.position.z );
				await app.frames( 60 );
				const a = await still(), b = await still();
				app.moveLine( - s - .01, eye );
				const c = await still();
				return { quiet: compare( a, b ), seam: compare( b, c ) };

			}, k * 72, y );
			const wrong = seen( r );
			bad += wrong;
			console.log( `new stretch at ${k * 72} m, eye ${y} m: ${say( r.seam )} | without: ${say( r.quiet )}${wrong ? '  <-- SEEN' : ''}` );

		}

	} ),
	page( 1, async ( p ) => {

		const r = await p.evaluate( async ( seed ) => {

			// Drive up to just before it without looking.
			app.setCamera( `run:1700,${seed}` );
			const { REBASE } = await import( '/src/world/line.js' ), due = ( Math.ceil( ( REBASE + 144 ) / 72 ) ) * 72;
			let guard = 0;
			while ( app.line.shift === 0 && - app.gd.view.z[ 0 ] < due - 6 && guard ++ < 4000 ) app.step( 1 / 60 );
			await app.frames( 10 );
			const o = [];
			let last = await grab(), shift = app.line.shift;
			for ( let i = 0; i < 90 && ! ( o.length > 12 && o.at( - 11 ).jump ); i ++ ) {

				app.gd.power.fill( 0 );
				const l = await grab();
				let s = 0;
				for ( let k = 0; k < l.length; k += 3 ) s += Math.abs( l[ k ] - last[ k ] );
				o.push( { d: s / l.length * 3, jump: app.line.shift !== shift, m: app.distance(), state: app.gd.state } );
				last = l;
				shift = app.line.shift;

			}
			return o;

		}, seed );
		const i = r.findIndex( ( x ) => x.jump );
		if ( i < 0 ) { bad ++; console.log( `no jump seen between ${r[ 0 ].m.toFixed( 0 )} and ${r.at( - 1 ).m.toFixed( 0 )} m, state ${r.at( - 1 ).state}` ); }
		else {

			const around = r.filter( ( x, k ) => Math.abs( k - i ) > 0 && Math.abs( k - i ) < 9 ).map( ( x ) => x.d ).sort( ( a, b ) => a - b ), usual = around[ around.length >> 1 ], after = Math.max( ...r.slice( i, i + 4 ).map( ( x ) => x.d ) );
			const wrong = after > Math.max( ...around.slice( 0, - 1 ) ) * 1.25;
			bad += wrong;
			console.log( `jump at ${r[ i ].m.toFixed( 0 )} m: picture changes by ${r[ i ].d.toFixed( 2 )}, usually ${usual.toFixed( 2 )}; frames around: ${r.slice( Math.max( 0, i - 5 ), i + 6 ).map( ( x ) => x.d.toFixed( 2 ) ).join( ' ' )}${wrong ? '  <-- SEEN' : ''}` );

		}
		for ( const s of [ 210, 420, 655 ] ) {

			const r = await p.evaluate( async ( s ) => {

				const cam = `at:${s},0,7.5,0,3,62`, W = app.worlds[ 0 ], F = W.block, at = F.farAt.slice(), B = [ ...at.keys() ].filter( ( b ) => b < W.blockCount && at[ b ] > 0 );
				const near = await still( cam ), again = await still( cam ), on = B.filter( ( b ) => F.on[ b ] && F.farOn[ b ] );
				// One stretch more or less as a copy: the nearest that is one already goes back to its parts.
				const c = app.camera.position, d = ( b ) => { const o = b * 6, q = F.farBox; return Math.hypot( ...[ c.x, c.y, c.z ].map( ( v, k ) => Math.max( q[ o + k ] - v, 0, v - q[ o + 3 + k ] ) ) ); }, first = on.sort( ( a, b ) => d( a ) - d( b ) )[ 0 ];
				F.farAt[ first ] = 1e6;
				const parts = await still( cam );
				F.farAt.set( at );
				return { away: d( first ), quiet: compare( near, again ), seam: compare( near, parts ) };

			}, s );
			const wrong = seen( r );
			bad += wrong;
			console.log( `far copy against parts, seen from ${s} m, ${r.away.toFixed( 0 )} m away: ${say( r.seam )} | same twice: ${say( r.quiet )}${wrong ? '  <-- SEEN' : ''}` );

		}

	} )
] );
await vite.close();
console.log( bad ? `${bad} to look at` : 'nothing seen' );
process.exit( bad ? 1 : 0 );
