// Temporal upscaler tuned for a camera that is always moving. Buffers, jitter and reprojection come from three's TAAUNode;
// only the resolve is replaced, because the stock one keeps roughly half of the texture detail once the camera moves:
//  - history is read with a Catmull-Rom filter, since bilinear reads of its own output blur a little more every frame;
//  - only silhouettes borrow the motion of their nearest neighbour, surfaces follow their own;
//  - the new frame counts more when history is read between its pixels, in proportion to how well that frame covers the pixel;
//  - history is rejected by relative distance, which does not depend on where the near plane sits;
//  - standing still, a new sample is compared with history at the very spot where it landed, up to half a pixel off centre, and
//    only the difference is added, which converges to a picture sharper than the samples;
//  - far surfaces keep their history unclipped as long as the distance matches: there one frame's samples can miss a thin stroke
//    altogether, and clipping history to them would erase it. Not so the open sky, which would keep an echo of every passing wire;
//  - every pixel counts the frames behind it (in alpha), so it settles within a few frames of a reset and moves slowly later on;
//  - where something moves by itself (`movers`, rectangles on screen), whatever it uncovers starts afresh and resting surroundings
//    are not trusted blindly: its outline and its shadow would stay behind otherwise;
//  - what is seen right beside something nearer follows that thing's motion, so its history is of other spots: it is renewed quickly;
//  - what has just come into view has one frame's samples only. The sharp filter would turn those into dots, so they are spread softly at first,
//    and only over the surface they belong to;
//  - everything is averaged in compressed brightness, as the eye will see it. Averaged as raw light, a lamp a few hundred times
//    brighter than the wall behind it switches whole pixels on and off with the jitter. The result has to go through untone().
import { Vector4 } from 'three/webgpu';
import TAAUNode from 'three/addons/tsl/display/TAAUNode.js';
import { clipAABB } from 'three/addons/tsl/utils/TAAUtils.js';
import {
	Fn, context, convertToTexture, float, getViewPosition, isBackgroundDepth, ivec2, luminance, max, min, mix, perspectiveDepthToViewZ, safeHalfFloat, uv, vec2, vec4,
	uniform, uniformArray, OnBeforeRenderPipeline, OnAfterRenderPipeline
} from 'three/tsl';

const peak = ( c ) => max( c.r, max( c.g, c.b ) );
const tone = ( c ) => vec4( c.rgb.max( 0 ).div( peak( c ).max( 0 ).add( 1 ) ), 1 );
export const untone = ( c ) => c.div( peak( c ).oneMinus().max( 1 / 512 ) );

/** Five bilinear taps. Overshoot is limited by the four real texels around the point, not by the already blurred taps. */
function catmullRom( tex, size, at ) {

	const p = at.mul( size ).toVar(), c = p.sub( .5 ).floor().add( .5 ).toVar(), f = p.sub( c ).toVar();
	const w0 = f.mul( f.mul( f.mul( - .5 ).add( 1 ) ).sub( .5 ) ).toVar(), w3 = f.mul( f ).mul( f.mul( .5 ).sub( .5 ) ).toVar();
	const w1 = f.mul( f ).mul( f.mul( 1.5 ).sub( 2.5 ) ).add( 1 ).toVar(), w12 = float( 1 ).sub( w0 ).sub( w3 ).toVar();
	const a = c.sub( 1 ).div( size ).toVar(), d = c.add( 2 ).div( size ).toVar(), m = c.add( float( 1 ).sub( w1.div( w12 ) ) ).div( size ).toVar();
	const sum = vec4( 0 ).toVar(), W = float( 0 ).toVar(), lo = vec4( 65000 ).toVar(), hi = vec4( 0 ).toVar();
	for ( const [ q, w ] of [ [ m, w12.x.mul( w12.y ) ], [ vec2( m.x, a.y ), w12.x.mul( w0.y ) ], [ vec2( a.x, m.y ), w0.x.mul( w12.y ) ], [ vec2( d.x, m.y ), w3.x.mul( w12.y ) ], [ vec2( m.x, d.y ), w12.x.mul( w3.y ) ] ] ) {

		sum.addAssign( tex.sample( q ).mul( w ) );
		W.addAssign( w );

	}
	for ( const [ x, y ] of [ [ 0, 0 ], [ 1, 0 ], [ 0, 1 ], [ 1, 1 ] ] ) {

		const s = tex.load( ivec2( c ).add( ivec2( x, y ) ).clamp( ivec2( 0 ), ivec2( size ).sub( 1 ) ) ).toVar();
		lo.assign( min( lo, s ) );
		hi.assign( max( hi, s ) );

	}
	return sum.div( W ).clamp( lo, hi );

}

