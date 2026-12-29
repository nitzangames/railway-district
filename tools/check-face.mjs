// Do faces work? Without graphics. node tools/check-face.mjs [runner watchman ... --runs=6 --seconds=60 --verbose]
//   shape   seen from the front, the lids must cover the ball a little more at every step until nothing of it is left, and it must not come through them on the way;
//           the mouth must be shut without a gap at rest, and open where it should; no triangle may be drawn out into a strand
//   play    over whole runs: people blink, not too seldom and not too often; every blink closes the eye; nothing jumps except in a blink; the eyes stay in their limits
import fs from 'node:fs';
import { newRun } from './sim.mjs';
import { allocateMotion } from '../src/character/motionData.js';
import { resetMotion, updateMotion } from '../src/character/motionLogic.js';
import { allocateFace } from '../src/character/faceData.js';
import { resetFace, speak, updateFace } from '../src/character/faceLogic.js';
import { SAY, SHAPES } from '../src/character/moods.js';
import { createRig } from '../src/character/rig.js';
import { ACT, STATE } from '../src/sim/gameData.js';
import { groundAt } from '../src/sim/courseLogic.js';
import { trip, updateGame } from '../src/sim/gameLogic.js';
import { RUNNER } from '../src/sim/balance.js';
import { pilot } from '../src/sim/pilot.js';

const args = process.argv.slice( 2 ), names = args.filter( ( a ) => ! a.startsWith( '--' ) ), opt = Object.fromEntries( args.filter( ( a ) => a.startsWith( '--' ) ).map( ( a ) => { const [ k, v = true ] = a.slice( 2 ).split( '=' ); return [ k, v ]; } ) );
const runs = + ( opt.runs || 6 ), seconds = + ( opt.seconds || 60 ), bad = [], say = ( ok, text ) => { if ( ! ok ) bad.push( text ); console.log( `  ${ok ? 'ok ' : 'BAD'} ${text}` ); };
const EYE = [ .0315, 0, - .0735 ], SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, TYPES = { 5121: Uint8Array, 5122: Int16Array, 5125: Uint32Array, 5126: Float32Array };

/** Places, shapes and triangles of the parts of a head, in its own frame. */
function open( path ) {

	const file = fs.readFileSync( path ), J = file.readUInt32LE( 12 ), g = JSON.parse( file.toString( 'utf8', 20, 20 + J ) ), bin = file.subarray( 28 + J ), data = g.scenes[ 0 ].extras, parts = {};
	const read = ( i ) => { const a = g.accessors[ i ], v = g.bufferViews[ a.bufferView ], T = TYPES[ a.componentType ], n = SIZE[ a.type ], src = new T( bin.buffer.slice( bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + v.byteLength ) ), s = ( v.byteStride ?? n * T.BYTES_PER_ELEMENT ) / T.BYTES_PER_ELEMENT, o = new Float64Array( a.count * n ); for ( let j = 0; j < a.count; j ++ ) for ( let k = 0; k < n; k ++ ) o[ j * n + k ] = src[ j * s + k ]; return o; };
	const eye = data.bones.find( ( b ) => b.name === 'eye_r' ).rest, k = data.scale, y0 = eye[ 1 ] - EYE[ 1 ] * k;
	for ( const m of g.meshes ) {

		if ( ! [ 'face', 'mouth', 'eye' ].includes( m.name ) ) continue;
		const p = m.primitives[ 0 ], P = read( p.attributes.POSITION );
		for ( let i = 0; i < P.length; i += 3 ) { P[ i ] /= k; P[ i + 1 ] = ( P[ i + 1 ] - y0 ) / k; P[ i + 2 ] /= k; }
		parts[ m.name ] = { P, F: read( p.indices ), D: Object.fromEntries( ( m.extras?.targetNames ?? [] ).map( ( n, i ) => [ n, read( p.targets[ i ].POSITION ).map( ( v ) => v / k ) ] ) ) };

	}
	return { data, parts };

}

