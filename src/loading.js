// Loading screen: real progress, a line saying what is happening, and a plain message if the scene cannot start.
// The bar moves by CSS transform, which the browser keeps animating even while the main thread is busy building shaders.
// (Some phones hardly draw a page inside another one before it is touched. The work must not wait for that.)
const paint = () => new Promise( ( r ) => { const late = setTimeout( r, 150 ); requestAnimationFrame( () => { clearTimeout( late ); setTimeout( r ); } ); } );

/** touch: say "tap". again: what to do if the scene cannot start, once, instead of saying so. */
export function createLoading( enabled, touch = false, again = null ) {

	const root = document.getElementById( 'loading' );
	if ( ! enabled || ! root ) {

		root?.remove();
		return { to: async () => {}, done() {}, fail() {}, lost() {} };

	}
	const bar = root.querySelector( '[role=progressbar]' ), fill = bar.firstElementChild, rail = fill.firstElementChild, text = root.querySelector( 'p' );
	let at = 0, over = false, retry = again, first = null;
	const began = performance.now();
	const fail = ( message ) => {

		if ( over ) return;
		over = true;
		root.classList.add( 'failed' );
		text.textContent = message;

	};
	// three goes on after errors in the middle of its work and stumbles over the consequences. The first one is what matters.
	const say = console.error;
	console.error = ( ...a ) => { first ??= a.map( ( x ) => x?.message ?? String( x ) ).join( ' ' ).replace( /^THREE\.[\w.]*: /, '' ).replace( /\.? *Stack trace.*/s, '' ).slice( 0, 140 ); say.apply( console, a ); };
	const reload = () => root.addEventListener( 'click', () => location.reload() );
	/** An accident, not something the browser lacks: worth another try. */
	const broken = ( message ) => {

		if ( over ) return;
		message = first ?? message;
		console.warn( message );
		if ( retry ) {

			over = true;
			text.textContent = 'That was too much at once. Trying again with less.';
			setTimeout( retry, 1200 );
			return;

		}
		// (How far it got helps to find out why.)
		fail( `The scene could not start: ${message} (${text.textContent}, after ${Math.round( ( performance.now() - began ) / 1000 )} s). ${touch ? 'Tap' : 'Click'} to try again.` );
		reload();

	};
	addEventListener( 'error', ( e ) => broken( e.message ) );
	addEventListener( 'unhandledrejection', ( e ) => broken( e.reason?.message ?? e.reason ) );
	return {
		fail,
		/** The picture is gone for good, perhaps long after the start: say so, and load again at a touch or a click. details: for whoever has to find out why. */
		lost( message, details = '' ) {

			if ( ! over && retry ) return broken( message );
			fail( message );
			root.classList.remove( 'gone' );
			root.classList.add( 'failed' );
			text.textContent = message;
			if ( details ) text.append( Object.assign( document.createElement( 'small' ), { textContent: details } ) );
			document.body.append( root );
			root.addEventListener( 'click', () => retry ? retry() : location.reload() );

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

			console.error = say;
			if ( over ) return;
			over = true;
			root.classList.add( 'gone' );
			setTimeout( () => root.classList.contains( 'gone' ) && root.remove(), 900 );

		}
	};

}
