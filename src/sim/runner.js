// The runner as the game knows them: a point with a heading and something they are doing. Fixed steps, plain numbers, no rendering and no skeleton.
// The movement code in character/ reads this state and never writes it.

export const R = Object.freeze( { X: 0, Y: 1, Z: 2, VX: 3, VY: 4, VZ: 5, YAW: 6, ACT: 7, T: 8, LEFT: 9, SPAN: 10, PX: 11, PY: 12, PZ: 13, GROUND: 14, COUNT: 15 } );
export const ACT = Object.freeze( { RUN: 0, AIR: 1, SLIDE: 2, VAULT: 3, STUMBLE: 4, FALL: 5, DOWN: 6, RISE: 7, CRASH: 8, CAUGHT: 9 } );

export const BALANCE = Object.freeze( {
	step: 1 / 120,
	gravity: 21,							// brisker than the real 9.8, so jumps stay short and answer quickly
	accel: 6.5, brake: 9,
	turnAccel: 30, sideSpeed: 5.2,			// changing lanes
	jumpHeight: 1.15,
	slideTime: .85,
	vaultTime: .62, vaultReach: 1.35,		// seconds over the obstacle, and how far before it the runner leaves the ground
	stumbleTime: .95, stumbleDrag: 5,
	heldDrag: 15,							// somebody has them by the hood
	fallDrag: 9, crashBack: 3.4, downTime: 1.4, riseTime: 1.25,
	yawRate: 9, face: 1,					// how quickly, and how far, they turn towards where they are going
	dive: 6									// pulled down in the air: at least this fast
} );

export class Runner {

	/** ground( x, z, y ): height of what is underfoot there for someone at height y. */
	constructor( { ground = () => 0, balance = BALANCE } = {} ) {

		this.s = new Float64Array( R.COUNT );
		this.b = balance;
		this.ground = ground;
		this.goal = 0;						// speed asked for
		this.lane = 0;						// x asked for
		this.rest = 0;
		this.s[ R.Y ] = this.s[ R.GROUND ] = ground( 0, 0 );

	}

	/** Advance by any time in fixed steps. */
	update( dt ) {

		this.rest = Math.min( this.rest + dt, .1 );
		while ( this.rest >= this.b.step - 1e-9 ) { this.rest -= this.b.step; this.tick( this.b.step ); }

	}

	get grounded() { const a = this.s[ R.ACT ]; return a !== ACT.AIR && a !== ACT.VAULT; }
	get free() { const a = this.s[ R.ACT ]; return a === ACT.RUN || a === ACT.STUMBLE; }

	jump( height = this.b.jumpHeight ) {

		if ( ! this.free && this.s[ R.ACT ] !== ACT.SLIDE ) return false;
		this.s[ R.VY ] = Math.sqrt( 2 * this.b.gravity * height );
		this.set( ACT.AIR, 0 );
		return true;

	}

	slide() {

		if ( this.s[ R.ACT ] === ACT.AIR ) { this.s[ R.VY ] = Math.min( this.s[ R.VY ], - this.b.dive ); this.want = ACT.SLIDE; return true; }
		if ( ! this.free ) return false;
		this.set( ACT.SLIDE, this.b.slideTime );
		return true;

	}

	/** Over something `height` tall whose near edge is `ahead` metres away. */
	vault( height = .95, ahead = this.b.vaultReach ) {

		if ( ! this.free ) return false;
		const s = this.s;
		s[ R.PX ] = s[ R.X ]; s[ R.PY ] = s[ R.Y ] + height; s[ R.PZ ] = s[ R.Z ] - ahead;
		this.set( ACT.VAULT, this.b.vaultTime );
		return true;

	}

	stumble() { if ( this.free ) this.set( ACT.STUMBLE, this.b.stumbleTime ); }
	fall() { if ( this.s[ R.ACT ] < ACT.FALL ) this.set( ACT.FALL, .6 ); }
	/** Ran into something solid: thrown back from it, onto the back. */
	crash() { if ( this.s[ R.ACT ] < ACT.FALL ) { this.set( ACT.CRASH, 9 ); this.s[ R.VZ ] = this.b.crashBack; this.s[ R.VX ] = 0; } }
	/** Held from behind: pulled up short, on their feet. In the air it happens on landing. */
	hold() {

		const a = this.s[ R.ACT ];
		if ( a === ACT.AIR || a === ACT.VAULT ) this.want = ACT.CAUGHT; else if ( a < ACT.FALL ) this.set( ACT.CAUGHT, 9 );

	}
	rise() { if ( this.s[ R.ACT ] === ACT.DOWN ) this.set( ACT.RISE, this.b.riseTime ); else if ( this.s[ R.ACT ] === ACT.CAUGHT ) this.set( ACT.RUN, 0 ); }

	set( act, span ) {

		const s = this.s;
		s[ R.ACT ] = act; s[ R.T ] = 0; s[ R.SPAN ] = s[ R.LEFT ] = span;
		this.want = 0;

	}