/** What one sees from straight ahead on a raster: for each part the depth of its nearest surface that faces us. */
function look( part, shape, box, step ) {

	const [ x0, x1, y0, y1 ] = box, w = Math.round( ( x1 - x0 ) / step ), h = Math.round( ( y1 - y0 ) / step ), z = new Float64Array( w * h ).fill( Infinity ), P = part.P.slice(), { F } = part;
	for ( const n in shape ) if ( shape[ n ] && part.D[ n ] ) for ( let i = 0; i < P.length; i ++ ) P[ i ] += part.D[ n ][ i ] * shape[ n ];
	for ( let f = 0; f < F.length; f += 3 ) {

		const a = F[ f ] * 3, b = F[ f + 1 ] * 3, c = F[ f + 2 ] * 3, ax = P[ a ], ay = P[ a + 1 ], bx = P[ b ], by = P[ b + 1 ], cx = P[ c ], cy = P[ c + 1 ];
		if ( Math.max( ax, bx, cx ) < x0 || Math.min( ax, bx, cx ) > x1 || Math.max( ay, by, cy ) < y0 || Math.min( ay, by, cy ) > y1 ) continue;
		const n = ( bx - ax ) * ( cy - ay ) - ( by - ay ) * ( cx - ax );
		if ( n >= - 1e-14 ) continue;									// seen from -z, what faces us runs clockwise in x and y
		for ( let j = Math.max( 0, Math.ceil( ( Math.min( ay, by, cy ) - y0 ) / step - .5 ) ); j < h; j ++ ) {

			const y = y0 + ( j + .5 ) * step;
			if ( y > Math.max( ay, by, cy ) ) break;
			for ( let i = Math.max( 0, Math.ceil( ( Math.min( ax, bx, cx ) - x0 ) / step - .5 ) ); i < w; i ++ ) {

				const x = x0 + ( i + .5 ) * step;
				if ( x > Math.max( ax, bx, cx ) ) break;
				const u = ( ( bx - x ) * ( cy - y ) - ( by - y ) * ( cx - x ) ) / n, v = ( ( cx - x ) * ( ay - y ) - ( cy - y ) * ( ax - x ) ) / n;
				if ( u < 0 || v < 0 || u + v > 1 ) continue;
				const d = u * P[ a + 2 ] + v * P[ b + 2 ] + ( 1 - u - v ) * P[ c + 2 ];
				if ( d < z[ j * w + i ] ) z[ j * w + i ] = d;

			}

		}

	}
	return { z, w, h };

}
const LEVELS = [ - .24, - .12, 0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1 ];		// from as wide open as faceLogic.js lets them be
const lids = ( l ) => ( { half: l < .5 ? 2 * l : 2 - 2 * l, shut: l < .5 ? 0 : 2 * l - 1 } );

function shapes( name, { parts } ) {

	for ( const s of [ 1, - 1 ] ) {

		const x = EYE[ 0 ] * s, box = [ x - .017, x + .017, - .012, .012 ], step = .0003, ball = look( parts.eye, {}, box, step ), seen = [];
		let worst = 0, first = null;
		for ( const l of LEVELS ) {

			const skin = look( parts.face, lids( l ), box, step );
			let n = 0, holes = 0;
			for ( let i = 0; i < ball.w; i ++ ) {

				// In each column what is seen of the ball has to be one piece. Its rim is a little rough; more than a millimetre beyond it, the ball has come through the lid.
				let low = - 1, high = - 1, from = - 1;
				const end = ( j ) => { if ( from >= 0 && j - from > high - low ) { low = from; high = j; } from = - 1; };
				for ( let j = 0; j < ball.h; j ++ ) { const v = ball.z[ j * ball.w + i ] < skin.z[ j * ball.w + i ]; if ( v ) { n ++; if ( from < 0 ) from = j; } else end( j ); }
				end( ball.h );
				if ( low >= 0 ) for ( let j = 0; j < ball.h; j ++ ) if ( ( j < low - 4 || j >= high + 4 ) && ball.z[ j * ball.w + i ] < skin.z[ j * ball.w + i ] ) holes ++;

			}
			seen.push( n * step * step * 1e6 );
			worst = Math.max( worst, holes * step * step * 1e6 );
			if ( l === 0 ) first = n * step * step * 1e6;

		}
		const falls = seen.every( ( v, i ) => ! i || v <= seen[ i - 1 ] + .15 ), last = seen[ seen.length - 1 ];
		say( falls && last < .05 && worst < .3 && seen[ 0 ] > first * 1.08, `${name}, ${s > 0 ? 'right' : 'left'} eye: ${first.toFixed( 0 )} mm² to be seen, ${seen[ 0 ].toFixed( 0 )} wide open, ${seen[ LEVELS.indexOf( .5 ) ].toFixed( 0 )} half shut, ${last.toFixed( 2 )} shut; ${worst.toFixed( 2 )} mm² comes through the lid at worst` );

	}
	const box = [ - .032, .032, - .112, - .052 ], step = .0004, gap = ( shape ) => { const a = look( parts.face, shape, box, step ), b = look( parts.mouth, shape, box, step ); let n = 0; for ( let i = 0; i < a.z.length; i ++ ) if ( b.z[ i ] < a.z[ i ] || a.z[ i ] === Infinity ) n ++; return n * step * step * 1e6; };
	const rest = gap( {} ), brow = gap( { up: 1, knit: 1, shut: 1 } ), part = gap( { open: .3 } ), full = gap( { open: 1 } ), oh = gap( { open: .6, round: 1 } ), grit = gap( { wide: 1 } );
	say( rest < 1 && brow < 1 && part > 80 && full > 400 && oh > 100 && grit > 60, `${name}, mouth: ${rest.toFixed( 1 )} mm² open at rest, ${part.toFixed( 0 )} a little open, ${full.toFixed( 0 )} wide open, ${oh.toFixed( 0 )} rounded, ${grit.toFixed( 0 )} gritting` );

}

