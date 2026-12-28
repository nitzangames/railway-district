// Serves dist/web the way the sites do: plain files, nothing else. node tools/web/serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve( 'dist/web' ), type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
http.createServer( ( q, r ) => {

	const f = path.join( root, decodeURIComponent( q.url.split( '?' )[ 0 ] ).replace( /\/$/, '/index.html' ) );
	if ( ! f.startsWith( root ) || ! fs.statSync( f, { throwIfNoEntry: false } )?.isFile() ) { r.writeHead( 404 ); return r.end( 'Not found' ); }
	r.writeHead( 200, { 'Content-Type': type[ path.extname( f ) ] ?? 'application/octet-stream', 'Content-Length': fs.statSync( f ).size } );
	fs.createReadStream( f ).pipe( r );

} ).listen( + process.argv[ 2 ] || 5290, () => console.log( 'http://localhost:' + ( + process.argv[ 2 ] || 5290 ) + '/' ) );
