// Board: the loudspeaker. "Play this, so loud, from over there" becomes Web Audio. What is heard when is decided in sound.js.
import { files } from '../files.js';

export const RATE = 44100;
/** Single sounds that can be heard at once, and how quickly a sound that goes on follows a change (seconds). */
const CHANNELS = 28, FOLLOW = .035, LOUD = 1.9;

/**
 * All sounds, ready to play. Versions of the same sound follow each other in `buffer`: from first[ id ], count[ id ] of them.
 * rank: how urgent it is. pace(): called between two pieces of work, may make them wait.
 */
export async function loadBank( rank, pace ) {

	const [ index, data ] = await Promise.all( [ files.json( 'sound.json' ), files.bytes( 'sound.bin', rank ) ] ), all = new Int16Array( data ), names = Object.keys( index );
	const bank = { names, id: Object.fromEntries( names.map( ( n, i ) => [ n, i ] ) ), first: new Uint16Array( names.length ), count: new Uint8Array( names.length ), last: new Uint8Array( names.length ), buffer: [] };
	for ( const [ id, name ] of names.entries() ) {

		const { rate, channels, kind, parts } = index[ name ], times = RATE / rate;
		bank.first[ id ] = bank.buffer.length;
		bank.count[ id ] = parts.length;
		for ( const [ at, length ] of parts ) {

			const b = new AudioBuffer( { length: length * times, numberOfChannels: channels, sampleRate: RATE } );
			for ( let c = 0; c < channels; c ++ ) { refine( all, at + c, channels, length, times, b.getChannelData( c ), kind === 'loop' ); await pace?.(); }
			bank.buffer.push( b );

		}

	}
	return bank;

}

/** Sixteen-bit samples to numbers, with the ones in between where a sound was kept at a lower rate. Left to the browser, those would hiss. */
function refine( from, at, step, length, times, to, loop ) {

	if ( times === 1 ) { for ( let i = 0, k = at; i < length; i ++, k += step ) to[ i ] = from[ k ] / 32768; return; }
	const HALF = 10, N = 2 * HALF, taps = new Float32Array( N * times );
	for ( let p = 0; p < times; p ++ ) {

		let sum = 0;
		for ( let j = 0; j < N; j ++ ) { const x = j - HALF + 1 - p / times, w = Math.abs( x ) < HALF ? Math.cos( Math.PI * x / N ) ** 2 : 0; sum += taps[ p * N + j ] = ( x === 0 ? 1 : Math.sin( Math.PI * x ) / ( Math.PI * x ) ) * w; }
		for ( let j = 0; j < N; j ++ ) taps[ p * N + j ] /= sum * 32768;

	}
	// The ends once more on either side: of a loop its other end, else silence.
	const x = new Float32Array( length + N );
	for ( let i = 0; i < length + N; i ++ ) { const k = i - HALF + 1; x[ i ] = k >= 0 && k < length ? from[ at + k * step ] : loop ? from[ at + ( k + length ) % length * step ] : 0; }
	for ( let i = 0, o = 0; i < length; i ++ ) for ( let p = 0; p < times; p ++, o ++ ) { let s = 0; for ( let j = 0, t = p * N; j < N; j ++ ) s += x[ i + j ] * taps[ t + j ]; to[ o ] = s; }

}

/** ctx: an AudioContext, or an OfflineAudioContext for tools, at RATE. loops: names of the sounds that go on all the time. */
export function createSpeaker( bank, ctx, loops ) {

	const gain = ( v, to ) => { const g = ctx.createGain(); g.gain.value = v; if ( to ) g.connect( to ); return g; };
	const out = gain( 1, ctx.destination ), limit = ctx.createDynamicsCompressor(), round = ctx.createWaveShaper(), bus = gain( LOUD, limit );
	limit.threshold.value = - 9; limit.knee.value = 8; limit.ratio.value = 10; limit.attack.value = .003; limit.release.value = .18;
	// The limiter needs a moment. What slips past it is rounded off instead of cut.
	round.curve = Float32Array.from( { length: 2049 }, ( _, i ) => { const x = i / 1024 - 1, a = Math.abs( x ); return a < .7 ? x : Math.sign( x ) * ( .7 + .28 * Math.tanh( ( a - .7 ) / .28 ) ); } );
	limit.connect( round );
	round.connect( out );
	// Two places with an echo: the yard, and the tube of the tunnel.
	const send = gain( 1 ), rooms = [ 'yard', 'pipe' ].map( ( name ) => {

		const c = new ConvolverNode( ctx, { buffer: bank.buffer[ bank.first[ bank.id[ name ] ] ], disableNormalization: true } ), g = gain( 0, c );
		send.connect( g );
		c.connect( bus );
		return g;

	} );
	const speaker = { bank, ctx, out, rooms, wet: new Float64Array( 2 ).fill( - 1 ), channels: [], until: new Float64Array( CHANNELS ), loud: new Float64Array( CHANNELS ), loops: [], played: 0 };
	for ( let i = 0; i < CHANNELS; i ++ ) {

		const pan = ctx.createStereoPanner(), g = gain( 0, pan ), echo = gain( 0, send );
		pan.connect( bus );
		pan.connect( echo );
		speaker.channels.push( { gain: g, pan, echo, source: null } );

	}
	for ( const name of loops ) {

		const source = ctx.createBufferSource(), low = ctx.createBiquadFilter(), g = gain( 0 ), pan = ctx.createStereoPanner(), echo = gain( .25, send );
		source.buffer = bank.buffer[ bank.first[ bank.id[ name ] ] ];
		source.loop = true;
		low.type = 'lowpass'; low.frequency.value = 18000; low.Q.value = .4;
		source.connect( low ); low.connect( g ); g.connect( pan ); pan.connect( bus ); pan.connect( echo );
		// Somewhere in the middle, so that three trains do not beat time together.
		source.start( 0, speaker.loops.length * .37 % 1 * source.buffer.duration );
		speaker.loops.push( { gain: g.gain, pan: pan.pan, rate: source.playbackRate, cut: low.frequency, now: Float64Array.of( 0, 0, 1, 18000 ) } );

	}
	return speaker;

}

