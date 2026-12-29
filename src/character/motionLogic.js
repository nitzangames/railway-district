// Logic: turns what a body is doing into a pose, from rules rather than recorded clips. Functions on motion data (motionData.js); nothing here is
// allocated while running.
//
// Feet lead. A foot on the ground is fixed there; its leg is whatever reaches it from the moving hips, and the heel comes up when the leg runs out of length.
// A foot in the air follows joint angles that start from where and how fast the leg left the ground and end exactly where the next contact will be.
// Everything else (hips, trunk, arms, head) is timed by the same stride. Changing what the runner does keeps the present pose and its speed and lets
// the difference die away, so nothing ever jumps.
import { forward, one, reachFor, SIGN, spine } from './rig.js';
import { C, A, L, ARMS, NA, LEGS, NL, COUNT } from './channels.js';
import { G, gaitAt, AIR_PATH, LIMIT } from './gait.js';
import { POSES, poseAt } from './poses.js';
import { mul, mulInv, turn, axis, bend, unbend, lean, slerp, clamp, ease, mix, RAD, TAU } from './quat.js';
import { LEAD, POSED, STANCE, STRIDE, SWING, TRAIL } from './motionData.js';
import { ACT } from '../sim/gameData.js';

const APART = .100;						// knee and ankle of a leg in the air beside the middle of the body
const TOE = 50 * RAD, SPARE = .009, G_REAL = 9.81, LN2 = Math.LN2;

/** On their feet, with a stride of their own. */
const afoot = ( act ) => act === ACT.RUN || act === ACT.STUMBLE || act === ACT.CAUGHT, posedAct = ( act ) => act === ACT.SLIDE || act === ACT.VAULT || act >= ACT.FALL && act !== ACT.CAUGHT;

const CATCH = .56;
const MOST = 54 * RAD;					// the heel is never higher than this over a foot on the ground: past it the foot has left
const SOFT = .03;						// metres of leg over which that happens
const FADE = .016;						// seconds in which a joint's speed at lift-off turns into that of its path through the air, and back before contact
const frac = ( x ) => x - Math.floor( x );
const wrap = ( a ) => a - TAU * Math.round( a / TAU );
/** Cubic with given ends and slopes. */
const herm = ( a, ma, b, mb, h, t ) => { const u = clamp( t ), u2 = u * u, u3 = u2 * u; return ( 2 * u3 - 3 * u2 + 1 ) * a + ( u3 - 2 * u2 + u ) * h * ma + ( 3 * u2 - 2 * u3 ) * b + ( u3 - u2 ) * h * mb; };

/** Through two points in between (at h1 and h1 + h2 seconds of h1 + h2 + h3) with given ends and end slopes, and no sudden change of acceleration on the way. */
const curve = ( t, a, ma, h1, b, h2, c, h3, d, md ) => {

	const r1 = 3 * ( h2 * ( b - a ) / h1 + h1 * ( c - b ) / h2 ) - h2 * ma, r2 = 3 * ( h3 * ( c - b ) / h2 + h2 * ( d - c ) / h3 ) - h2 * md, p = 2 * ( h1 + h2 ), q = 2 * ( h2 + h3 ), k = p * q - h1 * h3, mb = ( r1 * q - h1 * r2 ) / k, mc = ( p * r2 - h3 * r1 ) / k;
	return t < h1 ? herm( a, ma, b, mb, h1, t / h1 ) : t < h1 + h2 ? herm( b, mb, c, mc, h2, ( t - h1 ) / h2 ) : herm( c, mc, d, md, h3, ( t - h1 - h2 ) / h3 );

};
/** The same with one point in between. */
const curve1 = ( t, a, ma, h1, b, h2, c, mc ) => {

	const mb = ( 3 * ( h2 * ( b - a ) / h1 + h1 * ( c - b ) / h2 ) - h2 * ma - h1 * mc ) / ( 2 * ( h1 + h2 ) );
	return t < h1 ? herm( a, ma, b, mb, h1, t / h1 ) : herm( b, mb, c, mc, h2, ( t - h1 ) / h2 );

};
/** Speed after t seconds; braking ends at rest. */
const v_ = ( v, a, t ) => v * a <= 0 && Math.abs( a * t ) > Math.abs( v ) ? 0 : v + a * t;

// Scratch. Their contents mean nothing from one function to the next, unless it says so there.
const m0 = new Float64Array( NL ), m1 = new Float64Array( NL );
const v3 = new Float64Array( 3 ), v4 = new Float64Array( 3 ), v5 = new Float64Array( 3 ), v6 = new Float64Array( 3 ), v7 = new Float64Array( 3 ), aimed = new Float64Array( 3 );
const qa = new Float64Array( 4 ), qb = new Float64Array( 4 ), qc = new Float64Array( 4 ), qf = new Float64Array( 4 ), hp = new Float64Array( 3 ), hq = new Float64Array( 4 ), body = new Float64Array( COUNT ), prev = new Float64Array( NL );

const ACROSS = Uint8Array.of( L.spread, L.hipTurn, L.ankleRoll, L.ankleYaw ), ALONG = Uint8Array.of( L.hip, L.knee, L.ankle, L.toe );
// How fast each joint may still be moving where its path through the air begins and ends: least and greatest, in the order of channels.js.
const CLAMP0 = Float64Array.of( - 5, 9, - 3, 3, - 3, 3, - 2, 13, - 6, 4, - 3, 3, - 3, 3, - 4, 4 ), CLAMP1 = Float64Array.of( - 12, 3, - 3, 3, - 3, 3, - 3, 4, - 1, 1.5, - 3, 3, - 3, 3, 0, 0 );

/** Forget all movement: standing, both feet down, about to be placed. */
export function resetMotion( mo ) {

	for ( const k in mo ) if ( k !== 'rig' ) zero( mo, k );
	for ( const k in mo.legs ) zero( mo.legs, k );
	mo.legs.lift.fill( .6 ); mo.legs.span.fill( .4 ); mo.legs.free.fill( 1 ); mo.legs.load.fill( 1 );
	mo.phase = .30;
	mo.half = .08;
	mo.act = ACT.RUN;
	mo.contact = mo.lift = - 1;
	mo.first = true;
	return mo;

}

function zero( o, k ) {

	const v = o[ k ];
	if ( typeof v === 'number' ) o[ k ] = 0; else if ( typeof v === 'boolean' ) o[ k ] = false; else if ( Array.isArray( v ) ) v.forEach( ( a ) => a.fill( 0 ) ); else if ( ArrayBuffer.isView( v ) ) v.fill( 0 );

}

// --- the stride --------------------------------------------------------------------------------------------------

/** Hips and spine at a point of the stride. ph: phase of the right leg. */
function trunk( mo, o, ph, speed ) {

	const g = mo.g, k = mo.rig.k, T = g[ G.stride ], duty = g[ G.duty ], run = ease( 1.9, 2.8, speed );
	const near = Math.cos( TAU * ( ph - .02 ) ), side = Math.cos( TAU * ( ph - duty * .5 ) );
	const step = T / 2, ts = Math.min( duty * T, step ), tf = step - ts, t = frac( ph * 2 ) * step, v0 = G_REAL * tf / 2;
	const spring = t < ts ? - v0 * ts / Math.PI * Math.sin( Math.PI * t / ts ) : v0 * ( t - ts ) - G_REAL * ( t - ts ) ** 2 / 2;
	const walk = g[ G.bob ] * Math.cos( 2 * TAU * ( ph - duty / 2 ) );
	const e = mo.trip, lf = mo.acc[ 0 ], ll = mo.acc[ 1 ];
	o[ C.px ] = g[ G.sway ] * side * k;
	o[ C.py ] = ( - g[ G.sink ] + mix( walk, spring, run ) - .07 * e ) * k + mo.dip;
	o[ C.pz ] = - .012 * run * k;
	o[ C.pyaw ] = g[ G.yaw ] * RAD * near;
	o[ C.proll ] = - g[ G.list ] * RAD * Math.cos( TAU * ( ph - duty * .42 ) ) + ll * .62;
	o[ C.ppitch ] = ( g[ G.tilt ] + 14 * e + 1.6 * run * Math.sin( 2 * TAU * ph - .6 ) ) * RAD + lf * .55 - mo.dip * .8;
	o[ C.spitch ] = ( g[ G.lean ] + 20 * e ) * RAD + lf * .35 - mo.dip * 1.2;
	o[ C.syaw ] = - g[ G.twist ] * RAD * near;
	o[ C.sroll ] = g[ G.list ] * .75 * RAD * Math.cos( TAU * ( ph - duty * .42 ) ) + ll * .20;

}

