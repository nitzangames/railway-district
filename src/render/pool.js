// Phones: a few large buffers instead of tens of thousands of small ones. Every draw has buffers of its own for its place and its numbers, most of them
// smaller than 300 bytes. In Safari each is an object in another process, and so is every write to it. Here a small buffer is a slot in a page.
// What is written to slots is collected and sent before the next submit, which is when the graphics card would look at it anyway.
// Index buffers stay out of it: after a write, Safari has the graphics card check all indices of that buffer again.
const SMALL = 4096, PAGE = 1 << 18, BLOCK = 256, GAP = 4;

class Slot {

	constructor( pool, page, at, room, size ) { this.pool = pool; this.page = page; this.at = at; this.room = room; this.size = size; this.gone = false; }
	destroy() {

		if ( this.gone ) return;
		this.gone = true;
		const { free } = this.pool;
		if ( ! free.has( this.room ) ) free.set( this.room, [] );
		free.get( this.room ).push( this );

	}

}

/** Returns counts for tools, where( buffer, offset, size ) and real( resource ): what a buffer really is, and what batch.js needs. */
export function poolBuffers( device ) {

	const { VERTEX, UNIFORM, COPY_DST, COPY_SRC } = GPUBufferUsage, { queue } = device, make = GPUDevice.prototype.createBuffer, group = GPUDevice.prototype.createBindGroup, write = GPUQueue.prototype.writeBuffer, submit = GPUQueue.prototype.submit;
	const pools = new Map(), dirty = new Set(), counts = { slots: 0, pages: 0, writes: 0 };

	const mark = ( page, from, to ) => {

		page.marks.fill( 1, Math.floor( from / BLOCK ), Math.ceil( to / BLOCK ) );
		page.low = Math.min( page.low, Math.floor( from / BLOCK ) );
		page.high = Math.max( page.high, Math.ceil( to / BLOCK ) );
		dirty.add( page );

	};
	const now = ( buffer, at, bytes, from, size ) => write.call( queue, buffer, at, bytes, from, size );
	/** put: what to do with what has been written. */
	const flush = ( put = now ) => {

		for ( const page of dirty ) {

			const { marks, bytes, buffer, high } = page;
			for ( let i = page.low; i < high; ) {

				if ( marks[ i ] === 0 ) { i ++; continue; }
				// Short gaps are sent along: they hold what is there already.
				let end = i + 1;
				for ( let k = end; k < high && k - end < GAP; k ++ ) if ( marks[ k ] === 1 ) end = k + 1;
				put( buffer, i * BLOCK, bytes, i * BLOCK, ( end - i ) * BLOCK );
				counts.writes ++;
				i = end;

			}
			marks.fill( 0, page.low, high );
			page.low = Infinity;
			page.high = 0;

		}
		dirty.clear();

	};

	device.createBuffer = ( d ) => {

		if ( d.mappedAtCreation || d.size > SMALL || ( d.usage & ~ ( VERTEX | UNIFORM | COPY_DST | COPY_SRC ) ) !== 0 ) return make.call( device, d );
		let pool = pools.get( d.usage );
		if ( pool === undefined ) pools.set( d.usage, pool = { step: d.usage & UNIFORM ? device.limits.minUniformBufferOffsetAlignment : 16, free: new Map(), page: null, used: PAGE } );
		const room = Math.ceil( d.size / pool.step ) * pool.step, old = pool.free.get( room )?.pop();
		counts.slots ++;
		if ( old !== undefined ) {

			old.page.bytes.fill( 0, old.at, old.at + room );
			mark( old.page, old.at, old.at + room );
			return new Slot( pool, old.page, old.at, room, d.size );

		}
		if ( pool.used + room > PAGE ) {

			pool.page = { buffer: make.call( device, { label: 'page', size: PAGE, usage: d.usage | COPY_DST } ), bytes: new Uint8Array( PAGE ), marks: new Uint8Array( PAGE / BLOCK ), low: Infinity, high: 0 };
			pool.used = 0;
			counts.pages ++;

		}
		const slot = new Slot( pool, pool.page, pool.used, room, d.size );
		pool.used += room;
		return slot;

	};
	const real = ( r ) => {

		const slot = r instanceof Slot ? r : r?.buffer;
		return slot instanceof Slot ? { buffer: slot.page.buffer, offset: slot.at + ( r.offset ?? 0 ), size: r === slot ? slot.size : r.size ?? slot.size - ( r.offset ?? 0 ) } : r;

	};
	device.createBindGroup = ( d ) => group.call( device, { label: d.label, layout: d.layout, entries: d.entries.map( ( e ) => ( { binding: e.binding, resource: real( e.resource ) } ) ) } );

	queue.writeBuffer = ( b, at, data, from = 0, size ) => {

		if ( ! ( b instanceof Slot ) ) return size === undefined ? write.call( queue, b, at, data, from ) : write.call( queue, b, at, data, from, size );
		// Counted in numbers for typed arrays, in bytes for everything else.
		const unit = data.BYTES_PER_ELEMENT ?? 1, start = ( data.byteOffset ?? 0 ) + from * unit, bytes = size === undefined ? data.byteLength - from * unit : size * unit;
		b.page.bytes.set( new Uint8Array( data.buffer ?? data, start, bytes ), b.at + at );
		mark( b.page, b.at + at, b.at + at + bytes );

	};
	// three sends the layers of an image one by one, and hands over all of it for each: 480 times 18 MB for the baked light. A browser that copies what
	// it is handed runs out of memory there. So it only gets the part that is meant. (Uncompressed images: a row of these has one line of texels.)
	const texture = GPUQueue.prototype.writeTexture;
	queue.writeTexture = ( to, data, layout, size ) => {

		const [ , h = 1, n = 1 ] = Array.isArray( size ) ? size : [ size.width, size.height ?? 1, size.depthOrArrayLayers ?? 1 ], { offset = 0, bytesPerRow, rowsPerImage = h } = layout;
		const bytes = bytesPerRow === undefined ? Infinity : bytesPerRow * ( rowsPerImage * ( n - 1 ) + h ), all = data.byteLength - offset;
		if ( bytes >= all ) return texture.call( queue, to, data, layout, size );
		texture.call( queue, to, new Uint8Array( data.buffer ?? data, ( data.byteOffset ?? 0 ) + offset, bytes ), { bytesPerRow, rowsPerImage }, size );

	};
	queue.submit = ( list ) => { if ( dirty.size > 0 ) flush(); submit.call( queue, list ); };

	counts.real = real;
	counts.holds = ( b ) => b instanceof Slot;
	counts.flush = ( put ) => { if ( dirty.size > 0 ) flush( put ); };
	counts.where = ( b, at, size ) => b instanceof Slot ? { buffer: b.page.buffer, offset: b.at + at, size: size ?? b.size - at } : { buffer: b, offset: at, size };
	for ( const { prototype: P } of [ GPURenderPassEncoder, GPURenderBundleEncoder ] ) {

		const { setVertexBuffer } = P;
		P.setVertexBuffer = function ( i, b, at = 0, size ) { return b instanceof Slot ? setVertexBuffer.call( this, i, b.page.buffer, b.at + at, size ?? b.size - at ) : setVertexBuffer.call( this, i, b, at, size ); };

	}
	return counts;

}
