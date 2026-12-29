// How a face behaves: it blinks, looks where the person is going, breathes with the work, and shows what happens to them.
// updateFace() runs after the body has been moved, because the eyes make up for what the head does.
import { ACT } from '../sim/gameData.js';
import { F, MOOD, NF } from './moods.js';
import { clamp, ease, lean, mix, mulInv, turn } from './quat.js';
import { one } from './rig.js';

const CLOSE = .070, HOLD = .035, REOPEN = .170, qa = new Float64Array( 4 ), qb = new Float64Array( 4 ), v = new Float64Array( 3 ), said = new Float64Array( NF );

/** The same faces for the same seed, whatever the frame rate asks for in between. */
function random( face ) {

	let x = face.dice | 0 || 1;
	x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
	face.dice = x;
	return ( x >>> 0 ) / 4294967296;

}

/** What they were saying when they were put somewhere else goes on: the watchman shouts in the same moment as they appear. hush() ends it. */
const SPEECH = [ 'line', 'lineAge', 'after', 'afterAge' ];
export function hush( face ) { face.line = face.after = null; face.lineAge = face.afterAge = 0; }

export function resetFace( face ) {

	for ( const k in face ) if ( SPEECH.includes( k ) ) continue; else if ( face[ k ] instanceof Float64Array && ! k.startsWith( 'pin' ) ) face[ k ].fill( 0 ); else if ( typeof face[ k ] === 'number' && k !== 'seed' && k !== 'temper' ) face[ k ] = 0;
	face.dice = face.seed * 7919;
	face.next = .8 + 2 * random( face );
	face.blink = 9;
	face.mood = null;
	return face;

}

/** Something happens to them that shows for a while. */
export function feel( face, mood, amount = 1, seconds = 1 ) { face.mood = mood; face.moodW = amount; face.moodLeft = seconds; }

/** Say something `delay` seconds from now, and maybe something else after it. Lines are in moods.js. */
export function speak( face, line, delay = 0, after = null, afterDelay = 0 ) { face.line = line; face.lineAge = - delay; face.after = after; face.afterAge = - afterDelay; }

export function blink( face ) { if ( face.blink > CLOSE + HOLD ) { face.blink = 0; face.blinks ++; } }

/** Hold a face still. shape: values by the names in F, in small letters; eyes: yaw, pitch. Without arguments it comes alive again. */
export function pinFace( face, shape = null, yaw = 0, pitch = 0 ) {

	face.pinned = shape !== null;
	if ( shape ) for ( const k in F ) face.pin[ F[ k ] ] = shape[ k.toLowerCase() ] ?? 0;
	face.pinEyes[ 0 ] = yaw; face.pinEyes[ 1 ] = pitch;

}

const add = ( o, mood, w ) => { for ( let i = 0; i < NF; i ++ ) o[ i ] += mood[ i ] * w; };
const over = ( o, mood, w ) => { for ( let i = 0; i < NF; i ++ ) o[ i ] += ( mood[ i ] - o[ i ] ) * w; };

