// Board: everything one hears of a run. Like the rest of the Board it reads GameData and the people on screen, and never writes to them.
// The sounds themselves are calculated by tools/gen/sound.py, speaker.js plays them. Here is only: what, when, how loud, from where.
import { CRIES } from './cries.js';
import { EVENT, ACT, MODE, STATE } from '../sim/gameData.js';
import { KIND_D, KIND_W, MAX, POWER, POWERS, RUNNER, STRETCH, STRETCHES, THINGS, WATCHMAN } from '../sim/balance.js';
import { ceilingAt } from '../sim/courseLogic.js';
import { stretchAt } from '../sim/routeLogic.js';
import { files } from '../files.js';
import { createSpeaker, fade, loadBank, play, RATE, setRooms, tune } from './speaker.js';

/** How loud, in dB, and how much echo. tools/gen/sound.py makes all of them equally loud, so this is the whole mix. */
const MIX = {
	step_gravel: [ - 9, .20 ], step_wood: [ - 9, .20 ], step_roof: [ - 9, .28 ], boot_gravel: [ - 8, .24 ], boot_roof: [ - 9, .30 ],
	jump_gravel: [ - 7, .20 ], jump_roof: [ - 7, .25 ], land_gravel: [ - 3, .28 ], land_roof: [ - 3, .35 ], slide_gravel: [ - 5, .22 ], slide_roof: [ - 6, .30 ],
	vault: [ - 5, .25 ], stumble: [ 0, .30 ], crash: [ 3, .45 ], thump: [ - 2, .28 ], grab: [ - 2, .20 ], brush: [ - 5, .10 ],
	coin: [ - 13, .12 ], coil: [ - 7, .15 ], magnet: [ - 5, .20 ], sign: [ - 6, .22 ], higher: [ - 9, .20 ], away: [ - 10, .22 ], running_out: [ - 14, .05 ], over: [ - 10, .15 ], record: [ - 6, .30 ],
	whistle: [ - 7, .50 ], whistle_short: [ - 8, .50 ], oi: [ - 1, .45 ], hey: [ - 1, .45 ], horn: [ 2, .55 ],
	far_horn: [ - 21, 0 ], far_hammer: [ - 23, 0 ], far_buffers: [ - 20, 0 ], far_creak: [ - 25, 0 ], chime: [ - 21, .10 ],
	rolling: [ - 3, 0 ], trolley: [ - 7, 0 ], city: [ - 25, 0 ], wind: [ - 17, 0 ], tunnel: [ - 19, 0 ], pull: [ - 21, 0 ]
};
/** What goes on all the time, mostly unheard. One for the traffic in each lane, which is a train or a trolley. */
const LOOPS = [ 'rolling', 'rolling', 'rolling', 'trolley', 'trolley', 'trolley', 'city', 'wind', 'tunnel', 'pull' ], RIDE = 0, CART = 3, CITY = 6, WIND = 7, TUNNEL = 8, PULL = 9;
const FAR = [ 'far_horn', 'far_hammer', 'far_buffers', 'far_creak' ], STATION = new Set( [ 'kestrel', 'halt' ] );
/** Coins picked up one after the other climb a scale, and a long row plays around its last notes, softly. Semitones. ROW: seconds until the next coin starts anew. */
const SCALE = Float64Array.of( - 5, - 3, 0, 2, 4, 7, 9, 12 ), ON = Float64Array.of( 9, 7, 9, 12, 7, 4, 7, 9 ), ROW = .75;
const EARS = 3.2, SPEED_OF_SOUND = 343, HORN = 85, BLINK = .4, WARN = 2;
const TRAIN = Uint8Array.from( THINGS, ( t ) => t.train ? 1 : 0 );
const clamp = ( v, a = 0, b = 1 ) => Math.min( b, Math.max( a, v ) ), dB = ( v ) => 10 ** ( v / 20 );

/** Somebody whose feet are heard. kinds: names of their steps on stone, on wood and on roofs. */
const listenTo = ( who, person, heavy, kinds ) => ( { who, person, heavy, kinds, act: - 1, fall: 0, low: 9, slide: - 1, slideEnds: 0 } );

