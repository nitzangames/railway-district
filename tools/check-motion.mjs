// Numbers for how a person moves: feet that slip, joints past their limits, jumps between frames. node tools/check-motion.mjs [--name=runner] [--trace=speed]
import fs from 'node:fs';
import { allocateMotion, STANCE } from '../src/character/motionData.js';
import { clearance, resetMotion, updateMotion } from '../src/character/motionLogic.js';
import { createRig } from '../src/character/rig.js';
import { ACT, allocateBodies } from '../src/sim/gameData.js';
import { LEGS } from '../src/sim/balance.js';
import { fall, hold, jump, placeBody, rise, slide, stumble, updateBody, vault } from '../src/sim/bodyLogic.js';
import { L } from '../src/character/channels.js';
import { LIMIT } from '../src/character/gait.js';

const arg = ( k, d ) => { const a = process.argv.find( ( v ) => v.startsWith( `--${k}=` ) ); return a ? a.slice( k.length + 3 ) : d; };
const buf = fs.readFileSync( `public/gen/human/${arg( 'name', 'runner' )}.glb` ), json = JSON.parse( buf.subarray( 20, 20 + buf.readUInt32LE( 12 ) ).toString() );
const data = json.scenes[ 0 ].extras, DEG = 180 / Math.PI, FPS = + arg( 'fps', 60 );

