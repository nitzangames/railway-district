// Looks for knee and hip timing with which the foot swings through in one go, for one row of the table in gait.js. Prints values; it changes nothing.
// node tools/tune-steps.mjs --speed=14 [--secs=40]
import { follow, judge, person } from './check-steps.mjs';
import { TABLE, AT, KEYS, G } from '../src/character/gait.js';
const arg = ( k, d ) => { const a = process.argv.find( ( v ) => v.startsWith( `--${k}=` ) ); return a ? + a.slice( k.length + 3 ) : d; };
const speed = arg( 'speed', 14 ), row = AT.indexOf( speed ) * KEYS.length, people = [ 'runner', 'watchman', 'courier' ].map( person ), end = Date.now() + 1000 * arg( 'secs', 40 );
if ( row < 0 ) throw new Error( `no row for ${speed}; there are ${AT}` );
// What runners do: greatest knee bend in the air by speed.
const want = [ [ 3, 90 ], [ 4.2, 100 ], [ 5.6, 109 ], [ 7.2, 117 ], [ 9, 123 ], [ 11, 126 ], [ 30, 128 ] ], i = want.findIndex( ( w ) => w[ 0 ] >= speed ), bend = i ? want[ i - 1 ][ 1 ] + ( want[ i ][ 1 ] - want[ i - 1 ][ 1 ] ) * ( speed - want[ i - 1 ][ 0 ] ) / ( want[ i ][ 0 ] - want[ i - 1 ][ 0 ] ) : want[ 0 ][ 1 ];
const keys = [ [ 'kneeUp', 70, 134, 5 ], [ 'kneeUpAt', .26, .5, .03 ], [ 'kneeMid', 50, 115, 6 ], [ 'kneeMidAt', .52, .76, .03 ], [ 'hipUpAt', .56, .84, .03 ] ];
// All speeds stay near one way of running, or a person changes style as they speed up. The heel comes up this high, in metres.
const like = keys.map( ( [ k ] ) => TABLE[ row + G[ k ] ] ), high = Math.min( .54, .42 + .012 * speed ), set = ( v ) => keys.forEach( ( [ k ], n ) => { TABLE[ row + G[ k ] ] = v[ n ]; } ), first = keys.map( ( [ k ] ) => TABLE[ row + G[ k ] ] );
const one = ( v, data ) => {

	const r = follow( data, speed, 1.75, .85 ), q = judge( r );
	// Evenness of the way through the air: how fast the acceleration changes, foot against body.
	let rough = 0, n = 0;
	for ( const l of r ) for ( let i = 2; i < l.length - 1; i ++ ) if ( l[ i - 2 ].air && l[ i + 1 ].air && l[ i ].u > .12 && l[ i ].u < .9 ) { rough += ( l[ i + 1 ].z - 3 * l[ i ].z + 3 * l[ i - 1 ].z - l[ i - 2 ].z ) ** 2 + ( l[ i + 1 ].y - 3 * l[ i ].y + 3 * l[ i - 1 ].y - l[ i - 2 ].y ) ** 2; n ++; }
	return [ q.dip + 6 * q.back + 2.5 * Math.max( 0, Math.abs( q.knee - bend ) - 3 ) + 9e3 * Math.sqrt( rough / Math.max( n, 1 ) ) + 250 * Math.max( 0, high - q.lift ) + 1.2 * v.reduce( ( a, x, n ) => a + ( ( x - like[ n ] ) / keys[ n ][ 3 ] ) ** 2, 0 ) / 5, q ];

};
// The worst of the three bodies counts most.
const cost = ( v ) => { set( v ); const all = people.map( ( d ) => one( v, d ) ).sort( ( a, b ) => b[ 0 ] - a[ 0 ] ); return [ all[ 0 ][ 0 ] + .25 * ( all[ 1 ][ 0 ] + all[ 2 ][ 0 ] ), all[ 0 ][ 1 ] ]; };
let [ low, q ] = cost( first ), tries = 0, size = 1, best;
console.log( `${speed} m/s before: ${low.toFixed( 1 )}, dip ${q.dip.toFixed( 0 )}%, knee ${q.knee.toFixed( 0 )}` );
[ low, q ] = cost( best = like );
let seed = 7; const rnd = () => ( seed = seed * 16807 % 2147483647 ) / 2147483647, bell = () => rnd() + rnd() + rnd() - 1.5;
while ( Date.now() < end ) {

	const v = best.map( ( x, n ) => Math.min( keys[ n ][ 2 ], Math.max( keys[ n ][ 1 ], x + bell() * keys[ n ][ 3 ] * size * 2 ) ) ), [ c, p ] = cost( v );
	tries ++;
	if ( c < low ) { low = c; best = v; q = p; size = Math.min( 1.5, size * 1.3 ); } else size = Math.max( .08, size * .985 );

}
console.log( `${speed} m/s after:  ${low.toFixed( 1 )}, dip ${q.dip.toFixed( 0 )}%, knee ${q.knee.toFixed( 0 )}, ankle up to ${( q.lift * 100 ).toFixed( 0 )} cm (${tries} tries): ${keys.map( ( [ k ], n ) => `${k} ${best[ n ].toFixed( best[ n ] < 2 ? 3 : 1 )}` ).join( ', ' )}` );
