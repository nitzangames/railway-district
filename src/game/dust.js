// What feet do to the ground: stones and scabs of rust that fly, bounce and come to rest, and dust that hangs in the light. For the runner and the
// watchman alike, read off their bodies as drawn: where a sole comes down or pushes off, what they slide on, how hard they land.
// Pictures only: nothing here is known to the simulation. Everything lives in fixed stores, places are along the line (add `shift` to draw them).
import * as THREE from 'three/webgpu';
import {
	Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, dot, exp, float, max, mix, positionGeometry, screenUV, sin, smoothstep, step, texture, texture3D,
	uniform, varying, vec2, vec3, vec4
} from 'three/tsl';
import { insideUV } from '../render/gi.js';
import { ACT, R } from '../sim/runner.js';
import { THINGS } from '../sim/balance.js';
import { MAX } from '../sim/course.js';

export const DUST_ASSETS = [ 'chip0', 'chip1', 'flake' ];

const PUFFS = 192, STONES = 120, FLAKES = 60, GRAINS = 420, GRAVITY = 9.8;
/** Dust and grit off crushed stone, and the darker film of soot and rust on a wagon. Share of light sent back. */
const GROUND = Object.freeze( { tint: Object.freeze( [ .46, .43, .385 ] ), grain: Object.freeze( [ .58, .54, .48 ] ), dust: 1, loose: 1 } ), ROOF = Object.freeze( { tint: Object.freeze( [ .30, .27, .235 ] ), grain: Object.freeze( [ .34, .23, .15 ] ), dust: .62, loose: .30 } );

/**
 * One kick. puffs, chips: how many. out: speed away from the middle, m/s. up: speed upwards. along, carry: share of the body's own speed
 * that puffs and stones are given; much of it, or the camera has passed them before anybody has seen them.
 * ring: how far from the middle they start. size: metres across when a puff is born; grow: how many times that at the end. dense: 0 to 1. life: seconds. big: size of stones, 1 is 3 cm.
 */
const KICK = Object.freeze( {
	step: { puffs: 1.8, chips: 1.3, out: 0.5, up: 0.45, along: 0.3, carry: 0.5, ring: 0.05, size: 0.15, grow: 3.0, dense: 0.34, life: 0.55, big: 0.95, hop: 2.1 },
	push: { puffs: 1.4, chips: 2.6, out: 0.7, up: 0.5, along: 0.12, carry: 0.3, ring: 0.06, size: 0.13, grow: 3.0, dense: 0.3, life: 0.5, big: 1.1, hop: 2.9 },
	jump: { puffs: 8, chips: 15, out: 1.3, up: 0.6, along: 0.36, carry: 0.62, ring: 0.18, size: 0.2, grow: 3.6, dense: 0.4, life: 0.8, big: 1.6, hop: 3.6 },
	land: { puffs: 14, chips: 26, out: 2.3, up: 0.55, along: 0.5, carry: 0.8, ring: 0.26, size: 0.24, grow: 3.8, dense: 0.42, life: 1.0, big: 1.9, hop: 3.9 },
	slide: { puffs: 1, chips: 1.1, out: 0.9, up: 0.7, along: 0.6, carry: 0.86, ring: 0.15, size: 0.22, grow: 4.0, dense: 0.38, life: 0.85, big: 1.5, hop: 2.9 },
	dive: { puffs: 8, chips: 12, out: 1.6, up: 0.6, along: 0.65, carry: 0.9, ring: 0.26, size: 0.24, grow: 3.6, dense: 0.42, life: 0.9, big: 1.6, hop: 3.2 },
	trip: { puffs: 6, chips: 18, out: 1.1, up: 0.7, along: 0.7, carry: 1.0, ring: 0.1, size: 0.18, grow: 3.6, dense: 0.45, life: 0.8, big: 1.75, hop: 3.4 },
	thump: { puffs: 14, chips: 14, out: 2.0, up: 0.5, along: 0.3, carry: 0.5, ring: 0.3, size: 0.3, grow: 3.4, dense: 0.5, life: 1.3, big: 1.4, hop: 2.4 },
	knock: { puffs: 9, chips: 12, out: 1.7, up: 0.3, along: 0, carry: 0, ring: 0.22, size: 0.22, grow: 3.4, dense: 0.55, life: 0.9, big: 1.1, hop: 1.0, rust: true },
	slap: { puffs: 3, chips: 3, out: 0.7, up: 0.4, along: 0.4, carry: 0.7, ring: 0.07, size: 0.12, grow: 3.0, dense: 0.45, life: 0.5, big: 0.6, hop: 1.2 }
} );
/** Slides: puffs and stones a second at full speed. */
const TRAIL = Object.freeze( { puffs: 62, chips: 46 } );

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _a = new THREE.Vector3();
const clamp = ( x, a = 0, b = 1 ) => x < a ? a : x > b ? b : x;

