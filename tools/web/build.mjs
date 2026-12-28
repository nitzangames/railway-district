// The published build: the game page only, with packed files. node tools/web/build.mjs [--pack]. Result: dist/web, ready for any web server.
// --pack makes the packed files again first, which is needed after anything in public/gen has changed.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
if ( process.argv.includes( '--pack' ) || ! fs.existsSync( '.web/index.json' ) ) if ( spawnSync( process.execPath, [ 'tools/web/pack.mjs' ], { stdio: 'inherit' } ).status ) process.exit( 1 );
await build( { mode: 'web', logLevel: 'warn', build: { outDir: 'dist/web', emptyOutDir: true } } );
const list = fs.readdirSync( 'dist/web', { recursive: true, withFileTypes: true } ).filter( ( f ) => f.isFile() ).map( ( f ) => fs.statSync( `${f.parentPath}/${f.name}` ).size );
console.log( `dist/web: ${list.length} files, ${( list.reduce( ( a, b ) => a + b, 0 ) / 1e6 ).toFixed( 1 )} MB, largest ${( Math.max( ...list ) / 1e6 ).toFixed( 1 )} MB` );
