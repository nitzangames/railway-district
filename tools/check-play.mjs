// Plays the game in a browser like a person would and reports anything that breaks. node tools/check-play.mjs [--url=http://localhost:5199/]
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { ACT, STATE } from '../src/sim/gameData.js';
import { SHAPES } from '../src/character/moods.js';
let url = process.argv.find( ( a ) => a.startsWith( '--url=' ) )?.slice( 6 ), vite = null;
if ( ! url ) { vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
let b = null;
for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1280, height: 720 }, args: [ '--enable-unsafe-webgpu' ] } ).catch( () => null );
const p = await b.newPage(), bad = [], wait = ( ms ) => new Promise( ( r ) => setTimeout( r, ms ) );
p.on( 'pageerror', ( e ) => bad.push( 'error: ' + e.message ) );
p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && bad.push( m.type() + ': ' + m.text().slice( 0, 240 ) ) );
const expect = ( ok, text ) => { console.log( ok ? 'ok  ' : 'FAIL', text ); if ( ! ok ) bad.push( text ); };
const now = () => p.evaluate( () => ( { mode: document.querySelector( '.hud' ).dataset.mode, state: app.gd.state, x: app.gd.view.x[ 0 ], y: app.gd.view.y[ 0 ], far: app.distance(), shift: app.line.shift, panel: document.querySelector( '.panel' ).innerText.replace( /\s+/g, ' ' ) } ) );
const until = ( f, ms, ...a ) => p.waitForFunction( f, { timeout: ms, polling: 30 }, ...a ).then( () => true, () => false );
const key = ( k ) => p.keyboard.press( k, { delay: 30 } ), pic = ( n ) => p.screenshot( { path: `shots/play_${n}.png` } );
try {

	const t = Date.now();
	await p.goto( url + '?seed=3' );
	expect( await until( () => window.ready && ! document.getElementById( 'loading' ), 50000 ), `ready after ${( ( Date.now() - t ) / 1000 ).toFixed( 1 )} s` );
	await wait( 600 ); await pic( 'title' );
	expect( ( await now() ).mode === 'title', 'opens on the title' );
	// The greatest value of each shape the meshes of both faces have been given, from here on.
	await p.evaluate( () => { const seen = window.faces = { runner: new Float64Array( 8 ), watchman: new Float64Array( 8 ) }, look = () => { for ( const [ n, who ] of [ [ 'runner', app.person ], [ 'watchman', app.chaser.person ] ] ) for ( const l of who.looks ) seen[ n ][ l.by ] = Math.max( seen[ n ][ l.by ], l.weights[ l.at ] ); requestAnimationFrame( look ); }; look(); } );
	const face = ( who, shape ) => p.evaluate( ( who, i ) => window.faces[ who ][ i ], who, SHAPES.indexOf( shape ) );
	await key( 'Space' ); await wait( 700 );
	let a = await now();
	expect( a.mode === 'play' && a.state === STATE.RUN && a.far > 1, 'Space starts the run' );
	expect( await face( 'watchman', 'round' ) > .9 && await face( 'watchman', 'open' ) > .5, 'the watchman opens their mouth to shout' );
	const heard = () => p.evaluate( () => { const s = app.sound.speaker; return s ? { state: s.ctx.state, played: s.played, volume: s.out.gain.value, wind: s.loops[ 7 ].gain.value } : {}; } );
	let h = await heard();
	expect( h.state === 'running' && h.played > 2 && h.wind > .01, `the first key lets it be heard: ${h.played} sounds after ${a.far.toFixed( 0 )} m` );
	await key( 'ArrowLeft' ); await wait( 700 );
	let c = await now(); expect( c.x < a.x - 1.5, `left arrow changes lane: ${a.x.toFixed( 1 )} to ${c.x.toFixed( 1 )} m` );
	await key( 'KeyD' ); await wait( 700 );
	a = await now(); expect( a.x > c.x + 1.5, `D changes back: ${a.x.toFixed( 1 )} m` );
	const floor = a.y; await key( 'ArrowUp' );
	expect( await until( ( y ) => app.gd.view.y[ 0 ] > y + .3, 1500, floor ), 'up arrow leaves the ground' );
	await wait( 900 ); await key( 'ArrowDown' );
	expect( await until( ( slide ) => app.gd.view.act[ 0 ] === slide, 800, ACT.SLIDE ), 'down arrow slides' );
	expect( await until( () => app.dust.cloud.mesh.visible && app.dust.cloud.g.instanceCount > 6 && app.dust.stones.some( ( s ) => s.mesh.visible ), 800 ), 'sliding raises dust and stones' );
	await key( 'Escape' ); await wait( 200 );
	a = await now(); await wait( 500 ); c = await now(); await pic( 'pause' );
	expect( c.mode === 'pause' && c.far === a.far, 'Esc pauses' );
	expect( ( await heard() ).state === 'suspended', 'and is silent' );
	await key( 'Space' ); await wait( 500 );
	expect( ( await now() ).far > c.far, 'Space carries on' );
	expect( await face( 'runner', 'shut' ) > .9 && await face( 'runner', 'up' ) > .5 && await face( 'runner', 'knit' ) > .3, 'the runner has blinked, raised their brows and knit them' );
	h = await heard(); expect( h.state === 'running' && h.volume === 1, 'and is heard again' );
	await key( 'KeyM' ); await wait( 400 ); h = await heard();
	expect( h.state === 'suspended' && await p.evaluate( () => localStorage.getItem( 'railway-district.sound' ) === 'off' && document.querySelector( '.speaker' ).classList.contains( 'off' ) ), 'M turns the sound off, and that is remembered' );
	await p.click( '.speaker' ); await wait( 400 ); h = await heard();
	expect( h.state === 'running' && h.volume > .99 && await p.evaluate( () => localStorage.getItem( 'railway-district.sound' ) === 'on' && app.gd.state === 1 ), 'the button turns it on again' );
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
	expect( await until( () => app.gd.view.y[ 0 ] > 3.8, 15000 ), 'a ramp leads up to the roof of a train' );
	await wait( 1200 ); await pic( 'roof' );
	const rich = await p.evaluate( () => ( { coins: app.gd.coins, text: document.querySelector( '.coins b' ).textContent } ) );
	expect( rich.coins > 5 && Math.abs( rich.coins - + rich.text ) < 4, `coins are counted: ${rich.text}` );
	expect( await until( () => app.gd.power.some( ( t ) => t > 0 ) && document.querySelector( '.powers .on' ), 40000 ), 'a power-up is picked up and shown' );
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
