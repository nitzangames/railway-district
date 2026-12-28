// The leaderboard as a visitor meets it, on the page of the site that holds the game. For a local copy of the site with a stand-in database;
// on the live site only with --look, which plays nothing and sends nothing. node tools/web/check-board.mjs [--url=http://localhost:3111/railway-district] [--look]
import puppeteer from 'puppeteer-core';
const url = process.argv.find( ( a ) => a.startsWith( '--url=' ) )?.slice( 6 ) ?? 'http://localhost:3111/railway-district', look = process.argv.includes( '--look' );
if ( ! look && ! url.includes( '//localhost' ) ) throw new Error( 'This would put a test score on a real leaderboard. Use --look.' );
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: 'shots/.chrome1', defaultViewport: { width: 1280, height: 720 }, args: [ '--enable-unsafe-webgpu' ] } );
const c = await b.createBrowserContext(), p = await c.newPage(), bad = [], wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
const expect = ( ok, text ) => { console.log( ok ? 'ok  ' : 'FAIL', text ); if ( ! ok ) bad.push( text ); };
p.on( 'pageerror', ( e ) => bad.push( 'error: ' + e.message ) );
p.on( 'dialog', ( d ) => { bad.push( 'a dialog opened: ' + d.message() ); d.dismiss(); } );
p.on( 'response', ( r ) => { if ( r.status() >= 400 ) console.log( '     answer', r.status(), r.request().method(), r.url().slice( 0, 110 ) ); } );
p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && ! /status of 4/.test( m.text() ) && bad.push( m.type() + ': ' + m.text().slice( 0, 240 ) ) );
try {

	const t = Date.now();
	await p.goto( url, { waitUntil: 'domcontentloaded', timeout: 60000 } );
	const frame = await p.waitForFrame( ( f ) => /\/games\/railway-district\//.test( f.url() ), { timeout: 30000 } );
	const until = ( f, ms, ...a ) => frame.waitForFunction( f, { timeout: ms, polling: 50 }, ...a ).then( () => true, () => false );
	const board = () => frame.evaluate( () => { const e = document.querySelector( '.hud .board' ), s = getComputedStyle( e ); return { on: s.visibility === 'visible' && s.opacity > .9, text: e.innerText, rows: [ ...e.querySelectorAll( 'tr' ) ].map( ( r ) => [ ...r.cells ].map( ( x ) => x.textContent ) ), me: e.querySelector( '.me' )?.innerText, images: e.querySelectorAll( 'img' ).length, wide: e.scrollWidth <= e.clientWidth }; } );
	expect( await until( () => window.ready && ! document.getElementById( 'loading' ), 80000 ), `the game is ready inside the page after ${( ( Date.now() - t ) / 1000 ).toFixed( 1 )} s` );
	// Nothing is shown while nobody is on it, which may be so on the live site.
	const shown = await until( () => document.querySelector( '.board.on' ), 15000 );
	expect( shown || look, shown ? 'the title shows the leaderboard' : 'the title shows no leaderboard' );
	await wait( 700 );
	let s = await board(); await p.screenshot( { path: 'shots/board_title.png' } );
	expect( s.on === shown && ( look || s.rows.length === 7 ), `${s.rows.length} rows: ${JSON.stringify( s.rows.slice( 0, 3 ) )} ${s.rows.length ? '' : s.text}` );
	expect( await p.evaluate( () => document.activeElement?.tagName ) === 'IFRAME', 'the game has the keyboard' );
	if ( ! look ) {

		expect( s.images === 0, 'a name with code in it is shown as plain text' );
		await p.keyboard.press( 'Space' ); await wait( 600 );
		expect( ! ( await board() ).on, 'Space starts the run and takes the board away' );
		expect( await until( () => document.querySelector( '.hud' ).dataset.mode === 'over', 40000 ), 'the run ends' );
		expect( await until( () => document.querySelector( '.board .me' ), 15000 ), 'the run is on the board' );
		await wait( 600 );
		s = await board(); await p.screenshot( { path: 'shots/board_over.png' } );
		const score = await frame.evaluate( () => app.game.score );
		expect( s.me.replace( /\D/g, '' ).endsWith( String( score ) ) && /You/.test( s.me ), `my row: ${s.me.replace( /\s+/g, ' ' )} for ${score} points` );
		console.log( '    ', s.text.replace( /\s+/g, ' ' ).slice( - 160 ) );
		await wait( 1500 );
		const log = await ( await fetch( 'http://localhost:3999/log' ) ).json(), sent = log.filter( ( l ) => l.startsWith( 'SCORE' ) );
		expect( sent.length === 1, `one score is sent for one run: ${sent}` );
		expect( log.filter( ( l ) => l.includes( 'signup' ) ).length === 1, 'one guest session for one visitor' );
		// A better run, helped along, must move the row up; a run by the pilot must not count.
		await p.keyboard.press( 'Space' ); await wait( 500 );
		await frame.evaluate( () => { app.game.bonus = ( app.game.bonus ?? 0 ) + 1; app.play( () => {} ); } );
		expect( await until( () => document.querySelector( '.hud' ).dataset.mode === 'over', 40000 ), 'a second run, steered by the pilot, ends' );
		await wait( 1500 );
		const again = ( await ( await fetch( 'http://localhost:3999/log' ) ).json() ).filter( ( l ) => l.startsWith( 'SCORE' ) );
		expect( again.length === 1, 'and is not sent' );
		// An honest third run in a small window.
		await p.setViewport( { width: 780, height: 700 } );
		await frame.evaluate( () => app.play( null ) ); await p.keyboard.press( 'Space' );
		expect( await until( () => document.querySelector( '.hud' ).dataset.mode === 'play', 5000 ) && await until( () => document.querySelector( '.board.on .me' ), 45000 ), 'a third run is on the board' );
		await wait( 700 ); await p.screenshot( { path: 'shots/board_small.png' } );
		const seen = await frame.evaluate( () => { const m = document.querySelector( '.board .me' ).getBoundingClientRect(), l = document.querySelector( '.board' ).getBoundingClientRect(), q = document.querySelector( '.panel' ).getBoundingClientRect(); return m.height > 0 && l.bottom <= innerHeight && q.bottom <= l.top; } );
		expect( seen, 'in a small window my row is visible and nothing overlaps' );
		// Without the site the game goes on.
		await p.setRequestInterception( true );
		p.on( 'request', ( r ) => /\/api\/leaderboards/.test( r.url() ) ? r.abort() : r.continue() );
		const count = bad.length;
		await p.keyboard.press( 'Space' );
		expect( await until( () => document.querySelector( '.hud' ).dataset.mode === 'play', 5000 ) && await until( () => /reached/.test( document.querySelector( '.board.on' )?.innerText ), 60000 ), 'without the site it says so: ' + ( await board() ).text.replace( /\s+/g, ' ' ) );
		bad.splice( count, bad.length, ...bad.slice( count ).filter( ( t ) => ! /ERR_FAILED|PlaySDK/.test( t ) ) );

	}

} catch ( e ) { bad.push( e.message ); }
await b.close();
console.log( bad.length ? 'PROBLEMS\n' + bad.join( '\n' ) : 'all fine' );
process.exit( bad.length ? 1 : 0 );
