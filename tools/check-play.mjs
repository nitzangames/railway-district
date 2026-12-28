// Plays the game in a browser like a person would and reports anything that breaks. node tools/check-play.mjs [--url=http://localhost:5199/]
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { ACT, R } from '../src/sim/runner.js';
import { STATE } from '../src/sim/game.js';
let url = process.argv.find( ( a ) => a.startsWith( '--url=' ) )?.slice( 6 ), vite = null;
if ( ! url ) { vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
let b = null;
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1280, height: 720 }, args: [ '--enable-unsafe-webgpu' ] } ).catch( () => null );
const p = await b.newPage(), bad = [], wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
p.on( 'pageerror', ( e ) => bad.push( 'error: ' + e.message ) );
p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && bad.push( m.type() + ': ' + m.text().slice( 0, 240 ) ) );
const expect = ( ok, text ) => { console.log( ok ? 'ok  ' : 'FAIL', text ); if ( ! ok ) bad.push( text ); };
const now = () => p.evaluate( ( R ) => ( { mode: document.querySelector( '.hud' ).dataset.mode, state: app.game.state, x: app.game.view[ R.X ], y: app.game.view[ R.Y ], far: app.game.distance, shift: app.line.shift, panel: document.querySelector( '.panel' ).innerText.replace( /\s+/g, ' ' ) } ), R );
const until = ( f, ms, ...a ) => p.waitForFunction( f, { timeout: ms, polling: 30 }, ...a ).then( () => true, () => false );
const key = ( k ) => p.keyboard.press( k, { delay: 30 } ), pic = ( n ) => p.screenshot( { path: `shots/play_${n}.png` } );
try {

	const t = Date.now();
	await p.goto( url + '?seed=3' );
	expect( await until( () => window.ready && ! document.getElementById( 'loading' ), 50000 ), `ready after ${( ( Date.now() - t ) / 1000 ).toFixed( 1 )} s` );
	await wait( 600 ); await pic( 'title' );
	expect( ( await now() ).mode === 'title', 'opens on the title' );
	await key( 'Space' ); await wait( 700 );
	let a = await now();
	expect( a.mode === 'play' && a.state === STATE.RUN && a.far > 1, 'Space starts the run' );
	await key( 'ArrowLeft' ); await wait( 700 );
	let c = await now(); expect( c.x < a.x - 1.5, `left arrow changes lane: ${a.x.toFixed( 1 )} to ${c.x.toFixed( 1 )} m` );
	await key( 'KeyD' ); await wait( 700 );
	a = await now(); expect( a.x > c.x + 1.5, `D changes back: ${a.x.toFixed( 1 )} m` );
	const floor = a.y; await key( 'ArrowUp' );
	expect( await until( ( y, Y ) => app.game.view[ Y ] > y + .3, 1500, floor, R.Y ), 'up arrow leaves the ground' );
	await wait( 900 ); await key( 'ArrowDown' );
	expect( await until( ( A, slide ) => app.game.view[ A ] === slide, 800, R.ACT, ACT.SLIDE ), 'down arrow slides' );
	expect( await until( () => app.dust.cloud.mesh.visible && app.dust.cloud.g.instanceCount > 6 && app.dust.stones.some( ( s ) => s.mesh.visible ), 800 ), 'sliding raises dust and stones' );
	await key( 'Escape' ); await wait( 200 );
	a = await now(); await wait( 500 ); c = await now(); await pic( 'pause' );
	expect( c.mode === 'pause' && c.far === a.far, 'Esc pauses' );
	await key( 'Space' ); await wait( 500 );
	expect( ( await now() ).far > c.far, 'Space carries on' );
	expect( await until( () => document.querySelector( '.hud' ).dataset.mode === 'over', 40000 ), 'doing nothing ends the run' );
	await wait( 900 ); await pic( 'over' ); console.log( '    ', ( await now() ).panel );
	await key( 'Space' ); await wait( 900 );
	a = await now(); expect( a.mode === 'play' && a.far > 1 && a.far < 15, 'Space runs again' );
	await p.setViewport( { width: 1100, height: 760 } ); await wait( 1200 );
	// On a busy or slow card the picture is drawn in steps of 0.8 smaller (src/game/fit.js), but always in the shape of the window.
	const [ cw, ch, shown ] = await p.evaluate( () => { const c = app.renderer.domElement; return [ c.width, c.height, c.getBoundingClientRect().width ]; } ), steps = Math.log( cw / 1100 ) / Math.log( .8 );
	expect( shown === 1100 && Math.abs( steps - Math.round( steps ) ) < .02 && Math.abs( cw / ch - 1100 / 760 ) < .01, `follows the window size: drawn at ${cw} x ${ch}` );
	// Up a ramp and along the roofs, with everything there is to pick up. Seed 3 starts with a ramp.
	await p.evaluate( () => app.setCamera( 'run:20,3' ) );
	expect( await until( ( Y ) => app.game.view[ Y ] > 3.8, 15000, R.Y ), 'a ramp leads up to the roof of a train' );
	await wait( 1200 ); await pic( 'roof' );
	const rich = await p.evaluate( () => ( { coins: app.game.coins, text: document.querySelector( '.coins b' ).textContent } ) );
	expect( rich.coins > 5 && Math.abs( rich.coins - + rich.text ) < 4, `coins are counted: ${rich.text}` );
	expect( await until( () => app.game.power.some( ( t ) => t > 0 ) && document.querySelector( '.powers .on' ), 40000 ), 'a power-up is picked up and shown' );
	await pic( 'power' );
	// Far along the line everything is moved back towards the origin. Nobody may notice.
	await p.evaluate( () => app.setCamera( 'run:1780,3' ) ); a = await now();
	expect( await until( ( s ) => app.line.shift !== s, 15000, a.shift ), 'the origin moves at 1,800 m' );
	await wait( 1500 ); c = await now();
	expect( c.state === STATE.RUN && c.far > a.far + 10, `still running at ${Math.round( c.far )} m` );
	await pic( 'far' );

} catch ( e ) { bad.push( e.message ); }
if ( bad.length ) console.log( 'PROBLEMS', [ ...new Set( bad ) ].slice( 0, 8 ) ); else console.log( 'game page fine' );
await b.close(); await vite?.close(); process.exit( bad.length ? 1 : 0 );
