// Picture size for slower graphics cards: when frames keep coming late, the scene is drawn smaller and stretched to the window.
import { PHONE, PIXELS } from '../phone.js';
const MOST = 2560 * 1440, LEAST = .5, STEP = .8, SLOW = 1 / 38, REST = .5, WATCH = 1.6, AGAIN = 4;

/** resize: called when size() has changed. */
export function createFit( resize ) {

	let share = 1, before = 0, sum = 0, n = 0, rest = REST, gaps = 0, done = false, calm = false, held = 0, enough = AGAIN;
	const start = () => { sum = n = 0; rest = REST; };	// the first moments of a new size do not count
	return {
		get share() { return share; },
		/** The size at hand has been judged and found right. */
		get calm() { return calm; },
		size() {

			// A phone's screen has several real pixels to one of the page's, and is held close: it gets as many as it can take.
			const k = share * Math.min( PHONE ? devicePixelRatio : 1, Math.sqrt( ( PHONE ? PIXELS : MOST ) / ( innerWidth * innerHeight ) ) );
			return [ innerWidth, innerHeight ].map( ( v ) => Math.max( 64, Math.round( v * k ) ) );

		},
		/** The window has changed: judge afresh. */
		again() { done = calm = false; before = 0; start(); },
		/** waiting: the page had to wait for the graphics card before this frame. */
		frame( dt, waiting = false ) {

			if ( done ) {

				// On the title screen something else may have been the limit. If now it is clearly the graphics card, a smaller picture is worth another try.
				held = waiting && dt > SLOW ? held + Math.min( dt, .1 ) : Math.max( 0, held - dt );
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
			if ( before && mean > before * .93 ) {

				// Drawing less did not help, so something else is the limit. Take the sharper picture.
				share /= STEP;
				done = calm = true;
				return resize();

			}
			if ( mean < SLOW || share * STEP < LEAST ) { before = 0; calm = true; return; }
			calm = false;
			before = mean;
			share *= STEP;
			resize();

		}
	};

}
