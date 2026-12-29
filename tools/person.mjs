// Builds a person: .\\person [name] [setting=value ...] [--force]. Without arguments, the runner. .\\person --list shows the settings.
// People with settings of their own are kept in tools/gen/human/people.json; settings given here come on top.
// --only=face builds that piece again (small, hands, face, joggers, hoodie) and takes the others from the last time that was asked for.
// Clothes are draped once per set of measurements and kept in .cache/human; faces, hands and materials can then be changed without draping again.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
const root = 'C:/Program Files/Blender Foundation', cand = process.env.BLENDER ? [ process.env.BLENDER ] : ( fs.existsSync( root ) ? fs.readdirSync( root ) : [] ).filter( ( d ) => /^Blender 5/.test( d ) ).sort().reverse().map( ( d ) => `${root}/${d}/blender.exe` );
const blender = cand.find( ( p ) => fs.existsSync( p ) );
if ( ! blender ) { console.error( 'Blender 5 was not found. Set BLENDER to its blender.exe.' ); process.exit( 1 ); }
const args = process.argv.slice( 2 ), force = args.includes( '--force' ), name = args.find( ( a ) => ! /=|^--/.test( a ) ) || 'runner', only = args.find( ( a ) => a.startsWith( '--only=' ) )?.slice( 7 ) ?? '';
const given = Object.fromEntries( args.filter( ( a ) => a.includes( '=' ) && ! a.startsWith( '--' ) ).map( ( a ) => a.split( '=' ) ) ), known = JSON.parse( fs.readFileSync( 'tools/gen/human/people.json', 'utf8' ) );
const set = Object.entries( { ...known[ name ], ...given } ).map( ( [ k, v ] ) => `${k}=${v}` );
if ( ! /^[a-z0-9_]+$/i.test( name ) ) { console.error( 'A name may hold letters, digits and _.' ); process.exit( 1 ); }
const run = ( ...a ) => new Promise( ( done ) => {

	let out = '';
	const p = spawn( blender, [ '-b', '--factory-startup', '--python-exit-code', '1', '--python', 'tools/gen/human/figure.py', '--', ...a ], { env: { ...process.env, PIECES: only } } );
	const take = ( d ) => { out += d; for ( const l of String( d ).split( /\r?\n/ ) ) if ( /^(DRAPED|UNFOLD|BUILT|SETTING)|^  \w+ +\d+s$/.test( l ) ) console.log( l ); };
	p.stdout.on( 'data', take );
	p.stderr.on( 'data', take );
	p.on( 'close', ( code ) => { if ( code ) console.error( out.trim().split( '\n' ).slice( - 14 ).join( '\n' ) ); done( code ); } );

} );
if ( args.includes( '--list' ) ) process.exit( await run( 'list' ) );
// Only what changes the cut or the fall of the cloth asks for a new drape.
const cut = [ 'stature', 'shoulders', 'hips', 'limbs', 'muscle', 'fat', 'neck', 'sheet' ], sizes = set.filter( ( s ) => cut.includes( s.split( '=' )[ 0 ] ) ).sort();
const h = crypto.createHash( 'sha1' ).update( sizes.join( ' ' ) );
for ( const f of [ 'cloth', 'garment', 'body', 'skeleton' ] ) h.update( fs.readFileSync( `tools/gen/human/${f}.py` ) );
const dir = `.cache/human/${h.digest( 'hex' ).slice( 0, 12 )}`;
fs.mkdirSync( dir, { recursive: true } );
const todo = [ 'hoodie stand', 'hoodie elbows', 'joggers stand', 'joggers knees' ].filter( ( d ) => force || ! fs.existsSync( `${dir}/${d.replace( ' ', '_' )}.npz` ) );
if ( todo.length ) console.log( `Draping the clothes (${todo.length} at once)` );
const codes = await Promise.all( todo.map( ( d ) => run( 'drape', ...d.split( ' ' ), `${dir}/${d.replace( ' ', '_' )}.npz`, ...set ) ) );
if ( codes.some( Boolean ) ) process.exit( 1 );
console.log( `Building ${name}` );
const failed = await run( 'build', name, dir, ...set );
// The movement studio offers everyone who has been built.
const out = 'public/gen/human';
if ( ! failed ) fs.writeFileSync( `${out}/people.json`, JSON.stringify( fs.readdirSync( out ).filter( ( f ) => f.endsWith( '.glb' ) ).map( ( f ) => f.slice( 0, - 4 ) ).sort( ( a, b ) => ( b === 'runner' ) - ( a === 'runner' ) || a.localeCompare( b ) ) ) );
if ( ! failed ) await new Promise( ( done ) => spawn( process.execPath, [ 'tools/lighter.mjs', name ], { stdio: 'inherit' } ).on( 'close', done ) );
process.exit( failed );
