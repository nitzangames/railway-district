// Writes the scene description the offline light bake consumes: placement, and per-material albedo/emission,
// both taken from the very same code the game runs. node tools/bake-inputs.mjs
import fs from 'node:fs';
globalThis.self = globalThis;
const THREE = await import( 'three/webgpu' );
const { createMaterials } = await import( '../src/render/materials.js' );
const { GIVolume, placeholderVolume } = await import( '../src/render/gi.js' );
const { buildLayout } = await import( '../src/world/layout.js' );
const { SEGMENTS, KINDS, LENGTH, buildSegment } = await import( '../src/world/segments.js' );
const { CAMERAS } = await import( '../src/cameras.js' );
const T = new THREE.Texture(), S = new Proxy( {}, { get: ( _, name ) => ( { name, metres: 1, color: T, normal: T, rough: T } ) } );
const sun = new THREE.DirectionalLight( 0xffffff, 1 );
sun.position.set( 1, 1, 1 );
const { lib } = createMaterials( S, T, { gi: new GIVolume( placeholderVolume(), T ), sun } );
const materials = Object.fromEntries( Object.entries( lib ).map( ( [ k, m ] ) => [ k, m.userData.bake ?? null ] ) );
// What is picked up on the way is no part of the scenery and gives no light to it.
const missing = Object.keys( materials ).filter( k => ! materials[ k ] && ! [ 'coinface', 'signface' ].includes( k ) );
for ( const k in materials ) if ( ! materials[ k ] && ! missing.includes( k ) ) delete materials[ k ];
if ( missing.length ) { console.error( 'no bake data for', missing.join( ' ' ) ); process.exit( 1 ); }
// Each stretch with the ones it is usually found between.
const at = ( kind, dz ) => buildSegment( kind ).map( ( i ) => ( { ...i, p: [ i.p[ 0 ], i.p[ 1 ], i.p[ 2 ] + dz ] } ) );
const segments = Object.fromEntries( KINDS.map( ( k ) => [ k, [ ...at( k, 0 ), ...at( SEGMENTS[ k ].around[ 0 ], LENGTH ), ...at( SEGMENTS[ k ].around[ 1 ], - LENGTH ) ] ] ) );
fs.mkdirSync( 'shots', { recursive: true } );
fs.writeFileSync( 'shots/bake-inputs.json', JSON.stringify( { layout: buildLayout(), segments, materials, cameras: CAMERAS } ) );
console.log( Object.keys( materials ).length, 'materials' );
