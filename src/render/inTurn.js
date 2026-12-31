// Phones: shows what is in the scene a few materials at a time, so that no frame asks for many shaders at once. First comes a frame with nothing in it,
// for the shaders of the picture itself. Yields the share that has been shown. skip( object ): leave this one and all below it alone.
export function *inTurn( scene, skip, few = 3 ) {

	const by = new Map(), find = ( o ) => {

		if ( skip( o ) ) return;
		if ( o.material ) { const k = [ o.material ].flat()[ 0 ]; if ( ! by.has( k ) ) by.set( k, [] ); by.get( k ).push( o ); }
		o.children.forEach( find );

	};
	find( scene );
	// (By layers: an object that is not visible would hide what hangs on it.)
	const kinds = [ ...by.values() ], masks = new Map( kinds.flat().map( ( o ) => [ o, o.layers.mask ] ) );
	const show = ( list, on ) => { for ( const o of list ) o.layers.mask = on ? masks.get( o ) : 0; };
	show( masks.keys(), false );
	try {

		yield 1 / ( kinds.length + 1 );
		for ( let i = 0; i < kinds.length; i += few ) {

			const now = kinds.slice( i, i + few ).flat();
			show( now, true );
			yield Math.min( 1, ( i + few + 1 ) / ( kinds.length + 1 ) );
			show( now, false );

		}

	} finally { show( masks.keys(), true ); }

}
