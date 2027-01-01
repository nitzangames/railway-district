// Phones: draws that differ only in where their numbers lie share one bind group.
//
// three makes a bind group for every draw and pass: seventeen thousand after twenty seconds of running. In Safari each is a list of everything in it,
// with memory of its own on the graphics card, and it holds on to all that until the page's rubbish is collected. Here the numbers of a draw are a
// slot in a page (see pool.js). So the same group does for all draws with the same page and textures, and the place in the page is said when it is set.
const DYNAMIC = 8;		// how many such places a pipeline may have, at least

/** Stands in for a bind group: a shared one, and the places for it. */
export class Group { constructor( real, offsets ) { this.real = real; this.offsets = offsets; } }

/** real( resource ): what the pool has made of it. Returns counts for tools. */
export function shareGroups( device, real ) {

	const D = GPUDevice.prototype, makeGroup = device.createBindGroup, turning = new WeakMap(), ids = new WeakMap(), known = new Map(), counts = { asked: 0, made: 0 };
	let next = 0;
	const id = ( o ) => { let n = ids.get( o ); if ( n === undefined ) ids.set( o, n = ++ next ); return n; };
	// Nobody says when a group is done with. The list must not keep it, because it keeps its textures.
	const tidy = new FinalizationRegistry( ( key ) => { if ( known.get( key )?.deref() === undefined ) known.delete( key ); } );

	device.createBindGroupLayout = ( d ) => {

		const places = d.entries.filter( ( e ) => e.buffer && ( e.buffer.type ?? 'uniform' ) === 'uniform' && ! e.buffer.hasDynamicOffset ).map( ( e ) => e.binding );
		if ( places.length === 0 || places.length > DYNAMIC / 2 ) return D.createBindGroupLayout.call( device, d );
		const layout = D.createBindGroupLayout.call( device, { label: d.label ?? '', entries: d.entries.map( ( e ) => places.includes( e.binding ) ? { ...e, binding: e.binding, visibility: e.visibility, buffer: { type: 'uniform', hasDynamicOffset: true } } : e ) } );
		turning.set( layout, new Set( places ) );
		return layout;

	};
	device.createBindGroup = ( d ) => {

		const places = turning.get( d.layout );
		if ( places === undefined ) return makeGroup( d );
		counts.asked ++;
		const entries = [], offsets = [];
		let key = String( id( d.layout ) );
		// (The places are expected in the order of their numbers.)
		for ( const { binding, resource } of [ ...d.entries ].sort( ( a, b ) => a.binding - b.binding ) ) {

			const r = real( resource );
			if ( places.has( binding ) ) {

				const buffer = r.buffer ?? r, offset = r.buffer ? r.offset ?? 0 : 0, size = r.size ?? buffer.size - offset;
				offsets.push( offset );
				entries.push( { binding, resource: { buffer, offset: 0, size } } );
				key += `|${id( buffer )}/${size}`;

			} else {

				entries.push( { binding, resource: r } );
				key += r.buffer ? `|${id( r.buffer )}/${r.offset ?? 0}/${r.size}` : `|${id( r )}`;

			}

		}
		let group = known.get( key )?.deref();
		if ( group === undefined ) {

			group = D.createBindGroup.call( device, { label: d.label ?? '', layout: d.layout, entries } );
			known.set( key, new WeakRef( group ) );
			tidy.register( group, key );
			counts.made ++;

		}
		return new Group( group, offsets );

	};
	for ( const { prototype: P } of [ GPURenderPassEncoder, GPURenderBundleEncoder, GPUComputePassEncoder ] ) {

		const { setBindGroup } = P;
		P.setBindGroup = function ( i, g, ...rest ) { return g instanceof Group ? setBindGroup.call( this, i, g.real, g.offsets ) : setBindGroup.call( this, i, g, ...rest ); };

	}
	return counts;

}