/** One sound, once. loud: 1 as it was made; pan: -1 left to 1 right; rate: speed and pitch; echo: how much of it the place gives back; delay: seconds. Returns its channel. */
export function play( speaker, id, loud, pan = 0, rate = 1, echo = .2, delay = 0 ) {

	const { bank, ctx, channels, until, loud: was } = speaker, now = ctx.currentTime;
	if ( ! ( loud > .003 ) ) return - 1;
	// A free channel, or else the quietest.
	let c = 0;
	for ( let i = 0; i < CHANNELS; i ++ ) { if ( until[ i ] <= now ) { c = i; break; } if ( was[ i ] < was[ c ] ) c = i; }
	if ( until[ c ] > now && was[ c ] > loud ) return - 1;
	// Never the same version twice in a row.
	const n = bank.count[ id ], v = n > 1 ? bank.last[ id ] = ( bank.last[ id ] + 1 + Math.floor( Math.random() * ( n - 1 ) ) ) % n : 0;
	const buffer = bank.buffer[ bank.first[ id ] + v ], ch = channels[ c ], source = ctx.createBufferSource(), at = now + delay;
	if ( ch.source ) { ch.source.disconnect(); ch.source = null; }
	source.buffer = buffer;
	source.playbackRate.value = rate;
	source.connect( ch.gain );
	ch.gain.gain.cancelScheduledValues( 0 );
	ch.gain.gain.setValueAtTime( loud, now );
	ch.pan.pan.setValueAtTime( Math.max( - 1, Math.min( 1, pan ) ), now );
	ch.echo.gain.setValueAtTime( echo, now );
	source.start( at );
	ch.source = source;
	until[ c ] = at + buffer.duration / rate;
	was[ c ] = loud;
	speaker.played ++;
	return c;

}

/** Let a sound that has not ended fade away. end: `speaker.until` of its channel when it was started, so that nobody fades what has taken its place. */
export function fade( speaker, c, end, seconds ) {

	const { ctx, channels, until } = speaker, now = ctx.currentTime;
	if ( c < 0 || until[ c ] !== end || end <= now ) return;
	channels[ c ].gain.gain.setTargetAtTime( 0, now, seconds / 3 );
	speaker.loud[ c ] = 0;

}

/** Bring something that goes on to where it should be. cut: no tones above this, Hz. */
export function tune( speaker, k, loud, pan = 0, rate = 1, cut = 18000 ) {

	const l = speaker.loops[ k ], { now } = l, t = speaker.ctx.currentTime;
	if ( loud < .0005 ) loud = 0;
	if ( loud === 0 && now[ 0 ] === 0 ) return;
	if ( Math.abs( loud - now[ 0 ] ) > .01 * now[ 0 ] ) { l.gain.setTargetAtTime( loud, t, FOLLOW ); now[ 0 ] = loud; }
	if ( Math.abs( pan - now[ 1 ] ) > .01 ) { l.pan.setTargetAtTime( pan, t, FOLLOW ); now[ 1 ] = pan; }
	if ( Math.abs( rate - now[ 2 ] ) > .002 ) { l.rate.setTargetAtTime( rate, t, FOLLOW ); now[ 2 ] = rate; }
	if ( Math.abs( cut - now[ 3 ] ) > .02 * now[ 3 ] ) { l.cut.setTargetAtTime( cut, t, FOLLOW ); now[ 3 ] = cut; }

}

/** How much echo each of the two places gives. */
export function setRooms( speaker, yard, pipe ) {

	const { wet, rooms, ctx } = speaker;
	if ( Math.abs( yard - wet[ 0 ] ) > .01 ) rooms[ 0 ].gain.setTargetAtTime( wet[ 0 ] = yard, ctx.currentTime, .08 );
	if ( Math.abs( pipe - wet[ 1 ] ) > .01 ) rooms[ 1 ].gain.setTargetAtTime( wet[ 1 ] = pipe, ctx.currentTime, .08 );

}