/** Loose pieces: x, y, z, their speed, the axis they turn about, angle, turn rate, size, floor, age. A piece keeps its place, so its motion on screen is known. */
const N = 14;
class Pieces {

	constructor( scene, geometry, material, count, flat ) {

		const g = geometry.clone();
		g.setAttribute( 'iSeed', new THREE.InstancedBufferAttribute( new Float32Array( count * 2 ).map( ( v, i ) => i % 2 ? 0 : i * .309 % 1 ), 2 ) );
		const m = this.mesh = new THREE.InstancedMesh( g, material, count );
		m.frustumCulled = m.matrixAutoUpdate = false;
		m.receiveShadow = true;
		scene.add( m );
		this.count = count;
		this.flat = flat;			// comes to rest lying down
		this.s = new Float64Array( count * N );
		this.clear();

	}

	clear() {

		this.next = this.busy = 0;
		_m.makeScale( 0, 0, 0 );
		for ( let i = 0; i < this.count; i ++ ) { this.s[ i * N + 13 ] = - 1; this.mesh.setMatrixAt( i, _m ); }
		this.mesh.instanceMatrix.needsUpdate = true;
		this.mesh.visible = false;

	}

	update( dt, course, shift, behind ) {

		const { s, mesh } = this;
		let last = - 1;
		for ( let i = 0, o = 0; i < this.count; i ++, o += N ) {

			if ( s[ o + 13 ] < 0 ) continue;
			// Behind the camera nobody misses them.
			if ( ( s[ o + 13 ] += dt ) > 7 || s[ o + 2 ] > behind ) { s[ o + 13 ] = - 1; mesh.setMatrixAt( i, _m.makeScale( 0, 0, 0 ) ); last = i; continue; }
			const size = s[ o + 11 ], half = size * ( this.flat ? .004 : .010 );
			if ( s[ o + 10 ] !== 0 ) {

				s[ o + 4 ] -= GRAVITY * dt;
				const drag = Math.exp( - dt * ( this.flat ? 2.6 : .35 ) );
				for ( let k = 0; k < 3; k ++ ) s[ o + k ] += ( s[ o + 3 + k ] *= drag ) * dt;
				s[ o + 9 ] += s[ o + 10 ] * dt;
				if ( s[ o + 1 ] < s[ o + 12 ] + half && s[ o + 4 ] < 0 ) {

					// What was under it when it flew off may have ended.
					const floor = course.ground( s[ o ], s[ o + 2 ], s[ o + 12 ] );
					if ( floor < s[ o + 12 ] - .3 ) s[ o + 12 ] = floor;
					else {

						s[ o + 12 ] = floor;
						s[ o + 1 ] = floor + half;
						s[ o + 4 ] *= - .34;
						s[ o + 3 ] *= .52; s[ o + 5 ] *= .52; s[ o + 10 ] *= .55;
						if ( s[ o + 4 ] < .45 ) { s[ o + 10 ] = 0; if ( this.flat ) { s[ o + 6 ] = 0; s[ o + 7 ] = 1; s[ o + 8 ] = 0; } }

					}

				}

			}
			_q.setFromAxisAngle( _a.set( s[ o + 6 ], s[ o + 7 ], s[ o + 8 ] ), s[ o + 9 ] );
			mesh.setMatrixAt( i, _m.compose( _p.set( s[ o ], s[ o + 1 ], s[ o + 2 ] + shift ), _q, _s.setScalar( size * Math.min( 1, ( 7 - s[ o + 13 ] ) * 3 ) ) ) );
			last = i;

		}
		if ( last >= 0 || this.busy ) mesh.instanceMatrix.needsUpdate = true;
		this.busy = last + 1;
		mesh.count = Math.max( 1, last + 1 );
		mesh.visible = last >= 0 || this.shown === true;

	}

}