/** Edges that an expression draws out to a strand: long, and many times what they were. */
function strands( name, { parts } ) {

	const found = [];
	let worst = 0;
	for ( const part of [ 'face', 'mouth' ] ) for ( const n in parts[ part ].D ) {

		if ( n === 'half' || n === 'shut' ) continue;						// a lid is really drawn out over the ball; whether it covers it well is tested above

		const { P, F, D } = parts[ part ], d = D[ n ], far = ( a, b, s ) => Math.hypot( P[ a ] - P[ b ] + s * ( d[ a ] - d[ b ] ), P[ a + 1 ] - P[ b + 1 ] + s * ( d[ a + 1 ] - d[ b + 1 ] ), P[ a + 2 ] - P[ b + 2 ] + s * ( d[ a + 2 ] - d[ b + 2 ] ) );
		let count = 0;
		for ( let f = 0; f < F.length; f += 3 ) for ( let k = 0; k < 3; k ++ ) {

			const a = F[ f + k ] * 3, b = F[ f + ( k + 1 ) % 3 ] * 3, long = far( a, b, 1 );
			if ( long < .006 ) continue;
			const grown = long / Math.max( far( a, b, 0 ), 1e-5 );
			worst = Math.max( worst, grown );
			if ( grown > 5 ) count ++;

		}
		if ( count ) found.push( `${count} in "${n}" of the ${part}` );

	}
	say( ! found.length, `${name}: ${found.length ? 'strands, ' + found.join( ', ' ) : `no strands; long edges grow ${worst.toFixed( 1 )} times at most`}` );

}