/** person, chaser: who is seen. on: whether it is wanted. */
export function createSound( person, chaser, on ) {

	return {
		on, bank: null, speaker: null, id: null, mix: null, echo: null,
		me: listenTo( RUNNER, person, 1, [ 'step_gravel', 'step_wood', 'step_roof' ] ), he: listenTo( WATCHMAN, chaser, .85, [ 'boot_gravel', 'boot_gravel', 'boot_roof' ] ),
		heard: 0, serial: - 1, hush: false, asleep: false,
		row: 0, rowAge: 9,							// coins in a row, seconds since the last one
		power: new Float64Array( POWERS.length ),	// as it was in the last picture
		blown: new Uint8Array( 3 ), hornAge: 9,		// the train in this lane has sounded its horn; seconds since any did
		cave: 0, far: 6,							// how much one is inside the hill; seconds to the next sound from afar
		earX: 0, earY: 0, earZ: 0,
		log: null									// for tools: [ seconds, name, loudness ] of everything played
	};

}

/** Fetch the sounds. The game can do without: then there is nothing in it. */
export const fetchSounds = ( rank, pace ) => loadBank( rank, pace ).catch( ( e ) => { console.warn( `No sound: ${e.message}. ${files.advice( 'node tools/setup.mjs sound' )}` ); return null; } );
export function giveSounds( sound, bank ) {

	if ( ! bank ) return;
	const { names } = sound.bank = bank;
	sound.id = sound.bank.id;
	sound.mix = Float64Array.from( names, ( n ) => dB( MIX[ n ]?.[ 0 ] ?? 0 ) );
	sound.echo = Float64Array.from( names, ( n ) => MIX[ n ]?.[ 1 ] ?? 0 );

}

/** Set everything up while there is still a loading screen: it takes some 60 ms, which would be seen later. */
export function readySound( sound, asleep ) {

	if ( ! sound.bank || ! sound.on ) return;
	openSound( sound, new AudioContext( { sampleRate: RATE, latencyHint: 'interactive' } ) );
	if ( sound.asleep = asleep ) sound.speaker.ctx.suspend();

}
/** Browsers only let a page be heard after a key or a click, so this is called from there, as often as anybody likes. */
export function wakeSound( sound ) {

	if ( ! sound.speaker ) readySound( sound, sound.asleep );
	if ( sound.speaker && sound.on && ! sound.asleep && sound.speaker.ctx.state === 'suspended' ) sound.speaker.ctx.resume();

}
export function openSound( sound, ctx ) { sound.speaker = createSpeaker( sound.bank, ctx, LOOPS ); }

/** Hold everything, as in a pause, or go on. */
export function sleepSound( sound, asleep ) {

	sound.asleep = asleep;
	const ctx = sound.speaker?.ctx;
	if ( ! ctx || ! sound.on ) return;
	if ( asleep ) ctx.suspend(); else ctx.resume();

}

/** Sound on or off. */
export function switchSound( sound, on ) {

	sound.on = on;
	if ( on ) wakeSound( sound );
	const s = sound.speaker;
	if ( ! s ) return;
	s.out.gain.setTargetAtTime( on ? 1 : 0, s.ctx.currentTime, .02 );
	if ( ! on ) setTimeout( () => { if ( ! sound.on ) s.ctx.suspend(); }, 150 );

}

/** A new run: nothing of the last one is waited for any more. */
export function clearSound( sound, gd ) {

	const { me, he } = sound;
	for ( const w of [ me, he ] ) { w.act = - 1; w.fall = 0; w.low = 9; w.slide = - 1; }
	sound.heard = gd.eventHead;
	sound.serial = - 1;
	sound.row = 0; sound.rowAge = 9;
	sound.power.fill( 0 );
	sound.blown.fill( 0 );

}

/** One sound at a place on the line, or, without one, simply in the middle. */
function at( sound, name, loud, x, y, z, rate = 1, delay = 0 ) {

	const { speaker, id, mix, echo, log } = sound, i = id[ name ];
	let pan = 0, near = 1;
	if ( x !== undefined ) {

		const dx = x - sound.earX, dz = z - sound.earZ, d = Math.hypot( dx, y + 1 - sound.earY, dz );
		near = 1 / ( 1 + ( Math.max( 0, d - 3.4 ) / 6 ) ** 1.4 );
		pan = dx / ( d + 1.2 ) * .85;

	}
	const l = loud * near * mix[ i ];
	if ( log ) log.push( [ speaker.ctx.currentTime + delay, name, l ] );
	return play( speaker, i, l, pan, rate, echo[ i ] * ( 1 + 1.6 * sound.cave ), delay );

}
/** A little different every time. */
const vary = ( much ) => 1 + ( Math.random() * 2 - 1 ) * much;