/** Clouds: flat, turned to the camera, lit as if they were round. */
function cloud( { M, gi, pipe } ) {

	const g = new THREE.InstancedBufferGeometry(), make = ( n ) => new THREE.InstancedBufferAttribute( new Float32Array( PUFFS * 4 ), 4 ).setUsage( THREE.DynamicDrawUsage );
	g.setAttribute( 'position', new THREE.BufferAttribute( Float32Array.of( - 1, - 1, 0, 1, - 1, 0, 1, 1, 0, - 1, 1, 0 ), 3 ) );
	g.setIndex( [ 0, 1, 2, 0, 2, 3 ] );
	const A = make(), B = make(), C = make();
	g.setAttribute( 'puffAt', A );			// middle, half its width
	g.setAttribute( 'puffIs', B );			// how dense, which one, turn, age 0 to 1
	g.setAttribute( 'puffOf', C );			// shade, 1 for the dust of a roof, height of the ground, how much of the sun gets there

	const at = attribute( 'puffAt', 'vec4' ), is = attribute( 'puffIs', 'vec4' ), of = attribute( 'puffOf', 'vec4' );
	const q = positionGeometry.xy, c = cos( is.z ), s = sin( is.z ), view = cameraViewMatrix.mul( vec4( at.xyz, 1 ) ).add( vec4( q.mul( at.w ), 0, 0 ) );
	const mat = new THREE.MeshBasicNodeMaterial( { transparent: true, depthWrite: false, depthTest: false } );
	mat.name = 'dust';
	mat.vertexNode = cameraProjectionMatrix.mul( view );
	const p = varying( q, 'puffP' ), turned = varying( vec2( q.x.mul( c ).sub( q.y.mul( s ) ), q.x.mul( s ).add( q.y.mul( c ) ) ), 'puffT' ), I = varying( is, 'puffI' ), O = varying( of, 'puffO' ), depth = varying( view.z.negate(), 'puffD' ), wide = varying( at.w, 'puffW' );
	const world = varying( at.xyz.add( vec3( cameraViewMatrix.element( 0 ).x, cameraViewMatrix.element( 1 ).x, cameraViewMatrix.element( 2 ).x ).mul( q.x.mul( at.w ) ) ).add( vec3( cameraViewMatrix.element( 0 ).y, cameraViewMatrix.element( 1 ).y, cameraViewMatrix.element( 2 ).y ).mul( q.y.mul( at.w ) ) ), 'puffX' );
	const sunView = varying( cameraViewMatrix.mul( vec4( M.env.sunDir, 0 ) ).xyz, 'puffS' );
	const strength = uniform( 1 );
	mat.fragmentNode = Fn( () => {

		const r2 = dot( p, p ).toVar(), age = I.w;
		// Billows: broad ones that hold it together, finer ones that eat into its edge as it thins out.
		const st = turned.mul( .11 ).add( vec2( I.y.mul( 7.31 ), I.y.mul( 3.77 ) ) );
		const thick = ( at, r ) => {

			const n = texture( M.noise, at.add( age.mul( .012 ) ) ).r.mul( .58 ).add( texture( M.noise, at.mul( 2.7 ).sub( age.mul( .03 ) ) ).r.mul( .42 ) );
			const body = r.oneMinus().max( 0 ).toVar(), from = mix( float( - .05 ), float( .34 ), age );
			return body.mul( body ).mul( smoothstep( from, from.add( .55 ), n ) );

		};
		const d = thick( st, r2 ).toVar();
		// Less of it towards the sun: that side is bright.
		const to = sunView.xy.mul( .30 ), t2 = vec2( to.x.mul( cos( I.z ) ).sub( to.y.mul( sin( I.z ) ) ), to.x.mul( sin( I.z ) ).add( to.y.mul( cos( I.z ) ) ) );
		const over = thick( st.add( t2.mul( .11 ) ), dot( p.add( to ), p.add( to ) ) ).toVar();
		const alpha = exp( d.mul( I.x ).mul( - 1.5 ) ).oneMinus()
			.mul( smoothstep( - .01, wide.mul( .4 ).add( .03 ), world.y.sub( O.z ) ) ).mul( smoothstep( 0, wide.mul( .35 ).add( .04 ), pipe.metres( screenUV ).sub( depth ) ) ).mul( smoothstep( .7, 2.0, depth ) ).mul( strength ).toVar();
		alpha.lessThan( .003 ).discard();
		// The light there: from all around, and the sun. Dust sends most of it on in the direction it was going.
		const v = texture3D( gi.fogMap, insideUV( gi, world.add( vec3( 0, .25, 0 ) ) ) ).level( 0 );
		const mu = dot( world.sub( cameraPosition ).normalize(), M.env.sunDir ), g2 = .55;
		const ahead = float( 1 - g2 * g2 ).div( float( 1 + g2 * g2 ).sub( mu.mul( 2 * g2 ) ).pow( 1.5 ) ).mul( .25 );
		const through = exp( over.mul( I.x ).mul( - 1.5 ) );
		const sun = M.env.sunColor.mul( smoothstep( .1, .8, v.a ) ).mul( O.w ).mul( through ).mul( ahead.add( .42 ) );
		return vec4( mix( vec3( ...GROUND.tint ), vec3( ...ROOF.tint ), O.y ).mul( O.x ).mul( v.rgb.mul( mix( float( .75 ), float( 1.05 ), through ) ).add( sun ) ).div( Math.PI ), alpha );

	} )();
	const mesh = new THREE.Mesh( g, mat );
	mesh.frustumCulled = mesh.matrixAutoUpdate = false;
	mesh.visible = false;
	pipe.air?.add( mesh );
	return { mesh, g, A, B, C, strength };

}

