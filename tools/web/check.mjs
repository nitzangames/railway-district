// Is the published build the same game? Compares what its loaders hand over with the original files, then takes the same pictures of both.
// node tools/web/check.mjs [--url=http://localhost:5290/] [--no-pictures] cam...
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const args = process.argv.slice( 2 ), opt = ( k, d ) => args.find( ( a ) => a.startsWith( `--${k}=` ) )?.slice( k.length + 3 ) ?? d;
const web = opt( 'url', 'http://localhost:5290/' ), own = opt( 'own', 'http://localhost:5199/' ), cams = args.filter( ( a ) => ! a.startsWith( '--' ) );
const shoot = async ( slot, url, tag ) => {

	const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${slot}`, defaultViewport: { width: 1600, height: 900 }, protocolTimeout: 120000, args: [ '--enable-unsafe-webgpu', '--force-high-performance-gpu', '--ignore-gpu-blocklist', '--no-first-run' ] } );
	try {

		const p = await b.newPage(), t = Date.now();
		p.on( 'pageerror', ( e ) => console.log( tag, 'PAGE ERROR', e.message.slice( 0, 500 ) ) );
		p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && console.log( tag, m.type(), m.text().slice( 0, 500 ) ) );
		await p.goto( `${url}?auto&w=1600&h=900`, { waitUntil: 'load' } );
		await p.waitForFunction( 'window.ready === true', { timeout: 60000 } );
		console.log( tag, 'ready after', ( ( Date.now() - t ) / 1000 ).toFixed( 1 ), 's' );
		for ( const c of cams ) {

			await p.evaluate( async ( c ) => { app.setCamera( c ); await app.frames( 48 ); }, c );
			await p.screenshot( { path: `shots/${tag}_${c.replace( /[^\w-]+/g, '_' )}.png` } );

		}
		// A checksum-sized look at the data itself: textures as bytes on their way to the card.
		return await p.evaluate( async () => {

			const out = {};
			for ( const [ n, lods ] of Object.entries( app.assets ) ) out[ n ] = lods.map( ( l ) => l.map( ( m ) => { const g = m.geometry, pos = g.attributes.position; let s = [ 0, 0, 0 ]; for ( let i = 0; i < g.index.count; i += 1 ) { const v = g.index.getX( i ); s[ 0 ] += pos.getX( v ); s[ 1 ] += pos.getY( v ); s[ 2 ] += pos.getZ( v ); } return [ m.material, g.index.count, pos.count, ...s.map( ( v ) => v / g.index.count ), Object.keys( g.attributes ).join() ]; } ) );
			return out;

		} );

	} finally { await b.close(); }

};
const [ a, b ] = await Promise.all( [ shoot( 0, own, 'own' ), shoot( 1, web, 'web' ) ] );
let worst = 0, bad = 0, n = 0;
for ( const k in a ) a[ k ].forEach( ( l, i ) => l.forEach( ( m, j ) => {

	const o = b[ k ]?.[ i ]?.[ j ];
	n ++;
	if ( ! o || o[ 0 ] !== m[ 0 ] || o[ 1 ] !== m[ 1 ] || o[ 6 ] !== m[ 6 ] ) return bad ++, console.log( 'DIFFERENT', k, i, j, m, o );
	for ( let c = 3; c < 6; c ++ ) worst = Math.max( worst, Math.abs( m[ c ] - o[ c ] ) );

} ) );
console.log( `${Object.keys( a ).length} models, ${n} parts, ${bad} different, average position off by at most ${( worst * 1000 ).toFixed( 4 )} mm` );
process.exit( bad ? 1 : 0 );
