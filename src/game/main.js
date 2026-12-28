// The game: one loop that asks for input, advances the simulation, moves pictures and camera after it, and draws.
import { createLoading } from '../loading.js';
import { createEngine, Q } from '../engine.js';
import { PICKUP_SURFACES } from '../render/materials.js';
import { SEGMENT_ASSETS } from '../world/segments.js';
import { Line, SLOTS } from '../world/line.js';
import { loadPerson, Person, PERSON_SURFACES } from '../character/person.js';
import { EVENT, Game, STATE } from '../sim/game.js';
import { R } from '../sim/runner.js';
import { GAME, POWERS } from '../sim/balance.js';
import { pilot } from '../sim/pilot.js';
import { Things, THING_ASSETS } from './things.js';
import { Coins } from './coins.js';
import { Gear, GEAR_ASSETS } from './gear.js';
import { Chaser } from './chaser.js';
import { Dust, DUST_ASSETS } from './dust.js';
import { GameCamera } from './camera.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createFit } from './fit.js';
import { createBoard } from './board.js';

const auto = Q.has( 'auto' ), fixed = Q.has( 'w' ), loading = createLoading( ! auto );
const fit = createFit( () => engine.resize() );
const names = [ ...new Set( [ ...SEGMENT_ASSETS, ...THING_ASSETS, ...GEAR_ASSETS, ...DUST_ASSETS, 'coin' ] ) ];
const [ engine, loaded, watch ] = await Promise.all( [
	createEngine( { loading, names, volume: SLOTS, surfaces: [ ...new Set( [ ...PERSON_SURFACES, ...PICKUP_SURFACES ] ) ], features: { haze: [ 140, 285 ], air: Q.get( 'dust' ) !== '0' }, size: () => fixed ? [ + Q.get( 'w' ), + Q.get( 'h' ) ] : fit.size() } ),
	loadPerson( Q.get( 'person' ) || undefined, true ),
	loadPerson( 'watchman', true )
] );
const { camera, pipe, world, scene, sun, M, renderer } = engine;
world.trim = 26;
// The next stretch of line is put down 288 m ahead of the runner. By then everything has dissolved.
if ( Q.get( 'horizon' ) !== '0' ) M.env.horizon.value.set( 226, 284 );
const STORE = 'railway-district.best', PURSE = 'railway-district.coins', newSeed = () => + Q.get( 'seed' ) || 1 + Math.floor( Math.random() * 1e6 );

const game = new Game( { seed: newSeed() } ), line = new Line( engine, game.route ), things = new Things( world ), coins = new Coins( engine );
const person = new Person( scene, loaded, M, { ground: ( x, z ) => game.course.ground( x, z, game.view[ R.Y ] ) } );
const gear = new Gear( engine, person ), chaser = new Chaser( engine, watch, game, person ), dust = new Dust( engine, game, person, chaser.person );
const cam = new GameCamera( camera );
let time = 0, heard = 0, over = 0, free = false, paused = false, kept = false, best = 0, purse = 0, playing = null;
try { best = + localStorage.getItem( STORE ) || 0; purse = + localStorage.getItem( PURSE ) || 0; } catch {}
const hud = auto && ! Q.has( 'hud' ) ? { show() {}, numbers() {}, say() {}, powers() {}, board() {} } : createHud();
// Runs played by the pilot, or on a line somebody picked, don't count.
const board = auto ? null : createBoard(), honest = () => ! playing && ! Q.has( 'seed' );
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

	game.reset( seed );
	line.reset( game.route );
	things.clear();
	coins.clear();
	person.reset();
	gear.clear();
	chaser.clear();
	dust.clear();
	cam.reset();
	over = heard = 0;
	kept = false;
	heard = game.head;
	place( 0 );
	pipe.cut();
	hud.show( 'title', { best, purse } );

}

/** Bring everything on screen to where the simulation is. */
function place( dt ) {

	const v = game.view, z = v[ R.Z ];
	const was = line.shift;
	if ( line.update( z, z + was ) ) { pipe.shift( line.shift - was ); cam.shift?.( line.shift - was ); }
	things.update( game.course, - z, line.shift, v[ R.COUNT ], time );
	coins.update( game.course, - z, line.shift, time, dt );
	person.update( dt, v );
	gear.update( dt, v, game.power );
	person.group.position.z += line.shift;
	chaser.update( dt, line.shift, time );
	if ( ! free ) cam.update( dt, game, v, line.shift, time );
	if ( pipe.air ) dust.update( dt, line.shift, camera );
	person.cover( pipe, camera, sun.position );
	chaser.cover( pipe, camera, sun.position );
	things.cover( pipe, camera, game.course, - z, line.shift );

}

