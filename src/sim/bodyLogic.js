// Logic: how somebody runs, changes lanes, jumps, slides and falls. Fixed steps, plain numbers, no rendering and no skeleton: the movement code in
// character/ reads this and never writes it. B: bodies (gameData.js), b: which of them, L: their legs (balance.js).
import { ACT } from './gameData.js';

/** On their feet and able to do something else. */
export const isFree = ( B, b ) => B.act[ b ] === ACT.RUN || B.act[ b ] === ACT.STUMBLE;

export function setAct( B, b, act, span ) {

	B.act[ b ] = act; B.t[ b ] = 0; B.span[ b ] = B.left[ b ] = span;
	B.want[ b ] = 0;

}

export function jump( B, b, L, height = L.jumpHeight ) {

	const can = isFree( B, b ) || B.act[ b ] === ACT.SLIDE;
	if ( can ) { B.vy[ b ] = Math.sqrt( 2 * L.gravity * height ); setAct( B, b, ACT.AIR, 0 ); }
	return can;

}

export function slide( B, b, L ) {

	const air = B.act[ b ] === ACT.AIR, can = air || isFree( B, b );
	if ( air ) { B.vy[ b ] = Math.min( B.vy[ b ], - L.dive ); B.want[ b ] = ACT.SLIDE; }
	else if ( can ) setAct( B, b, ACT.SLIDE, L.slideTime );
	return can;

}

/** Over something `height` tall whose near edge is `ahead` metres away. */
export function vault( B, b, L, height = .95, ahead = L.vaultReach ) {

	const can = isFree( B, b );
	if ( can ) {

		B.px[ b ] = B.x[ b ]; B.py[ b ] = B.y[ b ] + height; B.pz[ b ] = B.z[ b ] - ahead;
		setAct( B, b, ACT.VAULT, L.vaultTime );

	}
	return can;

}

export function stumble( B, b, L ) { if ( isFree( B, b ) ) setAct( B, b, ACT.STUMBLE, L.stumbleTime ); }

export function fall( B, b ) { if ( B.act[ b ] < ACT.FALL ) setAct( B, b, ACT.FALL, .6 ); }

/** Ran into something solid: thrown back from it, onto the back. */
export function crashBody( B, b, L ) {

	if ( B.act[ b ] >= ACT.FALL ) return;
	setAct( B, b, ACT.CRASH, 9 );
	B.vz[ b ] = L.crashBack; B.vx[ b ] = 0;

}

/** Held from behind: pulled up short, on their feet. In the air it happens on landing. */
export function hold( B, b ) {

	const act = B.act[ b ];
	if ( act === ACT.AIR || act === ACT.VAULT ) B.want[ b ] = ACT.CAUGHT; else if ( act < ACT.FALL ) setAct( B, b, ACT.CAUGHT, 9 );

}

export function rise( B, b, L ) { if ( B.act[ b ] === ACT.DOWN ) setAct( B, b, ACT.RISE, L.riseTime ); else if ( B.act[ b ] === ACT.CAUGHT ) setAct( B, b, ACT.RUN, 0 ); }

/** Stand somewhere, having done nothing yet. */
export function placeBody( B, b, x, y, z ) {

	for ( const k in B ) B[ k ][ b ] = 0;
	B.x[ b ] = B.lane[ b ] = x; B.y[ b ] = B.ground[ b ] = y; B.z[ b ] = z;

}

/** Seconds until someone in the air comes down: on what is under them now, or on what will be under them by then. */
function airTime( B, b, L, here, ground, world ) {

	const up = B.vy[ b ], y = B.y[ b ], top = y + Math.max( 0, up ) ** 2 / ( 2 * L.gravity ), fall = ( g ) => ( up + Math.sqrt( Math.max( 0, up * up + 2 * L.gravity * ( y - g ) ) ) ) / L.gravity;
	const t = fall( Math.min( here, y ) ), there = ground( world, b, B.x[ b ], B.z[ b ] + B.vz[ b ] * t, top );
	if ( Math.abs( there - here ) < .02 || there > top ) return t;
	const t1 = fall( there ), then = ground( world, b, B.x[ b ], B.z[ b ] + B.vz[ b ] * t1, top );
	return Math.abs( then - there ) < .35 ? t1 : t;

}