/** Feet, clothes and falls of one person, taken from what their body does. */
function watch( sound, gd, w ) {

	const v = gd.view, i = w.who, { rig, motion, group } = w.person, act = v.act[ i ], was = w.act, x = v.x[ i ], y = v.y[ i ], z = v.z[ i ], speed = Math.hypot( v.vx[ i ], v.vz[ i ] ), fast = clamp( speed / 16, 0, 1.15 ), h = w.heavy;
	// Stones, the boards of a stack of sleepers, or the roof of a wagon and the ramp up to it.
	const ground = v.ground[ i ], roof = ground > .3 && ! ( ground > .6 && ground < .85 ), on = roof ? 2 : ground > .3 ? 1 : 0, kind = roof ? '_roof' : '_gravel', low = w.heavy < 1 ? .93 : 1;
	// Down and off again between two pictures.
	const again = was === ACT.AIR && act === ACT.AIR && w.fall > 2.5 && v.vy[ i ] > 2;
	if ( was >= 0 ) {

		if ( act === ACT.AIR && ( was !== ACT.AIR || again ) && v.vy[ i ] > 2 ) at( sound, 'jump' + kind, h * ( .75 + .3 * fast ), x, ground, z, low * vary( .05 ) );
		if ( was === ACT.AIR && ( act !== ACT.AIR || again ) && w.fall > 2.5 ) at( sound, 'land' + kind, h * clamp( w.fall / 11, .35, 1.35 ), x, ground, z, low * vary( .05 ) * ( 1.08 - .012 * w.fall ) );
		if ( act === ACT.SLIDE && was !== ACT.SLIDE ) { w.slide = at( sound, 'slide' + kind, h * ( .6 + .4 * fast ), x, ground, z, low * vary( .06 ) ); w.slideEnds = w.slide < 0 ? 0 : sound.speaker.until[ w.slide ]; }
		if ( was === ACT.SLIDE && act !== ACT.SLIDE ) { fade( sound.speaker, w.slide, w.slideEnds, .12 ); w.slide = - 1; }
		if ( act === ACT.VAULT && was !== ACT.VAULT ) at( sound, 'vault', h, x, y, z, low * vary( .05 ), .10 );
		if ( was === ACT.VAULT && act !== ACT.VAULT ) at( sound, 'land' + kind, h * .5, x, ground, z, low * vary( .05 ) );
		if ( act === ACT.STUMBLE && was !== ACT.STUMBLE ) at( sound, 'stumble', h, x, ground, z, low * vary( .05 ) );
		if ( act === ACT.CRASH && was !== ACT.CRASH ) at( sound, 'crash', h, x, y, z, low * vary( .04 ) );
		if ( motion.contact >= 0 && speed > .8 && act !== ACT.SLIDE ) {

			// Changing track, the outer foot has to push harder.
			const loud = h * ( .42 + .62 * fast + .35 * clamp( Math.abs( v.vx[ i ] ) / 14 ) ) * ( act === ACT.STUMBLE ? 1.25 : 1 ), l = motion.legs.at[ motion.contact ];
			at( sound, w.kinds[ on ], loud * vary( .12 ), l[ 0 ], ground, l[ 2 ], low * vary( .07 ) );

		}

	}
	// A body coming down full length.
	const down = act >= ACT.FALL && act !== ACT.RISE && act !== ACT.CAUGHT ? rig.P[ rig.id.pelvis * 3 + 1 ] + group.position.y - ground : 9;
	if ( was >= 0 && down < .30 && w.low >= .30 && w.low < 9 ) at( sound, 'thump', h, x, ground, z, vary( .05 ) );
	w.low = down;
	w.fall = act === ACT.AIR ? Math.max( was === ACT.AIR && ! again ? w.fall : 0, - v.vy[ i ] ) : 0;
	w.act = act;

}

