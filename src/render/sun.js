// Sun shadows that hold still. three's SunLight fits its two shadow maps to the camera, with two problems for a jittered, moving view:
//  - it fits them to the projection including the sub-pixel jitter of the temporal upscaler, so the shadow grid shifts every frame;
//  - both maps share one bias, but the far map's texels are about four times larger, so grazing surfaces beyond it shadow themselves.
import * as THREE from 'three/webgpu';
import { If, float, mix, normalWorldGeometry, positionView, reference, renderGroup, shadowPositionWorld, smoothstep, uniform, vec4 } from 'three/tsl';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { SunShadowNode } from 'three/addons/lights/SunShadowNode.js';

class SteadySunShadowNode extends SunShadowNode {

	static get type() {

		return 'SteadySunShadowNode';

	}

	/** As in the base class, except that each map offsets the receiver by its own texel size, along the true surface normal. */
	_setupCascades( builder, filterFn ) {

		builder.observer.hasNode = true;
		const { shadow, shadowMap } = this, at = shadowPositionWorld.toVar(), n = normalWorldGeometry.toVar(), viewDepth = positionView.z.negate().toVar();
		// Made once, not for every material: only then do all materials share one copy of the data on the card, instead of uploading 200 of them a frame.
		const { intensity, spread, maps } = this._inputs ??= {
			intensity: reference( 'intensity', 'float', shadow ).setGroup( renderGroup ), spread: reference( 'normalBias', 'float', shadow ).setGroup( renderGroup ),
			maps: Array.from( { length: shadow.getViewportCount() }, ( _, i ) => ( {
				matrix: uniform( 'mat4' ).setGroup( renderGroup ).onRenderUpdate( () => shadow.getMatrix( i ) ),
				range: uniform( 'vec4' ).setGroup( renderGroup ).onRenderUpdate( () => shadow._cascadeData[ i ] )		// begin, end, fade start, texel size in metres
			} ) )
		};
		const value = float( 1 ).toVar( 'shadowValue' );
		for ( let i = shadow.getViewportCount() - 1; i >= 0; i -- ) {

			const { matrix, range } = maps[ i ];
			If( viewDepth.greaterThanEqual( range.x ).and( viewDepth.lessThan( range.y ) ), () => {

				const shadowCoord = this.setupShadowCoord( builder, matrix.mul( vec4( at.add( n.mul( range.w.mul( spread ) ) ), 1 ) ) );
				const s = this.setupShadowFilter( builder, { filterFn, shadowTexture: shadowMap.texture, depthTexture: shadowMap.depthTexture, shadowCoord, shadow: this._filterShadow, depthLayer: this.depthLayer } );
				value.assign( mix( s, value, smoothstep( range.z, range.y, viewDepth ) ) );

			} );

		}
		return mix( 1, value, intensity );

	}

}

class SteadySunLightNode extends SunLightNode {

	static get type() {

		return 'SteadySunLightNode';

	}

	setupShadowNode() {

		return new SteadySunShadowNode( this.light );

	}

}

SunLight.registerNode( SteadySunLightNode );

/** shadow.normalBias counts in shadow map texels here, not metres. */
export function createSun( color, intensity ) {

	const sun = new SunLight( color, intensity ), shadow = Object.assign( sun.shadow, { biasNode: reference( 'bias', 'float', sun.shadow ).setGroup( renderGroup ) } ), fit = shadow.updateMatrices, still = new THREE.PerspectiveCamera();
	shadow.updateMatrices = function ( light, camera ) {

		if ( camera === undefined ) return;
		still.fov = camera.fov;
		still.aspect = camera.aspect;
		still.near = camera.near;
		still.far = camera.far;
		still.coordinateSystem = camera.coordinateSystem;
		still._reversedDepth = camera.reversedDepth;
		still.updateProjectionMatrix();
		still.matrixWorld.copy( camera.matrixWorld );
		fit.call( this, light, still );
		for ( let i = 0; i < this.getViewportCount(); i ++ ) this._cascadeData[ i ].w = 2 * this.getCamera( i ).right / this.mapSize.x;

	};
	return sun;

}