/** Run a script of actions and measure. script: [ [ time, fn( bodies ) ], ... ] */
export function measure( name, secs, script, { ground = () => 0, warm = .9, allow = {} } = {} ) {

	const rig = createRig( data ), m = resetMotion( allocateMotion( rig, ground ) ), S = allocateBodies( 1 ), floor = ( world, b, x, z, y ) => ground( x, z, y ), dt = 1 / FPS, n = rig.count;
	const last = new Float64Array( n * 3 ), lastV = new Float64Array( n * 3 ), sole = [ null, null ];
	const out = { slip: 0, dig: 0, hover: 0, knee: [ 999, - 999 ], hip: [ 999, - 999 ], ankle: [ 999, - 999 ], jerk: 0, jerkAt: '', jump: 0, stretch: 0, head: [ 9, - 9 ], bad: 0 }, rows = [];
	placeBody( S, 0, 0, ground( 0, 0 ), 0 );
	let next = 0, prevPitch = [ 0, 0 ];
	for ( let f = 0; f * dt < secs; f ++ ) {

		const t = f * dt;
		while ( next < script.length && script[ next ][ 0 ] <= t ) script[ next ++ ][ 1 ]( S );
		updateBody( S, 0, LEGS, dt, floor );
		m.stretched = false;
		updateMotion( m, dt, S, 0 );
		if ( m.stretched && t >= warm ) out.stretch ++;
		out.drop = Math.max( out.drop ?? 0, t >= warm ? m.drop ?? 0 : 0 );
		for ( let i = 0; i < n * 3; i ++ ) if ( ! Number.isFinite( rig.P[ i ] ) ) out.bad ++;
		for ( let s = 0; s < 2; s ++ ) {

			const leg = m.legs, mode = leg.mode[ s ], age = leg.age[ s ], pitch = leg.pitch[ s ], b = rig.side[ s ], up = pitch > .001;
			// The point the foot turns about must not move over the ground.
			const j = up ? b.foot : b.toe, w = [ S.x[ 0 ] + rig.P[ j * 3 ], rig.P[ j * 3 + 1 ], S.z[ 0 ] + rig.P[ j * 3 + 2 ] ];
			if ( mode === STANCE && ! up && ! prevPitch[ s ] && sole[ s ] ) { const d = Math.hypot( w[ 0 ] - sole[ s ][ 0 ], w[ 2 ] - sole[ s ][ 2 ] ); if ( age > dt * 1.5 && d > out.slip ) { out.slip = d; out.slipAt = t.toFixed( 2 ); } }
			sole[ s ] = mode === STANCE && - pitch * DEG < 49 ? w : null;
			prevPitch[ s ] = up;
			const h = clearance( m, s, S, 0 );
			if ( t >= warm && mode !== STANCE ) out.dig = Math.min( out.dig, h );
			if ( mode === STANCE && age > .05 ) out.hover = Math.max( out.hover, h );
			if ( t >= warm ) for ( const [ k, c ] of [ [ 'knee', L.knee ], [ 'hip', L.hip ], [ 'ankle', L.ankle ] ] ) { const v = leg.a[ s ][ c ] * DEG; out[ k ][ 0 ] = Math.min( out[ k ][ 0 ], v ); out[ k ][ 1 ] = Math.max( out[ k ][ 1 ], v ); }

		}
		// Seen from behind, the legs must pass side by side: ankles across the body, right minus left.
		if ( t >= warm ) { const a = rig.side[ 0 ].foot * 3, b = rig.side[ 1 ].foot * 3, y = S.yaw[ 0 ]; out.apart = Math.min( out.apart ?? 9, ( rig.P[ a ] - rig.P[ b ] ) * Math.cos( y ) - ( rig.P[ a + 2 ] - rig.P[ b + 2 ] ) * Math.sin( y ) ); }
		if ( f > 1 ) for ( let i = 0; i < n; i ++ ) {

			const v = [ 0, 1, 2 ].map( ( k ) => ( rig.P[ i * 3 + k ] - last[ i * 3 + k ] ) / dt ), a = Math.hypot( ...v.map( ( x, k ) => x - lastV[ i * 3 + k ] ) ) / dt;
			if ( f > 2 && t >= warm && a > out.jerk && ! /1_|2_|3_/.test( rig.names[ i ] ) ) { out.jerk = a; out.jerkAt = `${rig.names[ i ]} ${t.toFixed( 2 )}s`; }
			v.forEach( ( x, k ) => { lastV[ i * 3 + k ] = x; } );

		}
		// The supporting hand lies on the obstacle while the body passes over it, and both feet clear it.
		if ( S.act[ 0 ] === ACT.VAULT ) {

			const u = S.t[ 0 ] / S.span[ 0 ], y = ( b ) => rig.P[ rig.id[ b ] * 3 + 1 ] - S.py[ 0 ], z = ( b ) => S.z[ 0 ] + rig.P[ rig.id[ b ] * 3 + 2 ] - S.pz[ 0 ];
			if ( u > .27 && u < .40 ) out.hand = Math.max( out.hand ?? 0, Math.min( ...[ 'r', 'l' ].map( ( q ) => Math.abs( ( y( 'hand_' + q ) + y( 'middle1_' + q ) ) / 2 - .02 ) ) ) );
			for ( const b of [ 'toe_r', 'toe_l', 'foot_r', 'foot_l' ] ) if ( Math.abs( z( b ) + .10 ) < .12 ) out.clear = Math.min( out.clear ?? 9, y( b ) );

		}
		last.set( rig.P );
		const head = rig.P[ rig.id.head * 3 + 1 ] - S.y[ 0 ];
		if ( t >= warm ) out.head = [ Math.min( out.head[ 0 ], head ), Math.max( out.head[ 1 ], head ) ];
		if ( process.env.TRACE === name ) rows.push( [ t.toFixed( 3 ), m.phase.toFixed( 2 ), ...[ 0, 1 ].flatMap( ( s ) => [ 'STP'[ m.legs.mode[ s ] ], ( m.legs.a[ s ][ L.hip ] * DEG ).toFixed( 0 ), ( m.legs.a[ s ][ L.knee ] * DEG ).toFixed( 0 ), ( m.legs.a[ s ][ L.ankle ] * DEG ).toFixed( 0 ), ( m.legs.pitch[ s ] * DEG ).toFixed( 0 ), clearance( m, s, S, 0 ).toFixed( 3 ) ] ), rig.P[ rig.id.pelvis * 3 + 1 ].toFixed( 3 ) ].join( '\t' ) );

	}
	if ( rows.length ) console.log( rows.join( '\n' ) );
	const r = ( v ) => v.map( ( x ) => x.toFixed( 0 ) ).join( '..' ), lim = [];
	if ( out.slip > .005 ) lim.push( 'SLIP' );
	if ( out.dig < - .012 ) lim.push( 'DIG' );
	if ( out.knee[ 0 ] < LIMIT.knee[ 0 ] - .5 || out.knee[ 1 ] > LIMIT.knee[ 1 ] ) lim.push( 'KNEE' );
	if ( out.hip[ 0 ] < LIMIT.hip[ 0 ] - 3 || out.hip[ 1 ] > LIMIT.hip[ 1 ] ) lim.push( 'HIP' );
	if ( out.ankle[ 0 ] < LIMIT.ankle[ 0 ] - 2 || out.ankle[ 1 ] > LIMIT.ankle[ 1 ] + 2 ) lim.push( 'ANKLE' );
	if ( out.jerk > ( allow.jerk ?? 900 ) ) lim.push( 'JERK' );
	if ( out.hand > .07 ) lim.push( `HAND ${( out.hand * 100 ).toFixed( 0 )} cm off` );
	if ( out.clear < .035 ) lim.push( `FEET ${( out.clear * 100 ).toFixed( 0 )} cm over the obstacle` );
	if ( out.apart < ( allow.apart ?? - 9 ) ) lim.push( `LEGS ${( out.apart * 100 ).toFixed( 0 )} cm apart` );
	if ( out.bad ) lim.push( 'NAN' );
	console.log( `${name.padEnd( 12 )} slip ${( out.slip * 1000 ).toFixed( 1 ).padStart( 5 )} mm${out.slip > .005 ? ' @' + out.slipAt : ''}  dig ${( out.dig * 1000 ).toFixed( 0 ).padStart( 4 )}  hover ${( out.hover * 1000 ).toFixed( 0 ).padStart( 3 )}  knee ${r( out.knee ).padEnd( 8 )} hip ${r( out.hip ).padEnd( 8 )} ankle ${r( out.ankle ).padEnd( 8 )} head ${( ( out.head[ 1 ] - out.head[ 0 ] ) * 100 ).toFixed( 1 ).padStart( 5 )} cm  accel ${out.jerk.toFixed( 0 ).padStart( 5 )} (${out.jerkAt})  legs ${( out.apart * 100 ).toFixed( 0 )} cm  early lifts ${out.stretch} drop ${( out.drop * 100 ).toFixed( 1 )}  ${lim.length ? 'CHECK ' + lim.join( ' ' ) : 'ok'}` );
	return lim.length;

}