/** One step. ground( world, b, x, z, y ): height of what is underfoot there for someone at height y. */
export function tickBody( B, b, L, h, ground, world ) {

	const act = B.act[ b ];
	B.t[ b ] += h;
	// Along the track.
	const down = act >= ACT.FALL, v = - B.vz[ b ], asked = B.goal[ b ], goal = down ? 0 : act === ACT.STUMBLE ? Math.max( asked * .55, Math.min( asked, 1.6 ) ) : asked;
	const rate = act === ACT.CAUGHT ? L.heldDrag : down ? L.fallDrag : act === ACT.STUMBLE && goal < v ? L.stumbleDrag : goal > v ? L.accel * ( 1 - .45 * Math.min( 1, v / 10 ) ) : L.brake;
	B.vz[ b ] = - ( v + Math.max( - rate * h, Math.min( rate * h, goal - v ) ) );
	// Across it: speed up towards the lane, and slow down in time to stop on it. Somebody who is held still gets there.
	const dx = B.lane[ b ] - B.x[ b ], top = Math.min( L.sideSpeed * ( .35 + .65 * Math.min( 1, Math.abs( v ) / 6 ) ), Math.sqrt( 2 * L.turnAccel * .8 * Math.abs( dx ) ) ), side = down && act !== ACT.CAUGHT ? 0 : Math.sign( dx ) * ( Math.abs( v ) < .3 && Math.abs( dx ) < .05 ? 0 : top );
	// Never further than the lane in one step: whoever overshoots by a hair every time shakes from side to side for ever.
	const across = Math.sign( side ) * Math.min( Math.abs( side ), Math.abs( dx ) / h );
	B.vx[ b ] += Math.max( - L.turnAccel * h, Math.min( L.turnAccel * h, across - B.vx[ b ] ) );
	if ( Math.abs( dx ) < .004 && Math.abs( B.vx[ b ] ) < .3 ) B.vx[ b ] = 0;
	B.x[ b ] += B.vx[ b ] * h;
	B.z[ b ] += B.vz[ b ] * h;
	const face = Math.abs( v ) > .4 ? Math.atan2( - B.vx[ b ] * L.face, Math.abs( v ) + 1.5 ) : 0;
	B.yaw[ b ] += ( face - B.yaw[ b ] ) * ( 1 - Math.exp( - L.yawRate * h ) );

	const g = B.ground[ b ] = ground( world, b, B.x[ b ], B.z[ b ], B.y[ b ] );
	if ( act === ACT.AIR ) {

		B.vy[ b ] -= L.gravity * h;
		B.y[ b ] += B.vy[ b ] * h;
		const up = B.vy[ b ];
		B.left[ b ] = airTime( B, b, L, g, ground, world );
		// Down again, or caught up with by a ramp. Someone who is just short of an edge gets their feet onto it.
		if ( B.y[ b ] <= g && ( up <= 0 || g - B.y[ b ] > 1e-4 ) ) {

			if ( g - B.y[ b ] < .12 ) B.y[ b ] = g;
			const next = B.want[ b ];
			setAct( B, b, next, next === ACT.SLIDE ? L.slideTime : next ? 9 : 0 );		// (nothing wanted is 0, and so is ACT.RUN)
			B.vy[ b ] = 0;

		}

	} else if ( act === ACT.VAULT ) {

		B.left[ b ] -= h;
		const u = Math.min( 1, B.t[ b ] / B.span[ b ] ), over = B.py[ b ] - g - .51, y = g + over * 4 * u * ( 1 - u ) * ( 1 - .25 * ( u - .5 ) );
		B.vy[ b ] = ( y - B.y[ b ] ) / h;
		B.y[ b ] = y;
		if ( u >= 1 ) { const held = B.want[ b ] === ACT.CAUGHT; B.vy[ b ] = 0; B.y[ b ] = g; setAct( B, b, held ? ACT.CAUGHT : ACT.RUN, held ? 9 : 0 ); }

	} else {

		// Off an edge: into the air, unless they are on their way across to something just as high.
		const held = act === ACT.CAUGHT, off = B.y[ b ] - g > .30 && ( act < ACT.FALL || held );
		if ( off && Math.abs( dx ) > .4 && Math.abs( ground( world, b, B.lane[ b ], B.z[ b ], B.y[ b ] ) - B.y[ b ] ) < .35 ) B.ground[ b ] = B.y[ b ];
		else if ( off ) { setAct( B, b, ACT.AIR, 0 ); B.vy[ b ] = 0; if ( held ) B.want[ b ] = ACT.CAUGHT; }
		else B.y[ b ] += Math.max( - 2.6 * h, Math.min( Math.max( 3.2, Math.abs( v ) * .8 ) * h, g - B.y[ b ] ) );		// uneven ground and ramps, not steps
		B.left[ b ] -= h;
		if ( act !== ACT.RUN && act !== ACT.DOWN && act !== ACT.CRASH && act !== ACT.CAUGHT && B.left[ b ] <= 0 && B.act[ b ] === act ) setAct( B, b, act === ACT.FALL ? ACT.DOWN : ACT.RUN, 0 );

	}

}

