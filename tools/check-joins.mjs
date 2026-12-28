// Do buildings of neighbouring stretches stand inside each other? Looks at every join the route can make. node tools/check-joins.mjs
import { KINDS, LENGTH, buildSegment } from '../src/world/segments.js';
import { allocateGameData } from '../src/sim/gameData.js';
import { startRoute, stretchAt } from '../src/sim/routeLogic.js';
const WIDE = [ 21, 18, 16, 24, 26, 22, 19, 22 ], DEEP = [ 15, 16, 13, 16, 24, 18, 14, 15 ], joins = new Set(), gd = allocateGameData();
for ( let seed = 1; seed <= 400; seed ++ ) { startRoute( gd, seed ); for ( let n = 0; n < 40; n ++ ) joins.add( KINDS[ stretchAt( gd, n ) ] + '>' + KINDS[ stretchAt( gd, n + 1 ) ] ); }
/** Footprint of a building that faces the line, as [ x0, x1, z0, z1 ]; its front stands where it is placed. */
const plan = ( kind, dz ) => buildSegment( kind ).filter( ( o ) => /^city\d$/.test( o.a ) ).map( ( o ) => { const i = + o.a[ 4 ], k = o.k ?? 1, s = Math.sign( o.p[ 0 ] ), x = Math.abs( o.p[ 0 ] ); return { a: o.a, z: o.p[ 2 ], s, x0: x, x1: x + DEEP[ i ] * k, z0: o.p[ 2 ] - WIDE[ i ] * k / 2 + dz, z1: o.p[ 2 ] + WIDE[ i ] * k / 2 + dz }; } );
let bad = 0;
const look = ( A, B, what ) => { for ( const a of A ) for ( const b of B ) { if ( a === b || a.s !== b.s ) continue; const z = Math.min( a.z1, b.z1 ) - Math.max( a.z0, b.z0 ), x = Math.min( a.x1, b.x1 ) - Math.max( a.x0, b.x0 ); if ( z > .02 && x > .02 ) { bad ++; console.log( `${what}: ${a.a} (${a.z}) and ${b.a} (${b.z}) ${a.s < 0 ? 'left' : 'right'}, ${z.toFixed( 1 )} m of front, ${Math.abs( a.x0 - b.x0 ) < .05 ? 'IN ONE PLANE' : Math.abs( a.x0 - b.x0 ).toFixed( 1 ) + ' m apart'}` ); } } };
for ( const k of KINDS ) { const P = plan( k, 0 ); look( P, P.filter( ( _, i ) => i >= 0 ), 'within ' + k ); }
for ( const j of [ ...joins ].sort() ) { const [ a, b ] = j.split( '>' ); look( plan( a, 0 ), plan( b, - LENGTH ), j ); }
console.log( `${joins.size} joins, ${bad} pairs of buildings inside each other` );
process.exit( bad ? 1 : 0 );