/** What the rules have written down since the last picture. */
function tell( sound, gd ) {

	const he = gd.view, hx = he.x[ WATCHMAN ], hy = he.y[ WATCHMAN ], hz = he.z[ WATCHMAN ];
	for ( ; sound.heard < gd.eventHead; sound.heard ++ ) {

		const i = sound.heard & MAX.events - 1, value = gd.eventValue[ i ];
		switch ( gd.eventKind[ i ] ) {

			case EVENT.START: { const c = CRIES[ EVENT.START ]; at( sound, c.cry, 1, hx, hy + 1, hz, 1, c.at ); at( sound, c.blow, 1, hx, hy + 1, hz, 1, c.then ); break; }
			case EVENT.STUMBLE: { const c = CRIES[ EVENT.STUMBLE ]; at( sound, c.cry, 1, hx, hy + 1, hz, vary( .03 ), c.at ); at( sound, c.blow, .9, hx, hy + 1, hz, vary( .02 ), c.then ); break; }
			case EVENT.CAUGHT: at( sound, 'grab', 1 ); break;
			case EVENT.AWAY: at( sound, 'away', 1 ); break;
			case EVENT.JUMP: if ( gd.power[ POWER.SPRING ] > 0 ) at( sound, 'coil', 1, undefined, 0, 0, vary( .04 ) ); break;
			case EVENT.NEAR: at( sound, 'brush', 1, undefined, 0, 0, vary( .08 ) ); break;
			case EVENT.FLOW: at( sound, 'higher', 1, undefined, 0, 0, 2 ** ( ( value - 2 ) / 12 ) ); break;
			case EVENT.POWER: at( sound, POWERS[ value ].name === 'magnet' ? 'magnet' : POWERS[ value ].name === 'spring_boots' ? 'coil' : 'sign', 1.1 ); at( sound, 'higher', .7 ); break;
			case EVENT.COIN:
				sound.row = sound.rowAge < ROW ? sound.row + 1 : 0;
				sound.rowAge = 0;
				if ( sound.row < SCALE.length ) at( sound, 'coin', 1, undefined, 0, 0, 2 ** ( SCALE[ sound.row ] / 12 ) );
				else at( sound, 'coin', .55, undefined, 0, 0, 2 ** ( ON[ sound.row % ON.length ] / 12 ) );

		}

	}

}

/** Trains and trolleys on the move: thunder that opens up as they come near, higher before they pass and lower after. */
function traffic( sound, gd, s, dt ) {

	const { movers, moverCount, thingKind, thingX, thingZ, thingV, thingWake, view } = gd, own = - view.vz[ RUNNER ];
	sound.hornAge += dt;
	for ( let lane = 0; lane < 3; lane ++ ) {

		// The nearest part of what moves in this lane.
		let best = 1e9, dx = 0, dz = 0, v = 0, train = 0, ahead = 1e9;
		for ( let j = 0; j < moverCount; j ++ ) {

			const i = movers[ j ], x = thingX[ i ], k = thingKind[ i ];
			if ( k < 0 || ( x < - 1 ? 0 : x > 1 ? 2 : 1 ) !== lane || s <= thingWake[ i ] ) continue;
			const along = thingZ[ i ] - sound.earZ, z = Math.sign( along ) * Math.max( 0, Math.abs( along ) - KIND_D[ k ] ), a = Math.sign( x - sound.earX ) * Math.max( 0, Math.abs( x - sound.earX ) - KIND_W[ k ] ), d = Math.hypot( a, z, sound.earY > 5 ? sound.earY - 4 : 0 );
			if ( along < 0 ) ahead = Math.min( ahead, - z );
			if ( d < best ) { best = d; dx = a; dz = z; v = thingV[ i ]; train = TRAIN[ k ]; }

		}
		const there = best < 170, d = best, loud = there ? 1 / ( 1 + ( d / ( train ? 6.5 : 4 ) ) ** 1.6 ) : 0;
		// Towards the ears is positive.
		const closing = there && d > .5 ? ( v + own ) * - dz / d : 0, rate = clamp( v / ( train ? 13 : 3 ), .72, 1.25 ) / ( 1 - clamp( closing, - 60, 60 ) / SPEED_OF_SOUND ), pan = dx / ( d + 1.5 ) * .8, cut = 500 + 15000 / ( 1 + ( d / 11 ) ** 1.5 );
		tune( sound.speaker, RIDE + lane, train ? loud * sound.mix[ sound.id.rolling ] : 0, pan, train ? rate : 1, cut );
		tune( sound.speaker, CART + lane, train ? 0 : loud * sound.mix[ sound.id.trolley ], pan, train ? 1 : rate, cut );
		if ( ! train || ahead > 150 ) sound.blown[ lane ] = 0;
		else if ( ! sound.blown[ lane ] && ahead < HORN && ahead > 12 && sound.hornAge > 2.5 && gd.state === STATE.RUN ) {

			sound.blown[ lane ] = 1;
			sound.hornAge = 0;
			at( sound, 'horn', 1 / ( 1 + ( ahead / 60 ) ** 1.5 ), undefined, 0, 0, ( .94 + .05 * lane ) / ( 1 - ( v + own ) / SPEED_OF_SOUND ) );

		}

	}

}