/** Arms in the stride: each goes with the opposite leg. */
function swing( mo, o, ph, speed ) {

	const g = mo.g, run = ease( 1.9, 2.8, speed ), e = mo.trip;
	for ( let s = 0; s < 2; s ++ ) {

		const i = ARMS + s * NA, opp = ph + ( s ? 0 : .5 ), c = Math.cos( TAU * ( opp - .03 ) ), late = Math.cos( TAU * ( opp - .09 ) ), up = g[ G.armUp ], back = g[ G.armBack ];
		o[ i + A.flex ] = ( ( up + back ) / 2 + ( up - back ) / 2 * c ) * RAD + e * ( .9 + .5 * Math.sin( mo.time * 11 + s * 2.4 ) );
		o[ i + A.out ] = ( g[ G.out ] - 3 * c * run ) * RAD + e * .75 - mo.acc[ 1 ] * SIGN[ s ] * .35;
		o[ i + A.turn ] = g[ G.across ] * ( .62 + .38 * c ) * RAD;
		o[ i + A.elbow ] = ( g[ G.elbow ] + g[ G.pump ] * late ) * RAD - e * .35;
		o[ i + A.palm ] = ( 6 + 10 * run ) * RAD;
		o[ i + A.wrist ] = ( 5 - 9 * late * run ) * RAD - e * .4;
		o[ i + A.wristSide ] = 3 * RAD * late;
		o[ i + A.curl ] = g[ G.curl ] * RAD * ( 1 - .7 * e );
		o[ i + A.shrug ] = ( 1.5 * run - 1.5 * c * run ) * RAD + e * .12;
		o[ i + A.reach ] = 5 * RAD * c * ( .4 + .6 * run );

	}

}

/** Heel-to-toe roll of a planted foot: pitch, toes up positive. c: share of ground time. */
function roll( mo, c ) {

	const g = mo.g, a = g[ G.strike ] * RAD, f = g[ G.flat ], r = g[ G.rise ];
	if ( c < f ) return a * ( 1 - ease( 0, f, c ) );
	if ( c < r ) return 0;
	const t = ( c - r ) / ( 1 - r );
	return - g[ G.push ] * RAD * t * t * ( 1.6 - .6 * t );

}

/** Ankle over a sole planted at `at`, rolled by pitch about heel or ball. Writes world x, height, world z. */
function planted( mo, o, at, yaw, pitch, s ) {

	const { rig } = mo, toe = rig.side[ s ].toe * 3, up = pitch > 0, pz = up ? rig.heel[ s ][ 2 ] : rig.off[ toe + 2 ], py = up ? 0 : rig.ankle + rig.off[ toe + 1 ], h = rig.ankle - py;
	// From the heel's edge, or the joint of the toes, to the ankle, turned.
	const c = Math.cos( pitch ), n = Math.sin( pitch );
	let y = py + h * c + pz * n, z = pz + h * n - pz * c;
	// Toes bend only so far; past that the shoe tips over its front edge.
	const extra = - pitch - TOE;
	if ( extra > 0 ) { const l = rig.off[ toe + 2 ] - rig.tip[ s ][ 2 ], ce = Math.cos( extra ), se = Math.sin( extra ); y += py * ce + l * se - py; z += l * ce - py * se - l; }
	o[ 0 ] = at[ 0 ] + z * Math.sin( yaw );
	o[ 1 ] = at[ 1 ] + y;
	o[ 2 ] = at[ 2 ] + z * Math.cos( yaw );

}

/** Leg angles that bring the ankle to `target` (from the root) with the foot turned by yaw and pitch, for hips at Hq/Hp. */
function solveLeg( mo, o, s, Hp, Hq, target, yaw, pitch, knee = 0 ) {

	const { rig } = mo, b = rig.side[ s ], m = SIGN[ s ];
	turn( v3, 0, Hq, 0, rig.off, b.thigh * 3 );
	v3[ 0 ] = target[ 0 ] - Hp[ 0 ] - v3[ 0 ]; v3[ 1 ] = target[ 1 ] - Hp[ 1 ] - v3[ 1 ]; v3[ 2 ] = target[ 2 ] - Hp[ 2 ] - v3[ 2 ];
	const far = Math.hypot( v3[ 0 ], v3[ 1 ], v3[ 2 ] ) - rig.legs.far;
	turn( v3, 0, Hq, 0, v3, 0, - 1 );
	// The knee points where the foot does, give or take.
	const ky = yaw - m * knee;
	v4[ 0 ] = Math.cos( ky ); v4[ 1 ] = 0; v4[ 2 ] = - Math.sin( ky );
	turn( v4, 0, Hq, 0, v4, 0, - 1 );
	const t = reachFor( qa, 0, rig.legs, s, v3[ 0 ], v3[ 1 ], v3[ 2 ], v4[ 0 ], v4[ 1 ], v4[ 2 ] );
	unbend( v5, 0, qa, 0 );
	o[ L.hip ] = v5[ 0 ]; o[ L.spread ] = v5[ 1 ] * m; o[ L.hipTurn ] = v5[ 2 ] * m; o[ L.knee ] = - t;
	// The foot against the shin.
	axis( qb, 0, 1, 0, 0, t );
	mul( qa, 0, qa, 0, qb, 0 );
	mul( qa, 0, Hq, 0, qa, 0 );
	axis( qb, 0, 0, 1, 0, yaw );
	axis( qc, 0, 1, 0, 0, pitch );
	mul( qb, 0, qb, 0, qc, 0 );
	mulInv( qa, 0, qa, 0, qb, 0 );
	unbend( v5, 0, qa, 0 );
	o[ L.ankle ] = v5[ 0 ]; o[ L.ankleRoll ] = v5[ 1 ] * m; o[ L.ankleYaw ] = v5[ 2 ] * m;
	o[ L.toe ] = clamp( - pitch, 0, TOE );
	return far;

}

/** Hips in the world of the root: position and turn, from pose numbers. */
function hips( mo, Hp, Hq, p, yaw, x, y, z ) {

	const { N } = mo.rig, c = Math.cos( yaw ), n = Math.sin( yaw ), px = p[ C.px ], pz = p[ C.pz ] + N[ 2 ];
	Hp[ 0 ] = x + px * c + pz * n; Hp[ 1 ] = y + p[ C.py ] + N[ 1 ]; Hp[ 2 ] = z - px * n + pz * c;
	lean( Hq, 0, yaw + p[ C.pyaw ], p[ C.ppitch ], p[ C.proll ] );

}

/** Where a foot should come down, `t` seconds from now: its sole's place in the world and which way it points. */
function aim( mo, s, t, S, me ) {

	const { g } = mo, k = mo.rig.k, m = SIGN[ s ], ts = g[ G.duty ] * g[ G.stride ], still = 1 - ease( .1, .6, mo.speed );
	const c = Math.cos( mo.yaw ), n = Math.sin( mo.yaw ), a = g[ G.ahead ] * ts;
	const vx = S.vx[ me ], vz = S.vz[ me ], landing = mo.act === ACT.AIR || mo.act === ACT.VAULT;
	// Feet go to the outside of a turn, and forward to brake.
	const side = m * ( g[ G.width ] + .05 * mo.trip + ( landing ? .02 : 0 ) ) * k - Math.tan( mo.acc[ 1 ] ) * .55 * k, fwd = - Math.tan( mo.acc[ 0 ] ) * .38 * k + ( landing ? .06 : 0 );
	const land = Math.min( t, .5 ), rest = t - land, ex = v_( vx, mo.pull[ 0 ], land ), ez = v_( vz, mo.pull[ 1 ], land );
	const x = S.x[ me ] + travel( mo, S, me, 0, land ) + ex * ( rest + a ) + side * c - fwd * n, z = S.z[ me ] + travel( mo, S, me, 1, land ) + ez * ( rest + a ) - side * n - fwd * c + .010 * k * still;
	aimed[ 0 ] = x; aimed[ 2 ] = z; aimed[ 1 ] = mo.ground( x, z );
	return mo.yaw - m * g[ G.toeOut ] * RAD;

}

/** After a jump a foot comes down where its leg gets to with the knee still a little bent; further ahead, the hips would have to drop to it at once. */
function within( mo, s, t, S, me, yaw ) {

	const { rig, now } = mo, l = rig.legs.far * .982;
	hips( mo, hp, hq, now, mo.yaw, S.x[ me ] + travel( mo, S, me, 0, t ), aimed[ 1 ], S.z[ me ] + travel( mo, S, me, 1, t ) );
	turn( v3, 0, hq, 0, rig.off, rig.side[ s ].thigh * 3 );
	planted( mo, v6, aimed, yaw, roll( mo, 0 ), s );
	const dx = v6[ 0 ] - hp[ 0 ] - v3[ 0 ], dy = v6[ 1 ] - hp[ 1 ] - v3[ 1 ], dz = v6[ 2 ] - hp[ 2 ] - v3[ 2 ], far = Math.hypot( dx, dz ), most = Math.sqrt( Math.max( l * l - dy * dy, .0025 ) );
	if ( far > most ) { aimed[ 0 ] -= dx * ( 1 - most / far ); aimed[ 2 ] -= dz * ( 1 - most / far ); }

}