/** mo: the person's movement (motionData.js), already brought up to now. S, me: bodies, and which of them this is. */
export function updateFace( face, mo, dt, S, me ) {

	if ( ! ( dt > 0 ) ) return;
	const act = S.act[ me ], speed = mo.speed, { to, now } = face;
	face.age = act === face.act ? face.age + dt : 0;
	if ( act !== face.act ) {

		if ( act === ACT.STUMBLE || act === ACT.CRASH || act === ACT.FALL ) blink( face );
		if ( face.act === ACT.AIR ) { face.dip = clamp( ( face.fall - 2 ) / 9 ); if ( face.fall > 8 ) blink( face ); }
		face.act = act;

	}
	face.fall = act === ACT.AIR ? Math.max( 0, - S.vy[ me ] ) : 0;
	face.dip *= Math.exp( - dt * 4.5 );
	const t = face.age;

	// Out of breath sooner than back in it.
	const work = act === ACT.CAUGHT ? 1 : ease( 3, 15, speed );
	face.tired += ( work - face.tired ) * ( 1 - Math.exp( - dt / ( work > face.tired ? 7 : 12 ) ) );
	face.breath = ( face.breath + dt * mix( .24, .95, Math.max( face.tired, mo.spent ) ) ) % 1;
	const air = .5 - .5 * Math.cos( face.breath * 2 * Math.PI );

	mood( face, mo, act, t, speed );
	if ( act !== ACT.CRASH ) to[ F.OPEN ] += air * ( .03 + .20 * face.tired + .24 * mo.spent );
	to[ F.UP ] += .10 * air * mo.spent;
	if ( face.moodLeft > 0 ) { face.moodLeft -= dt; over( to, face.mood, face.moodW * ease( 0, .35, face.moodLeft ) ); }

	// Quick to show, slow to go; the eyes narrow and widen quickest.
	for ( let i = 0; i < NF; i ++ ) now[ i ] += ( to[ i ] - now[ i ] ) * ( 1 - Math.exp( - dt * ( i === F.LIDS ? 20 : Math.abs( to[ i ] ) > Math.abs( now[ i ] ) ? 15 : 6.5 ) ) );
	const talk = tell( face, dt );

	face.next -= dt;
	if ( face.next <= 0 ) { blink( face ); face.next = random( face ) < .10 ? .34 : mix( 2.2, 6.4, random( face ) ); }
	face.blink += dt;
	const b = face.blink, shut = b < CLOSE ? ease( 0, CLOSE, b ) : 1 - ease( CLOSE + HOLD, CLOSE + HOLD + REOPEN, b );

	eyes( face, mo, dt, act, speed );
	const w = face.weights, use = face.pinned ? face.pin : now, at = ( i ) => face.pinned ? use[ i ] : mix( now[ i ], said[ i ], talk );
	// The upper lid rests on the eye: it goes down with it.
	const base = at( F.LIDS ) + clamp( face.eyes[ 1 ] * .75, - .16, .30 ), lid = face.lid = clamp( face.pinned ? base : mix( base, 1, shut ), - .24, 1 );
	w[ 0 ] = lid < .5 ? 2 * lid : 2 - 2 * lid;
	w[ 1 ] = lid < .5 ? 0 : 2 * lid - 1;
	for ( let i = 1; i < NF; i ++ ) w[ i + 1 ] = clamp( at( i ), 0, 1.1 );

}

/** What the body is doing, as a face. */
function mood( face, mo, act, t, speed ) {

	const o = face.to;
	o.fill( 0 );
	switch ( act ) {

		case ACT.AIR: add( o, MOOD.AIR, 1 ); break;
		case ACT.SLIDE: add( o, MOOD.SLIDE, 1 ); break;
		case ACT.VAULT: add( o, MOOD.VAULT, 1 ); break;
		case ACT.STUMBLE: { const u = ease( .20, .50, t ); add( o, MOOD.TRIP, 1 - u ); add( o, MOOD.SAVE, u ); break; }
		case ACT.CRASH: case ACT.FALL: add( o, MOOD.HIT, 1 ); break;
		case ACT.DOWN: { const u = ease( .35, 1.1, t ); add( o, MOOD.HIT, 1 - u ); add( o, MOOD.DOWN, u ); break; }
		case ACT.RISE: { const u = ease( .2, .9, t ); add( o, MOOD.DOWN, 1 - u ); add( o, MOOD.SAVE, u * .5 ); break; }
		case ACT.CAUGHT: { const u = ease( 1.7, 2.6, t ); add( o, MOOD.HELD, 1 - u ); add( o, MOOD.SPENT, u ); break; }
		default: {

			const run = ease( 1.5, 6, speed ), hard = ease( 8, 18, speed );
			add( o, MOOD.CALM, 1 - run ); add( o, MOOD.RUN, run * ( 1 - hard ) ); add( o, MOOD.SPRINT, run * hard );
			over( o, MOOD.LAND, .85 * face.dip );
			over( o, MOOD.SAVE, .8 * mo.trip );

		}

	}
	if ( act < ACT.FALL ) over( o, MOOD.ANGRY, .7 * face.temper );

}

