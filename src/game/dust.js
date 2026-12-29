// Board: what feet do to the ground: stones and scabs of rust that fly, bounce and come to rest, and dust that hangs in the light. For the runner and the
// watchman alike, read off their bodies as drawn: where a sole comes down or pushes off, what they slide on, how hard they land.
// Pictures only: nothing here is known to the simulation. Everything lives in fixed stores, places are along the line (add `shift` to draw them).
import * as THREE from 'three/webgpu';
import {
	Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cos, dot, exp, float, max, mix, positionGeometry, screenUV, sin, smoothstep, step, texture, texture3D,
	uniform, varying, vec2, vec3, vec4
} from 'three/tsl';
import { insideUV } from '../render/gi.js';
import { KIND_D, KIND_POWER, KIND_W, KIND_Y0, KIND_Y1, RUNNER, WATCHMAN } from '../sim/balance.js';
import { ACT, MODE } from '../sim/gameData.js';
import { floorAt, groundAt } from '../sim/courseLogic.js';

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

const columns = ( n, names ) => Object.fromEntries( names.split( ' ' ).map( ( k ) => [ k, new Float64Array( n ) ] ) );

/**
 * Loose pieces: place, speed, the axis they turn about, angle, turn rate, size, floor, age (below 0: none). A piece keeps its place in these arrays, so its
 * motion on screen is known. flat: comes to rest lying down.
 */
function createPieces( scene, geometry, material, count, flat ) {

	const g = geometry.clone();
	g.setAttribute( 'iSeed', new THREE.InstancedBufferAttribute( new Float32Array( count * 2 ).map( ( v, i ) => i % 2 ? 0 : i * .309 % 1 ), 2 ) );
	const mesh = new THREE.InstancedMesh( g, material, count );
	mesh.frustumCulled = mesh.matrixAutoUpdate = false;
	mesh.receiveShadow = true;
	scene.add( mesh );
	return { mesh, count, flat, next: 0, busy: 0, shown: false, ...columns( count, 'x y z vx vy vz ax ay az angle turn size floor age' ) };

}

function clearPieces( p ) {

	const { mesh, count, age } = p;
	p.next = p.busy = 0;
	age.fill( - 1 );
	_m.makeScale( 0, 0, 0 );
	for ( let i = 0; i < count; i ++ ) mesh.setMatrixAt( i, _m );
	mesh.instanceMatrix.needsUpdate = true;
	mesh.visible = false;

}

