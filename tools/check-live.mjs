// Drives the interactive page like a person would: look, move, switch view, resize; checks for errors and that things react.
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
// --url=http://localhost:5199/ checks a server that is already running, which is the one a person has open.
let url = process.argv.find( ( a ) => a.startsWith( '--url=' ) )?.slice( 6 ), vite = null;
if ( ! url ) { vite = await createServer( { server: { port: 0, hmr: false, forwardConsole: false }, logLevel: 'error' } ); await vite.listen(); url = vite.resolvedUrls.local[ 0 ]; }
let b = null; for ( let slot = 0; ! b && slot < 4; slot ++ ) b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1280, height: 720 }, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } ).catch( () => null );
const p = await b.newPage(), errs = [];
p.on( 'pageerror', e => errs.push( e.message ) ); p.on( 'console', m => /error|warn/.test( m.type() ) && errs.push( m.text().slice( 0, 200 ) ) );
// The loading screen: progress must only ever grow, and the screen must be gone once the scene is up.
await p.evaluateOnNewDocument( () => { window.steps = []; setInterval( () => { const b = document.querySelector( '#loading [role=progressbar]' ), v = b ? + b.getAttribute( 'aria-valuenow' ) : 'gone'; if ( steps.at( - 1 ) !== v ) steps.push( v ); }, 30 ); } );
await p.goto( url + 'scene.html', { waitUntil: 'domcontentloaded' } );
for ( let i = 0; i < 3; i ++ ) { await new Promise( r => setTimeout( r, i ? 1500 : 500 ) ); await p.screenshot( { path: `shots/live_load${i}.png` } ).catch( () => {} ); }
await p.waitForFunction( 'window.ready===true', { timeout: 50000 } );
await p.waitForFunction( () => ! document.getElementById( 'loading' ), { timeout: 15000 } ).catch( () => errs.push( 'loading screen still up' ) );
const steps = await p.evaluate( () => steps ); console.log( 'loading', steps.join( ' ' ) );
if ( steps.some( ( v, i ) => i && v < steps[ i - 1 ] ) ) errs.push( 'loading progress went backwards' );
const pos = () => p.evaluate( () => [ ...app.camera.position.toArray(), app.camera.rotation.y ].map( v => + v.toFixed( 2 ) ) ), wait = ms => new Promise( r => setTimeout( r, ms ) );
await wait( 1200 ); console.log( 'start', await pos() );
await p.keyboard.down( 'KeyW' ); await wait( 1500 ); await p.keyboard.up( 'KeyW' ); console.log( 'after W', await pos() );
await p.mouse.move( 600, 300 ); await p.mouse.down(); await p.mouse.move( 900, 320, { steps: 8 } ); await p.mouse.up(); await wait( 600 ); console.log( 'after drag', await pos() );
await p.keyboard.press( 'Digit4' ); await wait( 500 ); console.log( 'view 4', await pos() );
await p.setViewport( { width: 1000, height: 700 } ); await wait( 1500 ); await p.screenshot( { path: 'shots/live.png' } );
const q = await b.newPage(); await q.evaluateOnNewDocument( () => Object.defineProperty( navigator, 'gpu', { value: undefined } ) );
await q.goto( url + 'scene.html' ); await wait( 800 ); await q.screenshot( { path: 'shots/live_nogpu.png' } ); console.log( 'without WebGPU:', await q.evaluate( () => document.querySelector( '#loading p' )?.textContent ) );
console.log( 'canvas', await p.evaluate( () => [ app.renderer.domElement.width, app.renderer.domElement.height ] ), 'errors', errs );
await b.close(); await vite?.close(); process.exit( errs.length ? 1 : 0 );