/** The shape of what is being said goes to `said`; returns how much of the face it takes over. */
function tell( face, dt ) {

	if ( face.line ) face.lineAge += dt;
	if ( face.after ) face.afterAge += dt;
	if ( ! face.line || face.lineAge > face.line.span || face.after && face.afterAge > - .02 ) {

		face.line = face.after; face.lineAge = face.afterAge; face.after = null;
		if ( ! face.line ) return 0;

	}
	const { k, n, span } = face.line, t = face.lineAge, row = NF + 1;
	// The mouth is on its way before anything is heard.
	if ( t < - .08 || t > span ) return 0;
	let i = 0;
	while ( i < n - 2 && t > k[ ( i + 1 ) * row ] ) i ++;
	const a = i * row, b = a + row, u = ease( k[ a ], k[ b ], Math.max( t, 0 ) );
	for ( let j = 0; j < NF; j ++ ) said[ j ] = mix( k[ a + 1 + j ], k[ b + 1 + j ], u );
	return ease( - .08, .01, t ) * ( 1 - ease( span - .12, span, t ) );

}

/** Both eyes on the same thing far away. They keep to it while the head goes up and down, and move on in jumps. */
function eyes( face, mo, dt, act, speed ) {

	const { rig, look } = mo, e = face.eyes, l = rig.id.eye_l, r = rig.id.eye_r;
	if ( l === undefined ) return;
	let yaw = 0, pitch = 0;
	if ( face.pinned ) { yaw = face.pinEyes[ 0 ]; pitch = face.pinEyes[ 1 ]; } else {

		face.stay -= dt;
		if ( face.stay <= 0 ) {

			const calm = 1 - ease( .5, 5, speed ), a = random( face ), b = random( face );
			const far = Math.abs( face.glance[ 0 ] );
			face.glance[ 0 ] = ( a - .5 ) * mix( .11, .46, calm );
			face.glance[ 1 ] = ( b - .5 ) * mix( .05, .13, calm );
			face.stay = mix( .35, 1.4, random( face ) ) + calm * random( face ) * 1.2;
			if ( Math.abs( face.glance[ 0 ] ) + far > .30 && random( face ) < .5 ) blink( face );

		}
		if ( act < ACT.FALL || act === ACT.RISE || act === ACT.CAUGHT ) {

			lean( qa, 0, mo.yaw + look[ 0 ] * 1.12 + face.glance[ 0 ], clamp( look[ 1 ] + .05 * ease( 2, 8, speed ) + .30 * mo.spent + face.glance[ 1 ], - .5, 1 ), 0 );
			mulInv( qb, 0, rig.Q, rig.id.head * 4, qa, 0 );
			v[ 0 ] = 0; v[ 1 ] = 0; v[ 2 ] = - 1;
			turn( v, 0, qb, 0, v, 0 );
			yaw = clamp( Math.atan2( - v[ 0 ], - v[ 2 ] ), - .52, .52 );
			pitch = clamp( Math.atan2( - v[ 1 ], Math.hypot( v[ 0 ], v[ 2 ] ) ), - .30, .42 );

		}

	}
	const quick = face.pinned ? 1 : 1 - Math.exp( - dt * 38 );
	e[ 0 ] += ( yaw - e[ 0 ] ) * quick;
	e[ 1 ] += ( pitch - e[ 1 ] ) * quick;
	lean( rig.q, l * 4, e[ 0 ], e[ 1 ], 0 );
	lean( rig.q, r * 4, e[ 0 ], e[ 1 ], 0 );
	one( rig, l );
	one( rig, r );

}
