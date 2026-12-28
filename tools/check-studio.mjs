// Drives the movement studio and the runner on the platform like a person would, and checks for errors. node tools/check-studio.mjs [--url=http://localhost:5199/]
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
let url = process.argv.find( ( a ) => a.startsWith( '--url=' ) )?.slice( 6 ), vite = null;
if ( ! url ) { vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
let b = null; for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1400, height: 800 }, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
const errs = [], wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
const open = async ( path ) => {

	const p = await b.newPage();
	p.on( 'pageerror', ( e ) => errs.push( e.message ) );
	p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && errs.push( m.text().slice( 0, 200 ) ) );
	await p.goto( url + path, { waitUntil: 'domcontentloaded' } );
	await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
	await p.waitForFunction( () => ! document.getElementById( 'loading' ), { timeout: 15000 } ).catch( () => errs.push( path + ': loading screen still up' ) );
	return p;

};
try {

	const p = await open( 'character.html' ), act = () => p.evaluate( () => app.runner.s[ app.R.ACT ] ), z = () => p.evaluate( () => app.runner.s[ app.R.Z ] );
	const press = ( t ) => p.evaluate( ( t ) => { const e = [ ...document.querySelectorAll( 'aside button, #bar button' ) ].find( ( e ) => e.firstChild?.textContent === t ); if ( ! e ) throw new Error( 'no button ' + t ); e.click(); }, t );
	await press( 'Run' );
	await wait( 1500 );
	if ( ! ( await z() < - 3 ) ) errs.push( 'the runner does not run' );
	for ( const [ key, want ] of [ [ 'Space', 1 ], [ 'KeyS', 2 ], [ 'KeyV', 3 ], [ 'KeyX', 4 ], [ 'KeyF', 5 ] ] ) {

		await p.waitForFunction( () => app.runner.s[ app.R.ACT ] === 0, { timeout: 8000 } );
		await p.keyboard.press( key );
		await p.waitForFunction( ( w ) => app.runner.s[ app.R.ACT ] === w, { timeout: 1500, polling: 'raf' }, want ).catch( async () => errs.push( `${key}: action ${await act()} instead of ${want}` ) );

	}
	await p.waitForFunction( () => app.runner.s[ app.R.ACT ] === app.ACT.DOWN, { timeout: 8000 } );
	await p.keyboard.press( 'KeyF' );
	await p.waitForFunction( () => app.runner.s[ app.R.ACT ] === 0, { timeout: 8000 } ).catch( () => errs.push( 'the runner does not get up' ) );
	for ( let i = 1; i <= 8; i ++ ) { await p.keyboard.press( 'Digit' + i ); await wait( 120 ); }
	await press( 'Harbour blue' ).catch( ( e ) => errs.push( e.message ) );
	await press( 'Dark' ).catch( ( e ) => errs.push( e.message ) );
	await p.keyboard.press( 'Digit3' );
	await wait( 700 );
	await p.screenshot( { path: 'shots/studio.png' } );
	const nav = p.waitForNavigation( { timeout: 10000 } );
	await press( 'Courier' );
	await nav;
	await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
	console.log( 'studio: now', await p.evaluate( () => app.person.rig.count + ' bones, ' + document.querySelector( 'aside .seg [aria-pressed=true]' ).textContent ), errs.length ? '' : 'ok' );
	await p.close();

	const g = await open( 'scene.html#runner' ), on = () => g.evaluate( () => [ app.ride.on, app.ride.runner?.s[ 2 ] ?? null, ...app.camera.position.toArray() ].map( ( v ) => typeof v === 'number' ? + v.toFixed( 1 ) : v ) );
	await wait( 5000 );
	const a = await on();
	if ( ! a[ 0 ] || ! ( a[ 1 ] < 5 ) ) errs.push( 'the runner on the platform did not start: ' + a );
	await g.screenshot( { path: 'shots/platform.png' } );
	await g.keyboard.press( 'Digit8' );
	await wait( 300 );
	const c = await on();
	await g.keyboard.press( 'KeyW' );
	await wait( 300 );
	const d = await on();
	if ( d[ 0 ] || d[ 1 ] === null ) errs.push( 'taking the controls should leave the runner running: ' + d );
	await g.keyboard.press( 'Digit1' );
	await wait( 300 );
	if ( ( await on() )[ 1 ] !== null ) errs.push( 'view 1 should be without the runner' );
	console.log( 'platform:', a.join( ' ' ), '|', c.join( ' ' ) );

} catch ( e ) { errs.push( e.message ); }
console.log( 'errors', errs );
await b.close(); await vite?.close(); process.exit( errs.length ? 1 : 0 );