/** Pose of the leg at its next contact and just after, so that it arrives moving with the ground. */
function contact( mo, s, t, S, me ) {

	const { g, legs } = mo, T = g[ G.stride ], yaw = aim( mo, s, t, S, me ), ph0 = s ? .5 : 0, d = .012, landing = mo.act === ACT.AIR || mo.act === ACT.VAULT;
	if ( landing ) within( mo, s, t, S, me, yaw );
	for ( let i = 0; i < 2; i ++ ) {

		const q = i * d, tt = t + q;
		trunk( mo, body, ph0 + q / T, mo.speed );
		// What is still left of the last change by then.
		const left = Math.exp( - t / Math.max( mo.half, .01 ) * .7 );
		// Out of a jump they land as they are, not yet in their stride.
		for ( let j = 0; j < 6; j ++ ) body[ j ] = landing ? mo.now[ j ] : body[ j ] + mo.off[ j ] * left;
		const x = S.x[ me ] + travel( mo, S, me, 0, tt ), z = S.z[ me ] + travel( mo, S, me, 1, tt );
		hips( mo, hp, hq, body, mo.yaw, x, landing ? aimed[ 1 ] : S.y[ me ], z );
		const pitch = roll( mo, q / ( g[ G.duty ] * T ) );
		planted( mo, v6, aimed, yaw, pitch, s );
		solveLeg( mo, i ? legs.b1[ s ] : legs.a1[ s ], s, hp, hq, v6, yaw, pitch );

	}
	legs.goal[ s ][ 0 ] = aimed[ 0 ]; legs.goal[ s ][ 1 ] = aimed[ 1 ]; legs.goal[ s ][ 2 ] = aimed[ 2 ]; legs.goal[ s ][ 3 ] = yaw;
	for ( let j = 0; j < NL; j ++ ) legs.v1[ s ][ j ] = wrap( legs.b1[ s ][ j ] - legs.a1[ s ][ j ] ) / d;
	return yaw;

}

/** How far the body gets in t seconds along x (0) or z (1): it may still be speeding up, or coming to a stop. */
function travel( mo, S, me, i, t ) {

	const v = ( i ? S.vz : S.vx )[ me ], a = mo.pull[ i ];
	if ( v * a <= 0 ) t = a ? Math.min( t, - v / a ) : t;
	else t = Math.min( t, .5 );
	return v * t + a * t * t / 2;

}

function leave( mo, s, path = STRIDE ) {

	const { legs } = mo;
	legs.a0[ s ].set( legs.a[ s ] );
	legs.v0[ s ].set( legs.v[ s ] );
	for ( let j = 0; j < NL; j ++ ) legs.v0[ s ][ j ] = clamp( legs.v0[ s ][ j ], - 20, 20 );
	legs.free[ s ] = legs.mode[ s ] === POSED ? 0 : 1;
	legs.mode[ s ] = SWING;
	legs.path[ s ] = path;
	legs.u[ s ] = 0;
	mo.lift = s;

}

/** Set a foot down: where it was heading, or (after a slide or fall) where it happens to be. */
function land( mo, s, S, me, here = false ) {

	const { legs } = mo;
	if ( ! here ) {

		legs.mode[ s ] = STANCE; legs.path[ s ] = STRIDE; legs.age[ s ] = 0; legs.out[ s ] = false;
		legs.at[ s ][ 0 ] = legs.goal[ s ][ 0 ]; legs.at[ s ][ 1 ] = legs.goal[ s ][ 1 ]; legs.at[ s ][ 2 ] = legs.goal[ s ][ 2 ]; legs.yaw[ s ] = legs.goal[ s ][ 3 ];
		legs.err[ s ].fill( 0 );
		mo.contact = s;
		mo.steps ++;
		return;

	}

	const { rig } = mo, f = rig.side[ s ].foot, x = mo.was[ 0 ] + rig.P[ f * 3 ], y = rig.P[ f * 3 + 1 ], z = mo.was[ 1 ] + rig.P[ f * 3 + 2 ];
	legs.mode[ s ] = STANCE;
	legs.path[ s ] = STRIDE;
	legs.age[ s ] = 0;
	legs.out[ s ] = false;
	legs.yaw[ s ] = footYaw( mo, s );
	const pitch = roll( mo, 0 );
	legs.at[ s ][ 0 ] = legs.at[ s ][ 2 ] = legs.at[ s ][ 1 ] = 0;
	planted( mo, v6, legs.at[ s ], legs.yaw[ s ], pitch, s );
	legs.at[ s ][ 0 ] = x - v6[ 0 ]; legs.at[ s ][ 2 ] = z - v6[ 2 ];
	legs.at[ s ][ 1 ] = mo.ground( legs.at[ s ][ 0 ], legs.at[ s ][ 2 ] );
	planted( mo, v6, legs.at[ s ], legs.yaw[ s ], pitch, s );
	legs.err[ s ][ 0 ] = 0; legs.err[ s ][ 1 ] = y - v6[ 1 ]; legs.err[ s ][ 2 ] = 0;
	mo.contact = s;
	mo.steps ++;

}

function footYaw( mo, s ) {

	const f = mo.rig.side[ s ].foot;
	v5[ 0 ] = 0; v5[ 1 ] = 0; v5[ 2 ] = - 1;
	turn( v5, 0, mo.rig.Q, f * 4, v5, 0 );
	return Math.atan2( - v5[ 0 ], - v5[ 2 ] );

}

/** Joint angles through the air. */
function fly( mo, s, u, span ) {

	const { g, legs } = mo, p = AIR_PATH[ legs.path[ s ] ], a = legs.a[ s ], a0 = legs.a0[ s ], v0 = legs.v0[ s ], a1 = legs.a1[ s ], v1 = legs.v1[ s ], e = mo.trip;
	const hipUp = p ? p.hipUp * RAD : g[ G.hipUp ] * RAD * ( 1 - .25 * e ), hipAt = p ? p.hipUpAt : g[ G.hipUpAt ], kneeUp = ( p ? p.kneeUp : g[ G.kneeUp ] ) * RAD, kneeAt = p ? p.kneeUpAt : g[ G.kneeUpAt ], kneeMid = ( p ? p.kneeMid : g[ G.kneeMid ] ) * RAD, midAt = p ? p.kneeMidAt : g[ G.kneeMidAt ], toes = ( p ? p.toesUp : g[ G.toesUp ] ) * RAD;
	// Small steps lift the leg less.
	const small = p ? 1 : ease( .02, .5, mo.speed ) * .75 + .25, hu = Math.max( mix( a1[ L.hip ], hipUp, small ), a1[ L.hip ] ), ku = mix( Math.max( a1[ L.knee ], a0[ L.knee ] ) + .25, kneeUp, small ), km = mix( ( ku + a1[ L.knee ] ) / 2, kneeMid, small );
	const t = u * span, w0 = CLAMP0, w1 = CLAMP1;
	for ( let j = 0; j < NL; j ++ ) { m0[ j ] = clamp( v0[ j ], w0[ 2 * j ], w0[ 2 * j + 1 ] ); m1[ j ] = clamp( v1[ j ], w1[ 2 * j ], w1[ 2 * j + 1 ] ); }
	a[ L.hip ] = curve1( t, a0[ L.hip ], m0[ L.hip ], hipAt * span, hu, ( 1 - hipAt ) * span, a1[ L.hip ], m1[ L.hip ] );
	a[ L.knee ] = curve( t, a0[ L.knee ], m0[ L.knee ], kneeAt * span, ku, ( midAt - kneeAt ) * span, km, ( 1 - midAt ) * span, a1[ L.knee ], m1[ L.knee ] );
	a[ L.ankle ] = curve1( t, a0[ L.ankle ], m0[ L.ankle ], .5 * span, toes, .5 * span, a1[ L.ankle ], m1[ L.ankle ] );
	for ( let i = 0; i < ACROSS.length; i ++ ) { const j = ACROSS[ i ]; a[ j ] = herm( a0[ j ], m0[ j ], a1[ j ], m1[ j ], span, u ); }
	const ts = Math.min( span, .25 );
	a[ L.toe ] = herm( a0[ L.toe ], m0[ L.toe ], a1[ L.toe ], 0, ts, t / ts );
	// A joint leaves the ground, and meets it, at the speed it has there. What the path cannot take of that dies away within a few hundredths of a second.
	const e0 = t * Math.exp( - t / FADE ), e1 = ( span - t ) * Math.exp( ( t - span ) / FADE );
	for ( let i = 0; i < ALONG.length; i ++ ) { const j = ALONG[ i ]; a[ j ] += ( v0[ j ] - m0[ j ] ) * e0 - ( legs.path[ s ] === TRAIL ? 0 : clamp( v1[ j ] - m1[ j ], - 20, 20 ) * e1 ); }
	if ( a[ L.knee ] < .16 ) a[ L.knee ] = .16 - .09 * ( 1 - Math.exp( ( a[ L.knee ] - .16 ) / .09 ) );
	for ( let i = 0; i < ACROSS.length; i ++ ) { const j = ACROSS[ i ]; a[ j ] = herm( a0[ j ], clamp( v0[ j ], - 3, 3 ), a1[ j ], clamp( v1[ j ], - 3, 3 ), span, u ); }
	a[ L.toe ] = herm( a0[ L.toe ], clamp( v0[ L.toe ], - 4, 4 ), a1[ L.toe ], 0, Math.min( span, .25 ), u * span / Math.min( span, .25 ) );

}

