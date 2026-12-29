// What a run sounds like, without ears: plays whole runs through the real mixer faster than life, writes them to shots/sound_<seed>.wav and measures them.
// node tools/check-sound.mjs [--url=http://localhost:5199/] [--seconds=34] [--slot=0] [seed ...]
// Every line is played twice: from the start, and from just before the first tunnel.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { EVENT } from '../src/sim/gameData.js';
const arg = ( n, d ) => process.argv.find( ( a ) => a.startsWith( `--${n}=` ) )?.slice( n.length + 3 ) ?? d, seeds = process.argv.slice( 2 ).filter( ( a ) => /^\d+$/.test( a ) ).map( Number );
const url = arg( 'url', 'http://localhost:5199/' ), seconds = + arg( 'seconds', 34 ), RATE = 44100, bad = [];
const expect = ( ok, text ) => { console.log( ok ? 'ok  ' : 'FAIL', text ); if ( ! ok ) bad.push( text ); };
const dB = ( v ) => 20 * Math.log10( v + 1e-9 );

// ---------------------------------------------------------------- the files: does what goes round go round without a click?
const index = JSON.parse( fs.readFileSync( 'public/gen/sound.json' ) ), all = new Int16Array( fs.readFileSync( 'public/gen/sound.bin' ).buffer.slice( 0 ) );
for ( const [ name, { channels, kind, parts } ] of Object.entries( index ) ) if ( kind === 'loop' ) {

	const [ at, n ] = parts[ 0 ], steps = [];
	for ( let i = 1; i < n; i ++ ) steps.push( Math.abs( all[ at + i * channels ] - all[ at + ( i - 1 ) * channels ] ) );
	const seam = Math.abs( all[ at ] - all[ at + ( n - 1 ) * channels ] ), usual = steps.sort( ( a, b ) => a - b )[ Math.floor( steps.length * .995 ) ];
	expect( seam <= usual, `${name} goes round without a click: ${seam} where up to ${usual} is usual` );

}

// ---------------------------------------------------------------- measuring
/** Mean power as it is heard (the K curve of ITU-R BS.1770), per tenth of a second. */
function power( channels ) {

	const n = Math.floor( channels[ 0 ].length / ( RATE / 10 ) ), out = new Float64Array( n ), filters = [ [ 1.53084, - 2.65098, 1.16917, - 1.66365, .71260 ], [ 1, - 2, 1, - 1.98917, .98920 ] ];
	for ( const x of channels ) {

		let y = Float64Array.from( x );
		for ( const [ b0, b1, b2, a1, a2 ] of filters ) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; y = y.map( ( v ) => { const r = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = r; return r; } ); }
		for ( let i = 0; i < n; i ++ ) { let s = 0; for ( let k = i * RATE / 10, e = k + RATE / 10; k < e; k ++ ) s += y[ k ] ** 2; out[ i ] += s / ( RATE / 10 ); }

	}
	return out;

}
const mean = ( a ) => a.reduce( ( s, v ) => s + v, 0 ) / Math.max( 1, a.length ), LU = ( p ) => - .691 + 10 * Math.log10( p + 1e-12 );
function wav( path, l, r ) {

	const b = Buffer.alloc( 44 + l.length * 4 ), put = ( v, i ) => b.writeInt16LE( Math.round( Math.max( - 1, Math.min( 1, v ) ) * 32767 ), i );
	b.write( 'RIFF', 0 ); b.writeUInt32LE( 36 + l.length * 4, 4 ); b.write( 'WAVEfmt ', 8 ); b.writeUInt32LE( 16, 16 ); b.writeUInt16LE( 1, 20 ); b.writeUInt16LE( 2, 22 ); b.writeUInt32LE( RATE, 24 ); b.writeUInt32LE( RATE * 4, 28 ); b.writeUInt16LE( 4, 32 ); b.writeUInt16LE( 16, 34 ); b.write( 'data', 36 ); b.writeUInt32LE( l.length * 4, 40 );
	for ( let i = 0; i < l.length; i ++ ) { put( l[ i ], 44 + i * 4 ); put( r[ i ], 46 + i * 4 ); }
	fs.writeFileSync( path, b );

}

