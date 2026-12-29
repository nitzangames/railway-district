// The published game as a visitor with a phone meets it: an imitated phone held upright, without the optional graphics features phones may lack,
// touched and swiped. Plays a few seconds and reloads before a run ends, so no score is sent. node tools/web/check-phone.mjs address tag [profile folder]
import puppeteer from 'puppeteer-core';
const [ url, tag = 'phone', profile = 'shots/.chrome0' ] = process.argv.slice( 2 );
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: profile, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu',
	// Otherwise the imitation would end where a page frames the game from another address.
	'--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process' ] } );
const p = await b.newPage(), bad = [], wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) ), W = 393, H = 852;
const expect = ( ok, text ) => { console.log( ok ? 'ok  ' : 'FAIL', text ); if ( ! ok ) bad.push( text ); };
p.on( 'pageerror', ( e ) => bad.push( 'error: ' + e.message ) );
let bytes = 0; p.on( 'response', ( r ) => { bytes += + ( r.headers()[ 'content-length' ] ?? 0 ); } );
await p.emulate( { viewport: { width: W, height: H, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36' } );
await p.evaluateOnNewDocument( () => {

	if ( ! navigator.gpu ) return;
	const ask = navigator.gpu.requestAdapter.bind( navigator.gpu );
	navigator.gpu.requestAdapter = async ( o ) => {

		const a = await ask( o );
		if ( ! a ) return a;
		const left = new Set( [ ...a.features ].filter( ( f ) => f === 'core-features-and-limits' ) ), make = a.requestDevice.bind( a );
		Object.defineProperty( a, 'features', { value: left } );
		a.requestDevice = ( d = {} ) => make( { ...d, requiredFeatures: [ ...( d.requiredFeatures ?? [] ) ].filter( ( f ) => left.has( f ) ) } );
		return a;

	};

} );
const c = await p.createCDPSession(), touch = ( type, x, y ) => c.send( 'Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [ { x, y } ] } );
const swipe = async ( dx, dy ) => { await touch( 'touchStart', W / 2, H * .6 ); for ( let i = 1; i < 5; i ++ ) await touch( 'touchMove', W / 2 + dx * i / 4, H * .6 + dy * i / 4 ); await touch( 'touchEnd' ); };
try {

	const t = Date.now();
	await p.goto( url, { waitUntil: 'domcontentloaded', timeout: 60000 } );
	let f = null;
	const until = async ( test, ms ) => { for ( const end = Date.now() + ms; Date.now() < end; await wait( 200 ) ) { const v = await test().catch( () => false ); if ( v ) return v; } return false; };
	f = await until( async () => { for ( const g of p.frames() ) if ( await g.evaluate( () => window.ready === true && ! document.getElementById( 'loading' ) ) ) return g; return null; }, 90000 );
	expect( f, `ready after ${( ( Date.now() - t ) / 1000 ).toFixed( 1 )} s, about ${( bytes / 1e6 ).toFixed( 0 )} MB` );
	const now = () => f.evaluate( () => ( { mode: document.querySelector( '.hud' ).dataset.mode, m: app.distance(), lane: app.gd.body.lane[ 0 ], y: app.gd.body.y[ 0 ], act: app.gd.body.act[ 0 ], text: document.querySelector( '.hud .panel' ).innerText.slice( 0, 60 ), width: app.renderer.domElement.width } ) );
	let s = await now();
	expect( /tap to run/i.test( s.text ) && s.width < 800, `the phone version: "${s.text.replace( /\s+/g, ' ' )}", ${s.width} pixels wide` );
	await p.screenshot( { path: `shots/${tag}_title.png` } );
	await touch( 'touchStart', W / 2, H * .6 ); await touch( 'touchEnd' ); await wait( 900 );
	s = await now(); expect( s.mode === 'play' && s.m > 2, `a tap starts the run: ${s.m.toFixed( 0 )} m` );
	const { lane } = s; await swipe( - 90, 5 ); await wait( 350 ); s = await now(); expect( s.lane !== lane, 'a swipe to the left changes track' );
	const { y } = s; await swipe( 0, - 90 ); await wait( 250 ); s = await now(); expect( s.y > y + .3, `a swipe up jumps: ${( s.y - y ).toFixed( 1 )} m` );
	await swipe( 0, 90 ); await wait( 350 ); const { act } = await now(); expect( act !== s.act, 'a swipe down comes down and slides' );
	await p.screenshot( { path: `shots/${tag}_run.png` } );

} catch ( e ) { bad.push( e.message ); }
await b.close();
console.log( bad.length ? 'PROBLEMS ' + bad.join( ' | ' ) : 'phone version fine' );
process.exit( bad.length ? 1 : 0 );
