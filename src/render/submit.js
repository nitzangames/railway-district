// Hands the draws of the world to the graphics card, writing only the numbers that have changed.
//
// three records the draws of a slice once and replays them, but in every pass it still asks each recorded draw what it needs, and evaluates all of
// it for those that move: textures, samplers and vertex data included. World geometry and materials never change once placed, so nearly every answer
// is "nothing". Here every recording has short lists of the draws that do need something, and only those are looked at:
//   young   draws that are new, or whose block was put somewhere else: looked at a few times, until motion vectors and all else have settled
//   movers  draws of a block that is on its way: only their uniforms are written, in every frame
//   shared  one draw for every shader in the recording: camera, sun and frame numbers, which all draws with that shader have in common
// A block's draws are frozen (or not) together; BundleGroup.moves counts how often it was put somewhere else.
//
// Hundreds of shaders get their numbers from the same few sources (nodes): the camera's matrices, the sun, the time. Every source and every buffer
// that shaders have in common has an index here, and a stamp with the pass it was last evaluated in, so it is evaluated once per pass.
// Uses renderer internals: checked against three 0.188.0, which package.json pins. tools/check-submit.mjs has three find what was forgotten.
const NONE = 0, SHARED = 1, WARMUP = 3;

export function createSubmit( renderer ) {

	const nodes = renderer._nodes, bindings = renderer._bindings, geometries = renderer._geometries, backend = renderer.backend;
	const ask = nodes.needsRefresh.bind( nodes ), renderBundle = renderer._renderBundle.bind( renderer );
	/** What is known of a draw: how often it was looked at since it last changed (n), how often it still has to be evaluated in full (whole), its shader and its buffers. */
	const draws = new WeakMap(), shaders = new WeakMap();
	const sources = createRegistry(), before = createRegistry(), after = createRegistry(), buffers = createRegistry();
	const submit = { epoch: 0, full: 0, moved: 0, common: 0 };		// the last three: what the current frame has taken, for tools

	function settled( ro, moves ) {

		let d = draws.get( ro );
		if ( d === undefined ) draws.set( ro, d = { n: 0, whole: WARMUP, epoch: submit.epoch, moves, shader: null, own: null, common: null } );
		if ( d.epoch !== submit.epoch ) { d.epoch = submit.epoch; d.n = 0; d.whole = WARMUP; }
		if ( d.moves !== moves ) { d.moves = moves; d.n = 0; }
		return d;

	}

	/** The sources of a draw's shader and its buffers, by whether they are the draw's own or common. */
	function analyse( ro, d ) {

		const state = ro.getNodeBuilderState();
		let s = shaders.get( state );
		if ( s === undefined ) {

			const own = state.updateNodes.filter( ( n ) => n.getUpdateType() === 'object' );
			// Motion vectors are per object, but set the camera's last position too.
			shaders.set( state, s = { id: - 1, own, sets: own.filter( ( n ) => n.setProjectionMatrix !== undefined ), common: sources.indices( state.updateNodes.filter( ( n ) => n.getUpdateType() !== 'object' ) ), before: before.indices( state.updateBeforeNodes ), after: after.indices( state.updateAfterNodes ) } );

		}
		const all = ro.getBindings().flatMap( ( g ) => g.bindings.filter( ( b ) => b.isUniformBuffer ) ), common = ( b ) => b.groupNode?.shared === true;
		d.shader = s;
		d.own = all.filter( ( b ) => ! common( b ) );
		d.common = buffers.indices( all.filter( common ) );

	}

	// Draws outside of recordings, and those being recorded, one at a time.
	nodes.needsRefresh = ( ro ) => {

		const { object } = ro;
		if ( object.frozen !== true ) return ask( ro );
		const d = settled( ro, ro.bundle ? ro.bundle.moves : object.moves );
		if ( d.n < WARMUP ) { d.n ++; if ( d.whole > 0 ) d.whole --; return ask( ro ); }
		const id = nodes.getNodeFrameForRender( ro ).renderId, m = ro.getMonitor();
		if ( m.renderId === id ) return NONE;
		m.renderId = id;
		return SHARED;

	};

	/** The lists of a recording. They hold until it is recorded again, its block moves, stops or starts, or a material changes. */
	function sort( lists, group, recorded ) {

		const { young, movers, shared } = lists, first = new Set();
		young.length = movers.length = shared.length = 0;
		for ( let i = 0; i < recorded.length; i ++ ) {

			const ro = recorded[ i ], d = settled( ro, ro.object.frozen ? group.moves : 0 );
			if ( d.shader === null ) analyse( ro, d );
			if ( d.n < WARMUP ) young.push( ro );
			else if ( ! ro.object.frozen ) movers.push( ro );
			if ( first.has( d.shader ) ) continue;
			first.add( d.shader );
			shared.push( ro );

		}
		lists.draws = recorded;
		lists.count = recorded.length;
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

				const ro = young[ i ], d = draws.get( ro );
				if ( d.whole > 0 ) { d.whole --; refresh( ro ); } else write( ro, d );
				if ( ++ d.n < WARMUP ) young[ left ++ ] = ro;

			}
			young.length = left;
			// Those of a moving block join the movers.
			if ( left === 0 && group.moving ) lists.epoch = - 1;

		}
		for ( let i = 0; i < movers.length; i ++ ) write( movers[ i ], draws.get( movers[ i ] ) );
		for ( let i = 0; i < shared.length; i ++ ) share( shared[ i ], draws.get( shared[ i ] ) );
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

	/** What a shader has in common for all its draws, once per pass. */
	function share( ro, d ) {

		const s = d.shader;
		if ( s.id === nodes.getNodeFrameForRender( ro ).renderId ) return;
		submit.common ++;
		prepare( ro, s );
		const frame = nodes.getNodeFrameForRender( ro );
		for ( let i = 0; i < s.sets.length; i ++ ) frame.updateNode( s.sets[ i ] );
		send( ro, d, s, frame );

	}

	/** A draw's own numbers: matrices, and what goes with them. */
	function write( ro, d ) {

		const s = d.shader, { own } = d;
		submit.moved ++;
		prepare( ro, s );
		const frame = nodes.getNodeFrameForRender( ro );
		for ( let i = 0; i < s.own.length; i ++ ) frame.updateNode( s.own[ i ] );
		for ( let i = 0; i < own.length; i ++ ) put( own[ i ] );
		send( ro, d, s, frame );

	}

	/** Passes that have to be drawn before this one, such as shadows. */
	function prepare( ro, s ) {

		for ( let i = 0; i < s.before.length; i ++ ) {

			// (Each may draw something itself, with another camera.)
			const frame = nodes.getNodeFrameForRender( ro ), k = s.before[ i ];
			if ( before.stamp[ k ] !== frame.renderId ) { before.stamp[ k ] = frame.renderId; frame.updateBeforeNode( before.list[ k ] ); }

		}

	}

	function send( ro, d, s, frame ) {

		const id = frame.renderId, { common } = d;
		if ( s.id !== id ) {

			s.id = id;
			for ( let i = 0; i < s.common.length; i ++ ) { const k = s.common[ i ]; if ( sources.stamp[ k ] !== id ) { sources.stamp[ k ] = id; frame.updateNode( sources.list[ k ] ); } }
			for ( let i = 0; i < common.length; i ++ ) { const k = common[ i ]; if ( buffers.stamp[ k ] !== id ) { buffers.stamp[ k ] = id; put( buffers.list[ k ] ); } }

		}
		for ( let i = 0; i < s.after.length; i ++ ) { const k = s.after[ i ]; if ( after.stamp[ k ] !== id ) { after.stamp[ k ] = id; frame.updateAfterNode( after.list[ k ] ); } }

	}

	function put( b ) {

		if ( b.update() ) backend.updateBinding( b );
		if ( b.updateRanges.length > 0 ) b.clearUpdateRanges();

	}

	/** Call after resizing or after changing a material uniform or texture. */
	submit.invalidate = () => { submit.epoch ++; };
	return submit;

}

/** Things with an index each. stamp: the pass each was last seen to in. */
function createRegistry() {

	const known = new Map(), r = { list: [], stamp: new Float64Array( 1024 ).fill( - 1 ) };
	r.indices = ( things ) => Uint32Array.from( things, ( t ) => {

		let k = known.get( t );
		if ( k === undefined ) {

			known.set( t, k = r.list.push( t ) - 1 );
			if ( k === r.stamp.length ) { const more = new Float64Array( k * 2 ).fill( - 1 ); more.set( r.stamp ); r.stamp = more; }

		}
		return k;

	} );
	return r;

}