function plays( name, { data } ) {

	const H = 1 / 60, rig = createRig( data );
	let time = 0, blinks = 0, shutAt = 0, weak = 0, jump = 0, what = '', turn = 0, odd = 0, gone = 0, checks = 0;
	const acts = {}, first = [];
	for ( let seed = 1; seed <= runs; seed ++ ) {

		const g = newRun( seed ), mo = resetMotion( allocateMotion( rig, ( x, z ) => groundAt( g, x, z, g.view.y[ RUNNER ] ) ) ), face = resetFace( allocateFace( data.settings.seed ) ), was = new Float64Array( SHAPES.length );
		let count = 0, most = 0, next = 9;
		for ( let t = 0; t < seconds && ( g.state === STATE.RUN || t < 2 || gone < 3 ); t += H ) {

			pilot( g );
			if ( t > next ) { trip( g ); next += 11; }
			updateGame( g, H );
			updateMotion( mo, H, g.view, RUNNER );
			updateFace( face, mo, H, g.view, RUNNER );
			if ( g.state !== STATE.RUN ) gone += H;
			time += H;
			const act = g.view.act[ RUNNER ], w = face.weights;
			( acts[ act ] ??= [ 0, new Float64Array( SHAPES.length ) ] )[ 0 ] ++;
			for ( let i = 0; i < w.length; i ++ ) {

				acts[ act ][ 1 ][ i ] += w[ i ];
				if ( ! Number.isFinite( w[ i ] ) || w[ i ] < - .75 || w[ i ] > 1.11 ) odd ++;
				if ( i > 1 && Math.abs( w[ i ] - was[ i ] ) > jump && t > .1 ) { jump = Math.abs( w[ i ] - was[ i ] ); what = `${SHAPES[ i ]}, act ${act}`; }
				was[ i ] = w[ i ];

			}
			if ( seed === 1 && t < 5 ) first.push( w[ 0 ], w[ 1 ] );
			turn = Math.max( turn, Math.abs( face.eyes[ 0 ] ), Math.abs( face.eyes[ 1 ] ) );
			most = Math.max( most, face.lid );
			if ( face.blinks > count && face.blink > .20 ) { count = face.blinks; blinks ++; checks ++; if ( most < .93 ) weak ++; else shutAt ++; most = 0; }
			if ( face.blink > .28 && face.lid < .5 ) most = 0;

		}

	}
	const rate = blinks / time * 60, mean = ( a ) => acts[ a ] ? Array.from( acts[ a ][ 1 ], ( v ) => v / acts[ a ][ 0 ] ) : null, sh = ( n ) => SHAPES.indexOf( n );
	say( rate > 10 && rate < 40, `${name}, ${( time / 60 ).toFixed( 1 )} minutes of play: ${rate.toFixed( 1 )} blinks a minute` );
	say( weak === 0, `every blink closes the eye (${shutAt} of ${checks})` );
	say( odd === 0 && turn < .55, `nothing out of range; the eyes turn up to ${( turn * 180 / Math.PI ).toFixed( 0 )} degrees` );
	say( jump < .34, `no shape changes by more than ${jump.toFixed( 2 )} from one picture to the next (${what})` );
	const air = mean( ACT.AIR ), run = mean( ACT.RUN ), slide = mean( ACT.SLIDE ), fell = mean( ACT.STUMBLE );
	say( air && air[ sh( 'up' ) ] > run[ sh( 'up' ) ] + .2, 'brows go up in a jump' );
	say( ! slide || slide[ sh( 'wide' ) ] > run[ sh( 'wide' ) ] + .1, 'teeth are gritted in a slide' );
	say( fell && fell[ sh( 'open' ) ] > run[ sh( 'open' ) ] + .05, 'a stumble opens the mouth' );
	if ( opt.verbose ) for ( const a in acts ) console.log( `     act ${a}: ${SHAPES.map( ( n, i ) => `${n} ${( acts[ a ][ 1 ][ i ] / acts[ a ][ 0 ] ).toFixed( 2 )}` ).join( ', ' )}` );

	// A shout: the mouth goes open for "o" and wide for "ee", and is shut again at the end.
	const g = newRun( 1 ), mo = resetMotion( allocateMotion( rig, () => 0 ) ), face = resetFace( allocateFace( 3 ) ), track = [];
	speak( face, SAY.oi, .2, SAY.whistle, 1.0 );
	for ( let t = 0; t < 2.4; t += H ) { updateMotion( mo, H, g.view, RUNNER ); updateFace( face, mo, H, g.view, RUNNER ); track.push( [ t, face.weights[ sh( 'open' ) ], face.weights[ sh( 'round' ) ], face.weights[ sh( 'wide' ) ] ] ); }
	const top = ( k, a, b ) => track.filter( ( r ) => r[ 0 ] >= a && r[ 0 ] < b ).reduce( ( m, r ) => r[ k ] > m[ 1 ] ? [ r[ 0 ], r[ k ] ] : m, [ 0, 0 ] ), o = top( 2, 0, .8 ), e = top( 3, 0, 1 ), blow = top( 2, .95, 2.4 );
	say( o[ 1 ] > .9 && e[ 1 ] > .75 && e[ 0 ] > o[ 0 ] + .1 && blow[ 1 ] > .9 && track[ track.length - 1 ][ 2 ] < .1, `"Oi!": round after ${( o[ 0 ] - .2 ).toFixed( 2 )} s, wide after ${( e[ 0 ] - .2 ).toFixed( 2 )} s; then the whistle` );

}

const run = import.meta.url.endsWith( process.argv[ 1 ].replace( /\\/g, '/' ).split( '/' ).pop() );
if ( run ) {

	for ( const name of names.length ? names : [ 'runner', 'watchman' ] ) {

		console.log( name );
		const light = open( `public/gen/human/play/${name}.glb` );
		const full = open( `public/gen/human/${name}.glb` );
		shapes( name, full );
		strands( name, full );
		shapes( name + ' in play', light );
		strands( name + ' in play', light );
		plays( name, light );

	}
	console.log( bad.length ? `FACES: ${bad.length} faults` : 'faces ok' );
	process.exit( bad.length ? 1 : 0 );

}