const MOVERS = 4;

class UpscaleNode extends TAAUNode {

	static get type() {

		return 'UpscaleNode';

	}

	constructor( ...a ) {

		super( ...a );
		this.currentFrameWeight = .04;
		this.phaseWeight = .30;			// extra weight of the new frame when history is read half way between its pixels, where it blurs most
		this.motionWeight = .10;		// extra weight of the new frame at 32 px of movement per frame and beyond
		this.gamma = 1.0;				// width of the colour box that history is clipped to, in standard deviations
		this.patternGamma = 3.0;		// the same for busy surfaces that are certainly the same ones as a frame ago, see below
		this.farWeight = .4;			// scale of the new frame's weight where a pixel covers more than about 2 cm: ridges, sleepers and
										// letters are finer than the samples there, so more frames have to be averaged to see them
		this.rimWeight = .4;			// least weight of the new frame on what lies right behind the outline of something nearer that moves differently
		this.distanceTolerance = .02;	// relative change of distance that counts as another surface
		this.farTrust = 1.0;			// share of history kept unclipped where a pixel covers more than about 2 cm
		this.overshoot = 0;				// how far a resting picture may go beyond the colours just sampled, as a share of that colour box;
										// more than nothing leaves a thin bright rim round dark things in front of the sky
		this.movers = Array.from( { length: MOVERS }, () => new Vector4( 2, 2, - 1, - 1 ) );	// left, top, right, bottom in uv; empty when right < left
		this.moversNode = uniformArray( this.movers, 'vec4' );
		this.skyFrom = null;	// function of a uv: where the sky at that spot was a frame ago; its own motion vectors include travel, which it must not
		this.travel = uniform( 0 );		// 1 while the camera changes place. The sky stands still then too, but not what passes in front of it
		this.restart = uniform( 0 );	// 1 for one frame drops all history, for camera cuts

	}

