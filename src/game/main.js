// The Game: owns Balance (sim/balance.js), GameData and MetaData, and runs the one loop: read input, let the rules work on the data, show the data.
import { createLoading } from '../loading.js';
import { createEngine, Q, RANK } from '../engine.js';
import { AT_ONCE, LIGHTER, PHONE } from '../phone.js';
import { PICKUP_SURFACES } from '../render/materials.js';
import { SLOTS, updateLine } from '../world/line.js';
import { createNursery } from '../world/nursery.js';
import { everyLevel, showBlock } from '../world/world.js';
import { inTurn } from '../render/inTurn.js';
import { createPulse } from '../render/pulse.js';
import { loadPerson, PERSON_SURFACES } from '../character/person.js';
import { allocateGameData, STATE } from '../sim/gameData.js';
import { START, STRETCHES } from '../sim/balance.js';
import { distance, pressKey, resetGame, score, startRun, trip, updateGame } from '../sim/gameLogic.js';
import { stretchAt } from '../sim/routeLogic.js';
import { pilot } from '../sim/pilot.js';
import { BOARD_ASSETS, clearBoard, createBoard, showAll, tellBoard, updateBoard } from './board.js';
import { ANY_KEY, createInput, GO, PAUSE, pollPads, SOUND, TAP } from './input.js';
import { createFit } from './fit.js';
import { createLeaderboard } from './leaderboard.js';
import { cheer, clearSound, createSound, fetchSounds, giveSounds, openSound, readySound, sleepSound, switchSound, updateSound, wakeSound } from './sound.js';
import { keepRun, keepSound, loadMetaData } from './metaData.js';

const auto = Q.has( 'auto' ), fixed = Q.has( 'w' ), loading = createLoading( ! auto, PHONE, PHONE && ! LIGHTER ? () => { const u = new URL( location.href ); u.searchParams.set( 'lighter', '1' ); location.replace( u ); } : null );
const fit = createFit( () => engine.resize() );
// Phones download only what the scene is built from before they build it. The light and the sound come while the shaders are being made, and the title
// screen waits for no more of them than it shows. What is left of the work with the sound is done a few milliseconds at a time.
const late = PHONE && ! auto;
let tuning = false, since = 0;
const pace = () => performance.now() - since < 6 ? null : ( tuning = true, new Promise( ( r ) => setTimeout( () => { since = performance.now(); r(); } ) ) );
const sounds = ! auto || Q.has( 'sound' ) ? fetchSounds( RANK.SOUND, late ? pace : null ).finally( () => { tuning = false; } ) : null;
const [ engine, runner, watchman ] = await Promise.all( [
	createEngine( { loading, names: BOARD_ASSETS, volume: SLOTS, order: late ? [ ...new Set( START ) ].map( ( k ) => STRETCHES[ k ] ) : null, surfaces: [ ...new Set( [ ...PERSON_SURFACES, ...PICKUP_SURFACES ] ) ], features: { haze: [ 140, 285 ], air: Q.get( 'dust' ) !== '0' }, size: () => fixed ? [ + Q.get( 'w' ), + Q.get( 'h' ) ] : fit.size() } ),
	loadPerson( Q.get( 'person' ) || undefined, ! Q.has( 'full' ) ),
	loadPerson( 'watchman', ! Q.has( 'full' ) )
] );
const { camera, pipe, world, M, renderer } = engine;
world.trim = 26;
// The next stretch of line is put down 288 m ahead of the runner. By then everything has dissolved.
if ( Q.get( 'horizon' ) !== '0' ) M.env.horizon.value.set( 226, 284 );
const newSeed = () => + Q.get( 'seed' ) || 1 + Math.floor( Math.random() * 1e6 );

const gd = allocateGameData(), md = loadMetaData();
resetGame( gd, newSeed() );
const board = createBoard( engine, gd, runner, watchman, ! auto || Q.has( 'hud' ) ), { hud, line, cam } = board;
const sound = createSound( board.person, board.chaser.person, md.sound );
let time = 0, over = 0, paused = false, kept = false, playing = null;		// seconds on the clock, and since the run ended; numbers of this run are kept; who plays, if nobody does
// Runs played by the pilot, or on a line somebody picked, don't count.
const leaders = auto ? null : createLeaderboard(), honest = () => ! playing && ! Q.has( 'seed' );
let asked = 0;
/** Show what the leaderboard answers, unless something else was asked in the meantime. */
async function ask( question, waiting, failed ) {

	const n = ++ asked;
	hud.board( waiting );
	const answer = await question;
	if ( n === asked ) hud.board( answer ?? failed );

}
const unasked = () => { asked ++; hud.board( null ); };

/** Back to the start with a new line. */
function reset( seed = newSeed() ) {

	resetGame( gd, seed );
	clearBoard( board, gd );
	clearSound( sound, gd );
	over = 0;
	kept = false;
	updateBoard( board, gd, 0, time );
	pipe.cut();
	hud.show( 'title', md );

}