/** Any time, in fixed steps, for somebody on their own: the studio and the review scene. */
export function updateBody( B, b, L, dt, ground, world ) {

	B.rest[ b ] = Math.min( B.rest[ b ] + dt, .1 );
	while ( B.rest[ b ] >= L.step - 1e-9 ) { B.rest[ b ] -= L.step; tickBody( B, b, L, L.step, ground, world ); }

}

/** What lies between two steps, k of the way from `was` to `now`: pictures come at any moment, steps do not. */
export function blendBody( view, was, now, b, k, h ) {

	view.x[ b ] = was.x[ b ] + ( now.x[ b ] - was.x[ b ] ) * k;
	view.y[ b ] = was.y[ b ] + ( now.y[ b ] - was.y[ b ] ) * k;
	view.z[ b ] = was.z[ b ] + ( now.z[ b ] - was.z[ b ] ) * k;
	view.vx[ b ] = was.vx[ b ] + ( now.vx[ b ] - was.vx[ b ] ) * k;
	view.vy[ b ] = was.vy[ b ] + ( now.vy[ b ] - was.vy[ b ] ) * k;
	view.vz[ b ] = was.vz[ b ] + ( now.vz[ b ] - was.vz[ b ] ) * k;
	view.yaw[ b ] = was.yaw[ b ] + ( now.yaw[ b ] - was.yaw[ b ] ) * k;
	view.ground[ b ] = was.ground[ b ] + ( now.ground[ b ] - was.ground[ b ] ) * k;
	view.t[ b ] = Math.max( 0, now.t[ b ] - ( 1 - k ) * h );
	view.ahead[ b ] = ( k - 1 ) * h;
	// Between a step in the air and one on the ground they are still in the air: no foot is down before the body is.
	const above = was.act[ b ] === ACT.AIR && now.act[ b ] !== ACT.AIR;
	if ( above ) view.t[ b ] = was.t[ b ] + k * h;
	view.act[ b ] = above ? ACT.AIR : now.act[ b ]; view.left[ b ] = ( above ? 0 : now.left[ b ] ) + ( 1 - k ) * h; view.span[ b ] = now.span[ b ];
	view.px[ b ] = now.px[ b ]; view.py[ b ] = now.py[ b ]; view.pz[ b ] = now.pz[ b ];

}

/** Keep what `blendBody` needs of a body before it takes the next step. */
export function rememberBody( was, now, b ) {

	was.x[ b ] = now.x[ b ]; was.y[ b ] = now.y[ b ]; was.z[ b ] = now.z[ b ];
	was.vx[ b ] = now.vx[ b ]; was.vy[ b ] = now.vy[ b ]; was.vz[ b ] = now.vz[ b ];
	was.yaw[ b ] = now.yaw[ b ]; was.ground[ b ] = now.ground[ b ];
	was.act[ b ] = now.act[ b ]; was.t[ b ] = now.t[ b ];

}
