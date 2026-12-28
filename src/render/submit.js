// Hands the draws of the world to the graphics card, writing only the numbers that have changed.
//
// three records the draws of a slice once and replays them, but in every pass it still asks each recorded draw what it needs, and evaluates all of
// it for those that move: textures, samplers and vertex data included. World geometry and materials never change once placed, so nearly every answer
// is "nothing". Here every recording has short lists of the draws that do need something, and only those are looked at:
//   young   draws that are new, or whose block was put somewhere else: looked at a few times, until motion vectors and all else have settled
//   movers  draws of a block that is on its way: only their uniforms are written, in every frame
//   shared  one draw for every shader in the recording: camera, sun and frame numbers, which all draws with that shader have in common
// A block's draws are frozen (or not) together; BundleGroup.moves counts how often it was put somewhere else.
// Uses renderer internals: checked against three 0.188.0, which package.json pins.
const NONE = 0, SHARED = 1, WARMUP = 3;

export function createSubmit( renderer ) {

	const nodes = renderer._nodes, bindings = renderer._bindings, geometries = renderer._geometries, backend = renderer.backend;
	const ask = nodes.needsRefresh.bind( nodes ), renderBundle = renderer._renderBundle.bind( renderer );
	/** For each draw: how often it was looked at since it last changed (n), how often it still has to be evaluated in full (whole), and its uniform buffers. */
	const seen = new WeakMap();
	const submit = { epoch: 0, full: 0, moved: 0, common: 0 };		// the last three: what the current frame has taken, for tools

	function settled( ro, moves ) {

		let s = seen.get( ro );
		if ( s === undefined ) seen.set( ro, s = { n: 0, whole: WARMUP, epoch: submit.epoch, moves, buffers: null } );
		if ( s.epoch !== submit.epoch ) { s.epoch = submit.epoch; s.n = 0; s.whole = WARMUP; }
		if ( s.moves !== moves ) { s.moves = moves; s.n = 0; }
		return s;

	}

	// Draws outside of recordings, and those being recorded, one at a time.
	nodes.needsRefresh = ( ro ) => {

		const { object } = ro;
		if ( object.frozen !== true ) return ask( ro );
		const s = settled( ro, ro.bundle ? ro.bundle.moves : object.moves );
		if ( s.n < WARMUP ) { s.n ++; if ( s.whole > 0 ) s.whole --; return ask( ro ); }
		const id = nodes.getNodeFrameForRender( ro ).renderId, m = ro.getMonitor();
		if ( m.renderId === id ) return NONE;
		m.renderId = id;
		return SHARED;

	};

	/** The lists of a recording. They hold until it is recorded again, its block moves, stops or starts, or a material changes. */
	function sort( lists, group, draws ) {

		const { young, movers, shared } = lists, first = new Set();
		young.length = movers.length = shared.length = 0;
		for ( let i = 0; i < draws.length; i ++ ) {

			const ro = draws[ i ], monitor = ro.getMonitor();
			if ( settled( ro, ro.object.frozen ? group.moves : 0 ).n < WARMUP ) young.push( ro );
			else if ( ! ro.object.frozen ) movers.push( ro );
			if ( first.has( monitor ) ) continue;
			first.add( monitor );
			shared.push( ro );

		}
		lists.draws = draws;
		lists.count = draws.length;
		lists.moves = group.moves;
		lists.moving = group.moving;
		lists.epoch = submit.epoch;

	}

	renderer._renderBundle = ( bundle, scene, lights ) => {

		const { bundleGroup: group, camera } = bundle, context = renderer._currentRenderContext, recording = renderer._bundles.get( group, camera, context ), data = backend.get( recording );
		if ( group.moves === undefined || renderer._bundleNeedsUpdate( group, data ) ) { data.lists = null; renderBundle( bundle, scene, lights ); return; }
		const lists = data.lists ??= { young: [], movers: [], shared: [], draws: null, count: 0, moves: - 1, moving: false, epoch: - 1 }, { young, movers, shared } = lists;
		if ( lists.draws !== data.renderObjects || lists.count !== data.renderObjects.length || lists.epoch !== submit.epoch || lists.moving !== group.moving || ! group.moving && lists.moves !== group.moves ) sort( lists, group, data.renderObjects );
		if ( young.length > 0 ) {

			let left = 0;
			for ( let i = 0; i < young.length; i ++ ) {

				const ro = young[ i ], s = seen.get( ro );
				if ( s.whole > 0 ) { s.whole --; refresh( ro ); } else write( ro );
				if ( ++ s.n < WARMUP ) young[ left ++ ] = ro;

			}
			young.length = left;
			// Those of a moving block join the movers.
			if ( left === 0 && group.moving ) lists.epoch = - 1;

		}
		for ( let i = 0; i < movers.length; i ++ ) write( movers[ i ] );
		for ( let i = 0; i < shared.length; i ++ ) {

			const ro = shared[ i ], m = ro.getMonitor(), id = nodes.getNodeFrameForRender( ro ).renderId;
			if ( m.renderId === id ) continue;
			m.renderId = id;
			submit.common ++;
			nodes.updateBefore( ro );
			nodes.updateForRender( ro );
			bindings.updateSharedForRender( ro );
			nodes.updateAfter( ro );

		}
		backend.addBundle( context, recording );

	};

	/** Everything, as three does it. */
	function refresh( ro ) {

		submit.full ++;
		nodes.updateBefore( ro );
		geometries.updateForRender( ro );
		nodes.updateForRender( ro );
		bindings.updateForRender( ro );
		nodes.updateAfter( ro );

	}

	/** Only numbers: matrices, and what goes with them. */
	function write( ro ) {

		const s = seen.get( ro ), buffers = s.buffers ??= ro.getBindings().flatMap( ( g ) => g.bindings.filter( ( b ) => b.isUniformBuffer ) );
		submit.moved ++;
		nodes.updateBefore( ro );
		nodes.updateForRender( ro );
		for ( let i = 0; i < buffers.length; i ++ ) {

			const b = buffers[ i ];
			if ( ! nodes.updateGroup( b ) ) continue;
			if ( b.update() ) backend.updateBinding( b );
			if ( b.updateRanges.length > 0 ) b.clearUpdateRanges();

		}
		nodes.updateAfter( ro );

	}

	/** Call after resizing or after changing a material uniform or texture. */
	submit.invalidate = () => { submit.epoch ++; };
	return submit;

}
