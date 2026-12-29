// Plays a published copy as a visitor would, with the real page around it. Works through frames, as on Harmony.
// node tools/web/check-live.mjs <address> <tag> <browser profile folder; a new one means a first visit>
import puppeteer from 'puppeteer-core';
const [ url, tag, profile ] = process.argv.slice( 2 );
if ( ! profile ) throw new Error( 'usage: check-live.mjs <address> <tag> <profile folder>' );
const t = Date.now(), el = () => ( ( Date.now() - t ) / 1000 ).toFixed( 1 ) + ' s', wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: profile, defaultViewport: { width: 1600, height: 900 }, protocolTimeout: 100000, args: [ '--force-high-performance-gpu', '--no-first-run' ] } );
let bad = 0;
try {

	const p = await b.newPage();
	let bytes = 0;
	p.on( 'pageerror', ( e ) => { bad ++; console.log( 'PAGE ERROR', e.message.slice( 0, 300 ) ); } );
	p.on( 'console', ( m ) => m.type() === 'error' && console.log( 'console error:', m.text().slice( 0, 300 ), ( m.location().url ?? '' ).slice( 0, 120 ) ) );
	p.on( 'response', ( r ) => {

		if ( ! /\/gen\//.test( r.url() ) ) return;
		bytes += + r.headers()[ 'content-length' ] || 0;
		if ( ! r.ok() ) { bad ++; console.log( r.status(), r.url() ); }

	} );
	// Only looks: nothing that a visit would send gets out, least of all a score.
	await p.setRequestInterception( true );
	let kept = 0;
	p.on( 'request', ( r ) => /^(GET|HEAD|OPTIONS)$/.test( r.method() ) ? r.continue() : ( kept ++, r.abort() ) );
	await p.goto( url, { waitUntil: 'domcontentloaded' } );
	const isGame = () => !! document.querySelector( '#loading h1, .hud' ) && /Railway/.test( document.title );
	let f = null;
	for ( let i = 0; i < 60 && ! f; i ++ ) {

		// A frame that is just being replaced may never answer.
		const inner = p.frames().filter( ( x ) => x === p.mainFrame() || /^https?:/.test( x.url() ) );
		for ( const x of inner ) if ( await Promise.race( [ x.evaluate( isGame ).catch( () => false ), wait( 1500 ).then( () => false ) ] ) ) f = x;
		if ( f ) break;
		if ( i % 10 === 9 ) console.log( el(), 'frames:', inner.slice( 1 ).map( ( x ) => x.url().slice( 0, 90 ) ).join( ' ' ) );
		// Sites may ask for a click before they start a game.
		if ( i % 4 === 3 && inner.length === 1 ) {

			const all = [];
			for ( const h of await p.$$( 'button, a[role=button]' ) ) all.push( [ h, ( await h.evaluate( ( e ) => e.innerText ).catch( () => '' ) ).trim() ] );
			const [ h, s ] = all.find( ( [ , s ] ) => /^play as guest$/i.test( s ) ) ?? all.find( ( [ , s ] ) => /^(play|play now|start|play game)$/i.test( s ) ) ?? [];
			if ( h ) { console.log( 'pressed', s, el() ); await h.click().catch( () => {} ); }

		}
		await wait( 400 );

	}
	if ( ! f ) { await p.screenshot( { path: `shots/${tag}_nogame.png` } ); throw new Error( 'the game did not appear on the page' ); }
	console.log( 'game page there', el(), f === p.mainFrame() ? '' : `in a frame of ${new URL( f.url() ).host}` );
	await wait( 2500 );
	await p.screenshot( { path: `shots/${tag}_loading.png` } );
	await f.waitForFunction( () => ( window.ready && ! document.getElementById( 'loading' ) ) || document.querySelector( '#loading.failed' ), { timeout: 85000 } );
	const failed = await f.evaluate( () => document.querySelector( '#loading.failed p' )?.textContent );
	if ( failed ) throw new Error( failed );
	console.log( 'ready to play', el(), ( bytes / 1e6 ).toFixed( 0 ), 'MB' );
	await p.screenshot( { path: `shots/${tag}_title.png` } );
	await p.mouse.click( 1000, 500 );
	await wait( 900 );
	const at = () => f.evaluate( () => ( { mode: document.querySelector( '.hud' ).dataset.mode, metres: Math.round( app.distance() ), picture: app.renderer.domElement.width + 'x' + app.renderer.domElement.height } ) );
	console.log( 'after a click', JSON.stringify( await at() ) );
	const x = await f.evaluate( () => app.gd.view.x[ 0 ] );
	await p.keyboard.press( 'ArrowLeft' );
	await wait( 500 );
	console.log( 'left arrow works:', await f.evaluate( ( x ) => app.gd.view.x[ 0 ] !== x, x ) );
	const sound = await f.evaluate( () => { const s = app.sound?.speaker; return s ? { state: s.ctx.state, played: s.played } : null; } );
	console.log( 'heard:', JSON.stringify( sound ) );
	if ( sound?.state !== 'running' || ! ( sound.played > 1 ) ) bad ++;
	const ms = await f.evaluate( () => new Promise( ( r ) => {

		const first = performance.now();
		let n = 0;
		const g = ( now ) => { if ( ++ n < 150 ) requestAnimationFrame( g ); else r( ( now - first ) / n ); };
		requestAnimationFrame( g );

	} ) );
	console.log( 'frames per second:', ( 1000 / ms ).toFixed( 0 ), JSON.stringify( await at() ) );
	await p.screenshot( { path: `shots/${tag}_play.png` } );
	console.log( 'held back', kept, 'requests that would have sent something' );

} catch ( e ) { bad ++; console.log( 'FAILED', e.message ); }
await b.close();
process.exit( bad ? 1 : 0 );
