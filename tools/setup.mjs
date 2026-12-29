// Makes everything in public/gen from code, in the right order. Needed once after cloning. node tools/setup.mjs [surfaces sound assets people light]
// Without arguments all five steps run. A step can be run again on its own; assets and clothes that are up to date are not made twice.
// Blender 5 is looked for in its usual place. Otherwise set BLENDER to the program and BLENDER_PY to the Python that comes with it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
process.chdir( path.resolve( import.meta.dirname, '..' ) );
const root = 'C:/Program Files/Blender Foundation', found = ( fs.existsSync( root ) ? fs.readdirSync( root ) : [] ).filter( ( d ) => /^Blender 5/.test( d ) ).sort().reverse();
const first = ( list ) => list.find( ( p ) => p && fs.existsSync( p ) );
const blender = first( [ process.env.BLENDER, ...found.map( ( d ) => `${root}/${d}/blender.exe` ) ] );
const python = first( [ process.env.BLENDER_PY, ...found.map( ( d ) => `${root}/${d}/${d.replace( 'Blender ', '' )}/python/bin/python.exe` ) ] );
if ( ! blender || ! python ) { console.error( 'Blender 5 was not found. Install it from blender.org, or set BLENDER (the program) and BLENDER_PY (the Python in its folder).' ); process.exit( 1 ); }

const env = { ...process.env, BLENDER: blender, BLENDER_PY: python, PYTHONIOENCODING: 'utf8' };
const run = ( name, program, args, { quiet = false, more = {} } = {} ) => new Promise( ( done, fail ) => {

	let out = '';
	const p = spawn( program, args, { env: { ...env, ...more }, stdio: quiet ? [ 'ignore', 'pipe', 'pipe' ] : 'inherit' } );
	for ( const s of quiet ? [ p.stdout, p.stderr ] : [] ) s.on( 'data', ( d ) => { out = ( out + d ).slice( - 6000 ); for ( const l of String( d ).split( /\r?\n/ ) ) if ( /^GI/.test( l ) ) console.log( l ); } );
	p.on( 'error', fail );
	p.on( 'close', ( code ) => code ? fail( new Error( `${name} stopped with code ${code}\n${out.trim()}` ) ) : done() );

} );
/** Several at a time, the next one as soon as one is ready. */
const each = async ( list, many, f ) => { const rest = [ ...list ]; await Promise.all( Array.from( { length: many }, async () => { while ( rest.length ) await f( rest.shift() ); } ) ); };

const TEXTURES = 'concrete slab brick rust steel paint wood asphalt ground ballast stone felt jersey ribknit meshknit skin coinface signface'.split( ' ' );
const steps = {
	async surfaces() {

		await run( 'masks', python, [ 'tools/gen/masks.py' ], { quiet: true } );
		await each( TEXTURES, 4, async ( t ) => { await run( t, python, [ 'tools/gen/textures.py', t ], { quiet: true, more: { OPENBLAS_NUM_THREADS: '2' } } ); console.log( `  ${t}` ); } );
		await run( 'sky', python, [ 'tools/gen/sky.py' ], { quiet: true } );
		console.log( '  sky' );

	},
	sound: () => run( 'sound', python, [ 'tools/gen/sound.py' ] ),
	assets: () => run( 'assets', process.execPath, [ 'tools/assets.mjs' ] ),
	async people() { for ( const who of [ 'runner', 'watchman', 'courier' ] ) await run( who, process.execPath, [ 'tools/person.mjs', who ] ); },
	async light() {

		await run( 'bake inputs', process.execPath, [ 'tools/bake-inputs.mjs' ] );
		for ( const a of [ [ 'bake', '.7', '.6' ], [ 'segments', '.6' ] ] ) await run( 'light', blender, [ '-b', '--factory-startup', '--python-exit-code', '1', '--python', 'tools/gen/gi.py', '--', ...a ], { quiet: true } );

	}
};
const wanted = process.argv.slice( 2 ), wrong = wanted.filter( ( w ) => ! steps[ w ] );
if ( wrong.length ) { console.error( `Unknown step: ${wrong.join( ' ' )}. There are: ${Object.keys( steps ).join( ' ' )}` ); process.exit( 1 ); }
const t = Date.now();
for ( const [ name, step ] of Object.entries( steps ) ) {

	if ( wanted.length && ! wanted.includes( name ) ) continue;
	const a = Date.now();
	console.log( `${name} …` );
	try { await step(); } catch ( e ) { console.error( e.message ); process.exit( 1 ); }
	console.log( `${name} done in ${( ( Date.now() - a ) / 60000 ).toFixed( 1 )} min` );

}
console.log( `Everything is there after ${( ( Date.now() - t ) / 60000 ).toFixed( 1 )} min. Start the game with: npm run dev` );