/** Grains too small to model: specks drawn out along their way, as a shutter sees them. */
function spray( { M, gi, pipe } ) {

	const g = new THREE.InstancedBufferGeometry(), make = () => new THREE.InstancedBufferAttribute( new Float32Array( GRAINS * 4 ), 4 ).setUsage( THREE.DynamicDrawUsage );
	g.setAttribute( 'position', new THREE.BufferAttribute( Float32Array.of( - 1, - 1, 0, 1, - 1, 0, 1, 1, 0, - 1, 1, 0 ), 3 ) );
	g.setIndex( [ 0, 1, 2, 0, 2, 3 ] );
	const A = make(), B = make();
	g.setAttribute( 'grainAt', A );			// middle, half its width
	g.setAttribute( 'grainGo', B );			// speed, and in one number: opacity, plus 2 in the shade, plus 4 off a roof
	const at = attribute( 'grainAt', 'vec4' ), go = attribute( 'grainGo', 'vec4' ), q = positionGeometry.xy;
	const mid = cameraViewMatrix.mul( vec4( at.xyz, 1 ) ).toVar(), way = cameraViewMatrix.mul( vec4( go.xyz.mul( 1 / 240 ), 0 ) ).xy.toVar(), l = way.length().toVar();
	// Never thinner than about a pixel; fainter instead.
	const least = mid.z.negate().mul( .00075 ), w = max( at.w, least ), u = l.greaterThan( 1e-4 ).select( way.div( l.max( 1e-4 ) ), vec2( 1, 0 ) ).toVar();
	const mat = new THREE.MeshBasicNodeMaterial( { transparent: true, depthWrite: false, depthTest: false } );
	mat.name = 'grit';
	mat.vertexNode = cameraProjectionMatrix.mul( mid.add( vec4( u.mul( q.x.mul( w.add( l ) ) ).add( vec2( u.y.negate(), u.x ).mul( q.y.mul( w ) ) ), 0, 0 ) ) );
	const p = varying( q, 'grainP' ), depth = varying( mid.z.negate(), 'grainD' ), X = varying( at.xyz, 'grainX' ), code = go.w;
	const roof = varying( step( 4, code ), 'grainR' ), lit = varying( step( 2, code.mod( 4 ) ).oneMinus(), 'grainL' ), thin = varying( code.mod( 2 ).mul( at.w.div( w ) ).mul( w.div( w.add( l.mul( .6 ) ) ) ), 'grainA' );
	mat.fragmentNode = Fn( () => {

		const a = smoothstep( 1, .35, dot( p, p ) ).mul( thin ).mul( smoothstep( - .02, .03, pipe.metres( screenUV ).sub( depth ) ) ).mul( smoothstep( .5, 1.2, depth ) ).toVar();
		a.lessThan( .004 ).discard();
		const v = texture3D( gi.fogMap, insideUV( gi, X.add( vec3( 0, .25, 0 ) ) ) ).level( 0 );
		return vec4( mix( vec3( ...GROUND.grain ), vec3( ...ROOF.grain ), roof ).mul( v.rgb.add( M.env.sunColor.mul( smoothstep( .1, .8, v.a ) ).mul( lit ).mul( .5 ) ) ).div( Math.PI ), a );

	} )();
	const mesh = new THREE.Mesh( g, mat );
	mesh.frustumCulled = mesh.matrixAutoUpdate = false;
	mesh.visible = false;
	pipe.air?.add( mesh );
	return { mesh, g, A, B };

}

/** Somebody who touches the ground. */
class Walker {

	constructor( person, view ) { this.person = person; this.view = view; this.heavy = 1; this.forget(); }

	forget() { this.act = - 1; this.fall = 0; this.low = 9; this.owed = [ 0, 0 ]; this.x = this.y = this.z = 0; }

}

export class Dust {

