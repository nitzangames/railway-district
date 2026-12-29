// Logic: which stretch of the line comes where. Endless, and the same for the same seed.
import { APART, BEFORE, MAX, OPEN, S, START } from './balance.js';
import { RNG } from './gameData.js';
import { roll } from './rng.js';

/** The runner starts in stretch 1; stretch 0 lies behind them. */
export function startRoute( gd, seed ) {

	gd.rng[ RNG.ROUTE ] = seed * 7919 + 13;
	gd.stretchCount = 0;
	gd.stretchLast.fill( - 99 );
	for ( let i = 0; i < START.length; i ++ ) add( gd, START[ i ] );

}

/** Kind of stretch n. As far ahead as anybody asks; behind, the last MAX.stretches are known, and a few before the first. */
export function stretchAt( gd, n ) {

	if ( n < 0 ) return BEFORE[ Math.min( - 1 - n, BEFORE.length - 1 ) ];
	while ( gd.stretchCount <= n + 1 ) more( gd );
	return gd.stretch[ n & MAX.stretches - 1 ];

}

function add( gd, kind ) {

	gd.stretchLast[ kind ] = gd.stretchCount;
	gd.stretch[ gd.stretchCount ++ & MAX.stretches - 1 ] = kind;

}

/** Some open ground, then down through the cutting, the tunnel, or both. */
function more( gd ) {

	const { rng, stretchLast: last } = gd;
	for ( let i = 0, n = 4 + ( roll( rng, RNG.ROUTE ) < .35 ? 1 : 0 ); i < n; i ++ ) {

		// One of the two that have been away longest.
		let first = - 1, second = - 1;
		for ( let k = 0; k < OPEN; k ++ ) {

			if ( gd.stretchCount - last[ k ] < APART ) continue;
			if ( first < 0 || last[ k ] < last[ first ] ) { second = first; first = k; }
			else if ( second < 0 || last[ k ] < last[ second ] ) second = k;

		}
		add( gd, second >= 0 && roll( rng, RNG.ROUTE ) < .4 ? second : first );

	}
	add( gd, S.gate_in );
	const q = roll( rng, RNG.ROUTE );
	if ( q < .7 ) add( gd, S.cutting );
	if ( q > .35 ) add( gd, S.tunnel );
	add( gd, S.gate_out );

}
