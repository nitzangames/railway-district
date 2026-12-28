// A person's bones at run time. Angles are counted from standing straight, arms hanging, in axes fixed to the ground: X to the right, Y up, facing -Z.
// Data comes with the model (tools/gen/human), so any person made by the generator moves with the same code.
import { mul, turn, axis, fromColumns, clamp } from './quat.js';

export const SIDE = [ 'r', 'l' ], SIGN = [ 1, - 1 ];
const FINGERS = [ 'thumb', 'index', 'middle', 'ring', 'little' ];

/** Everything about the bones as plain data: fixed measures of the body, and where the joints are now. */
export function createRig( data ) {

	const B = data.bones, n = B.length, f = ( k ) => new Float64Array( n * k ), id = Object.fromEntries( B.map( ( b, i ) => [ b.name, i ] ) );
	const rig = {
		count: n, names: B.map( ( b ) => b.name ), id,
		parent: Int16Array.from( B, ( b ) => b.parent ),
		N: Float64Array.from( B.flatMap( ( b ) => b.neutral ) ),			// joints, standing straight
		J: Float64Array.from( B.flatMap( ( b ) => b.rest ) ),				// joints as modelled
		off: f( 3 ),														// from the parent's joint
		R0: f( 4 ),															// modelled -> neutral
		q: f( 4 ), Q: f( 4 ), P: f( 3 ),									// turn of each bone against its parent, and against the ground; joints, from the person's root
		skin: f( 4 ),														// what the skin follows; differs where a limb twists
		root: new Float64Array( 3 ),
		twist: new Float64Array( 6 ),										// upper arm, forearm, thigh; right then left
		side: SIDE.map( ( s ) => ( {
			clavicle: id[ 'clavicle_' + s ], upperarm: id[ 'upperarm_' + s ], forearm: id[ 'forearm_' + s ], hand: id[ 'hand_' + s ], upperTwist: id[ `upperarm_twist_${s}` ], foreTwist: id[ `forearm_twist_${s}` ],
			thigh: id[ 'thigh_' + s ], shin: id[ 'shin_' + s ], foot: id[ 'foot_' + s ], toe: id[ 'toe_' + s ], thighTwist: id[ `thigh_twist_${s}` ], cord: id[ 'cord_' + s ] ?? - 1,
			fingers: FINGERS.map( ( f ) => ( { bones: [ 1, 2, 3 ].map( ( i ) => id[ `${f}${i}_${s}` ] ), axis: data.fingers[ `${f}_${s}` ] } ) )
		} ) ),
		heel: SIDE.map( ( s ) => data.points[ 'heel_' + s ] ), tip: SIDE.map( ( s ) => data.points[ 'toe_tip_' + s ] ),
		k: data.scale, stature: data.stature,
		ankle: 0, hip: 0, legs: null, arms: null
	};
	const { N, off, parent, side } = rig, s = side[ 0 ];
	for ( let i = 0; i < n; i ++ ) {

		const p = parent[ i ], t = B[ i ].turn;
		for ( let k = 0; k < 3; k ++ ) off[ i * 3 + k ] = N[ i * 3 + k ] - ( p < 0 ? 0 : N[ p * 3 + k ] );
		fromColumns( rig.R0, i * 4, t[ 0 ], t[ 3 ], t[ 6 ], t[ 1 ], t[ 4 ], t[ 7 ], t[ 2 ], t[ 5 ], t[ 8 ] );
		rig.q[ i * 4 + 3 ] = 1;

	}
	rig.ankle = N[ s.foot * 3 + 1 ];
	rig.hip = N[ s.thigh * 3 + 1 ];
	rig.legs = limb( rig, s.shin, s.foot, - 1 );
	rig.arms = limb( rig, s.forearm, s.hand, 1 );
	return rig;

}

/** Joints and world turns from `q` and the pelvis position, for bones from..to. */
export function forward( rig, from = 0, to = rig.count ) {

	const { parent, off, q, Q, P, root } = rig;
	for ( let i = from; i < to; i ++ ) {

		const p = parent[ i ];
		if ( p < 0 ) { for ( let k = 0; k < 4; k ++ ) Q[ i * 4 + k ] = q[ i * 4 + k ]; for ( let k = 0; k < 3; k ++ ) P[ i * 3 + k ] = root[ k ]; continue; }
		mul( Q, i * 4, Q, p * 4, q, i * 4 );
		turn( P, i * 3, Q, p * 4, off, i * 3 );
		P[ i * 3 ] += P[ p * 3 ]; P[ i * 3 + 1 ] += P[ p * 3 + 1 ]; P[ i * 3 + 2 ] += P[ p * 3 + 2 ];

	}

}

/** The same for a single bone, and for the hips and what stands on them. */
export const one = ( rig, i ) => forward( rig, i, i + 1 );
export function spine( rig ) { const { id } = rig; one( rig, id.pelvis ); one( rig, id.spine1 ); one( rig, id.spine2 ); one( rig, id.chest ); }