	constructor( engine, game, person, watchman ) {

		const { scene, assets, M } = engine, shape = ( n ) => assets[ n ][ 0 ][ 0 ].geometry;
		this.game = game;
		this.sun = M.env.sunDir.value;
		this.stones = [ 0, 1 ].map( ( i ) => new Pieces( scene, shape( 'chip' + i ), M.lib.loosestone, STONES / 2, false ) );
		this.flakes = new Pieces( scene, shape( 'flake' ), M.lib.castrust, FLAKES, true );
		this.pieces = [ ...this.stones, this.flakes ];
		this.cloud = cloud( engine );
		this.spray = spray( engine );
		// x, y, z, their speed, age, life, half width, code (see spray), ground
		this.grains = new Float64Array( GRAINS * 11 );
		// x, y, z, their speed, age, life, size, growth, density, which, turn, turn rate, shade, roof, ground, sun
		this.p = Float64Array.from( { length: PUFFS * 18 }, () => 0 );
		this.walkers = [ new Walker( person, game.view ), new Walker( watchman, game.watchman.view ) ];
		this.walkers[ 1 ].heavy = 1.12;
		this.clear();

	}

	/** On show, for building pipelines ahead of time. */
	all( on ) { for ( const p of this.pieces ) p.mesh.visible = p.shown = on; this.cloud.mesh.visible = this.spray.mesh.visible = this.shown = on; this.cloud.g.instanceCount = this.spray.g.instanceCount = 1; }

	clear() {

		this.seed = 1234567;		// the same run looks the same every time
		this.next = this.nextGrain = 0;
		for ( let i = 0; i < PUFFS; i ++ ) this.p[ i * 18 + 7 ] = 0;
		for ( let i = 0; i < GRAINS; i ++ ) this.grains[ i * 11 + 7 ] = 0;
		for ( const p of this.pieces ) p.clear();
		for ( const w of this.walkers ) w.forget();
		this.serial = - 1;
		this.cloud.mesh.visible = this.spray.mesh.visible = false;

	}

	random() { this.seed = Math.imul( this.seed, 1664525 ) + 1013904223 | 0; return ( this.seed >>> 8 ) / 16777216; }

	/** 1 where the sun gets past trains and whatever else stands on the line, 0 in their shadow. What never moves is in the baked light. */
	sunAt( x, y, z ) {

		const c = this.game.course, d = this.sun;
		for ( let i = 0; i < MAX; i ++ ) {

			const k = c.kind[ i ];
			if ( k < 0 || THINGS[ k ].y1 < 1.5 || THINGS[ k ].power !== undefined ) continue;
			const t = THINGS[ k ];
			if ( Math.abs( c.z[ i ] - z ) > t.d + 9 ) continue;
			let a = 0, b = 9;
			for ( let j = 0; j < 3; j ++ ) {

				const from = j === 0 ? x : j === 1 ? y : z, dir = j === 0 ? d.x : j === 1 ? d.y : d.z;
				const lo = j === 0 ? c.x[ i ] - t.w : j === 1 ? c.y[ i ] + t.y0 : c.z[ i ] - t.d, hi = j === 0 ? c.x[ i ] + t.w : j === 1 ? c.y[ i ] + t.y1 - .05 : c.z[ i ] + t.d;
				const u = ( lo - from ) / dir, v = ( hi - from ) / dir;
				a = Math.max( a, Math.min( u, v ) );
				b = Math.min( b, Math.max( u, v ) );

			}
			if ( a < b ) return 0;

		}
		return 1;

	}