/** The place: the city behind the walls, the tunnel, air rushing past, and now and then something a few streets away. */
function surroundings( sound, gd, s, dt ) {

	const { speaker, mix, id } = sound, v = gd.view, room = ceilingAt( gd, s ), speed = Math.hypot( v.vz[ RUNNER ], v.vy[ RUNNER ] ) / 17, high = clamp( v.y[ RUNNER ] / 4 );
	sound.cave += ( ( room < 7 ? 1 : room < 8 ? .3 : 0 ) - sound.cave ) * ( 1 - Math.exp( - dt * 5 ) );
	const { cave } = sound;
	setRooms( speaker, 1 - .85 * cave, cave * 1.15 );
	tune( speaker, CITY, mix[ id.city ] * ( 1 - .88 * cave ) * ( 1 + .3 * high ), 0, 1, 18000 - 16500 * cave );
	tune( speaker, TUNNEL, mix[ id.tunnel ] * Math.max( 0, cave - .3 ) / .7 );
	tune( speaker, WIND, mix[ id.wind ] * clamp( speed ) ** 1.6 * ( 1 + .45 * high ), 0, .85 + .25 * clamp( speed, 0, 1.4 ) );
	tune( speaker, PULL, gd.power[ POWER.MAGNET ] > 0 ? mix[ id.pull ] : 0, .15 );
	if ( ( sound.far -= dt ) > 0 ) return;
	sound.far = 8 + 14 * Math.random();
	if ( cave > .2 ) return;
	const station = STATION.has( STRETCHES[ stretchAt( gd, Math.max( 0, Math.floor( s / STRETCH ) ) ) ] ) && Math.random() < .6;
	at( sound, station ? 'chime' : FAR[ Math.floor( Math.random() * FAR.length ) ], .7 + .5 * Math.random(), undefined, 0, 0, vary( .06 ) );

}

/** Power-ups that are about to end tick with the blinking of their timer. */
function timers( sound, gd ) {

	for ( let i = 0; i < POWERS.length; i ++ ) {

		const left = gd.power[ i ], was = sound.power[ i ];
		if ( gd.state === STATE.RUN && was > 0 && left < was ) {

			if ( left <= 0 ) at( sound, 'over', 1 );
			else if ( left < WARN && Math.ceil( left / BLINK ) !== Math.ceil( Math.min( was, WARN + 1e-6 ) / BLINK ) ) at( sound, 'running_out', 1 );

		}
		sound.power[ i ] = left;

	}

}

/** After everybody has been moved. shift: how far the line is moved to be drawn. */
export function updateSound( sound, gd, dt, shift, camera ) {

	if ( ! sound.speaker || sound.hush || ! sound.on ) { sound.heard = gd.eventHead; sound.me.act = sound.he.act = - 1; sound.power.set( gd.power ); return; }
	const s = - gd.view.z[ RUNNER ], { me, he } = sound;
	// The ears are between the camera and the runner.
	sound.earX = camera.position.x; sound.earY = camera.position.y; sound.earZ = camera.position.z - shift - EARS;
	sound.rowAge += dt;
	watch( sound, gd, me );
	if ( gd.chaseMode === MODE.AWAY ) he.act = - 1;
	else { if ( sound.serial !== gd.chaseSerial ) { he.act = - 1; sound.serial = gd.chaseSerial; } watch( sound, gd, he ); }
	tell( sound, gd );
	timers( sound, gd );
	traffic( sound, gd, s, dt );
	surroundings( sound, gd, s, dt );

}

/** The best run yet. */
export function cheer( sound ) { if ( sound.speaker && sound.on ) at( sound, 'record', 1 ); }
