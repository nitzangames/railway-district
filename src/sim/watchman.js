// The watchman: runs after whoever tags the trains. Behind them for the first seconds and again after every stumble; whoever stumbles while they are
// close is caught. They run the same way with the same legs (sim/runner.js), a moment later: over, under and across where the runner went.
import { ACT, R, Runner } from './runner.js';
import { CHASE, GAME, LANES, PASS, RUN, THINGS } from './balance.js';
import { MAX } from './course.js';

export const MODE = Object.freeze( { AWAY: 0, CHASE: 1, LEAVE: 2, CATCH: 3, STAND: 4 } );
export const CUE = Object.freeze( { JUMP: 1, SLIDE: 2, VAULT: 3 } );
const CUES = 32, BLEND = [ R.X, R.Y, R.Z, R.VX, R.VY, R.VZ, R.YAW, R.GROUND ];

export class Watchman {

	constructor( game ) {

		this.game = game;
		this.float = - 99;			// out of sight there need not be anything under them: a gap between roofs, the space before a ramp
		this.runner = new Runner( { ground: ( x, z, y ) => Math.max( this.game.course?.ground( x, z, y ) ?? 0, this.float ), balance: CHASE.legs } );
		// What the runner did, and where: [ z, what, height, ahead ]. Written all the time, read when somebody is behind them.
		this.cues = new Float64Array( CUES * 4 );
		this.view = new Float64Array( R.COUNT + 1 );
		this.was = new Float64Array( R.COUNT );
		this.reset();

	}

	reset() {

		this.mode = MODE.AWAY;
		this.float = - 99;
		this.head = this.read = 0;
		this.side = 1;				// the side of the runner they keep to
		this.lane = 1;
		this.gap = 99;				// metres behind the runner
		this.want = CHASE.close;
		this.age = 0;				// seconds since they came into it
		this.serial = 0;			// counts up whenever they appear
		this.near = 0;				// 0 out of sight to 1 at the runner's heels, for the camera

	}

	get on() { return this.mode !== MODE.AWAY; }

	cue( what, height = 0, ahead = 0 ) { const i = this.head ++ % CUES * 4; this.cues[ i ] = this.game.runner.s[ R.Z ]; this.cues[ i + 1 ] = what; this.cues[ i + 2 ] = height; this.cues[ i + 3 ] = ahead; }

	/** Is there room for them in a lane, from `before` metres in front to `after` behind them, and until things that move have come by? */
	room( x, z, y, before, after ) {

		const c = this.game.course, s = - this.game.runner.s[ R.Z ], v = - this.runner.s[ R.VZ ];
		for ( let i = 0; i < MAX; i ++ ) {

			const k = c.kind[ i ];
			if ( k < 0 ) continue;
			const t = THINGS[ k ], d = c.z[ i ] - z, come = s > c.wake[ i ] ? c.v[ i ] : 0;
			if ( t.act !== PASS.AROUND || Math.abs( x - c.x[ i ] ) > t.w + CHASE.half || d > t.d + after || d < - t.d - before - come * before / Math.max( v, 4 ) ) continue;
			if ( y >= ( t.step ? c.top( i, z ) - GAME.climb : c.y[ i ] + t.y1 - .16 ) ) continue;
			return false;

		}
		return true;

	}

	/** Come up from behind. The place is out of the picture: behind the camera. */
	appear( gap, speed ) {

		const g = this.game.runner.s, s = this.runner.s, z = g[ R.Z ] + gap;
		s.fill( 0 );
		// To the side the runner has more room on.
		this.lane = this.game.lane;
		this.side = this.lane === 0 ? 1 : this.lane === 2 ? - 1 : this.side;
		s[ R.X ] = this.runner.lane = LANES[ this.lane ] + this.side * CHASE.beside;
		s[ R.Z ] = z;
		const there = this.game.course.ground( s[ R.X ], z, g[ R.Y ] + 1 );
		this.float = there < g[ R.GROUND ] - .8 ? g[ R.GROUND ] : - 99;
		s[ R.Y ] = s[ R.GROUND ] = Math.max( there, this.float );
		s[ R.VZ ] = - speed;
		this.runner.want = 0;
		this.gap = gap;
		this.age = 0;
		this.serial ++;
		this.mode = MODE.CHASE;
		// What was done behind them is no business of theirs any more.
		this.read = Math.max( this.read, this.head - CUES );
		while ( this.read < this.head && this.cues[ this.read % CUES * 4 ] > z ) this.read ++;
		this.was.set( s );
		this.view.set( s );

	}

	/** The runner is off balance: after them. */
	chase() { if ( this.on ) { if ( this.mode === MODE.LEAVE ) this.mode = MODE.CHASE; } else this.appear( CHASE.from, - this.game.runner.s[ R.VZ ] + 6 ); }

	/** They cannot follow. */
	lose() { if ( this.mode === MODE.CHASE ) { this.mode = MODE.LEAVE; this.want = Math.max( this.want, this.gap ); } }

	/** The runner is held. */
	seize() { if ( ! this.on ) this.chase(); this.mode = MODE.CATCH; }