	/**
	 * k: one of KICK. x, y, z: where. much: how hard, about 1. vx, vz: speed of the body. dx, dz: an extra push, m/s. many: how many, instead of what the table says.
	 */
	kick( k, x, y, z, much, vx, vz, dx = 0, dz = 0, puffs = k.puffs * ( .5 + .5 * much ), chips = k.chips * much ) {

		// What it falls back to, which is not where it comes from if that was a wall or the top of a barrier.
		const base = Math.min( y, this.game.course.ground( x, z, y ) ), roof = k.rust === true || base - this.game.course.floor( x ) > .3, on = roof ? ROOF : GROUND, lit = this.sunAt( x, y + .2, z ), P = this.p;
		const count = ( n ) => Math.floor( n ) + ( this.random() < n % 1 ? 1 : 0 );
		for ( let n = count( puffs * ( roof ? .8 : 1 ) ); n > 0; n -- ) {

			const o = this.next ++ % PUFFS * 18, a = this.random() * 6.2832, c = Math.cos( a ), s = Math.sin( a ), f = .35 + .65 * this.random(), size = k.size * ( .7 + .6 * this.random() ) * ( .75 + .25 * much );
			P[ o ] = x + c * k.ring * f; P[ o + 1 ] = y + size * .42 + .02; P[ o + 2 ] = z + s * k.ring * f;
			P[ o + 3 ] = c * k.out * f * much + vx * k.along * f + dx; P[ o + 4 ] = k.up * ( .3 + this.random() ) * ( .6 + .4 * much ); P[ o + 5 ] = s * k.out * f * much + vz * k.along * f + dz;
			P[ o + 6 ] = 0; P[ o + 7 ] = k.life * ( .7 + .6 * this.random() ); P[ o + 8 ] = size; P[ o + 9 ] = k.grow * ( .8 + .4 * this.random() );
			P[ o + 10 ] = Math.min( 1, k.dense * on.dust * ( .7 + .6 * this.random() ) * ( .55 + .45 * much ) ); P[ o + 11 ] = this.random(); P[ o + 12 ] = this.random() * 6.2832; P[ o + 13 ] = ( this.random() - .5 ) * 1.6;
			P[ o + 14 ] = .88 + .24 * this.random(); P[ o + 15 ] = roof ? 1 : 0; P[ o + 16 ] = roof ? base : base - .05;
			P[ o + 17 ] = lit;

		}
		// Grit goes with the stones, several grains to each, quicker and higher.
		for ( let n = count( chips * ( roof ? 2.2 : 4 ) ), W = this.grains; n > 0; n -- ) {

			const o = this.nextGrain ++ % GRAINS * 11, a = this.random() * 6.2832, c = Math.cos( a ), s = Math.sin( a ), f = this.random() * 1.5, up = this.random(), g = this.random();
			W[ o ] = x + c * k.ring * f; W[ o + 1 ] = y + .02; W[ o + 2 ] = z + s * k.ring * f;
			const go = k.carry * ( .45 + .75 * this.random() );
			W[ o + 3 ] = c * k.out * f + vx * go + dx * f; W[ o + 4 ] = k.hop * ( .3 + 1.05 * up ) * ( .7 + .3 * much ); W[ o + 5 ] = s * k.out * f + vz * go + dz * f;
			W[ o + 6 ] = 0; W[ o + 7 ] = .9 + .5 * this.random(); W[ o + 8 ] = .003 + .008 * g * g; W[ o + 9 ] = ( lit ? 0 : 2 ) + ( roof ? 4 : 0 ); W[ o + 10 ] = roof ? base : base - .04;

		}
		for ( let n = count( chips * on.loose ); n > 0; n -- ) {

			const set = roof ? this.flakes : this.stones[ this.random() < .5 ? 0 : 1 ], o = set.next ++ % set.count * N, S = set.s, a = this.random() * 6.2832, c = Math.cos( a ), s = Math.sin( a ), f = .3 + .9 * this.random(), up = this.random();
			S[ o ] = x + c * k.ring * f; S[ o + 1 ] = y + .02; S[ o + 2 ] = z + s * k.ring * f;
			const go = k.carry * ( .55 + .8 * this.random() );
			S[ o + 3 ] = c * k.out * 1.35 * f + vx * go + dx * f; S[ o + 4 ] = k.hop * ( .35 + .85 * up * up ) * ( .7 + .3 * much ); S[ o + 5 ] = s * k.out * 1.35 * f + vz * go + dz * f;
			const u = this.random() * 2 - 1, w = Math.sqrt( 1 - u * u ), b = this.random() * 6.2832;
			S[ o + 6 ] = w * Math.cos( b ); S[ o + 7 ] = u; S[ o + 8 ] = w * Math.sin( b ); S[ o + 9 ] = b; S[ o + 10 ] = 6 + 22 * this.random();
			// Many small ones and a few big ones.
			const g = this.random();
			S[ o + 11 ] = k.big * ( .45 + 1.0 * g * g ); S[ o + 12 ] = roof ? base : this.game.course.floor( S[ o ] ) - .01; S[ o + 13 ] = 0;

		}

	}

