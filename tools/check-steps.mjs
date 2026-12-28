// Is every step smooth, also in slow motion? Follows both legs through many strides at 272 frames per second (the trailer's slowest shot) and looks for what the eye takes for a stutter:
//   dip   the foot swings forward, slows down and speeds up again: greatest loss of forward speed on the way, in percent
//   back  the knee bends, straightens a little and bends again (or the other way round): degrees
//   snap  the greatest change of speed of the ankle joint from one frame to the next while the foot is in the air or leaving the ground, in m/s
//   land  the same in the frames around the touchdown
// node tools/check-steps.mjs [--name=runner] [--speeds=13,19] [--trace=13]
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { allocateMotion, SWING } from '../src/character/motionData.js';
import { resetMotion, updateMotion } from '../src/character/motionLogic.js';
import { createRig } from '../src/character/rig.js';
import { allocateBodies } from '../src/sim/gameData.js';
import { L } from '../src/character/channels.js';

const DEG = 180 / Math.PI, dt = .22 / 60;
export const person = ( name ) => { const b = fs.readFileSync( `public/gen/human/${name}.glb` ); return JSON.parse( b.subarray( 20, 20 + b.readUInt32LE( 12 ) ).toString() ).scenes[ 0 ].extras; };

export function follow( data, speed, secs = 3.2, warm = 1.2 ) {

	const rig = createRig( data ), m = resetMotion( allocateMotion( rig ) ), S = allocateBodies( 1 ), l = m.legs, rows = [ [], [] ];
	S.vz[ 0 ] = - speed;
	for ( let f = 0; f * dt < secs; f ++ ) {

		S.z[ 0 ] -= speed * dt;
		updateMotion( m, dt, S, 0 );
		if ( f * dt >= warm ) for ( let s = 0; s < 2; s ++ ) { const a = l.a[ s ], j = rig.side[ s ].foot * 3; rows[ s ].push( { t: f * dt, air: l.mode[ s ] === SWING, u: l.u[ s ], age: l.age[ s ], y: rig.P[ j + 1 ], z: rig.P[ j + 2 ], x: rig.P[ j ], hip: a[ L.hip ] * DEG, knee: a[ L.knee ] * DEG, ankle: a[ L.ankle ] * DEG, toe: a[ L.toe ] * DEG, pitch: l.pitch[ s ] * DEG } ); }

	}
	return rows;

}

export function judge( rows ) {

	const out = { dip: 0, back: 0, snap: 0, snapAt: 0, land: 0, knee: 0, lift: 0 };
	for ( const r of rows ) {

		for ( let i = 1; i < r.length - 1; i ++ ) {

			const a = Math.hypot( r[ i + 1 ].y - 2 * r[ i ].y + r[ i - 1 ].y, r[ i + 1 ].z - 2 * r[ i ].z + r[ i - 1 ].z ) / dt, near = r.slice( Math.max( 0, i - 2 ), i + 4 ).some( ( q, k, l ) => k && ! q.air && l[ k - 1 ].air );
			if ( near ) out.land = Math.max( out.land, a );
			else if ( a > out.snap && ( r[ i ].air || r[ i ].age > .03 ) ) { out.snap = a; out.snapAt = r[ i ].air ? r[ i ].u : - r[ i ].age; }

		}
		// Whole swings only.
		for ( let i = 1; i < r.length; i ++ ) {

			if ( ! r[ i ].air || r[ i - 1 ].air ) continue;
			let e = i; while ( e < r.length && r[ e ].air ) e ++;
			if ( e === r.length ) break;
			const w = r.slice( i, e ), v = w.slice( 1 ).map( ( q, k ) => ( w[ k ].z - q.z ) / dt ), after = v.slice();
			// Between two bursts of speed, whichever is the faster.
			for ( let k = v.length - 2; k >= 0; k -- ) after[ k ] = Math.max( after[ k ], after[ k + 1 ] );
			for ( let k = 0, high = 0; k < v.length; k ++ ) { high = Math.max( high, v[ k ] ); const least = Math.min( high, after[ k ] ); if ( least > .8 ) out.dip = Math.max( out.dip, 100 * ( least - v[ k ] ) / least ); }
			const peak = w.reduce( ( a, q, k ) => q.knee > w[ a ].knee ? k : a, 0 );
			let ext = w[ 0 ].knee;
			for ( let k = 0; k < w.length * .93; k ++ ) { if ( k === peak ) ext = w[ k ].knee; out.back = Math.max( out.back, k < peak ? ext - w[ k ].knee : w[ k ].knee - ext ); ext = k < peak ? Math.max( ext, w[ k ].knee ) : Math.min( ext, w[ k ].knee ); }
			out.knee = Math.max( out.knee, w[ peak ].knee ); out.lift = Math.max( out.lift, ...w.map( ( q ) => q.y ) );

		}

	}
	return out;

}