/** In a long jump the legs go on running, slowly, instead of holding still. */
function pedal( { legs, lead }, s, t, left ) {

	const w = ease( .22, .55, t ) * ease( .10, .50, left ), a = legs.a[ s ], p = 7.6 * ( t - .22 ) + ( s === lead ? 0 : Math.PI );
	a[ L.hip ] -= w * 24 * RAD * Math.sin( p ); a[ L.knee ] += w * 20 * RAD * Math.cos( p + .5 ) * ( s === lead ? 1 : .8 ); a[ L.ankle ] += w * 9 * RAD * Math.sin( p );

}

/** Keep a leg in the air on its own side of the body: turning hips would swing the folded shin behind the other leg. */
function apart( mo, s ) {

	const { rig, legs } = mo, a = legs.a[ s ], m = SIGN[ s ], w = ease( 0, .22, legs.u[ s ] ) * ease( 0, .25, 1 - legs.u[ s ] ) * ease( .8, 2.2, mo.speed ) * ease( 0, .14, legs.free[ s ] );
	if ( w <= 0 ) return;
	const cy = Math.cos( mo.yaw ), sy = Math.sin( mo.yaw ), l1 = rig.legs.l1, l2 = rig.legs.l2, off = APART * rig.k;
	turn( v4, 0, rig.Q, 0, rig.off, rig.side[ s ].thigh * 3 );
	const mid = rig.root[ 0 ] * cy - rig.root[ 2 ] * sy, hip = mid + v4[ 0 ] * cy - v4[ 2 ] * sy, to = mix( mid, - Math.tan( mo.acc[ 1 ] ) * .55 * rig.k, .5 ) + m * off;
	// The body's sideways direction, seen from the pelvis and past the bend of the hip.
	v3[ 0 ] = cy; v3[ 1 ] = 0; v3[ 2 ] = - sy;
	turn( v3, 0, rig.Q, 0, v3, 0, - 1 );
	const ch = Math.cos( a[ L.hip ] ), sh = Math.sin( a[ L.hip ] ), ex = v3[ 0 ], ey = v3[ 1 ] * ch + v3[ 2 ] * sh, ez = v3[ 2 ] * ch - v3[ 1 ] * sh;
	// Spread brings the knee there, turning the thigh about its length the ankle.
	const c = mix( m * a[ L.spread ], Math.atan2( ey, ex ) + Math.asin( clamp( ( to - hip ) / ( l1 * Math.hypot( ex, ey ) ), - .9, .9 ) ), w ), cc = Math.cos( c ), sc = Math.sin( c );
	const y = - l2 * Math.cos( a[ L.knee ] ), z = l2 * Math.max( Math.sin( a[ L.knee ] ), .2 ), bx = ex * cc + ey * sc, by = ey * cc - ex * sc;
	const b = Math.asin( clamp( ( to - hip - l1 * ( ex * sc - ey * cc ) - y * by ) / ( z * Math.hypot( bx, ez ) ), - .9, .9 ) ) - Math.atan2( ez, bx );
	a[ L.spread ] = m * c;
	a[ L.hipTurn ] = m * mix( m * a[ L.hipTurn ], b, w * ease( .4, 1.1, a[ L.knee ] ) );

}

/** Write a leg's angles to the bones and place its joints. */
function putLeg( mo, s ) {

	const { rig, legs } = mo, b = rig.side[ s ], a = legs.a[ s ], m = SIGN[ s ], q = rig.q;
	bend( q, b.thigh * 4, a[ L.hip ], m * a[ L.spread ], m * a[ L.hipTurn ] );
	axis( q, b.shin * 4, 1, 0, 0, - a[ L.knee ] );
	bend( q, b.foot * 4, a[ L.ankle ], m * a[ L.ankleRoll ], m * a[ L.ankleYaw ] );
	axis( q, b.toe * 4, 1, 0, 0, a[ L.toe ] );
	rig.twist[ 4 + s ] = m * a[ L.hipTurn ];
	one( rig, b.thigh ); one( rig, b.shin ); one( rig, b.foot ); one( rig, b.toe );

}

/** Lowest point of a shoe, above the ground under it. */
export function clearance( mo, s, S, me ) {

	const { rig } = mo, f = rig.side[ s ].foot, t = rig.side[ s ].toe, P = rig.P;
	turn( v5, 0, rig.Q, f * 4, rig.heel[ s ], 0 );
	const heel = P[ f * 3 + 1 ] + v5[ 1 ];
	// Sole under the ball, and the toe's end.
	v5[ 0 ] = 0; v5[ 1 ] = - ( rig.ankle + rig.off[ t * 3 + 1 ] ); v5[ 2 ] = 0;
	turn( v6, 0, rig.Q, t * 4, v5, 0 );
	const ball = P[ t * 3 + 1 ] + v6[ 1 ];
	v5[ 2 ] = rig.tip[ s ][ 2 ] - rig.off[ t * 3 + 2 ];
	turn( v6, 0, rig.Q, t * 4, v5, 0 );
	const tip = P[ t * 3 + 1 ] + v6[ 1 ];
	return Math.min( heel, ball, tip ) - mo.ground( S.x[ me ] + P[ f * 3 ], S.z[ me ] + P[ f * 3 + 2 ] );

}

/** Raise a foot by h without changing how it is turned. */
function raise( mo, s, h ) {

	const { rig, legs } = mo, b = rig.side[ s ], f = b.foot, a = legs.a[ s ], m = SIGN[ s ];
	v7[ 0 ] = rig.P[ f * 3 ]; v7[ 1 ] = rig.P[ f * 3 + 1 ] + h; v7[ 2 ] = rig.P[ f * 3 + 2 ];
	const pq = rig.id.pelvis * 4, toe = a[ L.toe ];
	for ( let k = 0; k < 4; k ++ ) { hq[ k ] = rig.Q[ pq + k ]; qf[ k ] = rig.Q[ f * 4 + k ]; }
	for ( let k = 0; k < 3; k ++ ) hp[ k ] = rig.P[ rig.id.pelvis * 3 + k ];
	turn( v3, 0, hq, 0, rig.off, b.thigh * 3 );
	for ( let k = 0; k < 3; k ++ ) v3[ k ] = v7[ k ] - hp[ k ] - v3[ k ];
	turn( v3, 0, hq, 0, v3, 0, - 1 );
	v4[ 0 ] = 1; v4[ 1 ] = v4[ 2 ] = 0;
	turn( v4, 0, rig.q, b.thigh * 4, v4, 0 );
	const t = reachFor( qa, 0, rig.legs, s, v3[ 0 ], v3[ 1 ], v3[ 2 ], v4[ 0 ], v4[ 1 ], v4[ 2 ] );
	unbend( v5, 0, qa, 0 );
	a[ L.hip ] = v5[ 0 ]; a[ L.spread ] = v5[ 1 ] * m; a[ L.hipTurn ] = v5[ 2 ] * m; a[ L.knee ] = - t;
	axis( qb, 0, 1, 0, 0, t );
	mul( qa, 0, qa, 0, qb, 0 );
	mul( qa, 0, hq, 0, qa, 0 );
	mulInv( qa, 0, qa, 0, qf, 0 );
	unbend( v5, 0, qa, 0 );
	a[ L.ankle ] = clamp( v5[ 0 ], - 58 * RAD, 34 * RAD ); a[ L.ankleRoll ] = v5[ 1 ] * m; a[ L.ankleYaw ] = v5[ 2 ] * m; a[ L.toe ] = toe;
	putLeg( mo, s );

}

// --- one frame ---------------------------------------------------------------------------------------------------

