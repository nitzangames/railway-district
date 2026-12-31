// Loading screen: real progress, a line saying what is happening, and a plain message if the scene cannot start.
// The bar moves by CSS transform, which the browser keeps animating even while the main thread is busy building shaders.
// (Some phones hardly draw a page inside another one before it is touched. The work must not wait for that.)
const paint = () => new Promise( ( r ) => { const late = setTimeout( r, 150 ); requestAnimationFrame( () => { clearTimeout( late ); setTimeout( r ); } ); } );

export function createLoading( enabled ) {

	const root = document.getElementById( 'loading' );
	if ( ! enabled || ! root ) {

		root?.remove();
		return { to: async () => {}, done() {}, fail() {}, lost() {} };

	}
	const bar = root.querySelector( '[role=progressbar]' ), fill = bar.firstElementChild, rail = fill.firstElementChild, text = root.querySelector( 'p' );
	let at = 0, over = false;
	const fail = ( message ) => {

		if ( over ) return;
		over = true;
		root.classList.add( 'failed' );
		text.textContent = message;

	};
	addEventListener( 'error', ( e ) => fail( `The scene could not start: ${e.message}` ) );
	addEventListener( 'unhandledrejection', ( e ) => fail( `The scene could not start: ${e.reason?.message ?? e.reason}` ) );
	return {
		fail,
		/** The picture is gone for good, perhaps long after the start: say so, and load again at a touch or a click. */
		lost( message ) {

			fail( message );
			root.classList.remove( 'gone' );
			root.classList.add( 'failed' );
			text.textContent = message;
			document.body.append( root );
			root.addEventListener( 'click', () => location.reload() );

		},
		/** Move to a share of the whole (0..1) within some seconds. Resolves once the browser has drawn it. */
		to( share, label, seconds = .25 ) {

			if ( over ) return Promise.resolve();
			at = Math.max( at, share );
			// The window slides right while its content slides left, so the track stands still and is uncovered.
			for ( const [ el, sign ] of [ [ fill, 1 ], [ rail, - 1 ] ] ) {

				el.style.transitionDuration = seconds + 's';
				el.style.transform = `translateX(${sign * ( at - 1 ) * 100}%)`;

			}
			bar.setAttribute( 'aria-valuenow', Math.round( at * 100 ) );
			if ( label ) text.textContent = label;
			return paint();

		},
		done() {

			if ( over ) return;
			over = true;
			root.classList.add( 'gone' );
			setTimeout( () => root.classList.contains( 'gone' ) && root.remove(), 900 );

		}
	};

}
