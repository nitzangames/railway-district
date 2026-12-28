// Plays the finished film like a visitor and looks at it. node tools/trailer/check.mjs [--every=1.5] [--from=0 --to=58] [file]   -> shots/trailer_check.png
// Says how long it is, whether picture and sound both decode, and whether any picture is black or stands still that should not.
import puppeteer from 'puppeteer-core';
const args = process.argv.slice( 2 ), opt = ( k, d ) => args.find( ( a ) => a.startsWith( `--${k}=` ) )?.slice( k.length + 3 ) ?? d, file = args.find( ( a ) => ! a.startsWith( '--' ) ) ?? 'shots/trailer/railway-district-trailer.web.mp4';
const every = + opt( 'every', 1.5 ), from = + opt( 'from', .75 ), to = + opt( 'to', 58 ), cols = + opt( 'cols', 6 ), n = Math.floor( ( to - from ) / every ), rows = Math.ceil( n / cols ), W = + opt( 'w', 400 ), H = Math.round( W * 670 / 1600 );
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 100000, defaultViewport: { width: W * cols, height: H * rows }, args: [ '--autoplay-policy=no-user-gesture-required' ] } );
try {

	const p = await b.newPage();
	p.on( 'console', ( m ) => console.log( m.text() ) );
	await p.goto( 'http://localhost:5199/package.json' );
	console.log( await p.evaluate( async ( { file, every, from, n, cols, rows, W, H, plain } ) => {

		document.body.innerHTML = '';
		document.body.style.cssText = 'margin:0;background:#000';
		const v = document.createElement( 'video' ), c = document.createElement( 'canvas' );
		v.src = URL.createObjectURL( await ( await fetch( '/' + file ) ).blob() ); v.preload = 'auto';
		const t0 = performance.now();
		await new Promise( ( r, x ) => { v.oncanplay = r; v.onerror = () => x( new Error( v.error.message ) ); } );
		v.onerror = () => console.log( 'BROKEN: ' + v.error.message );
		c.width = W * cols; c.height = H * rows; c.style.display = 'block';
		v.style.cssText = 'position:fixed;right:0;bottom:0;width:8px;height:4px;z-index:9';
		document.body.append( c, v );
		const g = c.getContext( '2d', { willReadFrequently: true } ), dark = [];
		for ( let i = 0; i < n; i ++ ) {

			const t = from + i * every, x = i % cols * W, y = Math.floor( i / cols ) * H;
			// Not when the seek is over, but when that picture is really there.
			await new Promise( ( r ) => { const see = ( _, m ) => Math.abs( m.mediaTime - t ) < .02 ? r() : v.requestVideoFrameCallback( see ); v.requestVideoFrameCallback( see ); v.currentTime = t; } );
			if ( i === 0 ) console.log( 'first picture after ' + Math.round( performance.now() - t0 ) + ' ms' );
			g.drawImage( v, x, y, W, H );
			const d = g.getImageData( x, y, W, H ).data;
			let s = 0;
			for ( let k = 0; k < d.length; k += 16 ) s += d[ k + 1 ];
			if ( s / ( d.length / 16 ) < 12 ) dark.push( t.toFixed( 1 ) );
			if ( ! plain ) { g.fillStyle = '#fff'; g.font = '12px sans-serif'; g.fillText( t.toFixed( 1 ), x + 5, y + 14 ); }

		}
		// A few seconds as they are played.
		v.currentTime = 30; v.volume = .01;
		await v.play();
		await new Promise( ( r ) => setTimeout( r, 4000 ) );
		const q = v.getVideoPlaybackQuality();
		v.pause();
		return `${v.videoWidth}x${v.videoHeight}, ${v.duration.toFixed( 2 )} s; played ${( v.currentTime - 30 ).toFixed( 1 )} s with ${q.droppedVideoFrames} of ${q.totalVideoFrames} pictures late; sound ${v.webkitAudioDecodedByteCount > 0 ? 'decodes' : 'MISSING'}; dark at ${dark.join( ' ' ) || 'nowhere'}`;

	}, { file, every, from, n, cols, rows, W, H, plain: args.includes( '--plain' ) } ) );
	await p.screenshot( { path: `shots/${opt( 'out', 'trailer_check' )}.png` } );

} finally { await b.close(); }