/** One 4x4 per bone (column-major) that carries modelled points to where they are now. */
export function matrices( rig, out ) {

	const { Q, P, J, R0, skin, side, twist } = rig;
	skin.set( Q );
	// Skin near the shoulder and hip turns only part of the way with a limb that twists about its own length; near the wrist all of it.
	for ( let s = 0; s < 2; s ++ ) {

		const b = side[ s ];
		untwist( skin, b.upperarm, - .72 * twist[ s ] );
		untwist( skin, b.thigh, - .70 * twist[ 4 + s ] );
		untwist( skin, b.foreTwist, .55 * twist[ 2 + s ] );

	}
	for ( let i = 0; i < rig.count; i ++ ) {

		mul( T, 0, skin, i * 4, R0, i * 4 );
		const x = T[ 0 ], y = T[ 1 ], z = T[ 2 ], w = T[ 3 ], o = i * 16, a = J[ i * 3 ], b = J[ i * 3 + 1 ], c = J[ i * 3 + 2 ];
		const m0 = 1 - 2 * ( y * y + z * z ), m1 = 2 * ( x * y + w * z ), m2 = 2 * ( x * z - w * y ), m4 = 2 * ( x * y - w * z ), m5 = 1 - 2 * ( x * x + z * z ), m6 = 2 * ( y * z + w * x ), m8 = 2 * ( x * z + w * y ), m9 = 2 * ( y * z - w * x ), m10 = 1 - 2 * ( x * x + y * y );
		out[ o ] = m0; out[ o + 1 ] = m1; out[ o + 2 ] = m2; out[ o + 3 ] = 0; out[ o + 4 ] = m4; out[ o + 5 ] = m5; out[ o + 6 ] = m6; out[ o + 7 ] = 0; out[ o + 8 ] = m8; out[ o + 9 ] = m9; out[ o + 10 ] = m10; out[ o + 11 ] = 0;
		out[ o + 12 ] = P[ i * 3 ] - ( m0 * a + m4 * b + m8 * c ); out[ o + 13 ] = P[ i * 3 + 1 ] - ( m1 * a + m5 * b + m9 * c ); out[ o + 14 ] = P[ i * 3 + 2 ] - ( m2 * a + m6 * b + m10 * c ); out[ o + 15 ] = 1;

	}

}

/**
 * Two-bone reach. chain: `legs` or `arms`. d: from the limb's root joint to its end, in the parent bone's axes. (hx hy hz): which way the hinge points.
 * Writes the turn of the upper bone to o at i and returns the hinge angle. The bend never passes straight.
 */
export function reachFor( o, i, chain, s, dx, dy, dz, hx, hy, hz ) {

	const { a, b, sign, P, Qz, phase, far, near } = chain, m = SIGN[ s ];
	let L = Math.hypot( dx, dy, dz );
	const l = clamp( L, near, far );
	L = Math.max( L, 1e-6 );
	dx /= L; dy /= L; dz /= L;
	const k = ( l * l - chain.sum ) / 2 - a[ 0 ] * b[ 0 ];
	const t = phase + sign * Math.acos( clamp( k / Math.hypot( P, Qz ), - 1, 1 ) ), c = Math.cos( t ), n = Math.sin( t );
	// Root to end with the hinge bent like that, unrotated.
	const rx = m * ( a[ 0 ] + b[ 0 ] ), ry = a[ 1 ] + b[ 1 ] * c - b[ 2 ] * n, rz = a[ 2 ] + b[ 1 ] * n + b[ 2 ] * c, rl = Math.hypot( rx, ry, rz );
	frame( F0, rx / rl, ry / rl, rz / rl, 1, 0, 0 );
	frame( F1, dx, dy, dz, hx, hy, hz );
	// F1 * transpose( F0 )
	fromColumns( o, i, back( 0, 0 ), back( 1, 0 ), back( 2, 0 ), back( 0, 1 ), back( 1, 1 ), back( 2, 1 ), back( 0, 2 ), back( 1, 2 ), back( 2, 2 ) );
	return t;

}


const T = new Float64Array( 4 ), U = new Float64Array( 4 ), F0 = new Float64Array( 9 ), F1 = new Float64Array( 9 );

/** An entry of F1 * transpose( F0 ). */
const back = ( r, q ) => F1[ r ] * F0[ q ] + F1[ 3 + r ] * F0[ 3 + q ] + F1[ 6 + r ] * F0[ 6 + q ];

function untwist( Q, b, a ) {

	axis( U, 0, 0, 1, 0, a );
	mul( Q, b * 4, Q, b * 4, U, 0 );

}

function limb( rig, mid, end, sign ) {

	const a = rig.off.slice( mid * 3, mid * 3 + 3 ), b = rig.off.slice( end * 3, end * 3 + 3 ), len = ( v ) => Math.hypot( ...v );
	const P = a[ 1 ] * b[ 1 ] + a[ 2 ] * b[ 2 ], Qz = a[ 2 ] * b[ 1 ] - a[ 1 ] * b[ 2 ];
	return { a, b, l1: len( a ), l2: len( b ), sign, P, Qz, phase: Math.atan2( Qz, P ), sum: len( a ) ** 2 + len( b ) ** 2, far: ( len( a ) + len( b ) ) * .9985, near: ( len( a ) + len( b ) ) * .28 };

}

/** Columns: along the limb, the hinge squared up to it, and their cross product. */
function frame( o, x, y, z, hx, hy, hz ) {

	const d = hx * x + hy * y + hz * z;
	hx -= d * x; hy -= d * y; hz -= d * z;
	const l = 1 / Math.max( Math.hypot( hx, hy, hz ), 1e-9 );
	hx *= l; hy *= l; hz *= l;
	o[ 0 ] = x; o[ 1 ] = y; o[ 2 ] = z; o[ 3 ] = hx; o[ 4 ] = hy; o[ 5 ] = hz;
	o[ 6 ] = y * hz - z * hy; o[ 7 ] = z * hx - x * hz; o[ 8 ] = x * hy - y * hx;

}
