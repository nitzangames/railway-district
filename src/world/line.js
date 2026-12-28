// The endless line: one block of world for each kind of stretch, put down ahead of the runner and picked up again behind them.
// Nothing is created or freed while running; a stretch that comes round again is the same block somewhere else.
import { LENGTH, KINDS, buildSegment, buildSkyline } from './segments.js';
import { LODS } from './layout.js';

export const SLOTS = 6;
const BEHIND = 1;
/** Beyond this, every asset of a stretch is at its last detail level or gone (see LODS). */
const FAR = 72;
/** Numbers on the card lose precision far from zero, so the drawn world jumps back by this much now and then. A whole number of stretches, and of
 *  repeats of every ground texture laid out in world coordinates. */
export const REBASE = 1800;

export class Line {

	constructor( { world, gi, renderer }, route ) {

		this.world = world;
		this.gi = gi;
		this.renderer = renderer;
		this.route = route;
		this.blocks = Object.fromEntries( KINDS.map( ( k ) => [ k, world.add( buildSegment( k ), LODS, { far: FAR } ) ] ) );
		this.sky = world.add( buildSkyline(), LODS, { moving: true, shadow: false, always: true } );
		this.reset();

	}

	/** Back to the start, or to a new route. */
	reset( route = this.route ) {

		this.route = route;
		this.from = - 99;
		this.shift = 0;		// drawn z = z along the line + shift
		this.gi.uMin.value.z = 0;
		for ( const k of KINDS ) this.world.show( this.blocks[ k ], false );

	}

	/** Put down stretch n. */
	place( n, first ) {

		const kind = this.route.at( n ), b = this.blocks[ kind ];
		this.world.move( b, 0, 0, this.shift - n * LENGTH );
		this.world.show( b, true );
		this.gi.data.place( n, kind, first ? null : this.route.at( n - 1 ), this.renderer );

	}

	/** z: where the runner is along the line (falling). True when the drawn world has jumped and history on screen is worthless. */
	update( z, cameraZ ) {

		const n = Math.max( 0, Math.floor( - z / LENGTH ) - BEHIND );
		let jumped = false;
		if ( n !== this.from ) {

			const old = this.from, fresh = n - old >= SLOTS || n < old;
			if ( - z + this.shift * - 1 >= REBASE + LENGTH * 2 ) {

				this.shift = Math.floor( ( - z - LENGTH ) / REBASE ) * REBASE;
				this.gi.uMin.value.z = this.shift % ( LENGTH * SLOTS );
				for ( let i = Math.max( old, n ); i < old + SLOTS; i ++ ) this.world.move( this.blocks[ this.route.at( i ) ], 0, 0, this.shift - i * LENGTH );
				jumped = true;

			}
			if ( fresh ) for ( const k of KINDS ) this.world.show( this.blocks[ k ], false );
			else for ( let i = old; i < n; i ++ ) this.world.show( this.blocks[ this.route.at( i ) ], false );
			for ( let i = fresh ? n : old + SLOTS; i < n + SLOTS; i ++ ) this.place( i, i === 0 || ( fresh && i === n ) );
			this.from = n;

		}
		this.world.move( this.sky, 0, 0, cameraZ );
		return jumped;

	}

}