/** One turn of the loop, without drawing. */
function step( dt ) {

	time += dt;
	if ( paused ) return;
	playing?.( gd );
	updateGame( gd, dt );
	tellBoard( board, gd );
	if ( gd.state === STATE.OVER && ( over += dt ) > ( gd.caught ? 2.4 : 1.7 ) ) finish();
	updateBoard( board, gd, dt, time );
	updateSound( sound, gd, dt, line.shift, camera );

}

/** Once for every run, also when the next one is started before the numbers are up. */
function finish() {

	if ( kept ) return;
	kept = true;
	const points = score( gd ), metres = Math.floor( distance( gd ) ), record = keepRun( md, points, gd.coins );
	if ( record && honest() ) cheer( sound );
	if ( leaders && points > 0 && honest() ) ask( leaders.send( points, { distance: metres, coins: gd.coins } ), 'Adding your run…', 'It can’t be reached right now, so this run isn’t on it.' );
	hud.show( 'over', { score: points, record, caught: gd.caught, best: md.best, purse: md.purse, coins: gd.coins, distance: metres } );

}

/** Space, Enter or a tap: what it means depends on where we are. False if it means nothing here. */
function go() {

	if ( paused ) { paused = false; sleepSound( sound, false ); hud.show( 'play' ); return true; }
	if ( gd.state === STATE.READY ) { unasked(); startRun( gd ); hud.show( 'play' ); return true; }
	// (Somebody who swipes for their life has to see first that it is over.)
	if ( gd.state === STATE.OVER ) { if ( PHONE ? kept && over > ( gd.caught ? 3 : 2.3 ) : over > .8 ) { finish(); unasked(); reset(); startRun( gd ); cam.mix = .55; hud.show( 'play' ); } return true; }
	return false;

}
const pause = () => { if ( gd.state !== STATE.RUN ) return; paused = ! paused; sleepSound( sound, paused ); hud.show( paused ? 'pause' : 'play' ); };
function toggleSound() { md.sound = ! md.sound; keepSound( md ); switchSound( sound, md.sound ); hud.sound( md.sound ); }

/** What has been pressed since the last frame, in order. */
function obey( input ) {

	pollPads( input );
	for ( let i = 0; i < input.count; i ++ ) {

		const c = input.commands[ i ], meant = c & GO ? go() : false;
		if ( c & PAUSE ) pause();
		if ( c & SOUND ) toggleSound();
		if ( meant && c & TAP ) input.swiping = false;
		if ( ! meant && c & ANY_KEY && ! paused ) pressKey( gd, c & ANY_KEY );

	}
	input.count = 0;

}

/**
 * For tools. "at:metres along the line,x,y,degrees left,degrees down,fov": anywhere, nobody running.
 * "run:metres[,seed[,seconds before the end that count as film]]": played by the pilot up to there, seen by the game camera.
 */
