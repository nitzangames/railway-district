// Joins the filmed shots and the sound to finished films: node tools/trailer/join.mjs [--slot=0]     -> shots/trailer/railway-district-trailer.<size>.mp4
// The picture is not encoded again: every shot begins with a complete picture, so they can be put one behind the other as they are.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import { AudioSampleSource, BufferTarget, EncodedAudioPacketSource, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output } from 'mediabunny';
import { SHOTS } from './shots.js';
const D = 'shots/trailer/', films = SHOTS.map( ( s ) => JSON.parse( fs.readFileSync( `${D}${s.id}.film`, 'utf8' ) ) );
const b = await puppeteer.launch( { executablePath: process.env.CHROME || 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', headless: true, protocolTimeout: 100000 } );
let sound;
try {

	const p = await b.newPage();
	await p.goto( 'http://localhost:5199/package.json' );		// any page of ours: the encoder is only there on a local or secure one
	sound = await p.evaluate( async ( wav ) => {

		const d = Uint8Array.from( atob( wav ), ( c ) => c.charCodeAt( 0 ) ), pcm = new Int16Array( d.buffer, 44, ( d.length - 44 ) >> 1 ), n = pcm.length / 2, out = [];
		let config = null;
		const want = [ 'mp4a.40.2', 'opus' ].map( ( codec ) => ( { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 } ) );
		const use = ( await Promise.all( want.map( async ( c ) => ( await AudioEncoder.isConfigSupported( c ) ).supported && c ) ) ).find( Boolean );
		const e = new AudioEncoder( { error: ( x ) => { throw x; }, output: ( c, meta ) => {

			if ( meta?.decoderConfig ) { const x = meta.decoderConfig; config = { codec: x.codec, sampleRate: x.sampleRate, numberOfChannels: x.numberOfChannels, description: x.description && [ ...new Uint8Array( ArrayBuffer.isView( x.description ) ? x.description.buffer.slice( x.description.byteOffset, x.description.byteOffset + x.description.byteLength ) : x.description ) ] }; }
			const q = new Uint8Array( c.byteLength );
			c.copyTo( q );
			out.push( [ c.timestamp, c.duration, btoa( String.fromCharCode( ...q ) ) ] );

		} } );
		e.configure( use );
		for ( let i = 0; i < n; i += 4800 ) { const m = Math.min( 4800, n - i ), a = new AudioData( { format: 's16', sampleRate: 48000, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round( i / .048 ), data: pcm.slice( i * 2, ( i + m ) * 2 ) } ); e.encode( a ); a.close(); }
		await e.flush();
		return { config, out, codec: use.codec };

	}, fs.readFileSync( D + 'sound.wav' ).toString( 'base64' ) );

} finally { await b.close(); }
const bytes = ( s ) => new Uint8Array( Buffer.from( s, 'base64' ) );
for ( const size of Object.keys( films[ 0 ].video ) ) {

	const out = new Output( { format: new Mp4OutputFormat( { fastStart: 'in-memory' } ), target: new BufferTarget() } );
	const same = new Set( films.map( ( f ) => f.config[ size ].description ) );
	if ( same.size > 1 ) throw new Error( `The shots were not encoded alike (${size}). Film them all again.` );
	const v = new EncodedVideoPacketSource( 'avc' ), a = new EncodedAudioPacketSource( sound.codec === 'opus' ? 'opus' : 'aac' );
	out.addVideoTrack( v, { frameRate: 60 } );
	out.addAudioTrack( a );
	await out.start();
	const vc = { ...films[ 0 ].config[ size ], description: bytes( films[ 0 ].config[ size ].description ) }, ac = { ...sound.config, description: sound.config.description && Uint8Array.from( sound.config.description ) };
	let f = 0, s = 0;
	for ( const film of films ) for ( const [ key, data ] of film.video[ size ] ) {

		await v.add( new EncodedPacket( bytes( data ), key ? 'key' : 'delta', f / 60, 1 / 60 ), { decoderConfig: vc } );
		f ++;
		for ( ; s < sound.out.length && sound.out[ s ][ 0 ] / 1e6 < f / 60; s ++ ) await a.add( new EncodedPacket( bytes( sound.out[ s ][ 2 ] ), 'key', Math.max( 0, sound.out[ s ][ 0 ] / 1e6 ), sound.out[ s ][ 1 ] / 1e6 ), { decoderConfig: ac } );

	}
	await out.finalize();
	const name = `${D}railway-district-trailer.${size}.mp4`;
	fs.writeFileSync( name, Buffer.from( out.target.buffer ) );
	console.log( `${name}: ${( f / 60 ).toFixed( 1 )} s, ${( out.target.buffer.byteLength / 1e6 ).toFixed( 1 )} MB, sound ${sound.codec}` );

}