// ---------------------------------------------------------------- runs
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, userDataDir: `shots/.chrome${arg( 'slot', 0 )}`, defaultViewport: { width: 640, height: 360 }, protocolTimeout: 110000, args: [ '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required' ] } );
const p = await b.newPage();
p.on( 'pageerror', ( e ) => bad.push( 'error: ' + e.message ) );
p.on( 'console', ( m ) => /error|warn/.test( m.type() ) && ! /favicon/.test( m.location()?.url ?? '' ) && bad.push( m.type() + ': ' + m.text().slice( 0, 240 ) ) );
try {

	await p.goto( `${url}?auto&sound&w=640&h=360` );
	await p.waitForFunction( () => window.app, { timeout: 70000 } );
	for ( const seed of seeds.length ? seeds : [ 3, 8 ] ) for ( const place of [ 'start', 'tunnel' ] ) {

		const t0 = Date.now(), run = await p.evaluate( async ( seed, place, seconds, RATE ) => {

			const { gd, sound } = app, STEP = 1 / 60, events = [], feet = [], loops = [];
			sound.on = true;
			app.setCamera( `run:0,${seed}` );
			// Tunnels are the stretches of that name; a stretch is 72 m.
			let to = 1; while ( app.stretch( to ) !== 'tunnel' && to < 60 ) to ++;
			if ( place === 'tunnel' ) app.setCamera( `run:${to * 72 - 90},${seed}` );
			const ctx = new OfflineAudioContext( 2, seconds * RATE, RATE );
			app.openSound( ctx );
			sound.log = [];
			let seen = gd.eventHead, n = 0, cost = 0, ended = 0, busy = 0;
			// The pilot runs for a while, then somebody who presses anything. That ends in a stumble, a crash or a grab.
			let dice = seed; const clumsy = () => { if ( n % 42 === 0 ) { dice = dice * 16807 % 2147483647; app.press( 1 + dice % 4 ); } };
			const turn = () => {

				const t = ctx.currentTime;
				if ( n === 30 ) app.go();
				if ( n === Math.floor( seconds * .45 * 60 ) ) app.play( clumsy );
				const before = sound.log.length, t1 = performance.now();
				app.step( STEP );
				cost += performance.now() - t1;
				for ( ; seen < gd.eventHead; seen ++ ) events.push( [ t, gd.eventKind[ seen & 63 ], gd.eventValue[ seen & 63 ] ] );
				for ( const person of [ app.person, app.chaser.person ] ) if ( person.motion.contact >= 0 ) feet.push( t );
				if ( gd.state === 2 && ! ended ) ended = t;
				busy = Math.max( busy, sound.speaker.until.reduce( ( s, u ) => s + ( u > t ), 0 ) );
				if ( n % 6 === 0 ) loops.push( sound.speaker.loops.map( ( l ) => + l.now[ 0 ].toFixed( 3 ) ) );
				n ++;
				if ( ( n + 1 ) * STEP < seconds ) ctx.suspend( n * STEP ).then( next );

			}, next = () => { turn(); ctx.resume(); };
			ctx.suspend( 0 ).then( next );
			const made = await ctx.startRendering(), pack = ( x ) => { const u = new Uint8Array( x.buffer, x.byteOffset, x.byteLength ); let s = ''; for ( let i = 0; i < u.length; i += 32768 ) s += String.fromCharCode.apply( null, u.subarray( i, i + 32768 ) ); return btoa( s ); };
			const log = sound.log;
			sound.speaker = null; sound.log = null;
			return { l: pack( made.getChannelData( 0 ) ), r: pack( made.getChannelData( 1 ) ), log, events, feet, loops, ended, busy, cost: cost / n, metres: app.distance() };

		}, seed, place, seconds, RATE );
		const [ l, r ] = [ run.l, run.r ].map( ( s ) => { const u = Buffer.from( s, 'base64' ); return new Float32Array( u.buffer.slice( u.byteOffset, u.byteOffset + u.length ) ); } );
		wav( `shots/sound_${seed}_${place}.wav`, l, r );
		fs.writeFileSync( `shots/sound_${seed}_${place}.json`, JSON.stringify( { ...run, l: 0, r: 0 } ) );
		let peak = 0, odd = 0;
		for ( const x of [ l, r ] ) for ( const v of x ) { if ( ! Number.isFinite( v ) ) odd ++; peak = Math.max( peak, Math.abs( v ) ); }
		const tenth = power( [ l, r ] ), during = tenth.slice( 10, Math.floor( run.ended * 10 ) || undefined ), loud = LU( mean( during ) );
		console.log( `--- line ${seed} from the ${place}: ${Math.round( run.metres )} m, run ends after ${run.ended.toFixed( 1 )} s, ${run.log.length} sounds, at most ${run.busy} at once, rendered in ${( ( Date.now() - t0 ) / 1000 ).toFixed( 1 )} s` );
		const how = {};
		for ( const [ , name, v ] of run.log ) { const h = how[ name ] ??= [ 0, 0 ]; h[ 0 ] ++; h[ 1 ] = Math.max( h[ 1 ], v ); }
		console.log( '    ', Object.entries( how ).sort( ( a, b ) => b[ 1 ][ 0 ] - a[ 1 ][ 0 ] ).map( ( [ n, h ] ) => `${n} ${h[ 0 ]} (${dB( h[ 1 ] ).toFixed( 0 )})` ).join( ', ' ) );
		expect( odd === 0, 'nothing but numbers' );
		expect( peak < 1, `never cut off: highest point ${peak.toFixed( 2 )}` );
		expect( loud > - 25 && loud < - 15, `as loud as other games: ${loud.toFixed( 1 )} LUFS (aim -25 to -15)` );
		// Whatever happens is heard at once.
		const MEANS = { [ EVENT.START ]: 'oi', [ EVENT.STUMBLE ]: 'hey', [ EVENT.CAUGHT ]: 'grab', [ EVENT.AWAY ]: 'away', [ EVENT.NEAR ]: 'brush', [ EVENT.COIN ]: 'coin', [ EVENT.CRASH ]: 'crash|grab', [ EVENT.JUMP ]: 'jump_gravel|jump_roof', [ EVENT.SLIDE ]: 'slide_gravel|slide_roof', [ EVENT.VAULT ]: 'vault', [ EVENT.POWER ]: 'magnet|coil|sign' };
		const kinds = Object.fromEntries( Object.entries( EVENT ).map( ( [ k, v ] ) => [ v, k ] ) ), missed = {}, count = {};
		// (What is pressed in the very instant of a crash is drowned by it.)
		const lost = ( t, kind ) => kind !== EVENT.CRASH && run.events.some( ( [ u, k ] ) => k === EVENT.CRASH && Math.abs( u - t ) < .01 );
		for ( const [ t, kind ] of run.events ) if ( MEANS[ kind ] && ( kind === EVENT.CAUGHT || ! lost( t, kind ) ) ) { const names = MEANS[ kind ].split( '|' ), ok = run.log.some( ( [ u, name ] ) => names.includes( name ) && u >= t - .07 && u <= t + .45 ); count[ kinds[ kind ] ] = ( count[ kinds[ kind ] ] ?? 0 ) + 1; if ( ! ok ) missed[ kinds[ kind ] ] = ( missed[ kinds[ kind ] ] ?? 0 ) + 1; }
		expect( ! Object.keys( missed ).length, `every event is heard: ${JSON.stringify( count )}${Object.keys( missed ).length ? ', missed ' + JSON.stringify( missed ) : ''}` );
		const steps = run.log.filter( ( [ , n ] ) => /^(step|boot)/.test( n ) ).length;
		expect( steps > run.feet.length * .7 && steps <= run.feet.length, `steps are heard: ${steps} of ${run.feet.length} times a foot came down (not while sliding or standing)` );
		expect( run.busy < 26, 'there is always a free channel' );
		// (A train may still come by.)
		const after = Array.from( { length: Math.max( 0, tenth.length - Math.ceil( run.ended * 10 ) - 25 ) }, ( _, i ) => LU( mean( tenth.slice( - 15 - i, tenth.length - i ) ) ) ), rest = Math.min( ...after );
		console.log( `     loudness each second: ${Array.from( { length: Math.floor( tenth.length / 10 ) }, ( _, i ) => Math.round( LU( mean( tenth.slice( i * 10, i * 10 + 10 ) ) ) ) ).join( ' ' )}` );
		if ( run.ended && run.ended < seconds - 6 ) expect( rest < loud - 5 && rest > - 50, `only the place is heard when it is over: ${rest.toFixed( 1 )} LUFS` );
		console.log( `     one turn of the loop took ${run.cost.toFixed( 2 )} ms with sound` );

	}

} catch ( e ) { bad.push( e.message ); }
if ( bad.length ) console.log( 'PROBLEMS', [ ...new Set( bad ) ].slice( 0, 10 ) ); else console.log( 'sound fine' );
await b.close(); process.exit( bad.length ? 1 : 0 );
