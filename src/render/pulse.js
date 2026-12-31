// Phones: keeps the game in step with the graphics card, and notices when pictures no longer arrive.
//
// Safari draws in another process and, in most versions, lets a page ask for pictures faster than that process can make them. The queue then grows
// all the time. What has waited there for three seconds counts as hung, and Safari ends the process: the picture stands still and the game goes on.
// So no more than MOST pictures are on their way at any time. That also makes slow frames visible to the page, which then draws smaller (game/fit.js).
//
// Safari does not always say that the process is gone: questions to it are answered at once, with nothing. So every few seconds a number is sent to
// the graphics card and has to come back.
const MOST = 2, PATIENCE = 6, EVERY = 2.5, REFUSED = 60;

/** gone( why ): called once, when there will be no more pictures. */
export function createPulse( device, gone ) {

	const { queue } = device, sent = new Uint32Array( 1 );
	// (With this usage it is not put into a page, see pool.js.)
	const from = device.createBuffer( { label: 'pulse', size: 4, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST | GPUBufferUsage.STORAGE } ), to = device.createBuffer( { label: 'pulse', size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST } );
	let flying = 0, held = false, waited = 0, last = 0, next = EVERY, asking = false, asked = 0, missed = 0, errors = 0, seen = 0, refused = 0, first = null, over = false;

	const end = ( why ) => { if ( over ) return; over = true; gone( first ? `${why}; ${first}` : why ); };
	device.addEventListener( 'uncapturederror', ( e ) => { errors ++; first ??= String( e.error?.message ).slice( 0, 120 ); } );

	async function ask() {

		asking = true;
		asked = 0;
		sent[ 0 ] ++;
		let answer = null;
		try {

			queue.writeBuffer( from, 0, sent );
			const e = device.createCommandEncoder();
			e.copyBufferToBuffer( from, 0, to, 0, 4 );
			queue.submit( [ e.finish() ] );
			await to.mapAsync( GPUMapMode.READ );
			answer = new Uint32Array( to.getMappedRange() )[ 0 ];
			to.unmap();

		} catch { /* no answer */ }
		asking = false;
		next = EVERY;
		// (A phone refuses work while the page is in the background. One miss is no proof.)
		missed = answer === sent[ 0 ] || document.hidden ? 0 : missed + 1;
		if ( missed > 0 ) next = .5;
		if ( missed > 1 ) end( 'no answer from the graphics' );

	}

	return {
		/** Call before every picture. t: the browser's clock, ms. True: not now, enough of them are on their way. */
		full( t ) {

			// Time in the background does not count.
			const dt = Math.min( .1, Math.max( 0, ( t - last ) / 1000 ) );
			last = t;
			if ( asking ) { if ( ( asked += dt ) > PATIENCE ) end( 'the graphics have stopped answering' ); }
			else if ( ( next -= dt ) <= 0 && ! over ) ask();
			if ( flying < MOST ) return over;
			if ( ( waited += dt ) > PATIENCE ) end( 'a picture never got done' );
			held = true;
			return true;

		},
		/** Has the page had to wait for the graphics card since this was last asked? */
		held() { const h = held; held = false; return h; },
		/** Call after every picture. */
		drawn() {

			const done = () => { flying --; waited = 0; };
			flying ++;
			queue.onSubmittedWorkDone().then( done, done );
			// Refused work is not drawn either, and nothing else would tell.
			refused = errors > seen ? refused + 1 : 0;
			seen = errors;
			if ( refused > REFUSED ) end( 'the graphics refuse the pictures' );

		},
		/** A picture could not even be asked for. */
		failed( e ) { first ??= String( e?.message ?? e ).slice( 0, 120 ); if ( ++ refused > 5 ) end( 'pictures fail' ); }
	};

}
