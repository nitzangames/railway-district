// Is a jump smooth from take-off to the first steps after it? Bodies move in fixed steps, pictures come at any moment: this follows jumps at several speeds,
// heights and frame rates, on the level and from roof to roof, and looks for the frame in which something moves abruptly.
//   leg    a thigh or knee changes direction from one frame to the next: degrees, as jitter does
//   foot   the greatest change of speed of an ankle from one frame to the next against the hips, in m/s; behind it, what plain running at that speed has
//   hips   the same of the hips' height above the body's own path: they give when the ground comes up
// node tools/check-jumps.mjs [--name=runner] [--trace] [--only=n]
import { allocateMotion } from '../src/character/motionData.js';
import { resetMotion, updateMotion } from '../src/character/motionLogic.js';
import { createRig } from '../src/character/rig.js';
import { L } from '../src/character/channels.js';
import { ACT, allocateBodies } from '../src/sim/gameData.js';
import { blendBody, jump, placeBody, rememberBody, tickBody } from '../src/sim/bodyLogic.js';
import { BODY_LEGS } from '../src/sim/balance.js';
import { person } from './check-steps.mjs';

const DEG = 180 / Math.PI, arg = ( k, d ) => { const a = process.argv.find( ( v ) => v.startsWith( `--${k}=` ) ); return a ? a.slice( k.length + 3 ) : d; };
const LEGS = BODY_LEGS[ 0 ], h = LEGS.step;

/** roof: height of a roof that ends 1 m after the jump and starts again `gap` metres further on. rate: game seconds per picture. */
export function leap( data, { speed, height, rate, roof = 0, gap = 0, off = 0 } ) {

	const edge = - ( 1.3 * speed + 1 ), ground = ( z ) => roof && ( z > edge || z < edge - gap ) ? roof : 0;
	const rig = createRig( data ), m = resetMotion( allocateMotion( rig, ( x, z ) => ground( z ) ) ), now = allocateBodies( 1 ), was = allocateBodies( 1 ), S = allocateBodies( 1 ), rows = [], under = ( w, b, x, z ) => ground( z );
	placeBody( now, 0, 0, roof, 0 );
	now.goal[ 0 ] = speed; now.vz[ 0 ] = - speed;
	rememberBody( was, now, 0 );
	let rest = off * h, up = - 1, t = 0;
	while ( t < 1.3 + 2.6 ) {

		t += rate; rest += rate;
		while ( rest >= h ) { rest -= h; if ( up < 0 && now.z[ 0 ] < edge + 1 ) { up = t; jump( now, 0, LEGS, height ); } rememberBody( was, now, 0 ); tickBody( now, 0, LEGS, h, under, null ); }
		blendBody( S, was, now, 0, rest / h, h );
		updateMotion( m, rate, S, 0 );
		const P = rig.P, l = m.legs, i = rig.id.pelvis * 3;
		rows.push( { t: t - up, act: S.act[ 0 ], left: S.left[ 0 ], hips: P[ i + 1 ] - S.y[ 0 ], legs: [ 0, 1 ].map( ( s ) => ( { hip: l.a[ s ][ L.hip ] * DEG, knee: l.a[ s ][ L.knee ] * DEG, y: P[ rig.side[ s ].foot * 3 + 1 ] - P[ i + 1 ], z: P[ rig.side[ s ].foot * 3 + 2 ] - P[ i + 2 ], mode: l.mode[ s ], u: l.u[ s ], hip1: l.a1[ s ][ L.hip ] * DEG } ) ) } );
		if ( up < 0 ) rows.length = 0;

	}
	return rows;

}

const jerk = ( p, q, r, dt ) => Math.hypot( r.y - 2 * q.y + p.y, r.z - 2 * q.z + p.z ) / dt;