/** S, me: the bodies of the game (sim/gameData.js) and which of them this is. Bones end up in `rig`, counted from the root at ( X, 0, Z ). */
export function updateMotion( mo, dt, S, me ) {

	const { rig, g, to, now, vel, off, offV, legs } = mo, act = S.act[ me ];
	if ( dt <= 0 ) return;
	mo.time += dt;
	mo.contact = mo.lift = - 1;
	mo.yaw = S.yaw[ me ];
	const speed = mo.speed = Math.hypot( S.vx[ me ], S.vz[ me ] ), c = Math.cos( mo.yaw ), n = Math.sin( mo.yaw );

	// Lean with acceleration, as anyone must to stay up. Smoothed: a body has mass.
	if ( mo.first ) { mo.velPrev[ 0 ] = S.vx[ me ]; mo.velPrev[ 1 ] = S.vz[ me ]; }
	const ax = ( S.vx[ me ] - mo.velPrev[ 0 ] ) / dt, az = ( S.vz[ me ] - mo.velPrev[ 1 ] ) / dt;
	mo.velPrev[ 0 ] = S.vx[ me ]; mo.velPrev[ 1 ] = S.vz[ me ];
	const f = mo.first ? 1 : 1 - Math.exp( - dt * 30 );
	mo.pull[ 0 ] += ( ( mo.first ? 0 : ax ) - mo.pull[ 0 ] ) * f; mo.pull[ 1 ] += ( ( mo.first ? 0 : az ) - mo.pull[ 1 ] ) * f;
	const fast = afoot( act );
	follow( mo, 0, fast ? clamp( Math.atan( ( - ax * n - az * c ) / G_REAL ) * .62, - .30, .34 ) : 0, 11, dt );
	follow( mo, 1, fast ? clamp( Math.atan( ( ax * c - az * n ) / G_REAL ) * .55, - .36, .36 ) : 0, 13, dt );
	mo.trip = act === ACT.STUMBLE ? ease( 0, .12, S.t[ me ] ) * ease( 0, .55, S.left[ me ] ) : mo.trip * Math.exp( - dt * 9 );
	gaitAt( g, speed );
	if ( act === ACT.CAUGHT ) g[ G.stride ] = Math.min( g[ G.stride ], CATCH );	// small, quick steps to get the feet back under them
	const T = g[ G.stride ] * ( 1 - .16 * mo.trip );

	// Knees and hips give when the ground comes up, then push back.
	mo.dipV += ( - mo.dip * 190 - mo.dipV * 19 ) * dt;
	mo.dip = clamp( mo.dip + mo.dipV * dt, - .34, .05 );

	if ( act !== mo.act || mo.first ) change( mo, act, S, me );
	const posed = posedAct( act ), air = act === ACT.AIR;

	// Time runs on in the stride while moving, or while the feet are not yet under the body.
	if ( ! posed && ! air ) {

		const settle = speed < .12 && settled( mo, S, me );
		if ( ! settle || legs.mode[ 0 ] !== STANCE || legs.mode[ 1 ] !== STANCE ) {

			if ( mo.resting ) {

				// Set off with the foot that is further behind.
				mo.resting = false;
				const a = legs.at[ 0 ], b = legs.at[ 1 ], vx = S.vx[ me ], vz = S.vz[ me ], first = ( a[ 0 ] - b[ 0 ] ) * vx + ( a[ 2 ] - b[ 2 ] ) * vz < 0 ? 0 : 1;
				mo.phase = frac( g[ G.duty ] - .02 - first * .5 );

			}
			mo.phase = frac( mo.phase + dt / T );

		} else { mo.resting = true; legs.out.fill( 0 ); }

	}

	// Where the pose is headed.
	if ( posed ) poseAt( to, act === ACT.SLIDE ? POSES.slide : act === ACT.VAULT ? POSES.vault : act === ACT.RISE ? POSES.rise : act === ACT.CRASH ? POSES.crash : POSES.fall, act === ACT.VAULT ? S.t[ me ] / S.span[ me ] : act === ACT.DOWN ? .6 + S.t[ me ] : S.t[ me ], mo.lead );
	else if ( air ) aloft( mo, to, S, me );
	else { trunk( mo, to, mo.phase, speed ); swing( mo, to, mo.phase, speed ); rest( mo, to, speed ); head( mo, to ); held( mo, to, S, me ); }
	if ( ! posed ) {

		to[ C.spitch ] += mo.stoop;
		for ( let s = 0; s < 2; s ++ ) if ( mo.armW[ s ] > 0 ) for ( let j = 0; j < NA; j ++ ) to[ ARMS + s * NA + j ] = mix( to[ ARMS + s * NA + j ], mo.arm[ s ][ j ], mo.armW[ s ] );

	}

	// Whatever differed at the last change dies away.
	if ( mo.fresh ) {

		mo.fresh = false;
		for ( let j = 0; j < LEGS; j ++ ) { off[ j ] = mo.first ? 0 : now[ j ] - to[ j ]; offV[ j ] = mo.first ? 0 : clamp( vel[ j ], - 12, 12 ) * .6; }
		for ( let s = 0; s < 2; s ++ ) for ( let j = 0; j < NL; j ++ ) { const i = LEGS + s * NL + j; off[ i ] = posed && ! mo.first ? wrap( legs.a[ s ][ j ] - to[ i ] ) : 0; offV[ i ] = posed && ! mo.first ? clamp( legs.v[ s ][ j ], - 14, 14 ) * .6 : 0; }

	}
	const y = 2 * LN2 / mo.half, e = Math.exp( - y * dt );
	for ( let j = 0; j < COUNT; j ++ ) {

		const k = offV[ j ] + off[ j ] * y;
		off[ j ] = e * ( off[ j ] + k * dt );
		offV[ j ] = e * ( offV[ j ] - k * y * dt );
		const x = to[ j ] + off[ j ];
		vel[ j ] = mo.first ? 0 : ( x - now[ j ] ) / dt;
		now[ j ] = x;

	}

	// Hips, spine.
	hips( mo, rig.root, rig.q, now, mo.yaw, 0, S.y[ me ], 0 );
	const id = rig.id, q = rig.q;
	lean( q, id.spine1 * 4, now[ C.syaw ] * .22, now[ C.spitch ] * .34, now[ C.sroll ] * .34 );
	lean( q, id.spine2 * 4, now[ C.syaw ] * .36, now[ C.spitch ] * .34, now[ C.sroll ] * .34 );
	lean( q, id.chest * 4, now[ C.syaw ] * .42, now[ C.spitch ] * .32, now[ C.sroll ] * .32 );
	spine( rig );

	if ( ! posed && ! air ) settle( mo, S, me );
	for ( let s = 0; s < 2; s ++ ) step( mo, s, dt, S, me, T, posed, air );
	arms( mo, S, me, dt );
	gaze( mo );
	hang( mo, dt, S, me );
	forward( rig );
	for ( let s = 0; s < 2; s ++ ) {

		mo.morph[ s ] = clamp( now[ ARMS + s * NA + A.elbow ] / ( 105 * RAD ), 0, 1.15 );
		mo.morph[ 2 + s ] = clamp( legs.a[ s ][ L.knee ] / ( 100 * RAD ), 0, 1.15 );
		// The hem's shapes are made for a thigh at 55 and at 92 degrees; one passes into the other.
		const raised = legs.a[ s ][ L.hip ] / RAD, high = clamp( ( raised - 55 ) / 37, 0, 1 );
		mo.morph[ 4 + s ] = clamp( raised / 55, 0, 1 ) * ( 1 - high );
		mo.morph[ 8 + s ] = high;
		mo.morph[ 6 + s ] = clamp( - legs.a[ s ][ L.hip ] / ( 28 * RAD ), 0, 1.3 );

	}
	mo.was[ 0 ] = S.x[ me ]; mo.was[ 1 ] = S.z[ me ];
	mo.first = false;

}

function follow( mo, i, goal, w, dt ) {

	const { acc, accV } = mo, e = Math.exp( - w * dt ), k = accV[ i ] + ( acc[ i ] - goal ) * w;
	acc[ i ] = goal + e * ( acc[ i ] - goal + k * dt );
	accV[ i ] = e * ( accV[ i ] - k * w * dt );

}

/** Are both feet where someone standing here would have them? */
function settled( mo, S, me ) {

	const { legs } = mo;
	for ( let s = 0; s < 2; s ++ ) {

		if ( legs.mode[ s ] !== STANCE ) return false;
		aim( mo, s, 0, S, me );
		if ( Math.hypot( legs.at[ s ][ 0 ] - aimed[ 0 ], legs.at[ s ][ 2 ] - aimed[ 2 ] ) > ( mo.resting ? .13 : .05 ) * mo.rig.k ) return false;

	}
	return true;

}

