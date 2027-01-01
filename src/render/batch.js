// Phones: everything a picture takes goes to the graphics card in one piece.
//
// three sends every pass by itself, seventeen for a picture. In Safari every texture remembers each batch it was used in for as long as it lives (to
// iOS 27.2 at least, bugs.webkit.org 329399), every batch and every write before it is a piece of work of its own, and its makers recommend
// one for a picture. The graphics process of an iPhone is ended when it takes too much memory.
//
// While a picture is being made, passes are only written down. What is written to buffers in between must be seen by the passes after it and not by
// those before. So it goes into one large buffer, and is copied to its place from there, in the right moment.
import { PassRecorder } from './tape.js';

const COPY = 0, PASS = 1, CALL = 2, LARGE = 1 << 18;

/** What three hands over it uses again at once, so it is copied. */
const own = ( x ) => x === null || typeof x !== 'object' || /^GPU/.test( x.constructor.name ) && ! x.reset ? x : Array.isArray( x ) ? x.slice() : Object.fromEntries( Object.entries( x ).filter( ( [ , v ] ) => v !== undefined ).map( ( [ k, v ] ) => [ k, k === 'origin' && v !== null && typeof v === 'object' ? own( v ) : v ] ) );
const attachment = ( a ) => { const o = {}; for ( const k of [ 'view', 'depthSlice', 'resolveTarget', 'loadOp', 'storeOp', 'depthClearValue', 'depthLoadOp', 'depthStoreOp', 'depthReadOnly', 'stencilClearValue', 'stencilLoadOp', 'stencilStoreOp', 'stencilReadOnly' ] ) if ( a[ k ] !== undefined ) o[ k ] = a[ k ]; if ( a.clearValue ) o.clearValue = own( a.clearValue ); return o; };

/** tapes: see tape.js. pool: see pool.js, after which this has to be called. Returns { begin, end, sent }. */
export function createBatch( device, tapes, pool ) {

	const { queue } = device, Q = GPUQueue.prototype, D = GPUDevice.prototype, later = queue.writeBuffer, submit = queue.submit;
	const thrown = [];
	let open = false, ops = [], bytes = new Uint8Array( 1 << 20 ), used = 0, buffer = null;
	const batch = { sent: 0, copies: 0 };

	class Encoder {

		constructor() { this.ops = []; }
		beginRenderPass( d ) {

			const pass = new PassRecorder( tapes.where ), o = { colorAttachments: d.colorAttachments.map( ( a ) => a ? attachment( a ) : a ) };
			if ( d.label ) o.label = d.label;
			if ( d.depthStencilAttachment ) o.depthStencilAttachment = attachment( d.depthStencilAttachment );
			for ( const k of [ 'occlusionQuerySet', 'timestampWrites', 'maxDrawCount' ] ) if ( d[ k ] !== undefined ) o[ k ] = d[ k ];
			this.ops.push( { kind: PASS, d: o, pass } );
			return pass;

		}
		finish() { return this; }

	}
	for ( const name of [ 'copyBufferToBuffer', 'copyBufferToTexture', 'copyTextureToBuffer', 'copyTextureToTexture', 'clearBuffer', 'resolveQuerySet' ] ) Encoder.prototype[ name ] = function ( ...args ) { this.ops.push( { kind: CALL, name, args: args.map( own ) } ); };

	/** Put something at its place between the passes before and after. */
	const stage = ( to, at, from, start, size ) => {

		if ( used + size > bytes.length ) { const more = new Uint8Array( Math.max( bytes.length * 2, used + size ) ); more.set( bytes.subarray( 0, used ) ); bytes = more; }
		bytes.set( from.subarray( start, start + size ), used );
		ops.push( { kind: COPY, to, at, from: used, size } );
		used += size;
		batch.copies ++;

	};
	function send() {

		if ( ops.length === 0 ) return;
		const e = D.createCommandEncoder.call( device ), list = ops;
		ops = [];
		if ( used > 0 ) {

			if ( buffer === null || buffer.size < used ) { buffer?.destroy(); buffer = D.createBuffer.call( device, { label: 'batch', size: bytes.length, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST } ); }
			Q.writeBuffer.call( queue, buffer, 0, bytes, 0, used );
			used = 0;

		}
		for ( const o of list ) {

			if ( o.kind === COPY ) e.copyBufferToBuffer( buffer, o.from, o.to, o.at, o.size );
			else if ( o.kind === PASS ) { const pass = e.beginRenderPass( o.d ); tapes.play( pass, o.pass ); pass.end(); }
			else e[ o.name ]( ...o.args );

		}
		Q.submit.call( queue, [ e.finish() ] );
		batch.sent ++;

	}

	// What is thrown away meanwhile may still be needed for what is written down.
	for ( const { prototype: P } of [ GPUTexture, GPUBuffer ] ) { const { destroy } = P; P.destroy = function () { if ( open ) thrown.push( [ this, destroy ] ); else destroy.call( this ); }; }
	device.createCommandEncoder = ( d ) => open ? new Encoder() : D.createCommandEncoder.call( device, d );
	queue.submit = ( list ) => {

		if ( ! open ) return submit( list );
		pool.flush( stage );
		for ( const e of list ) if ( e instanceof Encoder ) for ( const o of e.ops ) ops.push( o ); else { send(); Q.submit.call( queue, [ e ] ); }

	};
	queue.writeBuffer = ( b, at, data, from = 0, size ) => {

		if ( ! open || pool.holds( b ) ) return later( b, at, data, from, size );
		const unit = ArrayBuffer.isView( data ) ? data.BYTES_PER_ELEMENT ?? 1 : 1, start = from * unit, n = size === undefined ? data.byteLength - start : size * unit;
		if ( n > LARGE ) { send(); return later( b, at, data, from, size ); }
		stage( b, at, new Uint8Array( data.buffer ?? data, ( data.byteOffset ?? 0 ) + start, n ), 0, n );

	};
	// What looks at the graphics card, or cannot wait, comes after all there is so far.
	for ( const name of [ 'writeTexture', 'copyExternalImageToTexture', 'onSubmittedWorkDone' ] ) { const f = queue[ name ]; queue[ name ] = ( ...a ) => { if ( open ) send(); return f.apply( queue, a ); }; }

	return Object.assign( batch, {
		begin() { open = true; },
		end() { try { send(); } finally { open = false; ops = []; used = 0; for ( const [ x, destroy ] of thrown ) destroy.call( x ); thrown.length = 0; } }
	} );

}