	setup( builder ) {

		this.depthNode.build( builder );
		this.velocityNode.build( builder );
		this.beautyNode.build( builder );

		const state = builder.context.renderPipelineState;
		if ( builder.renderPipeline && ! state.viewOffsetOwner ) {

			state.viewOffsetOwner = this;
			OnBeforeRenderPipeline( () => {

				const b = this.beautyNode, t = ( b.isRTTNode ? b.renderTarget : b.passNode.renderTarget ).texture;
				this.setViewOffset( t.width, t.height );

			} );
			OnAfterRenderPipeline( () => this.clearViewOffset() );

		}

		const history = this._historyTextureNode, nf = this._cameraNearFar;
		const dist = ( d ) => perspectiveDepthToViewZ( d, nf.x, nf.y ).negate();

		const resolve = Fn( () => {

			const at = uv(), inSize = this.beautyNode.size(), size = vec2( inSize ), outSize = vec2( history.size() );
			const p = at.mul( size );
			const tapF = p.sub( vec2( .5 ).add( this._jitterOffset ) ).round().toVar(), tap0 = ivec2( tapF );

			// Distance of the nearest and farthest surface in the 3x3 samples, and where the nearest one is.
			const near = float( 1e9 ).toVar(), far = float( 0 ).toVar(), nearTexel = vec2( 0 ).toVar(), depths = [];
			for ( let y = - 1; y <= 1; y ++ ) for ( let x = - 1; x <= 1; x ++ ) {

				const t = tapF.add( vec2( x, y ) ).clamp( vec2( 0 ), size.sub( 1 ) ).toVar(), z = dist( this.depthNode.load( t ).r ).toVar();
				depths.push( z );
				nearTexel.assign( z.lessThan( near ).select( t, nearTexel ) );
				near.assign( min( near, z ) );
				far.assign( max( far, z ) );

			}
			const isEdge = far.sub( near ).greaterThan( near.mul( .06 ) ).toVar();
			const texel = isEdge.select( nearTexel, tapF.clamp( vec2( 0 ), size.sub( 1 ) ) ).toVar();
			const from = this._reprojection.getHistoryUV( at, texel ).toVar();
			const own = tapF.clamp( vec2( 0 ), size.sub( 1 ) ).toVar(), here = depths[ 4 ];
			const ownFrom = this._reprojection.getHistoryUV( at, own ).toVar();
			const rim = isEdge.and( here.greaterThan( near.mul( 1.06 ) ) ).select( ownFrom.sub( from ).mul( size ).length().smoothstep( .3, 1.5 ), float( 0 ) ).toVar();
			if ( this.skyFrom ) from.assign( isBackgroundDepth( this.depthNode.load( texel ).r ).select( this.skyFrom( at ), from ) );
			// What was there a frame ago, measured from where the camera is now.
			// Taken as a range over the pixel's surroundings, like the present, or every blade and wire would count as a change.
			const rp = this._reprojection, before = [ [ 0, 0 ], [ - 1, - 1 ], [ 1, - 1 ], [ - 1, 1 ], [ 1, 1 ] ].map( ( [ x, y ] ) => rp.previousDepthNode.sample( from.add( vec2( x, y ).div( size ) ) ).r.toVar() );
			const wasAt = ( d ) => rp.cameraViewMatrix.mul( rp.previousCameraWorldMatrix.mul( vec4( getViewPosition( from, d, rp.previousCameraProjectionMatrixInverse ), 1 ) ) ).z.negate().toVar();
			const least = before.reduce( ( a, b ) => min( a, b ) ).toVar(), most = before.reduce( ( a, b ) => max( a, b ) ).toVar(), wasA = wasAt( least ), wasB = wasAt( most );
			const wasNear = min( wasA, wasB ).toVar(), wasFar = max( wasA, wasB ).toVar();

			const inside = from.greaterThanEqual( 0 ).all().and( from.lessThanEqual( 1 ).all() ).toVar();
			let lively = null;
			for ( let i = 0; i < MOVERS; i ++ ) {

				const m = this.moversNode.element( i ), on = at.greaterThanEqual( m.xy ).all().and( at.lessThanEqual( m.zw ).all() );
				lively = lively ? lively.or( on ) : on;

			}
			lively = lively.toVar();
			// At rest: was the nearer thing not just beside this spot but on it, together with two neighbouring corners, and is it out of reach
			// now? Then it has moved away by more than a pixel, if there is a nearer thing close by that does move. Without one it is only the jitter,
			// which finds and misses posts and wires in turns.
			const half = least.add( most ).mul( .5 ).toVar(), nearIsLess = wasA.lessThan( wasB ).toVar(), on = before.map( ( d ) => d.lessThan( half ).equal( nearIsLess ).toVar() );
			const left = on[ 0 ].and( on[ 1 ].and( on[ 2 ].or( on[ 3 ] ) ).or( on[ 4 ].and( on[ 2 ].or( on[ 3 ] ) ) ) )
				.and( wasNear.lessThan( near.mul( .93 ) ) ).and( at.sub( from ).mul( size ).length().lessThan( .5 ) );
			let passing = null;
			for ( const [ x, y ] of [ [ - 4, - 4 ], [ 4, - 4 ], [ - 4, 4 ], [ 4, 4 ], [ - 12, 0 ], [ 12, 0 ], [ 0, - 12 ], [ 0, 12 ] ] ) {

				const q = tapF.add( vec2( x, y ) ).clamp( vec2( 0 ), size.sub( 1 ) ).toVar();
				const m = dist( this.depthNode.load( q ).r ).lessThan( near.mul( .93 ) ).and( this._reprojection.getHistoryUV( at, q ).sub( ownFrom ).mul( size ).length().greaterThan( .3 ) );
				passing = passing ? passing.or( m ) : m;

			}
			const uncovered = left.and( passing ).or( wasFar.lessThan( near.mul( 1 - this.distanceTolerance ) ) ).or( lively.and( wasNear.lessThan( near.mul( .96 ) ) ) ).toVar();
			const valid = inside.and( uncovered.not() ).and( this.restart.lessThan( .5 ) ).toVar();

			// New frame: Lanczos-weighted 3x3 samples around the pixel, plus their mean and spread.
			const k = valid.select( outSize.div( size ).min( 1.99 ), vec2( 1 ) ).toVar();
			const sum = vec4( 0 ).toVar(), W = float( 0 ).toVar(), m1 = vec4( 0 ).toVar(), m2 = vec4( 0 ).toVar(), lo = vec4( 65000 ).toVar(), hi = vec4( 0 ).toVar(), mid = vec4( 0 ).toVar(), soft = vec4( 0 ).toVar();
			for ( let y = - 1; y <= 1; y ++ ) for ( let x = - 1; x <= 1; x ++ ) {

				const t = tap0.add( ivec2( x, y ) );
				const c = tone( safeHalfFloat( this.beautyNode.load( t.clamp( ivec2( 0 ), ivec2( inSize ).sub( 1 ) ) ) ) ).toVar();
				const d = p.sub( vec2( t ).add( .5 ).add( this._jitterOffset ) ).toVar(), d2 = d.dot( d ).mul( k.x.mul( k.y ) ).toVar(), e = d2.mul( .25 ).oneMinus().max( 0 ).toVar();
				const w = d2.oneMinus().mul( e ).mul( e ).mul( e ).toVar();
				if ( x === 0 && y === 0 ) mid.assign( c );
				soft.addAssign( c.mul( depths[ ( y + 1 ) * 3 + x + 1 ].sub( here ).abs().lessThan( here.mul( .06 ) ).select( d.dot( d ).mul( - 1.4 ).exp(), float( 0 ) ) ) );
				sum.addAssign( c.mul( w ) );
				W.addAssign( w );
				m1.addAssign( c );
				m2.addAssign( c.mul( c ) );
				lo.assign( min( lo, c ) );
				hi.assign( max( hi, c ) );

			}
			const covered = W.greaterThan( 1e-3 ).toVar();
			const mean = m1.div( 9 ).toVar(), dev = m2.div( 9 ).sub( mean.mul( mean ) ).max( 0 ).sqrt().toVar();

			const past = safeHalfFloat( catmullRom( history, outSize, from ) ).toVar(), old = vec4( past.rgb, 1 ).toVar(), count = past.a.mul( 256 ).toVar();
			// (The fourth channel of soft adds up its weights.)
			const now = mix( soft.div( soft.a.max( 1e-3 ) ), covered.select( sum.div( W.max( 1e-3 ) ).clamp( lo, hi ), mid ), valid.select( count.div( 4 ).saturate(), float( 0 ) ) ).toVar();
			// Compared with the whole range around the pixel: on a wall seen edge-on, neighbouring pixels are far apart in distance.
			// Something thin went by here if a frame ago there was a nearer thing beside this spot and now there is none: a wire, a twig, a pole. The
			// distance then vouches for nothing. (At rest it is only the jitter that misses it now and then.)
			const wentBy = wasNear.lessThan( near.mul( .93 ) ).and( at.sub( from ).mul( size ).length().greaterThan( .3 ) );
			const same = valid.and( wasNear.lessThan( far.mul( 1 + this.distanceTolerance ) ) ).and( wentBy.not() ).toVar();
			// Metres per input pixel at this distance.
			const cover = near.mul( this._reprojection.cameraProjectionMatrixInverse.element( 1 ).y ).mul( 2 ).div( size.y ).abs(), open = near.greaterThan( nf.y.max( nf.x ).mul( .9 ) ).toVar(), fine = same.and( open.not() ).select( cover.smoothstep( .008, .022 ), float( 0 ) );
			// Ridges, sleepers and slats of a pixel or two look different under every jitter, so one frame's colour box says little about
			// their average, and clipping to it makes them boil in moire bands. There the box is widened, if the distance vouches for it.
			const busy = luminance( dev.rgb ).div( luminance( mean.rgb ).max( 1e-3 ) ).smoothstep( .06, .25 );
			const reach = dev.mul( mix( float( this.gamma ), float( this.patternGamma ), same.select( busy, float( 0 ) ) ) ).toVar();
			const clipped = clipAABB( mean, old, mean.sub( reach ), mean.add( reach ) );
			const moved = at.sub( from ).mul( outSize ).toVar(), ph = moved.fract().toVar(), lean = max( ph, ph.oneMinus() );
			const between = lean.x.mul( lean.y ).oneMinus().div( .75 ).toVar();
			// While nothing moves, history is simply the better picture. The same goes for surfaces so far off that a frame can miss a
			// letter's stroke with all nine samples: clipping to those would erase the stroke, and signs would fall to pieces.
			const still = moved.length().mul( 8 ).saturate().oneMinus().mul( open.select( this.travel.oneMinus(), float( 1 ) ) );
			const hist = mix( clipped, old, max( valid.and( lively.not() ).select( still, float( 0 ) ), same.select( fine.mul( this.farTrust ), float( 0 ) ) ) );

			const speed = at.sub( from ).mul( size ).length().div( 32 ).saturate();
			const share = covered.select( W.mul( k.x ).mul( k.y ), float( 0 ) ).saturate().toVar();
			const steady = share.mul( speed.mul( this.motionWeight ).add( between.mul( this.phaseWeight ) ).add( this.currentFrameWeight ) ).mul( mix( float( 1 ), float( this.farWeight ), fine ) ).saturate();
			const renew = rim.mul( fine.oneMinus() ).mul( this.rimWeight );
			const weight = valid.select( max( max( steady, renew ), share.div( count.add( share ).max( 1e-3 ) ) ), float( 1 ) ).toVar();
			// Right behind the outline of something that moves by itself, a resting pixel has some of that thing's colour in it. It must not
			// count on what it has seen, or every position of the outline would stay behind on it as a line.
			const tinged = rim.mul( at.sub( ownFrom ).mul( size ).length().smoothstep( .3, .8 ).oneMinus() );
			const seen = valid.select( share.greaterThan( 1e-3 ).select( share.div( weight.max( 1e-4 ) ), count ), share.max( .05 ) ).toVar();
			const frames = mix( seen, min( seen, 1 ), tinged );
			const landed = from.add( vec2( tap0 ).add( .5 ).add( this._jitterOffset ).sub( p ).div( size ) );
			const fixed = hist.rgb.add( mid.rgb ).sub( safeHalfFloat( history.sample( landed ) ).rgb ).clamp( lo.rgb.sub( reach.rgb.mul( this.overshoot ) ).max( 0 ), hi.rgb.add( reach.rgb.mul( this.overshoot ) ).min( 1 ) );
			const next = valid.select( mix( now.rgb, fixed, moved.length().smoothstep( .01, .08 ).oneMinus() ), now.rgb );
			return vec4( mix( hist.rgb, next, weight ), frames.div( 256 ).min( 1 ) );

		} );

		const shared = context( builder.getSharedContext() );
		this._resolveMaterial.contextNode = shared;
		this._resolveMaterial.fragmentNode = resolve();
		this._seedMaterial.contextNode = shared;
		this._seedMaterial.fragmentNode = vec4( tone( this.beautyNode.sample( uv() ) ).rgb, .1 / 256 );
		return this._textureNode;

	}

}

export const upscale = ( beauty, depth, velocity, camera ) => new UpscaleNode( convertToTexture( beauty ), depth, velocity, camera );