	tick( h ) {

		const s = this.s, b = this.b, act = s[ R.ACT ];
		s[ R.T ] += h;
		// Along the track.
		const down = act >= ACT.FALL, v = - s[ R.VZ ], goal = down ? 0 : act === ACT.STUMBLE ? Math.max( this.goal * .55, Math.min( this.goal, 1.6 ) ) : this.goal;
		const rate = act === ACT.CAUGHT ? b.heldDrag : down ? b.fallDrag : act === ACT.STUMBLE && goal < v ? b.stumbleDrag : goal > v ? b.accel * ( 1 - .45 * Math.min( 1, v / 10 ) ) : b.brake;
		s[ R.VZ ] = - ( v + Math.max( - rate * h, Math.min( rate * h, goal - v ) ) );
		// Across it: speed up towards the lane, and slow down in time to stop on it.
		const dx = this.lane - s[ R.X ], top = Math.min( b.sideSpeed * ( .35 + .65 * Math.min( 1, Math.abs( v ) / 6 ) ), Math.sqrt( 2 * b.turnAccel * .8 * Math.abs( dx ) ) ), side = down ? 0 : Math.sign( dx ) * ( Math.abs( v ) < .3 && Math.abs( dx ) < .05 ? 0 : top );
		s[ R.VX ] += Math.max( - b.turnAccel * h, Math.min( b.turnAccel * h, side - s[ R.VX ] ) );
		if ( Math.abs( dx ) < .004 && Math.abs( s[ R.VX ] ) < .3 ) s[ R.VX ] = 0;
		s[ R.X ] += s[ R.VX ] * h;
		s[ R.Z ] += s[ R.VZ ] * h;
		const face = Math.abs( v ) > .4 ? Math.atan2( - s[ R.VX ] * b.face, Math.abs( v ) + 1.5 ) : 0;
		s[ R.YAW ] += ( face - s[ R.YAW ] ) * ( 1 - Math.exp( - b.yawRate * h ) );

		const g = s[ R.GROUND ] = this.ground( s[ R.X ], s[ R.Z ], s[ R.Y ] );
		if ( act === ACT.AIR ) {

			s[ R.VY ] -= b.gravity * h;
			s[ R.Y ] += s[ R.VY ] * h;
			const up = s[ R.VY ], drop = Math.max( 0, s[ R.Y ] - g );
			s[ R.LEFT ] = ( up + Math.sqrt( Math.max( 0, up * up + 2 * b.gravity * drop ) ) ) / b.gravity;
			// Down again, or caught up with by a ramp. Someone who is just short of an edge gets their feet onto it.
			if ( s[ R.Y ] <= g && ( up <= 0 || g - s[ R.Y ] > 1e-4 ) ) { if ( g - s[ R.Y ] < .12 ) s[ R.Y ] = g; const w = this.want; this.set( w || ACT.RUN, w === ACT.SLIDE ? b.slideTime : w ? 9 : 0 ); s[ R.VY ] = 0; }

		} else if ( act === ACT.VAULT ) {

			s[ R.LEFT ] -= h;
			const u = Math.min( 1, s[ R.T ] / s[ R.SPAN ] ), top = s[ R.PY ] - g - .51, y = g + top * 4 * u * ( 1 - u ) * ( 1 - .25 * ( u - .5 ) );
			s[ R.VY ] = ( y - s[ R.Y ] ) / h;
			s[ R.Y ] = y;
			if ( u >= 1 ) { s[ R.VY ] = 0; s[ R.Y ] = g; this.set( this.want === ACT.CAUGHT ? ACT.CAUGHT : ACT.RUN, this.want === ACT.CAUGHT ? 9 : 0 ); }

		} else {

			// Off an edge: into the air.
			// unless they are on their way across to something just as high.
			const off = s[ R.Y ] - g > .30 && act < ACT.FALL;
			if ( off && Math.abs( dx ) > .4 && Math.abs( this.ground( this.lane, s[ R.Z ], s[ R.Y ] ) - s[ R.Y ] ) < .35 ) s[ R.GROUND ] = s[ R.Y ];
			else if ( off ) { this.set( ACT.AIR, 0 ); s[ R.VY ] = 0; }
			else s[ R.Y ] += Math.max( - 2.6 * h, Math.min( Math.max( 3.2, Math.abs( v ) * .8 ) * h, g - s[ R.Y ] ) );		// uneven ground and ramps, not steps
			s[ R.LEFT ] -= h;
			if ( act !== ACT.RUN && act !== ACT.DOWN && act !== ACT.CRASH && act !== ACT.CAUGHT && act !== ACT.AIR && s[ R.LEFT ] <= 0 && s[ R.ACT ] === act ) this.set( act === ACT.FALL ? ACT.DOWN : ACT.RUN, 0 );

		}

	}

}
