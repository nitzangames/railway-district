// Turns what the runner is doing into a pose, from rules rather than recorded clips.
//
// Feet lead. A foot on the ground is fixed there; its leg is whatever reaches it from the moving hips, and the heel comes up when the leg runs out of length.
// A foot in the air follows joint angles that start from where and how fast the leg left the ground and end exactly where the next contact will be.
// Everything else (hips, trunk, arms, head) is timed by the same stride. Changing what the runner does keeps the present pose and its speed and lets
// the difference die away, so nothing ever jumps.
import { Rig, SIGN } from './rig.js';
import { C, A, L, ARMS, NA, LEGS, NL, COUNT } from './channels.js';
import { G, KEYS, gaitAt, AIR, LIMIT } from './gait.js';
import { POSES, poseAt } from './poses.js';
import { mul, mulInv, turn, axis, bend, unbend, lean, slerp, clamp, ease, mix, RAD, TAU } from './quat.js';
import { R, ACT } from '../sim/runner.js';

export const STANCE = 0, SWING = 1, POSED = 2;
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

class Leg {

	constructor( s ) {

		this.s = s;
		this.mode = STANCE;
		this.a = new Float64Array( NL );		// joint angles now
		this.v = new Float64Array( NL );		// and how fast they change
		this.a0 = new Float64Array( NL );		// at lift-off
		this.v0 = new Float64Array( NL );
		this.a1 = new Float64Array( NL );		// at the coming contact
		this.v1 = new Float64Array( NL );
		this.b1 = new Float64Array( NL );
		this.at = new Float64Array( 3 );		// where the sole is planted: world x, height, world z of the ankle standing flat
		this.err = new Float64Array( 3 );		// what is left of the difference to that when it landed
		this.yaw = 0;
		this.goal = new Float64Array( 4 );		// where a foot in the air is heading: place and yaw
		this.ph = 0;
		this.lift = .6;							// stride share at which it left the ground
		this.u = 0;								// share of the air time done
		this.span = .4;							// seconds in the air
		this.path = null;						// AIR.lead, AIR.trail, or null for a stride
		this.pitch = 0;
		this.age = 0;							// seconds since contact
		this.free = 1;							// seconds since a pose let go of it; 1 and more in a stride
		this.load = 1;							// share of weight, for sound and dust
		this.out = false;						// cannot reach the ground any more

	}

}

export class Motion {

	constructor( rig, { ground = () => 0 } = {} ) {

		this.rig = rig;
		this.ground = ground;
		this.g = new Float64Array( KEYS.length );
		this.phase = .30;						// of the right leg; 0 is its contact
		this.legs = [ new Leg( 0 ), new Leg( 1 ) ];
		this.to = new Float64Array( COUNT );	// where the pose is headed
		this.now = new Float64Array( COUNT );	// where it is
		this.vel = new Float64Array( COUNT );
		this.off = new Float64Array( COUNT );	// the difference that dies away after a change
		this.offV = new Float64Array( COUNT );
		this.half = .08;
		this.act = ACT.RUN;
		this.lead = 0;							// leading side of a jump, slide, vault or fall
		this.time = 0;
		this.speed = 0;
		this.acc = new Float64Array( 2 );		// along and across, smoothed
		this.accV = new Float64Array( 2 );
		this.velPrev = new Float64Array( 2 );
		this.dip = 0; this.dipV = 0;			// knees giving on landing
		this.yaw = 0;
		this.look = new Float64Array( 2 );		// extra yaw and pitch for the eyes
		// For whoever moves this person: arms taken out of the stride (angles, and how much of them), hands that go to a place, fists round something, a bent back.
		this.arm = [ new Float64Array( NA ), new Float64Array( NA ) ];
		this.armW = new Float64Array( 2 );
		this.touch = [ { w: 0, at: new Float64Array( 3 ) }, { w: 0, at: new Float64Array( 3 ) } ];
		this.fist = new Float64Array( 2 );
		this.stoop = 0;
		this.jerk = 0; this.spent = 0;			// pulled back by the hood; bent over with hands on knees
		this.trip = 0;
		this.gripW = 0;
		this.grip = new Float64Array( 3 );
		this.morph = new Float64Array( 8 );		// elbow r l, knee r l, hip forward r l, hip back r l
		this.first = true;
		this.was = new Float64Array( 2 );		// root in the last frame
		this.pull = new Float64Array( 2 );		// acceleration, for guessing where the body will be
		this.steps = 0;
		this.loose = new Float64Array( 3 * 6 );	// hood and two cords: angles about X and Z, and their speeds
		this.chestV = new Float64Array( 6 );
		this.events = { contact: - 1, lift: - 1 };

	}

	// --- the stride --------------------------------------------------------------------------------------------------

	/** Hips and spine at a point of the stride. ph: phase of the right leg. */
	trunk( o, ph, speed ) {

		const g = this.g, k = this.rig.k, T = g[ G.stride ], duty = g[ G.duty ], run = ease( 1.9, 2.8, speed );
		const near = Math.cos( TAU * ( ph - .02 ) ), side = Math.cos( TAU * ( ph - duty * .5 ) );
		const step = T / 2, ts = Math.min( duty * T, step ), tf = step - ts, t = frac( ph * 2 ) * step, v0 = G_REAL * tf / 2;
		const spring = t < ts ? - v0 * ts / Math.PI * Math.sin( Math.PI * t / ts ) : v0 * ( t - ts ) - G_REAL * ( t - ts ) ** 2 / 2;
		const walk = g[ G.bob ] * Math.cos( 2 * TAU * ( ph - duty / 2 ) );
		const e = this.trip, lf = this.acc[ 0 ], ll = this.acc[ 1 ];
		o[ C.px ] = g[ G.sway ] * side * k;
		o[ C.py ] = ( - g[ G.sink ] + mix( walk, spring, run ) - .07 * e ) * k + this.dip;
		o[ C.pz ] = - .012 * run * k;
		o[ C.pyaw ] = g[ G.yaw ] * RAD * near;
		o[ C.proll ] = - g[ G.list ] * RAD * Math.cos( TAU * ( ph - duty * .42 ) ) + ll * .62;
		o[ C.ppitch ] = ( g[ G.tilt ] + 14 * e + 1.6 * run * Math.sin( 2 * TAU * ph - .6 ) ) * RAD + lf * .55 - this.dip * .8;
		o[ C.spitch ] = ( g[ G.lean ] + 20 * e ) * RAD + lf * .35 - this.dip * 1.2;
		o[ C.syaw ] = - g[ G.twist ] * RAD * near;
		o[ C.sroll ] = g[ G.list ] * .75 * RAD * Math.cos( TAU * ( ph - duty * .42 ) ) + ll * .20;

	}