function setCamera( name ) {

	const [ what, rest = '' ] = name.split( ':' ), n = rest.split( ',' ).filter( Boolean ).map( Number );
	board.still = what === 'at';
	if ( board.still ) {

		const [ s = 80, x = 0, y = 2.4, yaw = 0, down = 4, fov = 55 ] = n;
		paused = true;
		updateLine( line, gd, - s, line.shift - s );
		camera.position.set( x, y, line.shift - s );
		camera.rotation.set( - down * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ' );
		camera.fov = fov;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();

	} else {

		const [ metres = 0, seed = 1 ] = n;
		paused = false;
		if ( seed !== gd.seed || distance( gd ) > metres - 20 || gd.state === STATE.OVER ) reset( seed );
		playing = pilot;
		sound.hush = true;
		if ( metres > 0 ) { startRun( gd ); hud.show( 'play' ); }
		while ( gd.state === STATE.RUN && distance( gd ) < metres - 12 ) { pilot( gd ); updateGame( gd, 1 / 60 ); }
		// The last stretch with everything along, so that body and camera are in full swing.
		board.heard = gd.eventHead;
		for ( let i = 0; i < 600 && ( metres === 0 ? i < 60 : gd.state === STATE.RUN && distance( gd ) < metres ); i ++ ) step( 1 / 60 );
		sound.hush = false;

	}
	pipe.cut();

}

/** Phones: first all that is not the line, then the line, a few materials at a time. */
function *littleByLittle() {

	const down = [ ...world.block.on.slice( 0, world.blockCount ).keys() ].filter( ( b ) => world.block.on[ b ] === 1 );
	for ( const b of down ) showBlock( world, b, false );
	for ( const share of inTurn( engine.scene, ( o ) => o.placed || ! o.visible ) ) yield .45 * share;
	for ( const b of down ) showBlock( world, b, true );
	for ( const share of everyLevel( world, false ) ) yield .45 + .55 * share;

}

// Build every pipeline and every draw that can come up now, not when it comes up. (Phones: every pipeline now, the draws in the course of time.)
await loading.to( .5, 'Preparing the graphics' );
reset();
engine.worlds = [];
showAll( board, true );
await pipe.compile( ( share ) => loading.to( .5 + .4 * share, `Preparing the graphics: ${Math.round( 100 * share )} %`, .6 ), PHONE ? littleByLittle() : everyLevel( world ), PHONE ? { most: AT_ONCE } : {} );
engine.worlds = [ world ];
if ( PHONE ) engine.nursery = createNursery( world );
showAll( board, false );
await loading.to( .9, 'Setting everything up' );
await engine.lighten();
if ( late ) {

	const light = engine.gi.data;
	const slow = setTimeout( () => loading.to( .9, 'Loading the light' ), 300 );
	await light.near;
	clearTimeout( slow );
	light.start();

}
reset();
// (Nobody shall wait long for the sound. It can still join in later.)
const join = ( bank ) => { giveSounds( sound, bank ); if ( ! auto ) readySound( sound, document.hidden || paused ); };
if ( sounds ) { const bank = await Promise.race( [ sounds, new Promise( ( r ) => setTimeout( r, late ? 0 : 5000, null ) ) ] ); if ( bank ) join( bank ); else sounds.then( join ); }
window.app = Object.assign( engine, board, {
	gd, md, board, sound, openSound: ( ctx ) => openSound( sound, ctx ), setCamera, reset, go, step,
	// For tools, which know nothing of modules.
	distance: () => distance( gd ), score: () => score( gd ), trip: () => trip( gd ), stretch: ( n ) => STRETCHES[ stretchAt( gd, n ) ], moveLine: ( z, cameraZ ) => updateLine( line, gd, z, cameraZ ),
	play( f ) { playing = f; }, press: ( key ) => pressKey( gd, key )
} );
engine.before.push( ( dt ) => { if ( auto ) step( dt ); } );

if ( ! auto ) {

	const input = createInput(), wake = () => wakeSound( sound );
	for ( const e of [ 'keydown', 'pointerdown', 'pointerup', 'touchend', 'click' ] ) addEventListener( e, wake, true );
	document.addEventListener( 'visibilitychange', () => sleepSound( sound, document.hidden || paused ) );
	hud.onSound( toggleSound );
	hud.onPause( pause );
	hud.sound( md.sound );
	addEventListener( 'blur', () => { if ( gd.state === STATE.RUN && ! paused ) pause(); } );
	if ( ! fixed ) addEventListener( 'resize', () => { fit.again(); engine.resize(); } );
	if ( Q.has( 'pilot' ) ) playing = pilot;
	const SETTLE = PHONE ? 12 : 40;
	let last = performance.now(), settle = SETTLE, behind = false, began = 0;
	const gone = ( why ) => {

		fit.failed();
		renderer.setAnimationLoop( null );
		sleepSound( sound, true );
		loading.lost( 'The phone has stopped drawing the game. Tap to load it again, with a little less detail.', `${why} (${Math.round( ( performance.now() - began ) / 1000 )} s after the start, ${Math.round( distance( gd ) )} m, ${renderer.domElement.width} × ${renderer.domElement.height}${LIGHTER ? ', less detail' : ''}, ${navigator.userAgent.match( /Version\/[\d.]+|Chrome\/\d+/ )?.[ 0 ] ?? 'app'})` );

	};
	const pulse = PHONE ? createPulse( renderer.backend.device, gone ) : null;
	if ( PHONE ) engine.onGone( gone );
	renderer.setAnimationLoop( ( t ) => {

		if ( behind || settle === 0 && pulse?.full( t ) ) return;
		const real = ( t - last ) / 1000, dt = Math.min( .1, Math.max( 0, real ) );
		last = t;
		obey( input );
		step( dt );
		// Phones get the rest of the line ready while nothing is going on. That makes frames late, so the size of the picture is settled before, and not judged by them.
		const rears = engine.nursery !== null && ! engine.nursery.idle && ( gd.state === STATE.READY || gd.state === STATE.OVER && over > 3 || paused ) && ( fixed || fit.calm );
		if ( engine.nursery ) engine.nursery.most = settle > 0 ? Infinity : rears ? 40 : 0;
		if ( pulse && settle === 0 ) { try { engine.frame( dt ); pulse.drawn(); } catch ( e ) { console.error( e ); pulse.failed( e ); } } else engine.frame( dt );
		if ( settle > 0 ) {

			// Behind the loading screen a phone may catch up with every frame before it gets the next. What waits its turn has to be on show before it goes.
			if ( PHONE ) { behind = true; engine.caughtUp().then( () => { behind = false; } ); }
			if ( ! engine.nursery?.held ) { settle --; loading.to( 1 - .06 * settle / SETTLE ); }
			if ( settle === 0 ) { loading.done(); began = performance.now(); }

		} else if ( ! fixed && ! rears && ! tuning ) fit.frame( real, pulse?.held() );

	} );
	if ( ! PHONE ) loading.to( 1, 'Ready' );
	if ( leaders ) ask( leaders.top(), null, null );

}
window.ready = true;