	/** What a body has done since the last picture. shift: how far its group has been moved to be drawn. */
	watch( w, dt, shift ) {

		const v = w.view, { rig, motion, group } = w.person, P = rig.P, act = v[ R.ACT ], was = w.act, vx = v[ R.VX ], vz = v[ R.VZ ], speed = Math.hypot( vx, vz ), fast = clamp( speed / 15, 0, 1.2 ), ground = v[ R.GROUND ], hard = w.heavy;
		const X = group.position.x, Y = group.position.y, Z = group.position.z - shift, hip = rig.id.pelvis * 3;
		if ( was >= 0 ) {

			const e = motion.events, legs = motion.legs, onfoot = act === ACT.RUN || act === ACT.STUMBLE || act === ACT.CAUGHT, toe = ( s ) => rig.side[ s ].toe * 3;
			if ( act === ACT.AIR && was !== ACT.AIR && v[ R.VY ] > 2 ) {

				// Off the ground: what was under the foot is thrown back.
				const t = toe( motion.lead ?? 0 );
				this.kick( KICK.jump, X + P[ t ], ground, Z + P[ t + 2 ], hard * ( v[ R.VY ] > 12 ? 1.5 : .8 + .3 * fast ), vx, vz, 0, 1.2 * fast );

			}
			if ( was === ACT.AIR && act !== ACT.AIR && w.fall > 2.5 ) {

				const much = hard * clamp( w.fall / 10, .35, 1.75 );
				this.kick( KICK.land, v[ R.X ], ground, v[ R.Z ] - .12, much, vx, vz );

			}
			if ( act === ACT.SLIDE && was !== ACT.SLIDE ) { this.kick( KICK.dive, X + P[ hip ], ground, Z + P[ hip + 2 ] - .3, hard * ( .6 + .4 * fast ), vx, vz ); w.owed[ 0 ] = w.owed[ 1 ] = 0; }
			if ( act === ACT.VAULT && was !== ACT.VAULT ) this.kick( KICK.jump, v[ R.X ], ground, v[ R.Z ], hard * .7, vx, vz, 0, .8 );
			if ( was === ACT.VAULT && act !== ACT.VAULT ) this.kick( KICK.land, v[ R.X ], ground, v[ R.Z ] - .1, hard * .62, vx, vz );
			if ( act === ACT.STUMBLE && was !== ACT.STUMBLE ) this.kick( KICK.trip, v[ R.X ], ground, v[ R.Z ] - .25, hard, vx, vz );
			if ( act === ACT.CRASH && was !== ACT.CRASH ) this.kick( KICK.knock, v[ R.X ], Math.max( ground, v[ R.Y ] ) + 1.0, v[ R.Z ] - .3, hard * 1.1, 0, 0, 0, .7 );
			if ( act === ACT.VAULT && v[ R.T ] > .16 && v[ R.T ] - dt <= .16 ) this.kick( KICK.slap, v[ R.X ], v[ R.PY ], v[ R.PZ ] - .1, hard, vx, vz );
			if ( act === ACT.CAUGHT && was !== ACT.CAUGHT ) this.kick( KICK.trip, v[ R.X ], ground, v[ R.Z ] - .3, hard, vx, vz );
			// Heels dug in while they are held back.
			if ( act === ACT.CAUGHT && speed > 2 ) this.trail( w, dt, v[ R.X ], ground, v[ R.Z ] - .25, .5 * fast, vx, vz );
			if ( onfoot && speed > 1.2 ) {

				// Sideways, soles scrape: more, and thrown to the other side.
				const skid = clamp( Math.abs( vx ) / 9 ), much = hard * ( .35 + .75 * fast + .7 * skid ) * ( act === ACT.STUMBLE ? 1.6 : 1 );
				if ( e.contact >= 0 && was === act ) { const l = legs[ e.contact ].at; this.kick( KICK.step, l[ 0 ], ground, l[ 2 ] - .06, much, vx, vz ); }
				if ( e.lift >= 0 && was === act ) { const t = toe( e.lift ); this.kick( KICK.push, X + P[ t ], ground, Z + P[ t + 2 ] - .05, much, 0, 0, - vx * .22, 1.5 * fast ); }

			}
			if ( act === ACT.SLIDE ) this.trail( w, dt, X + P[ hip ], ground, Z + P[ hip + 2 ], fast, vx, vz );
			// A body coming down full length.
			const low = P[ hip + 1 ] + Y - ground;
			if ( act >= ACT.FALL && act !== ACT.RISE && act !== ACT.CAUGHT && low < .30 && w.low >= .30 ) this.kick( KICK.thump, X + P[ hip ], ground, Z + P[ hip + 2 ], hard, vx, vz );

		}
		w.low = act >= ACT.FALL ? P[ hip + 1 ] + Y - ground : 9;
		// The speed at which they come down is over when they are down.
		w.fall = act === ACT.AIR ? Math.max( was === ACT.AIR ? w.fall : 0, - v[ R.VY ] ) : 0;
		w.act = act; w.x = v[ R.X ]; w.y = v[ R.Y ]; w.z = v[ R.Z ];

	}

	/** Without a break, all the way since the last picture. */
	trail( w, dt, x, y, z, much, vx, vz ) {

		for ( let j = 0; j < 2; j ++ ) {

			w.owed[ j ] += dt * much * ( j ? TRAIL.chips : TRAIL.puffs );
			for ( ; w.owed[ j ] >= 1; w.owed[ j ] -- ) {

				const u = this.random() * dt, side = this.random() - .5;
				this.kick( KICK.slide, x - vx * u + side * .3, y, z - vz * u - .35 * this.random(), .5 + .5 * much, vx, vz, side * ( j ? 4.2 : 1.8 ), 0, j ? 0 : 1, j ? 1 : 0 );

			}

		}

	}