const at = ( v ) => ( S ) => { S.goal[ 0 ] = v; S.vz[ 0 ] = - v; };
let bad = 0;
bad += measure( 'stand', 6, [] );
for ( const [ n, v ] of [ [ 'stroll', .8 ], [ 'walk', 1.4 ], [ 'fast walk', 2.0 ], [ 'jog', 3 ], [ 'run', 5.5 ], [ 'fast run', 7.5 ], [ 'sprint', 9.5 ], [ 'game', 13 ], [ 'game, late', 19 ] ] ) bad += measure( n, 5, [ [ 0, at( v ) ] ], { warm: 1.5, allow: { apart: .10, jerk: v > 14 ? 1200 : 900 } } );	// a foot at 19 m/s stops harder
bad += measure( 'speed up', 8, [ [ .5, ( S ) => { S.goal[ 0 ] = 9.5; } ] ] );
bad += measure( 'slow down', 6, [ [ 0, at( 9 ) ], [ 1, ( S ) => { S.goal[ 0 ] = 0; } ] ] );
bad += measure( 'lanes', 5, [ [ 0, at( 7 ) ], [ 1, ( S ) => { S.lane[ 0 ] = 1.4; } ], [ 2, ( S ) => { S.lane[ 0 ] = - 1.4; } ], [ 3.2, ( S ) => { S.lane[ 0 ] = 0; } ] ], { allow: { stretch: 6 } } );
bad += measure( 'jump', 4, [ [ 0, at( 7 ) ], [ 1.13, ( S ) => jump( S, 0, LEGS ) ], [ 2.6, ( S ) => jump( S, 0, LEGS, .7 ) ] ], { allow: { jerk: 1400 } } );
bad += measure( 'slide', 4, [ [ 0, at( 7 ) ], [ 1.1, ( S ) => slide( S, 0, LEGS ) ] ], { allow: { jerk: 1400 } } );
bad += measure( 'vault', 4, [ [ 0, at( 6.5 ) ], [ 1.1, ( S ) => vault( S, 0, LEGS ) ] ], { allow: { jerk: 1400 } } );
bad += measure( 'stumble', 4, [ [ 0, at( 7 ) ], [ 1.1, ( S ) => stumble( S, 0, LEGS ) ] ], { allow: { jerk: 1200 } } );
bad += measure( 'fall, rise', 6, [ [ 0, at( 7 ) ], [ 1.1, ( S ) => fall( S, 0 ) ], [ 3.2, ( S ) => rise( S, 0, LEGS ) ] ], { allow: { jerk: 1600, stretch: 20 } } );
bad += measure( 'caught', 5, [ [ 0, at( 13 ) ], [ 1.1, ( S ) => hold( S, 0 ) ] ], { allow: { jerk: 1400, stretch: 20 } } );
bad += measure( 'caught late', 5, [ [ 0, at( 18 ) ], [ 1.1, ( S ) => hold( S, 0 ) ] ], { allow: { jerk: 1600, stretch: 20 } } );
bad += measure( 'slope', 5, [ [ 0, at( 5 ) ] ], { ground: ( x, z ) => .12 * Math.sin( z * .6 ), warm: 1 } );
console.log( bad ? `${bad} to look at` : 'all ok' );