	/** Arms in the stride: each goes with the opposite leg. */
	swing( o, ph, speed ) {

		const g = this.g, run = ease( 1.9, 2.8, speed ), e = this.trip;
		for ( let s = 0; s < 2; s ++ ) {

			const i = ARMS + s * NA, opp = ph + ( s ? 0 : .5 ), c = Math.cos( TAU * ( opp - .03 ) ), late = Math.cos( TAU * ( opp - .09 ) ), up = g[ G.armUp ], back = g[ G.armBack ];
			o[ i + A.flex ] = ( ( up + back ) / 2 + ( up - back ) / 2 * c ) * RAD + e * ( .9 + .5 * Math.sin( this.time * 11 + s * 2.4 ) );
			o[ i + A.out ] = ( g[ G.out ] - 3 * c * run ) * RAD + e * .75 - this.acc[ 1 ] * SIGN[ s ] * .35;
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
	roll( c ) {

		const g = this.g, a = g[ G.strike ] * RAD, f = g[ G.flat ], r = g[ G.rise ];
		if ( c < f ) return a * ( 1 - ease( 0, f, c ) );
		if ( c < r ) return 0;
		const t = ( c - r ) / ( 1 - r );
		return - g[ G.push ] * RAD * t * t * ( 1.6 - .6 * t );

	}

	/** Ankle over a sole planted at `at`, rolled by pitch about heel or ball. Writes world x, height, world z. */
	planted( o, at, yaw, pitch, s ) {

		const { rig } = this, toe = rig.side[ s ].toe * 3, up = pitch > 0, pz = up ? rig.heel[ s ][ 2 ] : rig.off[ toe + 2 ], py = up ? 0 : rig.ankle + rig.off[ toe + 1 ], h = rig.ankle - py;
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
	solveLeg( o, s, Hp, Hq, target, yaw, pitch, knee = 0 ) {

		const { rig } = this, b = rig.side[ s ], m = SIGN[ s ];
		turn( v3, 0, Hq, 0, rig.off, b.thigh * 3 );
		v3[ 0 ] = target[ 0 ] - Hp[ 0 ] - v3[ 0 ]; v3[ 1 ] = target[ 1 ] - Hp[ 1 ] - v3[ 1 ]; v3[ 2 ] = target[ 2 ] - Hp[ 2 ] - v3[ 2 ];
		const far = Math.hypot( v3[ 0 ], v3[ 1 ], v3[ 2 ] ) - rig.legs.far;
		turn( v3, 0, Hq, 0, v3, 0, - 1 );
		// The knee points where the foot does, give or take.
		const ky = yaw - m * knee;
		v4[ 0 ] = Math.cos( ky ); v4[ 1 ] = 0; v4[ 2 ] = - Math.sin( ky );
		turn( v4, 0, Hq, 0, v4, 0, - 1 );
		const t = rig.reachFor( qa, 0, rig.legs, s, v3[ 0 ], v3[ 1 ], v3[ 2 ], v4[ 0 ], v4[ 1 ], v4[ 2 ] );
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
	hips( Hp, Hq, p, yaw, x, y, z ) {

		const { N } = this.rig, c = Math.cos( yaw ), n = Math.sin( yaw ), px = p[ C.px ], pz = p[ C.pz ] + N[ 2 ];
		Hp[ 0 ] = x + px * c + pz * n; Hp[ 1 ] = y + p[ C.py ] + N[ 1 ]; Hp[ 2 ] = z - px * n + pz * c;
		lean( Hq, 0, yaw + p[ C.pyaw ], p[ C.ppitch ], p[ C.proll ] );

	}

	/** Where a foot should come down, `t` seconds from now: its sole's place in the world and which way it points. */
	aim( leg, t, S ) {

		const g = this.g, k = this.rig.k, m = SIGN[ leg.s ], ts = g[ G.duty ] * g[ G.stride ], still = 1 - ease( .1, .6, this.speed );
		const c = Math.cos( this.yaw ), n = Math.sin( this.yaw ), a = g[ G.ahead ] * ts;
		const vx = S[ R.VX ], vz = S[ R.VZ ], landing = this.act === ACT.AIR || this.act === ACT.VAULT;
		// Feet go to the outside of a turn, and forward to brake.
		const side = m * ( g[ G.width ] + .05 * this.trip + ( landing ? .02 : 0 ) ) * k - Math.tan( this.acc[ 1 ] ) * .55 * k, fwd = - Math.tan( this.acc[ 0 ] ) * .38 * k + ( landing ? .06 : 0 );
		const land = Math.min( t, .5 ), rest = t - land, ex = v_( vx, this.pull[ 0 ], land ), ez = v_( vz, this.pull[ 1 ], land );
		const x = S[ R.X ] + this.travel( S, 0, land ) + ex * ( rest + a ) + side * c - fwd * n, z = S[ R.Z ] + this.travel( S, 1, land ) + ez * ( rest + a ) - side * n - fwd * c + .010 * k * still;
		aimed[ 0 ] = x; aimed[ 2 ] = z; aimed[ 1 ] = this.ground( x, z );
		return this.yaw - m * g[ G.toeOut ] * RAD;

	}

	/** Pose of the leg at its next contact and just after, so that it arrives moving with the ground. */
	contact( leg, t, S ) {

		const g = this.g, T = g[ G.stride ], yaw = this.aim( leg, t, S ), ph0 = leg.s ? .5 : 0, d = .012, landing = this.act === ACT.AIR || this.act === ACT.VAULT;
		for ( let i = 0; i < 2; i ++ ) {

			const q = i * d, tt = t + q;
			this.trunk( body, ph0 + q / T, this.speed );
			// What is still left of the last change by then.
			const left = Math.exp( - t / Math.max( this.half, .01 ) * .7 );
			for ( let j = 0; j < 6; j ++ ) body[ j ] += this.off[ j ] * left;
			const x = S[ R.X ] + this.travel( S, 0, tt ), z = S[ R.Z ] + this.travel( S, 1, tt );
			this.hips( hp, hq, body, this.yaw, x, landing ? aimed[ 1 ] : S[ R.Y ], z );
			const pitch = this.roll( q / ( g[ G.duty ] * T ) );
			this.planted( v6, aimed, yaw, pitch, leg.s );
			this.solveLeg( i ? leg.b1 : leg.a1, leg.s, hp, hq, v6, yaw, pitch );

		}
		leg.goal[ 0 ] = aimed[ 0 ]; leg.goal[ 1 ] = aimed[ 1 ]; leg.goal[ 2 ] = aimed[ 2 ]; leg.goal[ 3 ] = yaw;
		for ( let j = 0; j < NL; j ++ ) leg.v1[ j ] = wrap( leg.b1[ j ] - leg.a1[ j ] ) / d;
		return yaw;

	}

	/** How far the body gets in t seconds along x (0) or z (1): it may still be speeding up, or coming to a stop. */
	travel( S, i, t ) {

		const v = S[ i ? R.VZ : R.VX ], a = this.pull[ i ];
		if ( v * a <= 0 ) t = a ? Math.min( t, - v / a ) : t;
		else t = Math.min( t, .5 );
		return v * t + a * t * t / 2;

	}

	leave( leg, path = null ) {

		leg.a0.set( leg.a );
		leg.v0.set( leg.v );
		for ( let j = 0; j < NL; j ++ ) leg.v0[ j ] = clamp( leg.v0[ j ], - 20, 20 );
		leg.free = leg.mode === POSED ? 0 : 1;
		leg.mode = SWING;
		leg.path = path;
		leg.u = 0;
		this.events.lift = leg.s;

	}

	/** Set a foot down: where it was heading, or (after a slide or fall) where it happens to be. */
	land( leg, S, here = false ) {

		if ( ! here ) {

			leg.mode = STANCE; leg.path = null; leg.age = 0; leg.out = false;
			leg.at[ 0 ] = leg.goal[ 0 ]; leg.at[ 1 ] = leg.goal[ 1 ]; leg.at[ 2 ] = leg.goal[ 2 ]; leg.yaw = leg.goal[ 3 ];
			leg.err.fill( 0 );
			this.events.contact = leg.s;
			this.steps ++;
			return;

		}

		const { rig } = this, f = rig.side[ leg.s ].foot, x = this.was[ 0 ] + rig.P[ f * 3 ], y = rig.P[ f * 3 + 1 ], z = this.was[ 1 ] + rig.P[ f * 3 + 2 ];
		leg.mode = STANCE;
		leg.path = null;
		leg.age = 0;
		leg.out = false;
		leg.yaw = this.footYaw( leg );
		const pitch = this.roll( 0 );
		leg.at[ 0 ] = leg.at[ 2 ] = leg.at[ 1 ] = 0;
		this.planted( v6, leg.at, leg.yaw, pitch, leg.s );
		leg.at[ 0 ] = x - v6[ 0 ]; leg.at[ 2 ] = z - v6[ 2 ];
		leg.at[ 1 ] = this.ground( leg.at[ 0 ], leg.at[ 2 ] );
		this.planted( v6, leg.at, leg.yaw, pitch, leg.s );
		leg.err[ 0 ] = 0; leg.err[ 1 ] = y - v6[ 1 ]; leg.err[ 2 ] = 0;
		this.events.contact = leg.s;
		this.steps ++;

	}

	footYaw( leg ) {

		const f = this.rig.side[ leg.s ].foot;
		v5[ 0 ] = 0; v5[ 1 ] = 0; v5[ 2 ] = - 1;
		turn( v5, 0, this.rig.Q, f * 4, v5, 0 );
		return Math.atan2( - v5[ 0 ], - v5[ 2 ] );

	}

	/** Joint angles through the air. */
	fly( leg, u, span ) {

		const g = this.g, p = leg.path, a = leg.a, { a0, v0, a1, v1 } = leg, e = this.trip;
		const hipUp = p ? p.hipUp * RAD : g[ G.hipUp ] * RAD * ( 1 - .25 * e ), hipAt = p ? p.hipUpAt : g[ G.hipUpAt ], kneeUp = ( p ? p.kneeUp : g[ G.kneeUp ] ) * RAD, kneeAt = p ? p.kneeUpAt : g[ G.kneeUpAt ], kneeMid = ( p ? p.kneeMid : g[ G.kneeMid ] ) * RAD, midAt = p ? p.kneeMidAt : g[ G.kneeMidAt ], toes = ( p ? p.toesUp : g[ G.toesUp ] ) * RAD;
		// Small steps lift the leg less.
		const small = p ? 1 : ease( .02, .5, this.speed ) * .75 + .25, hu = Math.max( mix( a1[ L.hip ], hipUp, small ), a1[ L.hip ] ), ku = mix( Math.max( a1[ L.knee ], a0[ L.knee ] ) + .25, kneeUp, small ), km = mix( ( ku + a1[ L.knee ] ) / 2, kneeMid, small );
		const t = u * span, w0 = CLAMP0, w1 = CLAMP1;
		for ( let j = 0; j < NL; j ++ ) { m0[ j ] = clamp( v0[ j ], w0[ 2 * j ], w0[ 2 * j + 1 ] ); m1[ j ] = clamp( v1[ j ], w1[ 2 * j ], w1[ 2 * j + 1 ] ); }
		a[ L.hip ] = curve1( t, a0[ L.hip ], m0[ L.hip ], hipAt * span, hu, ( 1 - hipAt ) * span, a1[ L.hip ], m1[ L.hip ] );
		a[ L.knee ] = curve( t, a0[ L.knee ], m0[ L.knee ], kneeAt * span, ku, ( midAt - kneeAt ) * span, km, ( 1 - midAt ) * span, a1[ L.knee ], m1[ L.knee ] );
		a[ L.ankle ] = curve1( t, a0[ L.ankle ], m0[ L.ankle ], .5 * span, toes, .5 * span, a1[ L.ankle ], m1[ L.ankle ] );
		for ( const j of ACROSS ) a[ j ] = herm( a0[ j ], m0[ j ], a1[ j ], m1[ j ], span, u );
		const ts = Math.min( span, .25 );
		a[ L.toe ] = herm( a0[ L.toe ], m0[ L.toe ], a1[ L.toe ], 0, ts, t / ts );
		// A joint leaves the ground, and meets it, at the speed it has there. What the path cannot take of that dies away within a few hundredths of a second.
		const e0 = t * Math.exp( - t / FADE ), e1 = ( span - t ) * Math.exp( ( t - span ) / FADE );
		for ( const j of ALONG ) a[ j ] += ( v0[ j ] - m0[ j ] ) * e0 - ( p ? 0 : clamp( v1[ j ] - m1[ j ], - 20, 20 ) * e1 );
		if ( a[ L.knee ] < .16 ) a[ L.knee ] = .16 - .09 * ( 1 - Math.exp( ( a[ L.knee ] - .16 ) / .09 ) );
		for ( const j of ACROSS ) a[ j ] = herm( a0[ j ], clamp( v0[ j ], - 3, 3 ), a1[ j ], clamp( v1[ j ], - 3, 3 ), span, u );
		a[ L.toe ] = herm( a0[ L.toe ], clamp( v0[ L.toe ], - 4, 4 ), a1[ L.toe ], 0, Math.min( span, .25 ), u * span / Math.min( span, .25 ) );

	}

	/** Keep a leg in the air on its own side of the body: turning hips would swing the folded shin behind the other leg. */
	apart( leg ) {

		const { rig } = this, a = leg.a, m = SIGN[ leg.s ], w = ease( 0, .22, leg.u ) * ease( 0, .25, 1 - leg.u ) * ease( .8, 2.2, this.speed ) * ease( 0, .14, leg.free );
		if ( w <= 0 ) return;
		const cy = Math.cos( this.yaw ), sy = Math.sin( this.yaw ), l1 = rig.legs.l1, l2 = rig.legs.l2, off = APART * rig.k;
		turn( v4, 0, rig.Q, 0, rig.off, rig.side[ leg.s ].thigh * 3 );
		const mid = rig.root[ 0 ] * cy - rig.root[ 2 ] * sy, hip = mid + v4[ 0 ] * cy - v4[ 2 ] * sy, to = mix( mid, - Math.tan( this.acc[ 1 ] ) * .55 * rig.k, .5 ) + m * off;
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
	putLeg( s ) {

		const { rig } = this, b = rig.side[ s ], a = this.legs[ s ].a, m = SIGN[ s ], q = rig.q;
		bend( q, b.thigh * 4, a[ L.hip ], m * a[ L.spread ], m * a[ L.hipTurn ] );
		axis( q, b.shin * 4, 1, 0, 0, - a[ L.knee ] );
		bend( q, b.foot * 4, a[ L.ankle ], m * a[ L.ankleRoll ], m * a[ L.ankleYaw ] );
		axis( q, b.toe * 4, 1, 0, 0, a[ L.toe ] );
		rig.twist[ 4 + s ] = m * a[ L.hipTurn ];
		for ( const i of [ b.thigh, b.shin, b.foot, b.toe ] ) rig.forward( i, i + 1 );

	}

	/** Lowest point of a shoe, above the ground under it. */
	clearance( s, S ) {

		const { rig } = this, f = rig.side[ s ].foot, t = rig.side[ s ].toe, P = rig.P;
		turn( v5, 0, rig.Q, f * 4, rig.heel[ s ], 0 );
		const heel = P[ f * 3 + 1 ] + v5[ 1 ];
		// Sole under the ball, and the toe's end.
		v5[ 0 ] = 0; v5[ 1 ] = - ( rig.ankle + rig.off[ t * 3 + 1 ] ); v5[ 2 ] = 0;
		turn( v6, 0, rig.Q, t * 4, v5, 0 );
		const ball = P[ t * 3 + 1 ] + v6[ 1 ];
		v5[ 2 ] = rig.tip[ s ][ 2 ] - rig.off[ t * 3 + 2 ];
		turn( v6, 0, rig.Q, t * 4, v5, 0 );
		const tip = P[ t * 3 + 1 ] + v6[ 1 ];
		return Math.min( heel, ball, tip ) - this.ground( S[ R.X ] + P[ f * 3 ], S[ R.Z ] + P[ f * 3 + 2 ] );

	}

	/** Raise a foot by h without changing how it is turned. */
	raise( s, h ) {

		const { rig } = this, b = rig.side[ s ], f = b.foot, a = this.legs[ s ].a, m = SIGN[ s ];
		v7[ 0 ] = rig.P[ f * 3 ]; v7[ 1 ] = rig.P[ f * 3 + 1 ] + h; v7[ 2 ] = rig.P[ f * 3 + 2 ];
		const pq = rig.id.pelvis * 4, toe = a[ L.toe ];
		for ( let k = 0; k < 4; k ++ ) { hq[ k ] = rig.Q[ pq + k ]; qf[ k ] = rig.Q[ f * 4 + k ]; }
		for ( let k = 0; k < 3; k ++ ) hp[ k ] = rig.P[ rig.id.pelvis * 3 + k ];
		turn( v3, 0, hq, 0, rig.off, b.thigh * 3 );
		for ( let k = 0; k < 3; k ++ ) v3[ k ] = v7[ k ] - hp[ k ] - v3[ k ];
		turn( v3, 0, hq, 0, v3, 0, - 1 );
		v4[ 0 ] = 1; v4[ 1 ] = v4[ 2 ] = 0;
		turn( v4, 0, rig.q, b.thigh * 4, v4, 0 );
		const t = rig.reachFor( qa, 0, rig.legs, s, v3[ 0 ], v3[ 1 ], v3[ 2 ], v4[ 0 ], v4[ 1 ], v4[ 2 ] );
		unbend( v5, 0, qa, 0 );
		a[ L.hip ] = v5[ 0 ]; a[ L.spread ] = v5[ 1 ] * m; a[ L.hipTurn ] = v5[ 2 ] * m; a[ L.knee ] = - t;
		axis( qb, 0, 1, 0, 0, t );
		mul( qa, 0, qa, 0, qb, 0 );
		mul( qa, 0, hq, 0, qa, 0 );
		mulInv( qa, 0, qa, 0, qf, 0 );
		unbend( v5, 0, qa, 0 );
		a[ L.ankle ] = clamp( v5[ 0 ], - 58 * RAD, 34 * RAD ); a[ L.ankleRoll ] = v5[ 1 ] * m; a[ L.ankleYaw ] = v5[ 2 ] * m; a[ L.toe ] = toe;
		this.putLeg( s );

	}

	// --- one frame ---------------------------------------------------------------------------------------------------

	/** S: state of the runner (sim/runner.js). Bones end up in `rig`, counted from the root at ( X, 0, Z ). */
	update( dt, S ) {

		const { rig, g, to, now, vel, off, offV, legs } = this, act = S[ R.ACT ];
		if ( dt <= 0 ) return;
		this.time += dt;
		this.events.contact = this.events.lift = - 1;
		this.yaw = S[ R.YAW ];
		const speed = this.speed = Math.hypot( S[ R.VX ], S[ R.VZ ] ), c = Math.cos( this.yaw ), n = Math.sin( this.yaw );

		// Lean with acceleration, as anyone must to stay up. Smoothed: a body has mass.
		if ( this.first ) { this.velPrev[ 0 ] = S[ R.VX ]; this.velPrev[ 1 ] = S[ R.VZ ]; }
		const ax = ( S[ R.VX ] - this.velPrev[ 0 ] ) / dt, az = ( S[ R.VZ ] - this.velPrev[ 1 ] ) / dt;
		this.velPrev[ 0 ] = S[ R.VX ]; this.velPrev[ 1 ] = S[ R.VZ ];
		const f = this.first ? 1 : 1 - Math.exp( - dt * 30 );
		this.pull[ 0 ] += ( ( this.first ? 0 : ax ) - this.pull[ 0 ] ) * f; this.pull[ 1 ] += ( ( this.first ? 0 : az ) - this.pull[ 1 ] ) * f;
		const fast = afoot( act );
		this.follow( 0, fast ? clamp( Math.atan( ( - ax * n - az * c ) / G_REAL ) * .62, - .30, .34 ) : 0, 11, dt );
		this.follow( 1, fast ? clamp( Math.atan( ( ax * c - az * n ) / G_REAL ) * .55, - .36, .36 ) : 0, 13, dt );
		this.trip = act === ACT.STUMBLE ? ease( 0, .12, S[ R.T ] ) * ease( 0, .55, S[ R.LEFT ] ) : this.trip * Math.exp( - dt * 9 );
		gaitAt( g, speed );
		if ( act === ACT.CAUGHT ) g[ G.stride ] = Math.min( g[ G.stride ], CATCH );	// small, quick steps to get the feet back under them
		const T = g[ G.stride ] * ( 1 - .16 * this.trip );

		// Knees and hips give when the ground comes up, then push back.
		this.dipV += ( - this.dip * 190 - this.dipV * 19 ) * dt;
		this.dip = clamp( this.dip + this.dipV * dt, - .34, .05 );

		if ( act !== this.act || this.first ) this.change( act, S );
		const posed = posedAct( act ), air = act === ACT.AIR;

		// Time runs on in the stride while moving, or while the feet are not yet under the body.
		if ( ! posed && ! air ) {

			const settle = speed < .12 && this.settled( S );
			if ( ! settle || legs[ 0 ].mode !== STANCE || legs[ 1 ].mode !== STANCE ) {

				if ( this.resting ) {

					// Set off with the foot that is further behind.
					this.resting = false;
					const a = legs[ 0 ].at, b = legs[ 1 ].at, vx = S[ R.VX ], vz = S[ R.VZ ], first = ( a[ 0 ] - b[ 0 ] ) * vx + ( a[ 2 ] - b[ 2 ] ) * vz < 0 ? 0 : 1;
					this.phase = frac( g[ G.duty ] - .02 - first * .5 );

				}
				this.phase = frac( this.phase + dt / T );

			} else { this.resting = true; for ( const leg of legs ) leg.out = false; }

		}

		// Where the pose is headed.
		if ( posed ) poseAt( to, act === ACT.SLIDE ? POSES.slide : act === ACT.VAULT ? POSES.vault : act === ACT.RISE ? POSES.rise : act === ACT.CRASH ? POSES.crash : POSES.fall, act === ACT.VAULT ? S[ R.T ] / S[ R.SPAN ] : act === ACT.DOWN ? .6 + S[ R.T ] : S[ R.T ], this.lead );
		else if ( air ) this.aloft( to, S );
		else { this.trunk( to, this.phase, speed ); this.swing( to, this.phase, speed ); this.rest( to, speed ); this.head( to ); this.held( to, S ); }
		if ( ! posed ) {

			to[ C.spitch ] += this.stoop;
			for ( let s = 0; s < 2; s ++ ) if ( this.armW[ s ] > 0 ) for ( let j = 0; j < NA; j ++ ) to[ ARMS + s * NA + j ] = mix( to[ ARMS + s * NA + j ], this.arm[ s ][ j ], this.armW[ s ] );

		}

		// Whatever differed at the last change dies away.
		if ( this.fresh ) {

			this.fresh = false;
			for ( let j = 0; j < LEGS; j ++ ) { off[ j ] = this.first ? 0 : now[ j ] - to[ j ]; offV[ j ] = this.first ? 0 : clamp( vel[ j ], - 12, 12 ) * .6; }
			for ( let s = 0; s < 2; s ++ ) for ( let j = 0; j < NL; j ++ ) { const i = LEGS + s * NL + j; off[ i ] = posed && ! this.first ? wrap( legs[ s ].a[ j ] - to[ i ] ) : 0; offV[ i ] = posed && ! this.first ? clamp( legs[ s ].v[ j ], - 14, 14 ) * .6 : 0; }

		}
		const y = 2 * LN2 / this.half, e = Math.exp( - y * dt );
		for ( let j = 0; j < COUNT; j ++ ) {

			const k = offV[ j ] + off[ j ] * y;
			off[ j ] = e * ( off[ j ] + k * dt );
			offV[ j ] = e * ( offV[ j ] - k * y * dt );
			const x = to[ j ] + off[ j ];
			vel[ j ] = this.first ? 0 : ( x - now[ j ] ) / dt;
			now[ j ] = x;

		}

		// Hips, spine.
		this.hips( rig.root, rig.q, now, this.yaw, 0, S[ R.Y ], 0 );
		const id = rig.id, q = rig.q;
		lean( q, id.spine1 * 4, now[ C.syaw ] * .22, now[ C.spitch ] * .34, now[ C.sroll ] * .34 );
		lean( q, id.spine2 * 4, now[ C.syaw ] * .36, now[ C.spitch ] * .34, now[ C.sroll ] * .34 );
		lean( q, id.chest * 4, now[ C.syaw ] * .42, now[ C.spitch ] * .32, now[ C.sroll ] * .32 );
		for ( const b of [ id.pelvis, id.spine1, id.spine2, id.chest ] ) rig.forward( b, b + 1 );

		if ( ! posed && ! air ) this.settle( S );
		for ( const leg of legs ) this.step( leg, dt, S, T, posed, air );
		this.arms( S, dt );
		this.gaze();
		this.hang( dt, S );
		rig.forward();
		for ( let s = 0; s < 2; s ++ ) {

			this.morph[ s ] = clamp( now[ ARMS + s * NA + A.elbow ] / ( 105 * RAD ), 0, 1.15 );
			this.morph[ 2 + s ] = clamp( legs[ s ].a[ L.knee ] / ( 100 * RAD ), 0, 1.15 );
			this.morph[ 4 + s ] = clamp( legs[ s ].a[ L.hip ] / ( 55 * RAD ), 0, 1.4 );
			this.morph[ 6 + s ] = clamp( - legs[ s ].a[ L.hip ] / ( 28 * RAD ), 0, 1.3 );

		}
		this.was[ 0 ] = S[ R.X ]; this.was[ 1 ] = S[ R.Z ];
		this.first = false;

	}

	follow( i, goal, w, dt ) {

		const { acc, accV } = this, e = Math.exp( - w * dt ), k = accV[ i ] + ( acc[ i ] - goal ) * w;
		acc[ i ] = goal + e * ( acc[ i ] - goal + k * dt );
		accV[ i ] = e * ( accV[ i ] - k * w * dt );

	}

	/** Are both feet where someone standing here would have them? */
	settled( S ) {

		for ( const leg of this.legs ) {

			if ( leg.mode !== STANCE ) return false;
			this.aim( leg, 0, S );
			if ( Math.hypot( leg.at[ 0 ] - aimed[ 0 ], leg.at[ 2 ] - aimed[ 2 ] ) > ( this.resting ? .13 : .05 ) * this.rig.k ) return false;

		}
		return true;

	}

	/** A new action begins. */
	change( act, S ) {

		const { legs, phase } = this, was = this.act, duty = this.g[ G.duty ];
		this.act = act;
		this.fresh = true;
		const ground = afoot( act ), wasPosed = posedAct( was );
		if ( this.first ) {

			for ( const leg of legs ) { leg.yaw = this.aim( leg, 0, S ); leg.at.set( aimed ); }
			this.resting = true;
			return;

		}
		// The leg in front, or on its way there, leads.
		const front = frac( phase + .22 ) < .5 ? 0 : 1;
		if ( act === ACT.AIR ) {

			this.lead = 1 - ( frac( phase ) < .5 ? 0 : 1 );			// push off from the foot that is down
			this.half = .07;
			this.fall0 = S[ R.VY ] <= .5;

		} else if ( act === ACT.SLIDE ) { this.lead = front; this.half = .07; }
		else if ( act === ACT.VAULT ) {

			this.lead = 1 - ( frac( phase ) < .5 ? 0 : 1 );
			this.half = .055;
			// Hand on the obstacle, beside the body on the side away from the legs.
			const m = SIGN[ 1 - this.lead ];
			this.grip[ 0 ] = S[ R.PX ] + m * .30; this.grip[ 1 ] = S[ R.PY ]; this.grip[ 2 ] = S[ R.PZ ] - .16;

		} else if ( act === ACT.FALL ) { this.lead = front; this.half = .075; }
		else if ( act === ACT.CRASH ) { this.lead = front; this.half = .05; }
		else if ( act === ACT.DOWN ) this.half = .1;
		else if ( act === ACT.RISE ) this.half = .18;
		else if ( ground && ( was === ACT.AIR || was === ACT.VAULT ) ) {

			// Down again: the leading foot takes the weight, the other is already swinging through.
			this.phase = this.lead ? .5 : 0;
			this.half = .085;
			const v = was === ACT.AIR ? Math.min( 9, this.vyLast ) : 2.2;
			this.dipV -= .30 * v;
			const a = legs[ this.lead ], b = legs[ 1 - this.lead ];
			this.land( a, S, a.mode === POSED );
			if ( b.mode !== SWING ) this.leave( b );
			a.ph = 0; b.ph = .5;
			this.join( b, .5 );

		} else if ( ground && wasPosed ) {

			const up = was === ACT.RISE || was === ACT.DOWN;
			this.half = up ? .13 : .10;
			this.phase = this.lead ? .5 : 0;
			const a = legs[ this.lead ], b = legs[ 1 - this.lead ];
			this.land( a, S, true );
			this.leave( b );
			a.ph = 0; b.ph = .5;
			b.lift = .5 - ( up ? .02 : .10 );

		} else this.half = .08;
		if ( act === ACT.AIR || ( ground && was === ACT.SLIDE ) ) void duty;

	}

	/** Keep a swinging leg where it is in its path, but make it land with the stride: at phase `ph` now. */
	join( leg, ph ) { leg.lift = ( ph - leg.u ) / Math.max( 1 - leg.u, .05 ); }

	/** Hips come down as far as the leg that has just landed needs. */
	settle( S ) {

		const { rig, g } = this;
		let drop = 0;
		for ( const leg of this.legs ) {

			const c = frac( this.phase + leg.s * .5 ) / g[ G.duty ];
			if ( leg.mode !== STANCE || c > .55 && ! this.resting ) continue;
			this.planted( v6, leg.at, leg.yaw, this.resting ? 0 : this.roll( clamp( c ) ), leg.s );
			turn( v3, 0, rig.q, 0, rig.off, rig.side[ leg.s ].thigh * 3 );
			const dx = v6[ 0 ] - S[ R.X ] - rig.root[ 0 ] - v3[ 0 ], dz = v6[ 2 ] - S[ R.Z ] - rig.root[ 2 ] - v3[ 2 ], up = rig.root[ 1 ] + v3[ 1 ] - v6[ 1 ], l = rig.legs.far - SPARE * rig.k;
			drop = Math.max( drop, ( up - Math.sqrt( Math.max( l * l - dx * dx - dz * dz, .01 ) ) ) * ( 1 - ease( .40, .55, this.resting ? 0 : c ) ) );

		}
		if ( drop > 0 ) { rig.root[ 1 ] -= Math.min( drop, .16 ); for ( const b of [ rig.id.pelvis, rig.id.spine1, rig.id.spine2, rig.id.chest ] ) rig.forward( b, b + 1 ); }
		this.drop = drop;

	}

	step( leg, dt, S, T, posed, air ) {

		const { rig, now } = this, s = leg.s, g = this.g, old = prev;
		old.set( leg.a );
		leg.age += dt;
		leg.free += dt;
		if ( posed ) {

			leg.mode = POSED;
			for ( let j = 0; j < NL; j ++ ) leg.a[ j ] = now[ LEGS + s * NL + j ];
			this.putLeg( s );
			const h = this.clearance( s, S );
			if ( h < .004 ) this.raise( s, .004 - h );
			// The end of a vault is a landing.
			if ( this.act === ACT.VAULT ) { leg.u = 0; }

		} else {

			const ph = frac( this.phase + s * .5 ), duty = g[ G.duty ], wrapped = ph < leg.ph - .5, before = this.resting ? ph : ph - dt / T;
			leg.ph = ph;
			if ( leg.mode === POSED ) this.leave( leg );
			if ( air ) {

				const lead = s === this.lead, left = S[ R.LEFT ];
				if ( leg.mode === STANCE ) { this.stand( leg, dt, S, clamp( ph / duty ), air ); if ( leg.out || this.fall0 || S[ R.T ] > .12 ) { leg.out = true; leg.a.set( old ); } }
				if ( leg.mode === STANCE && leg.out ) { this.leave( leg, lead ? AIR.lead : AIR.trail ); leg.u = 0; }
				else if ( leg.mode === SWING && ! leg.path ) { this.leave( leg, lead ? AIR.lead : AIR.trail ); }
				if ( leg.mode === SWING ) {

					const rest = left + ( lead ? 0 : T * .5 );
					leg.span = Math.max( leg.u * leg.span + rest, .12 );
					leg.u = clamp( leg.u + dt / Math.max( rest + dt, .02 ) * ( 1 - leg.u ), 0, lead ? 1 : .97 );
					this.contact( leg, rest, S );
					this.fly( leg, leg.u, leg.span );
					this.apart( leg );
					this.putLeg( s );
					this.vyLast = - S[ R.VY ];

				}

			} else {

				// Up at the end of its time on the ground, or earlier if the body has left it behind.
				if ( leg.mode === STANCE && ! this.resting && ph < .97 && ! wrapped ) {

					if ( ph <= duty ) { this.stand( leg, dt, S, clamp( ph / duty ), air ); if ( leg.out && ph > duty * .45 ) leg.a.set( old ); }
					if ( ph > duty || leg.out && ph > duty * .45 ) { this.leave( leg ); leg.lift = Math.max( before, 0 ); }

				}

				const air_ = 1 - leg.lift, u = ( ph - leg.lift ) / air_;
				if ( leg.mode === SWING && ( wrapped || u >= 1 ) ) this.land( leg, S );
				if ( leg.mode === SWING ) {

					leg.u = clamp( u, 0, 1 );
					leg.span = air_ * T;
					this.contact( leg, ( 1 - ph ) * T, S );
					this.fly( leg, leg.u, leg.span );
					this.apart( leg );
					this.putLeg( s );
					const h = this.clearance( s, S ), need = ( .004 + .016 * Math.sin( Math.PI * clamp( leg.u * 1.05 ) ) ) * rig.k;
					// Eased in and out: a foot that is suddenly held up looks like a stumble.
					const w = ease( 0, .12, leg.u ) * ease( 0, .06, 1 - leg.u ), x = need - h, up = mix( Math.max( 0, - h ), ( x + Math.sqrt( x * x + 4e-4 ) ) / 2, w );
					if ( up > 2e-4 ) this.raise( s, up );

				}

			}
			if ( leg.mode === STANCE && ! air ) this.stand( leg, dt, S, clamp( ph / duty ), air );

		}
		for ( let j = 0; j < NL; j ++ ) leg.v[ j ] = this.first ? 0 : wrap( leg.a[ j ] - old[ j ] ) / dt;
		leg.load = leg.mode === STANCE ? Math.sin( Math.PI * clamp( frac( this.phase + s * .5 ) / g[ G.duty ], .02, .98 ) ) : 0;

	}

	/** A foot on the ground: the leg reaches down to it. */
	stand( leg, dt, S, c, air ) {

		const { rig } = this, s = leg.s, f = Math.exp( - dt / .035 );
		for ( let k = 0; k < 3; k ++ ) { leg.err[ k ] *= f; hp[ k ] = rig.P[ rig.id.pelvis * 3 + k ]; }
		for ( let k = 0; k < 4; k ++ ) hq[ k ] = rig.Q[ rig.id.pelvis * 4 + k ];
		let pitch = this.resting ? 0 : this.roll( c );
		const reach = ( p ) => {

			this.planted( v6, leg.at, leg.yaw, p, s );
			v6[ 0 ] += leg.err[ 0 ] - S[ R.X ]; v6[ 1 ] += leg.err[ 1 ]; v6[ 2 ] += leg.err[ 2 ] - S[ R.Z ];
			return this.solveLeg( leg.a, s, hp, hq, v6, leg.yaw, p );

		};
		// Out of leg: up on the toes, as far as that goes.
		// The heel starts to rise a little before that, so that the leg does not straighten into a stop.
		const far = reach( pitch ), room = - SPARE * rig.k - far, soft = air ? 0 : SOFT * rig.k * ease( .40, .58, c ) * ( 1 - ease( .05, .11, room ) ), slack = - SPARE * rig.k - ( soft > 0 ? ( Math.sqrt( room * room + soft * soft ) - Math.abs( room ) ) / 2 + Math.max( room, 0 ) : 0 );
		if ( far > slack + 1e-7 ) {

			let lo = - 76 * RAD, hi = pitch;
			if ( c < .4 && ! air ) lo = pitch;
			else if ( reach( lo ) > slack ) { leg.out = true; lo = Math.min( pitch, leg.pitch ); if ( ! air ) this.stretched = true; }
			else for ( let i = 0; i < 9; i ++ ) { const mid = ( lo + hi ) / 2; if ( reach( mid ) > slack ) hi = mid; else lo = mid; }
			pitch = lo;
			reach( pitch );

		}
		if ( c > .45 && - pitch > MOST && ! air ) leg.out = true;
		// A shin can lean only so far over a flat foot; then the heel comes up.
		for ( let i = 0; i < 3 && leg.a[ L.ankle ] > 34 * RAD; i ++ ) reach( pitch -= leg.a[ L.ankle ] - 33.5 * RAD );
		leg.pitch = pitch;
		this.putLeg( s );

	}

	// --- upper body --------------------------------------------------------------------------------------------------

	/** Standing: breathing, and weight drifting from foot to foot. */
	rest( o, speed ) {

		const w = 1 - ease( .05, 1.0, speed ), t = this.time;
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

	/** Caught by the hood: chest and head snap back, arms fly up; then, standing, out of breath with hands on knees. */
	held( o, S ) {

		const on = this.act === ACT.CAUGHT, t = S[ R.T ], k = this.rig.k;
		const e = this.jerk = on ? ease( .02, .14, t ) * ( 1 - ease( .55, 1.05, t ) ) : 0, b = this.spent = on ? ease( .95, 1.55, t ) * ( 1 - ease( .3, 1.6, this.speed ) ) : 0;
		if ( ! on ) return;
		o[ C.ppitch ] += ( - 2 * e + 20 * b ) * RAD; o[ C.spitch ] += ( - 15 * e + 27 * b ) * RAD; o[ C.hpitch ] += ( 13 * e + 20 * b ) * RAD;
		o[ C.pz ] += .075 * b * k; o[ C.py ] -= .05 * b * k;
		for ( let s = 0; s < 2; s ++ ) {

			const i = ARMS + s * NA, w = Math.sin( this.time * 13 + s * 2 ) * 9;
			for ( const [ c, x, y ] of [ [ A.flex, 58 + w + s * 14, 58 ], [ A.out, 46 - s * 8, 14 ], [ A.elbow, 58 + w, 16 ], [ A.curl, 14, 22 ], [ A.wrist, - 24, - 34 ], [ A.shrug, 12, 9 ], [ A.turn, 4, 10 ] ] ) o[ i + c ] = mix( mix( o[ i + c ], x * RAD, e ), y * RAD, b );

		}
		o[ C.spitch ] += b * .035 * Math.sin( this.time * 7.5 );

	}

	head( o ) {

		o[ C.hyaw ] = this.look[ 0 ] - this.acc[ 1 ] * .55;
		o[ C.hpitch ] = this.look[ 1 ] + ( 3 + 2 * ease( 3, 9, this.speed ) + 8 * this.trip ) * RAD;
		o[ C.hroll ] = this.acc[ 1 ] * .30;

	}

	/** In the air: one arm up in front, the other out behind; both come down for the landing. */
	aloft( o, S ) {

		const span = S[ R.T ] + S[ R.LEFT ], u = clamp( S[ R.T ] / Math.max( span, .05 ) ), m = SIGN[ this.lead ], up = 1 - ease( .30, .85, u ), long = ease( .55, 1.0, S[ R.LEFT ] ) * ease( .2, .5, S[ R.T ] ), t = this.time;
		o[ C.px ] = 0; o[ C.py ] = - .015 - .03 * ease( .7, 1, u ); o[ C.pz ] = 0;
		o[ C.pyaw ] = m * 9 * RAD * ( 1 - .6 * u );
		o[ C.ppitch ] = ( 6 + 8 * u ) * RAD; o[ C.proll ] = 0;
		o[ C.spitch ] = ( 2 + 12 * Math.sin( Math.PI * u ) ) * RAD; o[ C.syaw ] = - m * 20 * RAD * up; o[ C.sroll ] = 0;
		this.head( o );
		o[ C.hpitch ] += 6 * RAD * u;
		for ( let s = 0; s < 2; s ++ ) {

			const i = ARMS + s * NA, front = s !== this.lead, w = Math.sin( t * 9 + s * Math.PI ) * long, v = Math.cos( t * 9 + s * Math.PI ) * long;
			o[ i + A.flex ] = ( front ? mix( 24, 72, up ) : mix( 4, - 46, up ) ) * RAD + long * ( .5 + .8 * w );
			o[ i + A.out ] = ( front ? mix( 34, 22, up ) : mix( 40, 38, up ) ) * RAD + long * ( .5 + .35 * v );
			o[ i + A.turn ] = 12 * RAD;
			o[ i + A.elbow ] = ( front ? mix( 62, 78, up ) : mix( 56, 52, up ) ) * RAD - long * .3;
			o[ i + A.palm ] = 14 * RAD; o[ i + A.wrist ] = - 8 * RAD; o[ i + A.wristSide ] = 0;
			o[ i + A.curl ] = 26 * RAD; o[ i + A.shrug ] = ( 3 + 4 * up ) * RAD; o[ i + A.reach ] = ( front ? 8 : - 4 ) * RAD * up;

		}

	}

	arms( S, dt ) {

		const { rig, now } = this, q = rig.q, over = this.act === ACT.VAULT ? 1 - this.lead : - 1;
		const u = S[ R.T ] / Math.max( S[ R.SPAN ], .01 ), hold = over >= 0 ? ease( .10, .26, u ) * ( 1 - ease( .52, .70, u ) ) : 0;
		this.gripW = over >= 0 ? hold : 0;
		for ( let s = 0; s < 2; s ++ ) {

			const b = rig.side[ s ], i = ARMS + s * NA, m = SIGN[ s ];
			axis( qa, 0, 0, 0, 1, m * now[ i + A.shrug ] );
			axis( qb, 0, 0, 1, 0, m * now[ i + A.reach ] );
			mul( q, b.clavicle * 4, qb, 0, qa, 0 );
			bend( q, b.upperarm * 4, now[ i + A.flex ], m * now[ i + A.out ], m * now[ i + A.turn ] );
			rig.twist[ s ] = m * now[ i + A.turn ];
			let elbow = clamp( now[ i + A.elbow ], LIMIT.elbow[ 0 ] * RAD, LIMIT.elbow[ 1 ] * RAD ), palm = now[ i + A.palm ], wrist = now[ i + A.wrist ];
			for ( const k of [ b.clavicle, b.upperarm ] ) rig.forward( k, k + 1 );
			// A hand that must be somewhere: on the obstacle, or not under the ground.
			const touch = this.touch[ s ], knee = b.shin * 3;
			let w = s === over ? hold : 0, tx = this.grip[ 0 ] - S[ R.X ], ty = this.grip[ 1 ] + .035, tz = this.grip[ 2 ] - S[ R.Z ];
			if ( ! w && touch.w > 0 ) { w = touch.w; tx = touch.at[ 0 ] - S[ R.X ]; ty = touch.at[ 1 ]; tz = touch.at[ 2 ] - S[ R.Z ]; }
			else if ( ! w && this.spent > 0 ) { w = this.spent; tx = rig.P[ knee ] + m * .012; ty = rig.P[ knee + 1 ] + .115 * rig.k; tz = rig.P[ knee + 2 ] - .045 * rig.k; }
			if ( ! w && ( this.act === ACT.SLIDE || posedAct( this.act ) ) ) {

				axis( q, b.forearm * 4, 1, 0, 0, elbow );
				for ( const k of [ b.forearm, b.hand ] ) rig.forward( k, k + 1 );
				const h = rig.P[ b.hand * 3 + 1 ], floor = this.ground( S[ R.X ] + rig.P[ b.hand * 3 ], S[ R.Z ] + rig.P[ b.hand * 3 + 2 ] ) + .045;
				if ( h < floor ) { w = 1; tx = rig.P[ b.hand * 3 ]; ty = floor; tz = rig.P[ b.hand * 3 + 2 ]; }

			}
			if ( w > 0 ) {

				const p = b.clavicle * 4;
				for ( let k = 0; k < 3; k ++ ) v3[ k ] = ( k === 0 ? tx : k === 1 ? ty : tz ) - rig.P[ b.upperarm * 3 + k ];
				turn( v3, 0, rig.Q, p, v3, 0, - 1 );
				// The elbow stays on the side it is on.
				v4[ 0 ] = 1; v4[ 1 ] = v4[ 2 ] = 0;
				turn( v4, 0, q, b.upperarm * 4, v4, 0 );
				const t = rig.reachFor( qa, 0, rig.arms, s, v3[ 0 ], v3[ 1 ], v3[ 2 ], v4[ 0 ], v4[ 1 ], v4[ 2 ] );
				slerp( q, b.upperarm * 4, q, b.upperarm * 4, qa, 0, w );
				elbow = mix( elbow, t, w );
				rig.forward( b.upperarm, b.upperarm + 1 );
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

				const F = b.fingers[ f ], c = mix( now[ i + A.curl ] * ( f ? .86 + .09 * f : .42 ), f ? 1.06 + .03 * f : .62, this.fist[ s ] );
				for ( let k = 0; k < 3; k ++ ) axis( q, F.bones[ k ] * 4, F.axis[ 0 ], F.axis[ 1 ], F.axis[ 2 ], c * ( k === 1 ? 1.25 : k ? .8 : .95 ) );

			}

		}

	}

	/** The head holds its line while the shoulders turn under it. */
	gaze() {

		const { rig, now } = this, id = rig.id, q = rig.q;
		lean( qa, 0, this.yaw * .85 + now[ C.hyaw ], now[ C.hpitch ], now[ C.hroll ] );
		// A little of the trunk's movement does get through.
		slerp( qa, 0, qa, 0, rig.Q, id.chest * 4, .10 );
		mulInv( qb, 0, rig.Q, id.chest * 4, qa, 0 );
		qc[ 0 ] = qc[ 1 ] = qc[ 2 ] = 0; qc[ 3 ] = 1;
		slerp( q, id.neck * 4, qc, 0, qb, 0, .46 );
		mulInv( q, id.head * 4, q, id.neck * 4, qb, 0 );

	}

	/** Hood and drawstrings: pendulums hung on the chest, driven by how it moves. */
	hang( dt, S ) {

		const { rig, loose, chestV } = this, ch = rig.id.chest;
		// Speed and acceleration of the chest, up-down and sideways, without the steady travel.
		const y = rig.P[ ch * 3 + 1 ], x = rig.P[ ch * 3 ] + S[ R.X ], z = rig.P[ ch * 3 + 2 ];
		if ( this.first ) { chestV[ 0 ] = x; chestV[ 1 ] = y; chestV[ 2 ] = z; }
		const vx = ( x - chestV[ 0 ] ) / dt, vy = ( y - chestV[ 1 ] ) / dt, vz = ( z - chestV[ 2 ] ) / dt;
		const ax = clamp( ( vx - chestV[ 3 ] ) / dt, - 40, 40 ), ay = clamp( ( vy - chestV[ 4 ] ) / dt, - 40, 40 ), az = clamp( ( vz - chestV[ 5 ] ) / dt, - 40, 40 );
		chestV[ 0 ] = x; chestV[ 1 ] = y; chestV[ 2 ] = z; chestV[ 3 ] = vx; chestV[ 4 ] = vy; chestV[ 5 ] = vz;
		if ( this.first ) return;
		// Which way is down, from the chest's point of view.
		v5[ 0 ] = 0; v5[ 1 ] = - 1; v5[ 2 ] = 0;
		turn( v5, 0, rig.Q, ch * 4, v5, 0, - 1 );
		const wind = this.speed * this.speed * .012;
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

}

const ACROSS = [ L.spread, L.hipTurn, L.ankleRoll, L.ankleYaw ], ALONG = [ L.hip, L.knee, L.ankle, L.toe ];
// How fast each joint may still be moving where its path through the air begins and ends: least and greatest, in the order of channels.js.
const CLAMP0 = [ - 5, 9, - 3, 3, - 3, 3, - 2, 13, - 6, 4, - 3, 3, - 3, 3, - 4, 4 ], CLAMP1 = [ - 12, 3, - 3, 3, - 3, 3, - 3, 4, - 1, 1.5, - 3, 3, - 3, 3, 0, 0 ];
const m0 = new Float64Array( NL ), m1 = new Float64Array( NL );
const v3 = new Float64Array( 3 ), v4 = new Float64Array( 3 ), v5 = new Float64Array( 3 ), v6 = new Float64Array( 3 ), v7 = new Float64Array( 3 ), aimed = new Float64Array( 3 );
const qa = new Float64Array( 4 ), qb = new Float64Array( 4 ), qc = new Float64Array( 4 ), qf = new Float64Array( 4 ), hp = new Float64Array( 3 ), hq = new Float64Array( 4 ), body = new Float64Array( COUNT ), prev = new Float64Array( NL );

export { Rig };
