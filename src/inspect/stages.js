// Surroundings for one asset: what it stands on, hangs from or runs along. Uses the same placement records as the game's layout.
import { PITCH } from '../world/layout.js';

export const STAGE_ASSETS = {
	ground: [ 'stage_floor' ], open: [ 'stage_floor' ], wall: [ 'stage_floor', 'stage_wall' ], platform: [ 'stage_floor', 'platform' ],
	rail: [ 'stage_floor', 'ground', 'rail', 'sleeper_concrete', 'ballast0', 'ballast1', 'ballast2' ]
};
STAGE_ASSETS.track = STAGE_ASSETS.rail;

const RAIL_TOP = .184, HALF = 48;

/** Three tracks on ballast, long enough to run out into the haze. */
function formation( put ) {

	for ( let z = HALF - 6; z > - HALF; z -= 12 ) put( 'ground', 0, 0, z );
	for ( const t of [ - 1, 0, 1 ] ) {

		const x = t * PITCH;
		for ( let z = HALF - 3; z > - HALF; z -= 6 ) for ( const s of [ - 1, 1 ] ) put( 'rail', x + s * .7535, 0, z, s > 0 ? 0 : Math.PI );
		for ( let z = HALF - .3, i = 0; z > - HALF; z -= .6, i ++ ) put( 'sleeper_concrete', x, 0, z, i % 2 * Math.PI );
		for ( let z = HALF - .6, i = t + 1; z > - HALF; z -= 1.2, i ++ ) put( 'ballast' + ( i * 7 + ( i >> 2 ) ) % 3, x, 0, z, i % 5 < 2 ? Math.PI : 0 );

	}

}

/** Where the asset goes and what surrounds it. min, max: its bounds. */
export function buildStage( kind, { min, max } ) {

	const out = [];
	let n = 0;
	const put = ( a, x, y, z, ry = 0 ) => out.push( { a, p: [ x, y, z ], r: [ 0, ry, 0 ], s: ( n ++ * .61803 ) % 1 } );
	let at = [ 0, 0, 0 ], floor = 0;
	if ( kind === 'rail' || kind === 'track' ) {

		formation( put );
		at = [ 0, kind === 'rail' ? RAIL_TOP : 0, 0 ];
		floor = - .46;

	} else if ( kind === 'platform' ) {

		// Canopies are drawn from the platform edge; furniture goes in the middle.
		const x = min[ 0 ] > .5 ? 0 : - 2.6;
		for ( const z of [ - 24, - 12, 0, 12, 24 ] ) put( 'platform', x, 0, z );
		floor = - 1.2;

	} else if ( kind === 'wall' ) {

		put( 'stage_wall', 0, 0, 0 );
		// Prints and tags hang at eye level; things that start at the ground stay there, low ones in front of the plinth.
		at = [ - ( min[ 0 ] + max[ 0 ] ) / 2, min[ 1 ] < - .05 ? 1.75 - ( min[ 1 ] + max[ 1 ] ) / 2 : 0, max[ 1 ] < .5 && min[ 1 ] > - .05 ? .065 : .004 ];

	} else floor = kind === 'open' ? Math.min( 0, min[ 1 ] ) - .002 : 0;
	put( 'stage_floor', 0, floor, 0 );
	return { items: out, at, floor };

}