/** A new action begins. */
function change( mo, act, S, me ) {

	const { legs, phase } = mo, was = mo.act;
	mo.act = act;
	mo.fresh = true;
	const ground = afoot( act ), wasPosed = posedAct( was );
	if ( mo.first ) {

		for ( let s = 0; s < 2; s ++ ) { legs.yaw[ s ] = aim( mo, s, 0, S, me ); legs.at[ s ].set( aimed ); }
		mo.resting = true;
		return;

	}
	// The leg in front, or on its way there, leads.
	const front = frac( phase + .22 ) < .5 ? 0 : 1;
	if ( act === ACT.AIR ) {

		mo.lead = 1 - ( frac( phase ) < .5 ? 0 : 1 );			// push off from the foot that is down
		mo.half = .07;
		mo.fell = S.vy[ me ] <= .5;

	} else if ( act === ACT.SLIDE ) { mo.lead = front; mo.half = .07; }
	else if ( act === ACT.VAULT ) {

		mo.lead = 1 - ( frac( phase ) < .5 ? 0 : 1 );
		mo.half = .055;
		// Hand on the obstacle, beside the body on the side away from the legs.
		const m = SIGN[ 1 - mo.lead ];
		mo.grip[ 0 ] = S.px[ me ] + m * .30; mo.grip[ 1 ] = S.py[ me ]; mo.grip[ 2 ] = S.pz[ me ] - .16;

	} else if ( act === ACT.FALL ) { mo.lead = front; mo.half = .075; }
	else if ( act === ACT.CRASH ) { mo.lead = front; mo.half = .05; }
	else if ( act === ACT.DOWN ) mo.half = .1;
	else if ( act === ACT.RISE ) mo.half = .18;
	else if ( ground && ( was === ACT.AIR || was === ACT.VAULT ) ) {

		// Down again: the leading foot takes the weight, the other is already swinging through.
		mo.phase = mo.lead ? .5 : 0;
		mo.half = .085;
		const v = was === ACT.AIR ? Math.min( 9, mo.vyLast ) : 2.2;
		mo.dipV -= .30 * v;
		const a = mo.lead, b = 1 - mo.lead;
		land( mo, a, S, me, legs.mode[ a ] === POSED );
		// It starts its way through from where it is and as fast as it is.
		leave( mo, b );
		legs.ph[ a ] = 0; legs.ph[ b ] = legs.lift[ b ] = .5;

	} else if ( ground && wasPosed ) {

		const up = was === ACT.RISE || was === ACT.DOWN;
		mo.half = up ? .13 : .10;
		mo.phase = mo.lead ? .5 : 0;
		const a = mo.lead, b = 1 - mo.lead;
		land( mo, a, S, me, true );
		leave( mo, b );
		legs.ph[ a ] = 0; legs.ph[ b ] = .5;
		legs.lift[ b ] = .5 - ( up ? .02 : .10 );

	} else mo.half = .08;

}

/** Keep a swinging leg where it is in its path, but make it land with the stride: at phase `ph` now. */
function join( { legs }, s, ph ) { legs.lift[ s ] = ( ph - legs.u[ s ] ) / Math.max( 1 - legs.u[ s ], .05 ); }

/** Hips come down as far as the leg that has just landed needs. */
function settle( mo, S, me ) {

	const { rig, g, legs } = mo;
	let drop = 0;
	for ( let s = 0; s < 2; s ++ ) {

		const c = frac( mo.phase + s * .5 ) / g[ G.duty ];
		if ( legs.mode[ s ] !== STANCE || c > .55 && ! mo.resting ) continue;
		planted( mo, v6, legs.at[ s ], legs.yaw[ s ], mo.resting ? 0 : roll( mo, clamp( c ) ), s );
		turn( v3, 0, rig.q, 0, rig.off, rig.side[ s ].thigh * 3 );
		const dx = v6[ 0 ] - S.x[ me ] - rig.root[ 0 ] - v3[ 0 ], dz = v6[ 2 ] - S.z[ me ] - rig.root[ 2 ] - v3[ 2 ], up = rig.root[ 1 ] + v3[ 1 ] - v6[ 1 ], l = rig.legs.far - SPARE * rig.k;
		drop = Math.max( drop, ( up - Math.sqrt( Math.max( l * l - dx * dx - dz * dz, .01 ) ) ) * ( 1 - ease( .40, .55, mo.resting ? 0 : c ) ) );

	}
	if ( drop > 0 ) { rig.root[ 1 ] -= Math.min( drop, .16 ); spine( rig ); }
	mo.drop = drop;

}

function step( mo, s, dt, S, me, T, posed, air ) {

	const { rig, now, g, legs } = mo, old = prev;
	old.set( legs.a[ s ] );
	legs.age[ s ] += dt;
	legs.free[ s ] += dt;
	if ( posed ) {

		legs.mode[ s ] = POSED;
		for ( let j = 0; j < NL; j ++ ) legs.a[ s ][ j ] = now[ LEGS + s * NL + j ];
		putLeg( mo, s );
		const h = clearance( mo, s, S, me );
		if ( h < .004 ) raise( mo, s, .004 - h );
		// The end of a vault is a landing.
		if ( mo.act === ACT.VAULT ) { legs.u[ s ] = 0; }

	} else {

		const ph = frac( mo.phase + s * .5 ), duty = g[ G.duty ], wrapped = ph < legs.ph[ s ] - .5, before = mo.resting ? ph : ph - dt / T;
		legs.ph[ s ] = ph;
		if ( legs.mode[ s ] === POSED ) leave( mo, s );
		if ( air ) {

			const lead = s === mo.lead, left = S.left[ me ];
			if ( legs.mode[ s ] === STANCE ) { stand( mo, s, dt, S, me, clamp( ph / duty ), air ); if ( legs.out[ s ] || mo.fell || S.t[ me ] > .12 ) { legs.out[ s ] = true; legs.a[ s ].set( old ); } }
			if ( legs.mode[ s ] === STANCE && legs.out[ s ] ) { leave( mo, s, lead ? LEAD : TRAIL ); legs.u[ s ] = 0; }
			else if ( legs.mode[ s ] === SWING && legs.path[ s ] === STRIDE ) { leave( mo, s, lead ? LEAD : TRAIL ); }
			if ( legs.mode[ s ] === SWING ) {

				const rest = left + ( lead ? 0 : T * .5 );
				legs.span[ s ] = Math.max( legs.u[ s ] * legs.span[ s ] + rest, .12 );
				legs.u[ s ] = clamp( legs.u[ s ] + dt / ( rest + dt ) * ( 1 - legs.u[ s ] ), 0, lead ? 1 : .97 );
				contact( mo, s, rest, S, me );
				fly( mo, s, legs.u[ s ], legs.span[ s ] );
				pedal( mo, s, S.t[ me ], left );
				apart( mo, s );
				putLeg( mo, s );
				mo.vyLast = - S.vy[ me ];

			}

		} else {

			// Up at the end of its time on the ground, or earlier if the body has left it behind.
			if ( legs.mode[ s ] === STANCE && ! mo.resting && ph < .97 && ! wrapped ) {

				if ( ph <= duty ) { stand( mo, s, dt, S, me, clamp( ph / duty ), air ); if ( legs.out[ s ] && ph > duty * .45 ) legs.a[ s ].set( old ); }
				if ( ph > duty || legs.out[ s ] && ph > duty * .45 ) { leave( mo, s ); legs.lift[ s ] = Math.max( before, 0 ); }

			}

			const air_ = 1 - legs.lift[ s ], u = ( ph - legs.lift[ s ] ) / air_;
			if ( legs.mode[ s ] === SWING && ( wrapped || u >= 1 ) ) land( mo, s, S, me );
			if ( legs.mode[ s ] === SWING ) {

				legs.u[ s ] = clamp( u, 0, 1 );
				legs.span[ s ] = air_ * T;
				contact( mo, s, ( 1 - ph ) * T, S, me );
				fly( mo, s, legs.u[ s ], legs.span[ s ] );
				apart( mo, s );
				putLeg( mo, s );
				const h = clearance( mo, s, S, me ), need = ( .004 + .016 * Math.sin( Math.PI * clamp( legs.u[ s ] * 1.05 ) ) ) * rig.k;
				// Eased in and out: a foot that is suddenly held up looks like a stumble.
				const w = ease( 0, .12, legs.u[ s ] ) * ease( 0, .06, 1 - legs.u[ s ] ), x = need - h, up = mix( Math.max( 0, - h ), ( x + Math.sqrt( x * x + 4e-4 ) ) / 2, w );
				if ( up > 2e-4 ) raise( mo, s, up );

			}

		}
		if ( legs.mode[ s ] === STANCE && ! air ) stand( mo, s, dt, S, me, clamp( ph / duty ), air );

	}
	for ( let j = 0; j < NL; j ++ ) legs.v[ s ][ j ] = mo.first ? 0 : wrap( legs.a[ s ][ j ] - old[ j ] ) / dt;
	legs.load[ s ] = legs.mode[ s ] === STANCE ? Math.sin( Math.PI * clamp( frac( mo.phase + s * .5 ) / g[ G.duty ], .02, .98 ) ) : 0;

}

/** Bring the leg to where its foot is planted, rolled by `pitch`. Returns how much leg is missing for that. Hips in hp, hq. */
function reach( mo, s, S, me, pitch ) {

	const { legs } = mo, err = legs.err[ s ];
	planted( mo, v6, legs.at[ s ], legs.yaw[ s ], pitch, s );
	v6[ 0 ] += err[ 0 ] - S.x[ me ]; v6[ 1 ] += err[ 1 ]; v6[ 2 ] += err[ 2 ] - S.z[ me ];
	return solveLeg( mo, legs.a[ s ], s, hp, hq, v6, legs.yaw[ s ], pitch );

}

