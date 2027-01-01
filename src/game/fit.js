// Picture size. For slower graphics cards: when frames keep coming late, the scene is drawn smaller and stretched to the window.
// Phones start small, because nobody knows what they can do. If that goes well, they try a sharper picture once, then one half as much sharper, and keep what costs no time.
import { PHONE, PIXELS, SHARPER } from '../phone.js';
const MOST = 2560 * 1440, LEAST = .5, STEP = .8, SLOW = 1 / 38, REST = .5, WATCH = 1.6, AGAIN = 4;
/** The sharper picture of phones: how much wider it is, and the longest a frame may take with it. Sharpness is not worth an uneven run. */
const MORE = Math.sqrt( SHARPER ), EVEN = 1 / 50;
/** The graphics have failed with the sharper picture: for how long it is not tried again. */
const FAILED = 'railway-district.sharp-failed', WEEK = 7 * 864e5;
const mayTry = () => { try { return ! ( Date.now() - + localStorage.getItem( FAILED ) < WEEK ); } catch { return true; } };

/** resize: called when size() has changed. */
export function createFit( resize ) {

	let sharper = PHONE && MORE > 1 && mayTry(), trying = false;		// it can still be tried; it is being tried
	let share = 1, before = 0, sum = 0, n = 0, rest = REST, gaps = 0, done = false, calm = false, held = 0, enough = AGAIN;
	const start = () => { sum = n = 0; rest = REST; };	// the first moments of a new size do not count
	/** mean: how long frames take with the size that a sharper one has to compare with. */
	const sharpen = ( mean ) => { sharper = calm = false; trying = true; before = mean; share = MORE; resize(); };
	return {
		get share() { return share; },
		/** The size at hand has been judged and found right. */
		get calm() { return calm; },
		size() {

			// A phone's screen has several real pixels to one of the page's, and is held close: it gets as many as it can take.
			const k = share * Math.min( PHONE ? devicePixelRatio : 1, Math.sqrt( ( PHONE ? PIXELS : MOST ) / ( innerWidth * innerHeight ) ) );
			return [ innerWidth, innerHeight ].map( ( v ) => Math.max( 64, Math.round( v * ( PHONE ? Math.min( k, devicePixelRatio ) : k ) ) ) );

		},
		/** The graphics are gone. If the picture was the sharper one, that may have been too much. */
		failed() { if ( share > 1 ) try { localStorage.setItem( FAILED, Date.now() ); } catch {} },
		/** The window has changed: judge afresh. */
		again() { done = calm = trying = false; before = 0; start(); },
		/** waiting: the page had to wait for the graphics card before this frame. */
		frame( dt, waiting = false ) {

			if ( done ) {

				// On the title screen something else may have been the limit. If now it is clearly the graphics card, a smaller picture is worth another try.
				held = waiting && dt > ( share > 1 ? EVEN : SLOW ) ? held + Math.min( dt, .1 ) : Math.max( 0, held - dt );
				if ( held < enough ) return;
				held = 0;
				enough *= 3;
				done = false;
				before = 0;
				start();

			}
			// A gap this long is another tab or a dragged window, unless there is one after another.
			gaps = dt >= .1 ? gaps + 1 : 0;
			if ( gaps && gaps < 4 ) return;
			if ( rest > 0 ) { rest -= dt; return; }
			sum += dt;
			n ++;
			if ( sum < WATCH ) return;
			const mean = sum / n;
			start();
			if ( trying ) {

				// Where frames are late for another reason, as many pixels as before or twice as many make no difference.
				const fine = mean < Math.max( EVEN, before * 1.07 ), half = Math.sqrt( MORE );
				if ( ! fine && share > half ) { share = half; return resize(); }
				trying = false;
				calm = true;
				done = ! fine || before > EVEN;
				before = 0;
				if ( ! fine ) { share = 1; resize(); }
				return;

			}
			if ( before && mean > before * .93 ) {

				// Drawing less did not help, so something else is the limit. Take the sharper picture.
				share /= STEP;
				if ( sharper && share === 1 ) return sharpen( before );
				done = calm = true;
				return resize();

			}
			if ( mean < ( share > 1 ? EVEN : SLOW ) || share * STEP < LEAST ) { if ( sharper && share === 1 && mean < EVEN ) return sharpen( mean ); before = 0; calm = true; return; }
			calm = false;
			before = mean;
			share *= STEP;
			resize();

		}
	};

}
