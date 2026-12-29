// npm run assets [-- names, --force, --list]: runs tools/gen/make.py with the Python that ships with Blender, which has NumPy.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const root = 'C:/Program Files/Blender Foundation', cand = process.env.BLENDER_PY ? [ process.env.BLENDER_PY ] : ( fs.existsSync( root ) ? fs.readdirSync( root ) : [] ).filter( ( d ) => /^Blender 5/.test( d ) ).sort().reverse().map( ( d ) => `${root}/${d}/${d.split( ' ' )[ 1 ]}/python/bin/python.exe` );
const py = cand.find( ( p ) => fs.existsSync( p ) );
if ( ! py ) { console.error( 'Blender 5 was not found. Set BLENDER_PY to the python.exe inside its folder.' ); process.exit( 1 ); }
const failed = spawnSync( py, [ 'tools/gen/make.py', ...process.argv.slice( 2 ) ], { stdio: 'inherit' } ).status ?? 1;
// Phones get simpler copies of all of them.
if ( process.argv.includes( '--list' ) ) process.exit( failed );
process.exit( failed || ( spawnSync( process.execPath, [ 'tools/phone-models.mjs' ], { stdio: 'inherit' } ).status ?? 1 ) );
