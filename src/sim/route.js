// Which stretch of the line comes where. Endless, and the same for the same seed.
import { rand } from '../world/layout.js';

/** Open ground, told apart by what stands beside the line. */
const OPEN = [ 'kestrel', 'sheds', 'halt', 'mill', 'viaduct' ];
const START = [ 'mill', 'kestrel', 'sheds', 'halt', 'gate_in', 'cutting', 'gate_out', 'viaduct', 'mill', 'kestrel', 'sheds', 'gate_in', 'tunnel', 'gate_out' ];

export class Route {

	/** The runner starts in stretch 1; stretch 0 lies behind them. apart: how many stretches stand at once, none of which may be the same. */
	constructor( seed = 1, apart = 6 ) {

		this.R = rand( seed * 7919 + 13 );
		this.apart = apart;
		this.kinds = START.slice();
		this.last = {};
		this.kinds.forEach( ( k, i ) => { this.last[ k ] = i; } );

	}

	at( n ) {

		while ( this.kinds.length <= n + 1 ) this.more();
		return this.kinds[ n ];

	}

	/** Some open ground, then down through the cutting, the tunnel, or both. */
	more() {

		const { R, kinds, last } = this, add = ( k ) => { last[ k ] = kinds.length; kinds.push( k ); };
		for ( let i = 0, n = 4 + ( R() < .35 ? 1 : 0 ); i < n; i ++ ) {

			// One of the two that have been away longest.
			const free = OPEN.filter( ( k ) => kinds.length - ( last[ k ] ?? - 99 ) >= this.apart ).sort( ( a, b ) => last[ a ] - last[ b ] );
			add( free[ free.length > 1 && R() < .4 ? 1 : 0 ] );

		}
		add( 'gate_in' );
		const q = R();
		if ( q < .7 ) add( 'cutting' );
		if ( q > .35 ) add( 'tunnel' );
		add( 'gate_out' );

	}

}
