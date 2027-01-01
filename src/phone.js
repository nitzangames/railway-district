// Phones and tablets get the same game with less of everything that takes memory and time: textures of a quarter of the size, no model at its very finest,
// smaller shadow maps, no mirroring and no motion blur. Everything that differs is decided by PHONE and the numbers here.
// ?phone=1 shows it on any computer, ?phone=0 the full game on a phone.
const asked = new URLSearchParams( globalThis.location?.search ?? '' ).get( 'phone' );
// Some phones say that they can hover, so the name of the browser counts as well. (An iPad calls itself a Mac there, and is told by its pointer.)
export const PHONE = asked !== null ? asked !== '0' : typeof matchMedia === 'function' && ( matchMedia( '(pointer: coarse) and (hover: none)' ).matches || /Android|iPhone|iPad|iPod/.test( navigator.userAgent ) );

/** The start has failed before: try once more with less of everything, see loading.js. */
export const LIGHTER = PHONE && new URLSearchParams( location.search ).get( 'lighter' ) === '1';
/**
 * What the picture consists of at first: pixels (?pixels= sets it). If the phone keeps up with that, it gets SHARPER times as many; if not, fewer. See
 * game/fit.js. Every million pixels takes about 55 MB on the graphics card.
 */
const wanted = + new URLSearchParams( globalThis.location?.search ?? '' ).get( 'pixels' );
export const PIXELS = wanted || 900000, SHARPER = wanted || LIGHTER ? 1 : 2;
/** Share of that, across and down, at which the scene itself is drawn. */
export const SCALE = .7;
/** A model with more triangles than this goes without its finest level, if it has others. */
export const FINEST = 2500;
/** Textures: how many times half as large. One step less takes 100 MB more on the graphics card, and nobody could tell the pictures apart. */
export const HALVED = 2;
/** Shaders the driver is given at once, at most. */
export const AT_ONCE = LIGHTER ? 2 : 8;
/** All detail distances times this. */
export const REACH = LIGHTER ? .45 : .62;
/** Width and height of the sun's shadow maps. */
export const SHADOWS = LIGHTER ? 512 : 1024;

/** Does a phone leave out the finest of these levels? triangles: how many each level has. */
export const spared = ( triangles ) => triangles.length > 1 && triangles[ 0 ] > FINEST;

/**
 * Have the browser look for what the page no longer needs. Safari only gives graphics memory back when it clears away the page's own small objects that
 * point to it, and does that by how much memory the page takes, in which it does not count the graphics card's. So take some, and leave it at once.
 */
export function sweep() {

	for ( let i = 0; i < 6; i ++ ) new ArrayBuffer( 16e6 );

}

/**
 * Hand everything to the graphics card now and drop the page's own copy: several hundred megabytes, which a phone's browser would rather close the
 * page for than do without. drawn: geometries as they are drawn; spare: those they were made from. send( attribute, whether it is an index ).
 * Nothing may change them afterwards, except attributes with a usage of their own, which stay. Waits for `pause` every few megabytes, so that the
 * graphics card keeps up. Returns how many bytes that was.
 */
export async function letGo( drawn, spare, send, pause = async () => {} ) {

	const seen = new Set(), arrays = new Set();
	let bytes = 0, sent = 0;
	const drop = ( a, how ) => {

		const own = a?.isInterleavedBufferAttribute ? a.data : a;
		if ( ! own?.array || seen.has( own ) || own.usage !== 35044 ) return;		// StaticDrawUsage
		// Thousands of small ones are not worth it. They go to the graphics card when they are first drawn, see world/nursery.js.
		if ( own.array.byteLength < 8192 ) return;
		seen.add( own );
		if ( how !== undefined ) { send( a, how ); sent += own.array.byteLength; }
		if ( ! arrays.has( own.array.buffer ) ) { arrays.add( own.array.buffer ); bytes += own.array.buffer.byteLength; }
		own.array = new own.array.constructor( 0 );

	};
	for ( const g of drawn ) {

		for ( const k in g.attributes ) drop( g.attributes[ k ], false );
		drop( g.index, true );
		for ( const k in g.morphAttributes ) g.morphAttributes[ k ].forEach( ( a ) => drop( a ) );
		if ( sent > 6e6 ) { sent = 0; await pause(); }

	}
	for ( const g of spare ) { for ( const k in g.attributes ) drop( g.attributes[ k ] ); drop( g.index ); }
	return bytes;

}