	/** The runner lies on the ground: come up to them and stand over them, if there is a way there. */
	arrive() {

		const g = this.game.runner.s, x = g[ R.X ];
		if ( ! this.on ) {

			let gap = 0;
			for ( const d of [ 6.5, 5.5, 4.5 ] ) if ( ! gap && this.clear( x, g[ R.Z ], g[ R.Z ] + d ) ) gap = d;
			if ( ! gap ) return;
			this.appear( gap, CHASE.walkup );

		}
		this.mode = MODE.STAND;

	}

	/** Nothing at all lies between two places in a lane. */
	clear( x, z0, z1 ) {

		const c = this.game.course;
		for ( let i = 0; i < MAX; i ++ ) if ( c.kind[ i ] >= 0 && THINGS[ c.kind[ i ] ].act !== PASS.TAKE && ! THINGS[ c.kind[ i ] ].step && Math.abs( x - c.x[ i ] ) < THINGS[ c.kind[ i ] ].w + 1 && c.z[ i ] + THINGS[ c.kind[ i ] ].d > z0 + .4 && c.z[ i ] - THINGS[ c.kind[ i ] ].d < z1 + .4 ) return false;
		return true;

	}

	tick( h ) {

		if ( this.mode === MODE.AWAY ) { this.near = 0; return; }
		const { game, runner, cues } = this, g = game.runner.s, s = runner.s, v = - g[ R.VZ ], chase = this.mode === MODE.CHASE;
		this.was.set( s );
		this.age += h;
		this.gap = s[ R.Z ] - g[ R.Z ];
		if ( this.float > - 99 && ( this.gap < 3.4 || game.course.ground( s[ R.X ], s[ R.Z ], s[ R.Y ] ) > this.float - .3 ) ) this.float = - 99;

		// How close: at the heels for as long as a stumble would be the end, then further and further back.
		if ( chase ) {

			const left = game.shaky;
			this.want = left > CHASE.letGo ? CHASE.close : Math.min( this.want + CHASE.fallBack * h, 99 );
			if ( left <= 0 ) this.mode = MODE.LEAVE;

		} else if ( this.mode === MODE.LEAVE ) this.want += CHASE.fallBack * 1.6 * h;
		else this.want = this.mode === MODE.CATCH ? CHASE.arm : CHASE.over;
		if ( this.mode === MODE.LEAVE && this.gap > CHASE.gone ) { this.mode = MODE.AWAY; this.near = 0; return; }
		const pull = ( this.gap - this.want ) * CHASE.pull;
		runner.goal = this.mode === MODE.STAND ? Math.min( CHASE.walkup, Math.max( 0, pull ) ) : Math.max( 0, v + Math.max( - 5, Math.min( CHASE.quicker, pull ) ) );
		this.near += ( ( this.mode === MODE.AWAY ? 0 : Math.min( 1, Math.max( 0, ( 4.2 - this.gap ) / 2 ) ) ) - this.near ) * ( 1 - Math.exp( - h * 5 ) );

		// Across: with the runner, as soon as there is room; away from the side they last went to.
		const x = LANES[ game.lane ], z = s[ R.Z ], y = s[ R.Y ];
		if ( this.lane !== game.lane && this.room( x + this.side * .2, z, y, .5, .5 ) ) {

			this.side = game.lane === 0 ? 1 : game.lane === 2 ? - 1 : Math.sign( this.lane - game.lane );
			this.lane = game.lane;

		}
		const beside = this.mode === MODE.CATCH ? CHASE.hold : this.mode === MODE.STAND ? CHASE.stand : CHASE.beside;
		runner.lane = LANES[ this.lane ] + this.side * beside;
		// Something solid in front that the runner has got round: they pull up short of it.
		if ( chase && ! this.room( s[ R.X ], z, y, v * .10, - .2 ) ) { game.shaken(); this.want = this.gap + 6; runner.goal = 0; }

		// Over and under where the runner went over and under.
		while ( this.read < this.head && cues[ this.read % CUES * 4 ] >= z ) {

			const i = this.read ++ % CUES * 4, what = cues[ i + 1 ], height = cues[ i + 2 ];
			if ( this.mode === MODE.LEAVE && this.gap > 4 ) continue;
			if ( what === CUE.JUMP && height > CHASE.reach ) { game.shaken(); continue; }
			if ( what === CUE.JUMP ) runner.jump( height );
			else if ( what === CUE.SLIDE ) runner.slide();
			else if ( ! runner.vault( height, cues[ i + 3 ] ) ) runner.jump( RUN.jumpHeight );

		}
		runner.tick( h );
		// Standing, they turn towards the one on the ground.
		if ( this.mode === MODE.STAND && - s[ R.VZ ] < 1.5 ) this.turn += ( Math.atan2( s[ R.X ] - g[ R.X ], Math.max( .2, s[ R.Z ] - g[ R.Z ] + .1 ) ) * .85 - this.turn ) * ( 1 - Math.exp( - h * 6 ) );
		else this.turn = 0;
		if ( this.turn ) s[ R.YAW ] = this.turn;

	}

	/** What lies between the last two steps. k: how far. */
	show( k, h ) {

		const S = this.runner.s, v = this.view, w = this.was;
		v.set( S );
		if ( this.mode === MODE.AWAY ) return;
		for ( const i of BLEND ) v[ i ] = w[ i ] + ( S[ i ] - w[ i ] ) * k;
		v[ R.T ] = Math.max( 0, S[ R.T ] - ( 1 - k ) * h );
		v[ R.COUNT ] = ( k - 1 ) * h;

	}

}

export { ACT };