if ( import.meta.url === pathToFileURL( process.argv[ 1 ] ).href ) {

	const arg = ( k, d ) => { const a = process.argv.find( ( v ) => v.startsWith( `--${k}=` ) ); return a ? a.slice( k.length + 3 ) : d; }, trace = + arg( 'trace', 0 ), data = person( arg( 'name', 'runner' ) );
	if ( trace ) { const r = follow( data, trace, 2.4 )[ 1 ], i0 = r.findIndex( ( q, i ) => i && q.air && ! r[ i - 1 ].air ) - 8; r.slice( Math.max( i0, 1 ), i0 + 125 ).forEach( ( q, i ) => { const p = r[ i0 + i - 1 ] ?? q; console.log( q.air ? 'air   ' + q.u.toFixed( 2 ) : 'ground' + q.age.toFixed( 3 ).slice( 1 ), 'y', q.y.toFixed( 3 ), 'z', q.z.toFixed( 3 ), 'dy', ( ( q.y - p.y ) * 1000 ).toFixed( 1 ).padStart( 6 ), 'dz', ( ( q.z - p.z ) * 1000 ).toFixed( 1 ).padStart( 6 ), ...[ 'hip', 'knee', 'ankle', 'toe', 'pitch' ].map( ( k ) => k + q[ k ].toFixed( 1 ).padStart( 7 ) ) ); } ); process.exit(); }
	let bad = 0;
	for ( const v of arg( 'speeds', '1.4,3,5.5,7.5,9.5,11,13,16,19' ).split( ',' ).map( Number ) ) {

		const q = judge( follow( data, v ) ), lim = [];
		if ( v > 2.5 && q.dip > 25 ) lim.push( 'DIP' );
		if ( q.back > 2.4 ) lim.push( 'KNEE GOES BACK' );
		if ( q.snap > 2 + .25 * v ) lim.push( 'SNAP' );
		// Nobody can swing a foot back at 16 metres a second: at the game's highest speeds the ground takes it along with a jolt.
		if ( v < 14 && q.land > 2 + .3 * v ) lim.push( 'LANDING' );
		bad += lim.length;
		console.log( `${String( v ).padStart( 4 )} m/s  dip ${q.dip.toFixed( 0 ).padStart( 3 )}%  back ${q.back.toFixed( 1 ).padStart( 4 )}  snap ${q.snap.toFixed( 2 )} (${q.snapAt < 0 ? `ground ${( - q.snapAt ).toFixed( 3 )} s` : 'air ' + q.snapAt.toFixed( 2 )})  land ${q.land.toFixed( 2 )}  knee ${q.knee.toFixed( 0 )}  ankle up to ${( q.lift * 100 ).toFixed( 0 )} cm  ${lim.join( ', ' )}` );

	}
	console.log( bad ? `${bad} to look at` : 'all ok' );
	process.exit( bad ? 1 : 0 );

}
