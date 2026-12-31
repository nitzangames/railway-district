// Phones and tablets get the same game with less of everything that takes memory and time: textures of half the size, no model at its very finest,
// smaller shadow maps, no mirroring and no motion blur. Everything that differs is decided by PHONE and the numbers here.
// ?phone=1 shows it on any computer, ?phone=0 the full game on a phone.
const asked = new URLSearchParams( globalThis.location?.search ?? '' ).get( 'phone' );
// Some phones say that they can hover, so the name of the browser counts as well. (An iPad calls itself a Mac there, and is told by its pointer.)
export const PHONE = asked !== null ? asked !== '0' : typeof matchMedia === 'function' && ( matchMedia( '(pointer: coarse) and (hover: none)' ).matches || /Android|iPhone|iPad|iPod/.test( navigator.userAgent ) );

/** What the picture consists of, at most and at first: pixels. It is made smaller if that is still too much, see game/fit.js. */
export const PIXELS = 900000;
/** Share of that, across and down, at which the scene itself is drawn. */
export const SCALE = .7;
/** A model with more triangles than this goes without its finest level, if it has others. */
export const FINEST = 2500;
/** Textures: how many times half as large. People and pickups fill less of the picture. */
export const HALVED = 1, HALVED_SMALL = 2;
/** Shaders the driver is given at once, at most. */
export const AT_ONCE = 24;
/** All detail distances times this. */
export const REACH = .62;

/** Does a phone leave out the finest of these levels? triangles: how many each level has. */
export const spared = ( triangles ) => triangles.length > 1 && triangles[ 0 ] > FINEST;

/**
 * Hand everything to the graphics card now and drop the page's own copy: several hundred megabytes, which a phone's browser would rather close the
 * page for than do without. drawn: geometries as they are drawn; spare: those they were made from. send( attribute, whether it is an index ).
 * Nothing may change them afterwards, except attributes with a usage of their own, which stay. Returns how many bytes that was.
 */
export function letGo( drawn, spare, send ) {

	const seen = new Set(), arrays = new Set();
	let bytes = 0;
	const drop = ( a, how ) => {

		const own = a?.isInterleavedBufferAttribute ? a.data : a;
		if ( ! own?.array || seen.has( own ) || own.usage !== 35044 ) return;		// StaticDrawUsage
		// Thousands of small ones are not worth it. They go to the graphics card when they are first drawn, see world/nursery.js.
		if ( own.array.byteLength < 8192 ) return;
		seen.add( own );
		if ( how !== undefined ) send( a, how );
		if ( ! arrays.has( own.array.buffer ) ) { arrays.add( own.array.buffer ); bytes += own.array.buffer.byteLength; }
		own.array = new own.array.constructor( 0 );

	};
	for ( const g of drawn ) { for ( const k in g.attributes ) drop( g.attributes[ k ], false ); drop( g.index, true ); for ( const k in g.morphAttributes ) g.morphAttributes[ k ].forEach( ( a ) => drop( a ) ); }
	for ( const g of spare ) { for ( const k in g.attributes ) drop( g.attributes[ k ] ); drop( g.index ); }
	return bytes;

}