	/** After everybody has been moved. z: where the runner is. */
	update( dt, shift, camera ) {

		const [ me, he ] = this.walkers, w = this.game.watchman;
		me.view = this.game.view;		// a new one for every run
		this.watch( me, dt, shift );
		if ( ! w.on ) he.act = - 1;
		else { if ( this.serial !== w.serial ) { he.forget(); this.serial = w.serial; } this.watch( he, dt, shift ); }

		const behind = camera.position.z - shift + .5;
		for ( const p of this.pieces ) p.update( dt, this.game.course, shift, behind );

		const { mesh, g, A, B, C } = this.cloud, P = this.p, a = A.array, b = B.array, c = C.array, slow = Math.exp( - dt * 3.4 ), sink = Math.exp( - dt * 2.2 );
		let n = 0;
		for ( let i = 0, o = 0; i < PUFFS; i ++, o += 18 ) {

			if ( P[ o + 7 ] === 0 ) continue;
			const u = ( P[ o + 6 ] += dt ) / P[ o + 7 ];
			if ( u >= 1 || P[ o + 2 ] > behind ) { P[ o + 7 ] = 0; continue; }
			P[ o + 3 ] *= slow; P[ o + 5 ] *= slow; P[ o + 4 ] = P[ o + 4 ] * sink + .10 * ( 1 - sink );
			for ( let j = 0; j < 3; j ++ ) P[ o + j ] += P[ o + 3 + j ] * dt;
			P[ o + 12 ] += P[ o + 13 ] * dt * ( 1 - u );
			// Bursts open, then only drifts apart.
			const e = 1 - ( 1 - u ) ** 2.6, k = n ++ * 4;
			a[ k ] = P[ o ]; a[ k + 1 ] = P[ o + 1 ]; a[ k + 2 ] = P[ o + 2 ] + shift; a[ k + 3 ] = P[ o + 8 ] * ( 1 + ( P[ o + 9 ] - 1 ) * e );
			b[ k ] = P[ o + 10 ] * Math.min( 1, P[ o + 6 ] / .035 ) * ( 1 - u ) ** 1.25; b[ k + 1 ] = P[ o + 11 ]; b[ k + 2 ] = P[ o + 12 ]; b[ k + 3 ] = u;
			c[ k ] = P[ o + 14 ]; c[ k + 1 ] = P[ o + 15 ]; c[ k + 2 ] = P[ o + 16 ]; c[ k + 3 ] = P[ o + 17 ];

		}
		g.instanceCount = Math.max( 1, n );
		mesh.visible = n > 0 || this.shown === true;
		if ( n > 0 ) A.needsUpdate = B.needsUpdate = C.needsUpdate = true;

		const S = this.spray, W = this.grains, at = S.A.array, go = S.B.array, air = Math.exp( - dt * 1.1 );
		n = 0;
		for ( let i = 0, o = 0; i < GRAINS; i ++, o += 11 ) {

			if ( W[ o + 7 ] === 0 ) continue;
			if ( ( W[ o + 6 ] += dt ) > W[ o + 7 ] || W[ o + 2 ] > behind ) { W[ o + 7 ] = 0; continue; }
			W[ o + 4 ] -= GRAVITY * dt;
			for ( let j = 0; j < 3; j ++ ) W[ o + j ] += ( W[ o + 3 + j ] *= air ) * dt;
			if ( W[ o + 1 ] < W[ o + 10 ] ) { W[ o + 1 ] = W[ o + 10 ]; W[ o + 4 ] *= - .28; W[ o + 3 ] *= .4; W[ o + 5 ] *= .4; }
			const k = n ++ * 4;
			at[ k ] = W[ o ]; at[ k + 1 ] = W[ o + 1 ]; at[ k + 2 ] = W[ o + 2 ] + shift; at[ k + 3 ] = W[ o + 8 ];
			go[ k ] = W[ o + 3 ]; go[ k + 1 ] = W[ o + 4 ]; go[ k + 2 ] = W[ o + 5 ]; go[ k + 3 ] = W[ o + 9 ] + .98 * Math.min( 1, ( W[ o + 7 ] - W[ o + 6 ] ) * 5 );

		}
		S.g.instanceCount = Math.max( 1, n );
		S.mesh.visible = n > 0 || this.shown === true;
		if ( n > 0 ) S.A.needsUpdate = S.B.needsUpdate = true;

	}

}