/** A foot on the ground: the leg reaches down to it. */
function stand( mo, s, dt, S, me, c, air ) {

	const { rig, legs } = mo, f = Math.exp( - dt / .035 );
	for ( let k = 0; k < 3; k ++ ) { legs.err[ s ][ k ] *= f; hp[ k ] = rig.P[ rig.id.pelvis * 3 + k ]; }
	for ( let k = 0; k < 4; k ++ ) hq[ k ] = rig.Q[ rig.id.pelvis * 4 + k ];
	let pitch = mo.resting ? 0 : roll( mo, c );
	// Out of leg: up on the toes, as far as that goes.
	// The heel starts to rise a little before that, so that the leg does not straighten into a stop.
	const far = reach( mo, s, S, me, pitch ), room = - SPARE * rig.k - far, soft = air ? 0 : SOFT * rig.k * ease( .40, .58, c ) * ( 1 - ease( .05, .11, room ) ), slack = - SPARE * rig.k - ( soft > 0 ? ( Math.sqrt( room * room + soft * soft ) - Math.abs( room ) ) / 2 + Math.max( room, 0 ) : 0 );
	if ( far > slack + 1e-7 ) {

		let lo = - 76 * RAD, hi = pitch;
		if ( c < .4 && ! air ) lo = pitch;
		else if ( reach( mo, s, S, me, lo ) > slack ) { legs.out[ s ] = true; lo = Math.min( pitch, legs.pitch[ s ] ); if ( ! air ) mo.stretched = true; }
		else for ( let i = 0; i < 9; i ++ ) { const mid = ( lo + hi ) / 2; if ( reach( mo, s, S, me, mid ) > slack ) hi = mid; else lo = mid; }
		pitch = lo;
		reach( mo, s, S, me, pitch );

	}
	if ( c > .45 && - pitch > MOST && ! air ) legs.out[ s ] = true;
	// A shin can lean only so far over a flat foot; then the heel comes up.
	for ( let i = 0; i < 3 && legs.a[ s ][ L.ankle ] > 34 * RAD; i ++ ) reach( mo, s, S, me, pitch -= legs.a[ s ][ L.ankle ] - 33.5 * RAD );
	legs.pitch[ s ] = pitch;
	putLeg( mo, s );

}

// --- upper body --------------------------------------------------------------------------------------------------

/** Standing: breathing, and weight drifting from foot to foot. */
function rest( mo, o, speed ) {

	const w = 1 - ease( .05, 1.0, speed ), t = mo.time;
	if ( w <= 0 ) return;
	const breath = Math.sin( t * 1.55 ), drift = Math.sin( t * .43 ) + .5 * Math.sin( t * .29 + 1.7 );
	o[ C.px ] = mix( o[ C.px ], .016 * drift, w );
	o[ C.proll ] = mix( o[ C.proll ], .022 * drift, w );
	o[ C.sroll ] = mix( o[ C.sroll ], - .020 * drift, w );
	o[ C.pyaw ] += w * .02 * Math.sin( t * .37 );
	o[ C.spitch ] -= w * .014 * breath;
	for ( let s = 0; s < 2; s ++ ) {

		const i = ARMS + s * NA;
		o[ i + A.shrug ] += w * ( .012 + .012 * breath );
		o[ i + A.flex ] += w * ( .05 + .015 * Math.sin( t * .61 + s ) );
		o[ i + A.elbow ] += w * .03 * Math.sin( t * .53 + s * 2 );

	}

}

/** Arms of somebody who is caught: channel, degrees at the jerk, how much of the flailing is in it, more on the left side, degrees when they stand and pant. */
const HELD = Float64Array.of( A.flex, 58, 1, 14, 58, A.out, 46, 0, - 8, 14, A.elbow, 58, 1, 0, 16, A.curl, 14, 0, 0, 22, A.wrist, - 24, 0, 0, - 34, A.shrug, 12, 0, 0, 9, A.turn, 4, 0, 0, 10 );

/** Caught by the hood: chest and head snap back, arms fly up; then, standing, out of breath with hands on knees and the head up. */
function held( mo, o, S, me ) {

	const on = mo.act === ACT.CAUGHT, t = S.t[ me ], k = mo.rig.k;
	const e = mo.jerk = on ? ease( .02, .14, t ) * ( 1 - ease( .75, 1.35, t ) ) : 0, b = mo.spent = on ? ease( 1.9, 2.7, t ) * ( 1 - ease( .3, 1.6, mo.speed ) ) : 0;
	if ( ! on ) return;
	// The hands stay up a while longer than it takes to stand straight again.
	const up = ease( .02, .14, t ) * ( 1 - .62 * ease( .8, 1.5, t ) ) * ( 1 - ease( 1.6, 2.2, t ) );
	o[ C.ppitch ] += ( - 2 * e + 20 * b ) * RAD; o[ C.spitch ] += ( - 15 * e + 27 * b ) * RAD; o[ C.hpitch ] += ( 13 * e - 4 * b ) * RAD;
	o[ C.pz ] += .075 * b * k; o[ C.py ] -= .05 * b * k;
	for ( let s = 0; s < 2; s ++ ) {

		const i = ARMS + s * NA, w = Math.sin( mo.time * 13 + s * 2 ) * 9 * e;
		for ( let j = 0; j < HELD.length; j += 5 ) o[ i + HELD[ j ] ] = mix( mix( o[ i + HELD[ j ] ], ( HELD[ j + 1 ] + HELD[ j + 2 ] * w + HELD[ j + 3 ] * s ) * RAD, up ), HELD[ j + 4 ] * RAD, b );

	}
	o[ C.spitch ] += b * .035 * Math.sin( mo.time * 7.5 );

}

function head( mo, o ) {

	o[ C.hyaw ] = mo.look[ 0 ] - mo.acc[ 1 ] * .55;
	o[ C.hpitch ] = mo.look[ 1 ] + ( 3 + 2 * ease( 3, 9, mo.speed ) + 8 * mo.trip ) * RAD;
	o[ C.hroll ] = mo.acc[ 1 ] * .30;

}

/** In the air: one arm up in front, the other out behind; both come down for the landing. */
function aloft( mo, o, S, me ) {

	const span = S.t[ me ] + S.left[ me ], u = clamp( S.t[ me ] / Math.max( span, .05 ) ), m = SIGN[ mo.lead ], up = 1 - ease( .30, .85, u ), long = ease( .55, 1.0, S.left[ me ] ) * ease( .2, .5, S.t[ me ] ), t = mo.time;
	o[ C.px ] = 0; o[ C.py ] = - .015 - .03 * ease( .7, 1, u ); o[ C.pz ] = 0;
	o[ C.pyaw ] = m * 9 * RAD * ( 1 - .6 * u );
	o[ C.ppitch ] = ( 6 + 8 * u ) * RAD; o[ C.proll ] = 0;
	o[ C.spitch ] = ( 2 + 12 * Math.sin( Math.PI * u ) ) * RAD; o[ C.syaw ] = - m * 20 * RAD * up; o[ C.sroll ] = 0;
	head( mo, o );
	o[ C.hpitch ] += 6 * RAD * u;
	for ( let s = 0; s < 2; s ++ ) {

		const i = ARMS + s * NA, front = s !== mo.lead, w = Math.sin( t * 9 + s * Math.PI ) * long, v = Math.cos( t * 9 + s * Math.PI ) * long;
		o[ i + A.flex ] = ( front ? mix( 24, 72, up ) : mix( 4, - 46, up ) ) * RAD + long * ( .5 + .8 * w );
		o[ i + A.out ] = ( front ? mix( 34, 22, up ) : mix( 40, 38, up ) ) * RAD + long * ( .5 + .35 * v );
		o[ i + A.turn ] = 12 * RAD;
		o[ i + A.elbow ] = ( front ? mix( 62, 78, up ) : mix( 56, 52, up ) ) * RAD - long * .3;
		o[ i + A.palm ] = 14 * RAD; o[ i + A.wrist ] = - 8 * RAD; o[ i + A.wristSide ] = 0;
		o[ i + A.curl ] = 26 * RAD; o[ i + A.shrug ] = ( 3 + 4 * up ) * RAD; o[ i + A.reach ] = ( front ? 8 : - 4 ) * RAD * up;

	}

}

