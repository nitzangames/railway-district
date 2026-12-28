// Tells the renderer which meshes never change.
//
// three treats every object with a custom node material as fully dynamic and re-evaluates all of its uniforms in every
// pass. World geometry is immutable once placed, so after a short warm-up it only needs the shared per-render data
// (camera, cascades, frame uniforms), and that only once per material and render call. When a block of the world is put
// somewhere else, its meshes count up `moved` and are evaluated again.
// Uses renderer internals: checked against three 0.188.0, which package.json pins.
const NONE = 0, SHARED = 1, WARMUP = 3;

export function freezeStatics( renderer ) {

	const nodes = renderer._nodes, base = nodes.needsRefresh.bind( nodes );
	const seen = new WeakMap();
	let epoch = 0;

	nodes.needsRefresh = ( ro ) => {

		if ( ro.object.frozen !== true ) return base( ro );
		let s = seen.get( ro );
		const moved = ro.object.moved;
		if ( s === undefined ) seen.set( ro, s = { n: 0, epoch, moved } );
		if ( s.epoch !== epoch || s.moved !== moved ) s.epoch = epoch, s.moved = moved, s.n = 0;
		if ( s.n < WARMUP ) {

			s.n ++;
			return base( ro );

		}
		const id = nodes.getNodeFrameForRender( ro ).renderId, m = ro.getMonitor();
		if ( m.renderId === id ) return NONE;
		m.renderId = id;
		return SHARED;

	};

	/** Call after resizing or after changing a material uniform or texture. */
	return { invalidate: () => epoch ++ };

}
