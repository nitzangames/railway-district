// Phones: recordings (render bundles) that the page keeps itself and plays back as ordinary draws.
//
// three records the draws of a slice of the world once and has the browser replay them. In Safari such a recording is several objects in the graphics
// process, which stay until the page's rubbish is collected, and for every indexed draw of a new one the graphics card checks all indices again, in the
// middle of the picture. This game makes seven new recordings in a frame, because the details change with the distance: thousands were waiting
// to be thrown away at any time. On an iPhone the graphics process gave up after a while. A tape is a list in the page and costs the browser nothing.
const PIPELINE = 0, GROUP = 1, VERTEX = 2, INDEX = 3, DRAW = 4, DRAW_INDEXED = 5, INDIRECT = 6, INDEXED_INDIRECT = 7, ROOM = 5;

/** What render/pool.js has made of a buffer, or the buffer itself. */
const itself = ( buffer, offset, size ) => ( { buffer, offset, size } );

class Tape { constructor( codes, args ) { this.codes = codes; this.args = args; } }

class Recorder {

	constructor( where ) { this.where = where; this.codes = []; this.args = []; }
	put( code, a, b, c, d, e ) { this.codes.push( code ); this.args.push( a, b, c, d, e ); }
	setPipeline( p ) { this.put( PIPELINE, p ); }
	setBindGroup( i, group, offsets, start, length ) { this.put( GROUP, i, group, offsets === undefined || offsets.length === 0 ? undefined : start === undefined ? Array.from( offsets ) : Array.from( offsets.subarray( start, start + length ) ) ); }
	setVertexBuffer( i, b, at = 0, size ) { const w = this.where( b, at, size ); this.put( VERTEX, i, w.buffer, w.offset, w.size ); }
	setIndexBuffer( b, format, at = 0, size ) { const w = this.where( b, at, size ); this.put( INDEX, w.buffer, format, w.offset, w.size ); }
	draw( n, instances = 1, first = 0, firstInstance = 0 ) { this.put( DRAW, n, instances, first, firstInstance ); }
	drawIndexed( n, instances = 1, first = 0, base = 0, firstInstance = 0 ) { this.put( DRAW_INDEXED, n, instances, first, base, firstInstance ); }
	drawIndirect( b, at ) { this.put( INDIRECT, b, at ); }
	drawIndexedIndirect( b, at ) { this.put( INDEXED_INDIRECT, b, at ); }
	pushDebugGroup() {}
	popDebugGroup() {}
	insertDebugMarker() {}
	finish() { return new Tape( Uint8Array.from( this.codes ), this.args ); }

}

/** Call before anything else changes how passes are drawn. Returns an object whose `where` may be replaced, see itself(). */
export function tapeBundles( device ) {

	const P = GPURenderPassEncoder.prototype, { setPipeline, setBindGroup, setVertexBuffer, setIndexBuffer, draw, drawIndexed, drawIndirect, drawIndexedIndirect, executeBundles } = P;
	const tapes = { where: itself }, groups = [], vertices = [], from = [], sizes = [];
	let pipeline = null, indices = null, indexFrom = 0;
	const forget = () => { pipeline = indices = null; groups.length = vertices.length = 0; };

	// What is set already is not set again, also from one tape to the next.
	function play( pass, { codes, args } ) {

		for ( let i = 0, k = 0; i < codes.length; i ++, k += ROOM ) {

			const a = args[ k ], b = args[ k + 1 ], c = args[ k + 2 ], d = args[ k + 3 ];
			switch ( codes[ i ] ) {

				case PIPELINE: if ( pipeline !== a ) { pipeline = a; setPipeline.call( pass, a ); } break;
				case GROUP:
					if ( c !== undefined ) { groups[ a ] = null; setBindGroup.call( pass, a, b, c ); } else if ( groups[ a ] !== b ) { groups[ a ] = b; setBindGroup.call( pass, a, b ); }
					break;
				case VERTEX:
					if ( vertices[ a ] === b && from[ a ] === c && sizes[ a ] === d ) break;
					vertices[ a ] = b; from[ a ] = c; sizes[ a ] = d;
					setVertexBuffer.call( pass, a, b, c, d );
					break;
				case INDEX: if ( indices !== a || indexFrom !== c ) { indices = a; indexFrom = c; setIndexBuffer.call( pass, a, b, c, d ); } break;
				case DRAW: draw.call( pass, a, b, c, d ); break;
				case DRAW_INDEXED: drawIndexed.call( pass, a, b, c, d, args[ k + 4 ] ); break;
				case INDIRECT: drawIndirect.call( pass, a, b ); break;
				case INDEXED_INDIRECT: drawIndexedIndirect.call( pass, a, b );

			}

		}

	}

	device.createRenderBundleEncoder = () => new Recorder( tapes.where );
	P.executeBundles = function ( list ) {

		forget();
		for ( const t of list ) if ( t instanceof Tape ) play( this, t ); else { executeBundles.call( this, [ t ] ); forget(); }

	};
	return tapes;

}