function arms( mo, S, me, dt ) {

	const { rig, now } = mo, q = rig.q, over = mo.act === ACT.VAULT ? 1 - mo.lead : - 1;
	const u = S.t[ me ] / Math.max( S.span[ me ], .01 ), hold = over >= 0 ? ease( .10, .26, u ) * ( 1 - ease( .52, .70, u ) ) : 0;
	mo.gripW = over >= 0 ? hold : 0;
	for ( let s = 0; s < 2; s ++ ) {

		const b = rig.side[ s ], i = ARMS + s * NA, m = SIGN[ s ];
		axis( qa, 0, 0, 0, 1, m * now[ i + A.shrug ] );
		axis( qb, 0, 0, 1, 0, m * now[ i + A.reach ] );
		mul( q, b.clavicle * 4, qb, 0, qa, 0 );
		bend( q, b.upperarm * 4, now[ i + A.flex ], m * now[ i + A.out ], m * now[ i + A.turn ] );
		rig.twist[ s ] = m * now[ i + A.turn ];
		let elbow = clamp( now[ i + A.elbow ], LIMIT.elbow[ 0 ] * RAD, LIMIT.elbow[ 1 ] * RAD ), palm = now[ i + A.palm ], wrist = now[ i + A.wrist ];
		one( rig, b.clavicle ); one( rig, b.upperarm );
		// A hand that must be somewhere: on the obstacle, or not under the ground.
		const hand = mo.touchAt[ s ], knee = b.shin * 3;
		let w = s === over ? hold : 0, tx = mo.grip[ 0 ] - S.x[ me ], ty = mo.grip[ 1 ] + .035, tz = mo.grip[ 2 ] - S.z[ me ];
		if ( ! w && mo.touchW[ s ] > 0 ) { w = mo.touchW[ s ]; tx = hand[ 0 ] - S.x[ me ]; ty = hand[ 1 ]; tz = hand[ 2 ] - S.z[ me ]; }
		else if ( ! w && mo.spent > 0 ) { w = mo.spent; tx = rig.P[ knee ] + m * .012; ty = rig.P[ knee + 1 ] + .115 * rig.k; tz = rig.P[ knee + 2 ] - .045 * rig.k; }
		if ( ! w && ( mo.act === ACT.SLIDE || posedAct( mo.act ) ) ) {

			axis( q, b.forearm * 4, 1, 0, 0, elbow );
			one( rig, b.forearm ); one( rig, b.hand );
			const h = rig.P[ b.hand * 3 + 1 ], floor = mo.ground( S.x[ me ] + rig.P[ b.hand * 3 ], S.z[ me ] + rig.P[ b.hand * 3 + 2 ] ) + .045;
			if ( h < floor ) { w = 1; tx = rig.P[ b.hand * 3 ]; ty = floor; tz = rig.P[ b.hand * 3 + 2 ]; }

		}
		if ( w > 0 ) {

			const p = b.clavicle * 4;
			for ( let k = 0; k < 3; k ++ ) v3[ k ] = ( k === 0 ? tx : k === 1 ? ty : tz ) - rig.P[ b.upperarm * 3 + k ];
			turn( v3, 0, rig.Q, p, v3, 0, - 1 );
			// The elbow stays on the side it is on.
			v4[ 0 ] = 1; v4[ 1 ] = v4[ 2 ] = 0;
			turn( v4, 0, q, b.upperarm * 4, v4, 0 );
			const t = reachFor( qa, 0, rig.arms, s, v3[ 0 ], v3[ 1 ], v3[ 2 ], v4[ 0 ], v4[ 1 ], v4[ 2 ] );
			slerp( q, b.upperarm * 4, q, b.upperarm * 4, qa, 0, w );
			elbow = mix( elbow, t, w );
			one( rig, b.upperarm );
			now[ i + A.elbow ] = elbow;

		}
		axis( q, b.forearm * 4, 1, 0, 0, elbow );
		axis( qa, 0, 0, 1, 0, m * palm );
		axis( qb, 0, 0, 0, 1, - m * wrist );
		mul( qa, 0, qa, 0, qb, 0 );
		axis( qb, 0, 1, 0, 0, now[ i + A.wristSide ] );
		mul( q, b.hand * 4, qa, 0, qb, 0 );
		rig.twist[ 2 + s ] = m * palm;
		for ( let f = 0; f < 5; f ++ ) {

			const F = b.fingers[ f ], c = mix( now[ i + A.curl ] * ( f ? .86 + .09 * f : .42 ), f ? 1.06 + .03 * f : .62, mo.fist[ s ] );
			for ( let k = 0; k < 3; k ++ ) axis( q, F.bones[ k ] * 4, F.axis[ 0 ], F.axis[ 1 ], F.axis[ 2 ], c * ( k === 1 ? 1.25 : k ? .8 : .95 ) );

		}

	}

}

/** The head holds its line while the shoulders turn under it. */
function gaze( mo ) {

	const { rig, now } = mo, id = rig.id, q = rig.q;
	lean( qa, 0, mo.yaw * .85 + now[ C.hyaw ], now[ C.hpitch ], now[ C.hroll ] );
	// A little of the trunk's movement does get through.
	slerp( qa, 0, qa, 0, rig.Q, id.chest * 4, .10 );
	mulInv( qb, 0, rig.Q, id.chest * 4, qa, 0 );
	qc[ 0 ] = qc[ 1 ] = qc[ 2 ] = 0; qc[ 3 ] = 1;
	slerp( q, id.neck * 4, qc, 0, qb, 0, .46 );
	mulInv( q, id.head * 4, q, id.neck * 4, qb, 0 );

}

/** Hood and drawstrings: pendulums hung on the chest, driven by how it moves. */
function hang( mo, dt, S, me ) {

	const { rig, loose, chestV } = mo, ch = rig.id.chest;
	// Speed and acceleration of the chest, up-down and sideways, without the steady travel.
	const y = rig.P[ ch * 3 + 1 ], x = rig.P[ ch * 3 ] + S.x[ me ], z = rig.P[ ch * 3 + 2 ];
	if ( mo.first ) { chestV[ 0 ] = x; chestV[ 1 ] = y; chestV[ 2 ] = z; }
	const vx = ( x - chestV[ 0 ] ) / dt, vy = ( y - chestV[ 1 ] ) / dt, vz = ( z - chestV[ 2 ] ) / dt;
	const ax = clamp( ( vx - chestV[ 3 ] ) / dt, - 40, 40 ), ay = clamp( ( vy - chestV[ 4 ] ) / dt, - 40, 40 ), az = clamp( ( vz - chestV[ 5 ] ) / dt, - 40, 40 );
	chestV[ 0 ] = x; chestV[ 1 ] = y; chestV[ 2 ] = z; chestV[ 3 ] = vx; chestV[ 4 ] = vy; chestV[ 5 ] = vz;
	if ( mo.first ) return;
	// Which way is down, from the chest's point of view.
	v5[ 0 ] = 0; v5[ 1 ] = - 1; v5[ 2 ] = 0;
	turn( v5, 0, rig.Q, ch * 4, v5, 0, - 1 );
	const wind = mo.speed * mo.speed * .012;
	const n = 3, sub = Math.max( 1, Math.ceil( dt / .008 ) ), h = dt / sub;
	for ( let i = 0; i < n; i ++ ) {

		const cord = i > 0, o = i * 6, len = cord ? .15 : .11, k = cord ? 0 : 130, c = cord ? 5.5 : 9;
		for ( let j = 0; j < sub; j ++ ) {

			const gx = v5[ 0 ] * 9.81 - ax, gy = v5[ 1 ] * 9.81 - ay, gz = v5[ 2 ] * 9.81 - az + ( cord ? wind : wind * .4 );
			// Angle about X swings it to and fro, about Z side to side.
			const down = Math.max( - gy, 1.5 );
			let fx = - loose[ o ] * ( k + ( cord ? down / len : 0 ) ) - loose[ o + 2 ] * c, fz = - loose[ o + 1 ] * ( k + ( cord ? down / len : 0 ) ) - loose[ o + 3 ] * c;
			if ( cord ) { fx += - gz / len; fz += gx / len; } else { fx += ( gy + 9.81 ) * 1.6 / len * .35 - ( gz ) * .05 / len; fz += gx * .5 / len; }
			loose[ o + 2 ] += fx * h; loose[ o + 3 ] += fz * h;
			loose[ o ] += loose[ o + 2 ] * h; loose[ o + 1 ] += loose[ o + 3 ] * h;
			// The chest is in the way.
			const lo = cord ? - .04 : - .30, hi = cord ? .75 : .34, sw = cord ? .2 : .16;
			if ( loose[ o ] < lo ) { loose[ o ] = lo; loose[ o + 2 ] = Math.abs( loose[ o + 2 ] ) * .25; }
			if ( loose[ o ] > hi ) { loose[ o ] = hi; loose[ o + 2 ] *= - .2; }
			if ( Math.abs( loose[ o + 1 ] ) > sw ) { loose[ o + 1 ] = Math.sign( loose[ o + 1 ] ) * sw; loose[ o + 3 ] *= - .2; }

		}
		const b = i === 0 ? rig.id.hood : rig.side[ i - 1 ].cord;
		if ( b === undefined || b < 0 ) continue;
		axis( qa, 0, 0, 0, 1, loose[ o + 1 ] );
		axis( qb, 0, 1, 0, 0, loose[ o ] );
		mul( rig.q, b * 4, qa, 0, qb, 0 );

	}

}