function updatePieces( p, dt, gd, shift, behind ) {

	const { mesh, flat, x, y, z, vx, vy, vz, ax, ay, az, angle, turn, size, floor, age } = p, drag = Math.exp( - dt * ( flat ? 2.6 : .35 ) );
	let last = - 1;
	for ( let i = 0; i < p.count; i ++ ) {

		if ( age[ i ] < 0 ) continue;
		last = i;
		age[ i ] += dt;
		// Behind the camera nobody misses them.
		if ( age[ i ] > 7 || z[ i ] > behind ) { age[ i ] = - 1; mesh.setMatrixAt( i, _m.makeScale( 0, 0, 0 ) ); continue; }
		const half = size[ i ] * ( flat ? .004 : .010 );
		if ( turn[ i ] !== 0 ) {

			vy[ i ] -= GRAVITY * dt;
			vx[ i ] *= drag; vy[ i ] *= drag; vz[ i ] *= drag;
			x[ i ] += vx[ i ] * dt; y[ i ] += vy[ i ] * dt; z[ i ] += vz[ i ] * dt;
			angle[ i ] += turn[ i ] * dt;
			if ( y[ i ] < floor[ i ] + half && vy[ i ] < 0 ) {

				// What was under it when it flew off may have ended.
				const now = groundAt( gd, x[ i ], z[ i ], floor[ i ] ), gone = now < floor[ i ] - .3;
				floor[ i ] = now;
				if ( ! gone ) {

					y[ i ] = now + half;
					vy[ i ] *= - .34;
					vx[ i ] *= .52; vz[ i ] *= .52; turn[ i ] *= .55;
					if ( vy[ i ] < .45 ) { turn[ i ] = 0; if ( flat ) { ax[ i ] = 0; ay[ i ] = 1; az[ i ] = 0; } }

				}

			}

		}
		_q.setFromAxisAngle( _a.set( ax[ i ], ay[ i ], az[ i ] ), angle[ i ] );
		mesh.setMatrixAt( i, _m.compose( _p.set( x[ i ], y[ i ], z[ i ] + shift ), _q, _s.setScalar( size[ i ] * Math.min( 1, ( 7 - age[ i ] ) * 3 ) ) ) );

	}
	if ( last >= 0 || p.busy ) mesh.instanceMatrix.needsUpdate = true;
	p.busy = last + 1;
	mesh.count = Math.max( 1, last + 1 );
	mesh.visible = last >= 0 || p.shown;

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

/** Somebody who touches the ground, and what they were doing in the last picture. who: which body of the game they are; heavy: how hard they tread. */
const createWalker = ( person, who, heavy ) => ( { person, who, heavy, act: - 1, fall: 0, low: 9, owedPuffs: 0, owedChips: 0 } );
function forget( w ) { w.act = - 1; w.fall = 0; w.low = 9; w.owedPuffs = w.owedChips = 0; }

export function createDust( engine, person, watchman ) {

	const { scene, assets, M } = engine, shape = ( n ) => assets[ n ][ 0 ][ 0 ].geometry;
	const stones = [ 0, 1 ].map( ( i ) => createPieces( scene, shape( 'chip' + i ), M.lib.loosestone, STONES / 2, false ) ), flakes = createPieces( scene, shape( 'flake' ), M.lib.castrust, FLAKES, true );
	const dust = {
		sun: M.env.sunDir.value,
		stones, flakes, pieces: [ ...stones, flakes ],
		cloud: cloud( engine ), spray: spray( engine ),
		// life 0: none. size: half its width; code: see spray
		grains: columns( GRAINS, 'x y z vx vy vz age life size code ground' ), nextGrain: 0,
		puffs: columns( PUFFS, 'x y z vx vy vz age life size grow dense which turn rate shade roof ground sun' ), nextPuff: 0,
		me: createWalker( person, RUNNER, 1 ), he: createWalker( watchman, WATCHMAN, 1.12 ),
		seed: 0, serial: - 1, shown: false
	};
	clearDust( dust );
	return dust;

}

/** On show, for building pipelines ahead of time. */
export function showDust( dust, on ) {

	for ( const p of dust.pieces ) p.mesh.visible = p.shown = on;
	dust.cloud.mesh.visible = dust.spray.mesh.visible = dust.shown = on;
	dust.cloud.g.instanceCount = dust.spray.g.instanceCount = 1;

}

export function clearDust( dust ) {

	dust.seed = 1234567;		// the same run looks the same every time
	dust.nextPuff = dust.nextGrain = 0;
	dust.puffs.life.fill( 0 );
	dust.grains.life.fill( 0 );
	for ( const p of dust.pieces ) clearPieces( p );
	forget( dust.me ); forget( dust.he );
	dust.serial = - 1;
	dust.cloud.mesh.visible = dust.spray.mesh.visible = false;

}

function random( dust ) { dust.seed = Math.imul( dust.seed, 1664525 ) + 1013904223 | 0; return ( dust.seed >>> 8 ) / 16777216; }
const count = ( dust, n ) => Math.floor( n ) + ( random( dust ) < n % 1 ? 1 : 0 );

/** 1 where the sun gets past trains and whatever else stands on the line, 0 in their shadow. What never moves is in the baked light. */
function sunAt( gd, sun, x, y, z ) {

	const { live, liveCount, thingKind, thingX, thingY, thingZ } = gd;
	let lit = 1;
	for ( let j = 0; j < liveCount && lit; j ++ ) {

		const i = live[ j ], k = thingKind[ i ], d = KIND_D[ k ], w = KIND_W[ k ], far = thingZ[ i ] - z, side = thingX[ i ] - x, up = thingY[ i ] - y;
		if ( KIND_Y1[ k ] < 1.5 || KIND_POWER[ k ] >= 0 || Math.abs( far ) > d + 9 ) continue;
		// Where the ray towards the sun goes into the box round it, and where it comes out.
		const x0 = ( side - w ) / sun.x, x1 = ( side + w ) / sun.x, y0 = ( up + KIND_Y0[ k ] ) / sun.y, y1 = ( up + KIND_Y1[ k ] - .05 ) / sun.y, z0 = ( far - d ) / sun.z, z1 = ( far + d ) / sun.z;
		const from = Math.max( 0, Math.min( x0, x1 ), Math.min( y0, y1 ), Math.min( z0, z1 ) ), to = Math.min( 9, Math.max( x0, x1 ), Math.max( y0, y1 ), Math.max( z0, z1 ) );
		if ( from < to ) lit = 0;

	}
	return lit;

}

/**
 * k: one of KICK. x, y, z: where. much: how hard, about 1. vx, vz: speed of the body. dx, dz: an extra push, m/s. many: how many, instead of what the table says.
 */
function kick( dust, gd, k, x, y, z, much, vx, vz, dx = 0, dz = 0, puffs = k.puffs * ( .5 + .5 * much ), chips = k.chips * much ) {

	// What it falls back to, which is not where it comes from if that was a wall or the top of a barrier.
	const base = Math.min( y, groundAt( gd, x, z, y ) ), roof = k.rust === true || base - floorAt( x ) > .3, on = roof ? ROOF : GROUND, lit = sunAt( gd, dust.sun, x, y + .2, z );
	for ( let P = dust.puffs, n = count( dust, puffs * ( roof ? .8 : 1 ) ); n > 0; n -- ) {

		const i = dust.nextPuff ++ % PUFFS, a = random( dust ) * 6.2832, c = Math.cos( a ), s = Math.sin( a ), f = .35 + .65 * random( dust ), size = k.size * ( .7 + .6 * random( dust ) ) * ( .75 + .25 * much );
		P.x[ i ] = x + c * k.ring * f; P.y[ i ] = y + size * .42 + .02; P.z[ i ] = z + s * k.ring * f;
		P.vx[ i ] = c * k.out * f * much + vx * k.along * f + dx; P.vy[ i ] = k.up * ( .3 + random( dust ) ) * ( .6 + .4 * much ); P.vz[ i ] = s * k.out * f * much + vz * k.along * f + dz;
		P.age[ i ] = 0; P.life[ i ] = k.life * ( .7 + .6 * random( dust ) ); P.size[ i ] = size; P.grow[ i ] = k.grow * ( .8 + .4 * random( dust ) );
		P.dense[ i ] = Math.min( 1, k.dense * on.dust * ( .7 + .6 * random( dust ) ) * ( .55 + .45 * much ) ); P.which[ i ] = random( dust ); P.turn[ i ] = random( dust ) * 6.2832; P.rate[ i ] = ( random( dust ) - .5 ) * 1.6;
		P.shade[ i ] = .88 + .24 * random( dust ); P.roof[ i ] = roof ? 1 : 0; P.ground[ i ] = roof ? base : base - .05; P.sun[ i ] = lit;

	}
	// Grit goes with the stones, several grains to each, quicker and higher.
	for ( let W = dust.grains, n = count( dust, chips * ( roof ? 2.2 : 4 ) ); n > 0; n -- ) {

		const i = dust.nextGrain ++ % GRAINS, a = random( dust ) * 6.2832, c = Math.cos( a ), s = Math.sin( a ), f = random( dust ) * 1.5, up = random( dust ), g = random( dust ), go = k.carry * ( .45 + .75 * random( dust ) );
		W.x[ i ] = x + c * k.ring * f; W.y[ i ] = y + .02; W.z[ i ] = z + s * k.ring * f;
		W.vx[ i ] = c * k.out * f + vx * go + dx * f; W.vy[ i ] = k.hop * ( .3 + 1.05 * up ) * ( .7 + .3 * much ); W.vz[ i ] = s * k.out * f + vz * go + dz * f;
		W.age[ i ] = 0; W.life[ i ] = .9 + .5 * random( dust ); W.size[ i ] = .003 + .008 * g * g; W.code[ i ] = ( lit ? 0 : 2 ) + ( roof ? 4 : 0 ); W.ground[ i ] = roof ? base : base - .04;

	}
	for ( let n = count( dust, chips * on.loose ); n > 0; n -- ) {

		const S = roof ? dust.flakes : dust.stones[ random( dust ) < .5 ? 0 : 1 ], i = S.next ++ % S.count, a = random( dust ) * 6.2832, c = Math.cos( a ), s = Math.sin( a ), f = .3 + .9 * random( dust ), up = random( dust ), go = k.carry * ( .55 + .8 * random( dust ) );
		S.x[ i ] = x + c * k.ring * f; S.y[ i ] = y + .02; S.z[ i ] = z + s * k.ring * f;
		S.vx[ i ] = c * k.out * 1.35 * f + vx * go + dx * f; S.vy[ i ] = k.hop * ( .35 + .85 * up * up ) * ( .7 + .3 * much ); S.vz[ i ] = s * k.out * 1.35 * f + vz * go + dz * f;
		const u = random( dust ) * 2 - 1, w = Math.sqrt( 1 - u * u ), b = random( dust ) * 6.2832;
		S.ax[ i ] = w * Math.cos( b ); S.ay[ i ] = u; S.az[ i ] = w * Math.sin( b ); S.angle[ i ] = b; S.turn[ i ] = 6 + 22 * random( dust );
		// Many small ones and a few big ones.
		const g = random( dust );
		S.size[ i ] = k.big * ( .45 + 1.0 * g * g ); S.floor[ i ] = roof ? base : floorAt( S.x[ i ] ) - .01; S.age[ i ] = 0;

	}

}

/** What a body has done since the last picture. shift: how far its group has been moved to be drawn. */
function watch( dust, gd, w, dt, shift ) {

	const v = gd.view, me = w.who, { rig, motion, group } = w.person, P = rig.P, act = v.act[ me ], was = w.act, vx = v.vx[ me ], vz = v.vz[ me ], speed = Math.hypot( vx, vz ), fast = clamp( speed / 15, 0, 1.2 ), ground = v.ground[ me ], hard = w.heavy;
	const X = group.position.x, Y = group.position.y, Z = group.position.z - shift, hip = rig.id.pelvis * 3;
	// Down and off again between two pictures.
	const again = was === ACT.AIR && act === ACT.AIR && w.fall > 2.5 && v.vy[ me ] > 2;
	if ( was >= 0 ) {

		const onfoot = act === ACT.RUN || act === ACT.STUMBLE || act === ACT.CAUGHT;
		if ( act === ACT.AIR && ( was !== ACT.AIR || again ) && v.vy[ me ] > 2 ) {

			// Off the ground: what was under the foot is thrown back.
			const t = rig.side[ motion.lead ].toe * 3;
			kick( dust, gd, KICK.jump, X + P[ t ], ground, Z + P[ t + 2 ], hard * ( v.vy[ me ] > 12 ? 1.5 : .8 + .3 * fast ), vx, vz, 0, 1.2 * fast );

		}
		if ( was === ACT.AIR && ( act !== ACT.AIR || again ) && w.fall > 2.5 ) {

			const much = hard * clamp( w.fall / 10, .35, 1.75 );
			kick( dust, gd, KICK.land, v.x[ me ], ground, v.z[ me ] - .12, much, vx, vz );

		}
		if ( act === ACT.SLIDE && was !== ACT.SLIDE ) { kick( dust, gd, KICK.dive, X + P[ hip ], ground, Z + P[ hip + 2 ] - .3, hard * ( .6 + .4 * fast ), vx, vz ); w.owedPuffs = w.owedChips = 0; }
		if ( act === ACT.VAULT && was !== ACT.VAULT ) kick( dust, gd, KICK.jump, v.x[ me ], ground, v.z[ me ], hard * .7, vx, vz, 0, .8 );
		if ( was === ACT.VAULT && act !== ACT.VAULT ) kick( dust, gd, KICK.land, v.x[ me ], ground, v.z[ me ] - .1, hard * .62, vx, vz );
		if ( act === ACT.STUMBLE && was !== ACT.STUMBLE ) kick( dust, gd, KICK.trip, v.x[ me ], ground, v.z[ me ] - .25, hard, vx, vz );
		if ( act === ACT.CRASH && was !== ACT.CRASH ) kick( dust, gd, KICK.knock, v.x[ me ], Math.max( ground, v.y[ me ] ) + 1.0, v.z[ me ] - .3, hard * 1.1, 0, 0, 0, .7 );
		if ( act === ACT.VAULT && v.t[ me ] > .16 && v.t[ me ] - dt <= .16 ) kick( dust, gd, KICK.slap, v.x[ me ], v.py[ me ], v.pz[ me ] - .1, hard, vx, vz );
		if ( act === ACT.CAUGHT && was !== ACT.CAUGHT ) kick( dust, gd, KICK.trip, v.x[ me ], ground, v.z[ me ] - .3, hard, vx, vz );
		// Heels dug in while they are held back.
		if ( act === ACT.CAUGHT && speed > 2 ) trail( dust, gd, w, dt, v.x[ me ], ground, v.z[ me ] - .25, .5 * fast, vx, vz );
		if ( onfoot && speed > 1.2 ) {

			// Sideways, soles scrape: more, and thrown to the other side.
			const skid = clamp( Math.abs( vx ) / 9 ), much = hard * ( .35 + .75 * fast + .7 * skid ) * ( act === ACT.STUMBLE ? 1.6 : 1 );
			if ( motion.contact >= 0 && was === act ) { const l = motion.legs.at[ motion.contact ]; kick( dust, gd, KICK.step, l[ 0 ], ground, l[ 2 ] - .06, much, vx, vz ); }
			if ( motion.lift >= 0 && was === act ) { const t = rig.side[ motion.lift ].toe * 3; kick( dust, gd, KICK.push, X + P[ t ], ground, Z + P[ t + 2 ] - .05, much, 0, 0, - vx * .22, 1.5 * fast ); }

		}
		if ( act === ACT.SLIDE ) trail( dust, gd, w, dt, X + P[ hip ], ground, Z + P[ hip + 2 ], fast, vx, vz );
		// A body coming down full length.
		const low = P[ hip + 1 ] + Y - ground;
		if ( act >= ACT.FALL && act !== ACT.RISE && act !== ACT.CAUGHT && low < .30 && w.low >= .30 ) kick( dust, gd, KICK.thump, X + P[ hip ], ground, Z + P[ hip + 2 ], hard, vx, vz );

	}
	w.low = act >= ACT.FALL ? P[ hip + 1 ] + Y - ground : 9;
	// The speed at which they come down is over when they are down.
	w.fall = act === ACT.AIR ? Math.max( was === ACT.AIR && ! again ? w.fall : 0, - v.vy[ me ] ) : 0;
	w.act = act;

}

/** Without a break, all the way since the last picture. */
function trail( dust, gd, w, dt, x, y, z, much, vx, vz ) {

	for ( w.owedPuffs += dt * much * TRAIL.puffs; w.owedPuffs >= 1; w.owedPuffs -- ) scrape( dust, gd, dt, x, y, z, much, vx, vz, 1.8, 1, 0 );
	for ( w.owedChips += dt * much * TRAIL.chips; w.owedChips >= 1; w.owedChips -- ) scrape( dust, gd, dt, x, y, z, much, vx, vz, 4.2, 0, 1 );

}

function scrape( dust, gd, dt, x, y, z, much, vx, vz, apart, puffs, chips ) {

	const u = random( dust ) * dt, side = random( dust ) - .5;
	kick( dust, gd, KICK.slide, x - vx * u + side * .3, y, z - vz * u - .35 * random( dust ), .5 + .5 * much, vx, vz, side * apart, 0, puffs, chips );

}

/** After everybody has been moved. */
export function updateDust( dust, gd, dt, shift, camera ) {

	const { me, he, pieces } = dust, behind = camera.position.z - shift + .5;
	watch( dust, gd, me, dt, shift );
	if ( gd.chaseMode === MODE.AWAY ) he.act = - 1;
	else { if ( dust.serial !== gd.chaseSerial ) { forget( he ); dust.serial = gd.chaseSerial; } watch( dust, gd, he, dt, shift ); }
	for ( let i = 0; i < pieces.length; i ++ ) updatePieces( pieces[ i ], dt, gd, shift, behind );
	updatePuffs( dust, dt, shift, behind );
	updateGrains( dust, dt, shift, behind );

}

function updatePuffs( { puffs, cloud: { mesh, g, A, B, C }, shown }, dt, shift, behind ) {

	const { x, y, z, vx, vy, vz, age, life, size, grow, dense, which, turn, rate, shade, roof, ground, sun } = puffs, a = A.array, b = B.array, c = C.array, slow = Math.exp( - dt * 3.4 ), sink = Math.exp( - dt * 2.2 );
	let n = 0;
	for ( let i = 0; i < PUFFS; i ++ ) {

		if ( life[ i ] === 0 ) continue;
		const u = ( age[ i ] += dt ) / life[ i ];
		if ( u >= 1 || z[ i ] > behind ) { life[ i ] = 0; continue; }
		vx[ i ] *= slow; vz[ i ] *= slow; vy[ i ] = vy[ i ] * sink + .10 * ( 1 - sink );
		x[ i ] += vx[ i ] * dt; y[ i ] += vy[ i ] * dt; z[ i ] += vz[ i ] * dt;
		turn[ i ] += rate[ i ] * dt * ( 1 - u );
		// Bursts open, then only drifts apart.
		const e = 1 - ( 1 - u ) ** 2.6, k = n ++ * 4;
		a[ k ] = x[ i ]; a[ k + 1 ] = y[ i ]; a[ k + 2 ] = z[ i ] + shift; a[ k + 3 ] = size[ i ] * ( 1 + ( grow[ i ] - 1 ) * e );
		b[ k ] = dense[ i ] * Math.min( 1, age[ i ] / .035 ) * ( 1 - u ) ** 1.25; b[ k + 1 ] = which[ i ]; b[ k + 2 ] = turn[ i ]; b[ k + 3 ] = u;
		c[ k ] = shade[ i ]; c[ k + 1 ] = roof[ i ]; c[ k + 2 ] = ground[ i ]; c[ k + 3 ] = sun[ i ];

	}
	g.instanceCount = Math.max( 1, n );
	mesh.visible = n > 0 || shown;
	if ( n > 0 ) A.needsUpdate = B.needsUpdate = C.needsUpdate = true;

}

function updateGrains( { grains, spray: { mesh, g, A, B }, shown }, dt, shift, behind ) {

	const { x, y, z, vx, vy, vz, age, life, size, code, ground } = grains, at = A.array, go = B.array, air = Math.exp( - dt * 1.1 );
	let n = 0;
	for ( let i = 0; i < GRAINS; i ++ ) {

		if ( life[ i ] === 0 ) continue;
		if ( ( age[ i ] += dt ) > life[ i ] || z[ i ] > behind ) { life[ i ] = 0; continue; }
		vy[ i ] -= GRAVITY * dt;
		vx[ i ] *= air; vy[ i ] *= air; vz[ i ] *= air;
		x[ i ] += vx[ i ] * dt; y[ i ] += vy[ i ] * dt; z[ i ] += vz[ i ] * dt;
		if ( y[ i ] < ground[ i ] ) { y[ i ] = ground[ i ]; vy[ i ] *= - .28; vx[ i ] *= .4; vz[ i ] *= .4; }
		const k = n ++ * 4;
		at[ k ] = x[ i ]; at[ k + 1 ] = y[ i ]; at[ k + 2 ] = z[ i ] + shift; at[ k + 3 ] = size[ i ];
		go[ k ] = vx[ i ]; go[ k + 1 ] = vy[ i ]; go[ k + 2 ] = vz[ i ]; go[ k + 3 ] = code[ i ] + .98 * Math.min( 1, ( life[ i ] - age[ i ] ) * 5 );

	}
	g.instanceCount = Math.max( 1, n );
	mesh.visible = n > 0 || shown;
	if ( n > 0 ) A.needsUpdate = B.needsUpdate = true;

}