export function judge( rows, dt ) {

	const o = { run: 0, leg: 0, legAt: 0, foot: 0, footAt: 0, hips: 0, hipsAt: 0 };
	const down = rows.findIndex( ( r, i ) => i && r.act === ACT.RUN && rows[ i - 1 ].act === ACT.AIR );
	for ( let i = rows.findIndex( ( r ) => r.t > rows[ down ].t + .9 ); i < rows.length; i ++ ) for ( let s = 0; s < 2; s ++ ) o.run = Math.max( o.run, jerk( rows[ i - 2 ].legs[ s ], rows[ i - 1 ].legs[ s ], rows[ i ].legs[ s ], dt ) );
	for ( let i = 2; i < Math.min( rows.length, down + Math.ceil( .25 / dt ) ); i ++ ) {

		const [ a, b, c ] = [ rows[ i - 2 ], rows[ i - 1 ], rows[ i ] ], H = Math.abs( c.hips - 2 * b.hips + a.hips ) / dt;
		if ( H > o.hips ) { o.hips = H; o.hipsAt = b.t; }
		for ( let s = 0; s < 2; s ++ ) {

			const [ p, q, r ] = [ a.legs[ s ], b.legs[ s ], c.legs[ s ] ];
			if ( c.act === ACT.AIR && a.act === ACT.AIR ) for ( const k of [ 'hip', 'knee' ] ) { const d0 = q[ k ] - p[ k ], d1 = r[ k ] - q[ k ], j = d0 * d1 < 0 ? Math.min( Math.abs( d0 ), Math.abs( d1 ) ) : 0; if ( j > o.leg ) { o.leg = j; o.legAt = b.t; } }
			const F = jerk( p, q, r, dt );
			if ( F > o.foot ) { o.foot = F; o.footAt = b.t; }

		}

	}
	return o;

}

const data = person( arg( 'name', 'runner' ) ), CASES = [];
for ( const [ name, c ] of [ [ 'jump', { speed: 11, height: 1.62 } ], [ 'jump', { speed: 17, height: 1.62 } ], [ 'springs', { speed: 14, height: 4.6 } ], [ 'roof to roof', { speed: 14, height: 1.62, roof: 4, gap: 7 } ], [ 'roof, springs', { speed: 16, height: 2.5, roof: 4, gap: 12 } ], [ 'off a roof', { speed: 13, height: 1.62, roof: 4, gap: 99 } ] ] )
	for ( const rate of [ 1 / 60, 1 / 144, .005 ] ) CASES.push( { name, ...c, rate, off: .37 } );
let bad = 0;
const only = arg( 'only' );
for ( const [ n, c ] of CASES.entries() ) {

	if ( only !== undefined && + only !== n ) continue;
	const rows = leap( data, c ), q = judge( rows, c.rate ), lim = [];
	if ( process.argv.includes( '--trace' ) ) for ( const r of rows ) if ( r.t < 2 ) console.log( r.t.toFixed( 3 ), r.act, r.left.toFixed( 3 ), r.hips.toFixed( 3 ), ...r.legs.map( ( l ) => `| ${l.mode} ${l.u.toFixed( 3 )} hip ${l.hip.toFixed( 1 ).padStart( 6 )} to ${l.hip1.toFixed( 1 ).padStart( 6 )} knee ${l.knee.toFixed( 1 ).padStart( 6 )} z ${l.z.toFixed( 3 ).padStart( 6 )}` ) );
	if ( q.leg > Math.max( .6, 72 * c.rate ) ) lim.push( 'JITTER' );
	if ( q.foot > Math.max( 1.3 * q.run, 3 + .3 * c.speed, .75 * c.speed ) ) lim.push( 'FOOT JUMPS' );
	if ( q.hips > 3.2 ) lim.push( 'HIPS JUMP' );
	bad += lim.length;
	console.log( `${String( n ).padStart( 2 )} ${c.name.padEnd( 13 )} ${String( c.speed ).padStart( 2 )} m/s ${c.height} m, ${( 1 / c.rate ).toFixed( 0 ).padStart( 3 )} a second:  leg ${q.leg.toFixed( 1 ).padStart( 5 )} (${q.legAt.toFixed( 2 )} s)  foot ${q.foot.toFixed( 1 ).padStart( 5 )} (${q.footAt.toFixed( 2 )} s, running ${q.run.toFixed( 1 )})  hips ${q.hips.toFixed( 1 ).padStart( 4 )} (${q.hipsAt.toFixed( 2 )} s)  ${lim.join( ', ' )}` );

}
console.log( bad ? `${bad} to look at` : 'all ok' );
process.exit( bad ? 1 : 0 );