function step( dt ) {

	time += dt;
	if ( paused ) return;
	playing?.( game );
	game.update( dt );
	for ( ; heard < game.head; heard ++ ) {

		const i = heard % 64 * 4, e = game.events[ i ], a = game.events[ i + 1 ];
		if ( e === EVENT.COIN ) coins.pop( game.events[ i + 2 ], game.view[ R.Y ] + GAME.coinHeight, game.events[ i + 3 ] );
		if ( e === EVENT.POWER ) hud.say( POWERS[ a ].label );
		if ( e === EVENT.FLOW ) hud.say( '×' + a );
		if ( e === EVENT.NEAR ) hud.say( 'Close! +' + a );
		if ( e === EVENT.START ) hud.say( 'Oi! Stop right there!', 'shout' );
		if ( e === EVENT.STUMBLE ) hud.say( 'The watchman is right behind you', 'danger' );
		if ( e === EVENT.AWAY ) hud.say( 'You shook them off' );

	}
	hud.numbers( game.score, game.coins, game.worth );
	hud.powers( game.power );
	if ( game.state === STATE.OVER && ( over += dt ) > ( game.caught ? 2.1 : 1.7 ) ) finish();
	place( dt );

}

/** Once for every run, also when the next one is started before the numbers are up. */
function finish() {

	if ( kept ) return;
	kept = true;
	const score = game.score, record = score > best;
	if ( record ) { best = score; try { localStorage.setItem( STORE, best ); } catch {} }
	purse += game.coins;
	try { localStorage.setItem( PURSE, purse ); } catch {}
	if ( board && score > 0 && honest() ) ask( board.send( score, { distance: Math.floor( game.distance ), coins: game.coins } ), 'Adding your run…', 'It can’t be reached right now, so this run isn’t on it.' );
	hud.show( 'over', { score, record, caught: game.caught, best, purse, coins: game.coins, distance: Math.floor( game.distance ) } );

}

/** Space, Enter or a tap: what it means depends on where we are. */
function go() {

	if ( paused ) { paused = false; hud.show( 'play' ); return true; }
	if ( game.state === STATE.READY ) { unasked(); game.start(); hud.show( 'play' ); return true; }
	if ( game.state === STATE.OVER ) { if ( over > .8 ) { finish(); unasked(); reset(); game.start(); cam.mix = .55; hud.show( 'play' ); } return true; }
	return false;

}
const pause = () => { if ( game.state !== STATE.RUN ) return; paused = ! paused; hud.show( paused ? 'pause' : 'play' ); };

/**
 * For tools. "at:metres along the line,x,y,degrees left,degrees down,fov": anywhere, nobody running.
 * "run:metres[,seed[,seconds before the end that count as film]]": played by the pilot up to there, seen by the game camera.
 */
function setCamera( name ) {

	const [ what, rest = '' ] = name.split( ':' ), n = rest.split( ',' ).filter( Boolean ).map( Number );
	free = what === 'at';
	if ( free ) {

		const [ s = 80, x = 0, y = 2.4, yaw = 0, down = 4, fov = 55 ] = n;
		paused = true;
		line.update( - s, line.shift - s );
		camera.position.set( x, y, line.shift - s );
		camera.rotation.set( - down * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ' );
		camera.fov = fov;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();

	} else {

		const [ metres = 0, seed = 1 ] = n;
		paused = false;
		if ( seed !== game.seed || game.distance > metres - 20 || game.state === STATE.OVER ) reset( seed );
		playing = pilot;
		if ( metres > 0 ) { game.start(); hud.show( 'play' ); }
		while ( game.state === STATE.RUN && game.distance < metres - 12 ) { pilot( game ); game.update( 1 / 60 ); }
		// The last stretch with everything along, so that body and camera are in full swing.
		heard = game.head;
		for ( let i = 0; i < 600 && ( metres === 0 ? i < 60 : game.state === STATE.RUN && game.distance < metres ); i ++ ) step( 1 / 60 );

	}
	pipe.cut();

}

// Build every pipeline and every draw that can come up now, not when it comes up.
await loading.to( .5, 'Preparing the graphics' );
reset();
engine.worlds = [];
gear.all( true );
chaser.all( true );
dust.all( true );
await pipe.compile( ( share ) => loading.to( .5 + .46 * share, null, .6 ), world.all() );
engine.worlds = [ world ];
gear.all( false );
chaser.all( false );
dust.all( false );
reset();
window.app = Object.assign( engine, { setCamera, line, game, things, coins, person, gear, chaser, dust, cam, reset, go, step, play( f ) { playing = f; } } );
engine.before.push( ( dt ) => { if ( auto ) step( dt ); } );

if ( ! auto ) {

	const poll = createInput( { go, pause, move: ( k ) => { if ( ! paused ) game.press( k ); } } );
	addEventListener( 'blur', () => { if ( game.state === STATE.RUN && ! paused ) pause(); } );
	if ( ! fixed ) addEventListener( 'resize', () => { fit.again(); engine.resize(); } );
	if ( Q.has( 'pilot' ) ) playing = pilot;
	let last = performance.now(), settle = 40;
	renderer.setAnimationLoop( ( t ) => {

		const real = ( t - last ) / 1000, dt = Math.min( .1, Math.max( 0, real ) );
		last = t;
		poll();
		step( dt );
		engine.frame( dt );
		if ( settle > 0 ) { if ( -- settle === 0 ) loading.done(); } else if ( ! fixed ) fit.frame( real );

	} );
	loading.to( 1, 'Ready' );
	if ( board ) ask( board.top(), null, null );

}
window.ready = true;
