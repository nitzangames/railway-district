// How the first seconds of a run feel: loads the page like a player, presses Space, and lists every late frame. node tools/check-start.mjs [--cold: without what the graphics driver remembers, like a first visit] [--url=http://localhost:5199/ --seconds=8 --slot=1 --w=1600 --h=900]
import puppeteer from 'puppeteer-core';
const opt = Object.fromEntries( process.argv.slice( 2 ).map( ( a ) => a.replace( /^--/, '' ).split( /=(.*)/s ) ) ), slot = opt.slot ?? 1, w = + opt.w || 1600, h = + opt.h || 900;
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: w, height: h }, protocolTimeout: 110000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--disable-background-timer-throttling', ...( opt.cold === undefined ? [] : [ '--disable-gpu-shader-disk-cache' ] ) ] } );
const p = await b.newPage(), bad = [], t0 = Date.now();
p.on( 'pageerror', ( e ) => bad.push( e.message ) );
p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && bad.push( m.text().slice( 0, 300 ) ) );
await p.goto( ( opt.url || 'http://localhost:5199/' ) + '?pilot&seed=3' );
await p.waitForFunction( 'window.ready === true', { timeout: 100000 } );
const ready = Date.now() - t0;
await p.waitForFunction( () => ! document.querySelector( '.loading' ) || getComputedStyle( document.querySelector( '.loading' ) ).opacity === '0', { timeout: 60000 } ).catch( () => {} );
await new Promise( ( r ) => setTimeout( r, 1500 ) );
const shown = Date.now() - t0;
await p.keyboard.press( 'Space' );
const r = await p.evaluate( ( secs ) => new Promise( ( done ) => { const out = [], t0 = performance.now(); let last = t0, n = 0, trip = false; const f = ( t ) => { n ++; if ( t - last > 40 ) out.push( `${( ( t - t0 ) / 1000 ).toFixed( 2 )} s: ${( t - last ).toFixed( 0 )} ms` ); last = t; if ( ! trip && t - t0 > secs * 500 ) { trip = true; app.game.trip(); } if ( t - t0 < secs * 1000 ) requestAnimationFrame( f ); else done( { n, out } ); }; requestAnimationFrame( f ); } ), + opt.seconds || 8 );
console.log( `ready ${( ready / 1000 ).toFixed( 1 )} s, playable ${( shown / 1000 ).toFixed( 1 )} s; ${r.n} frames, ${r.out.length} of them later than 40 ms: ${r.out.slice( 0, 14 ).join( ', ' )}` );
if ( bad.length ) console.log( bad.slice( 0, 6 ).join( '\n' ) );
await b.close();
process.exit( bad.length ? 1 : 0 );
