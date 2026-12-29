// The Board: everything one sees of a run. It reads GameData after the rules have been through it, and never writes to it.
import { EVENT } from '../sim/gameData.js';
import { MAX, POWERS, RUNNER } from '../sim/balance.js';
import { groundAt } from '../sim/courseLogic.js';
import { score, worth } from '../sim/gameLogic.js';
import { SEGMENT_ASSETS } from '../world/segments.js';
import { createLine, resetLine, updateLine } from '../world/line.js';
import { coverPerson, createPerson, resetPerson, updatePerson } from '../character/person.js';
import { clearThings, coverThings, createThings, THING_ASSETS, updateThings } from './things.js';
import { clearCoins, createCoins, updateCoins } from './coins.js';
import { clearGear, createGear, GEAR_ASSETS, showAllGear, updateGear } from './gear.js';
import { clearChaser, coverChaser, createChaser, showChaser, updateChaser } from './chaser.js';
import { clearDust, createDust, DUST_ASSETS, showDust, updateDust } from './dust.js';
import { createGameCamera, resetCamera, updateCamera } from './camera.js';
import { createHud } from './hud.js';
import { CRIES } from './cries.js';
import { feel, speak } from '../character/faceLogic.js';
import { MOOD, SAY } from '../character/moods.js';

export const BOARD_ASSETS = [ ...new Set( [ ...SEGMENT_ASSETS, ...THING_ASSETS, ...GEAR_ASSETS, ...DUST_ASSETS, 'coin' ] ) ];
const SILENT = { show() {}, numbers() {}, say() {}, powers() {}, board() {}, sound() {}, onSound() {}, onPause() {} };

/** runner, watchman: loaded people. words: with writing over the picture. */
export function createBoard( engine, gd, runner, watchman, words ) {

	const { scene, M, world, camera } = engine;
	const person = createPerson( scene, runner, M, { ground: ( x, z ) => groundAt( gd, x, z, gd.view.y[ RUNNER ] ) } ), chaser = createChaser( engine, watchman, gd, person );
	return {
		engine, person, chaser,
		line: createLine( engine ), things: createThings( world ), coins: createCoins( engine ), gear: createGear( engine, person ), dust: createDust( engine, person, chaser.person ),
		cam: createGameCamera( camera ), hud: words ? createHud() : SILENT,
		heard: 0,						// events seen so far
		// For tools: the camera stays where it is; a function that moves it instead; metres the line keeps longer behind the runner.
		still: false, look: null, back: 0
	};

}

export function clearBoard( board, gd ) {

	resetLine( board.line );
	clearThings( board.things );
	clearCoins( board.coins );
	resetPerson( board.person );
	clearGear( board.gear );
	clearChaser( board.chaser );
	clearDust( board.dust );
	resetCamera( board.cam );
	board.heard = gd.eventHead;

}

/** Everything that can come up, all at once: so that it can be built before it does. */
export function showAll( board, on ) { showAllGear( board.gear, on ); showChaser( board.chaser, on ); showDust( board.dust, on ); }

/** Say what has happened since the last picture. */
export function tellBoard( board, gd ) {

	const { hud } = board, face = board.person.face;
	for ( ; board.heard < gd.eventHead; board.heard ++ ) {

		const i = board.heard & MAX.events - 1, e = gd.eventKind[ i ], a = gd.eventValue[ i ];
		if ( e === EVENT.POWER ) hud.say( POWERS[ a ].label );
		if ( e === EVENT.FLOW ) hud.say( '×' + a );
		if ( e === EVENT.NEAR ) hud.say( 'Close! +' + a );
		if ( e === EVENT.START ) hud.say( 'Oi! Stop right there!', 'shout' );
		if ( e === EVENT.STUMBLE ) hud.say( 'The watchman is right behind you', 'danger' );
		if ( e === EVENT.AWAY ) hud.say( 'You shook them off' );
		// The same things on their faces.
		const c = CRIES[ e ];
		if ( c ) speak( board.chaser.person.face, SAY[ c.cry ], c.at, SAY[ c.blow ], c.then );
		if ( e === EVENT.POWER ) feel( face, MOOD.JOY, 1, 1.5 );
		if ( e === EVENT.FLOW ) feel( face, MOOD.JOY, .55, 1.0 );
		if ( e === EVENT.AWAY ) feel( face, MOOD.JOY, .8, 1.6 );
		if ( e === EVENT.START ) feel( face, MOOD.ALARM, 1, 1.5 );
		if ( e === EVENT.NEAR ) feel( face, MOOD.ALARM, .7, .5 );

	}
	hud.numbers( score( gd ), gd.coins, worth( gd ) );
	hud.powers( gd.power );

}

/** Bring everything on screen to where the simulation is. */
export function updateBoard( board, gd, dt, time ) {

	const { engine, line, things, coins, person, gear, chaser, dust, cam } = board, { pipe, camera, sun } = engine, view = gd.view, z = view.z[ RUNNER ], was = line.shift;
	if ( updateLine( line, gd, z + ( board.back || cam.back ), z + was ) ) pipe.shift( line.shift - was );
	const { shift } = line;
	updateThings( things, gd, - z, shift, view.ahead[ RUNNER ], time );
	updatePerson( person, dt, view, RUNNER );
	updateGear( gear, dt, view, gd.power );
	person.group.position.z += shift;
	updateCoins( coins, gd, - z, shift, person, time, dt );
	updateChaser( chaser, gd, dt, shift, time );
	if ( board.look ) board.look( dt ); else if ( ! board.still ) updateCamera( cam, gd, dt, shift, time );
	if ( pipe.air ) updateDust( dust, gd, dt, shift, camera );
	coverPerson( person, pipe, camera, sun.position );
	coverChaser( chaser, gd, pipe, camera, sun.position );
	coverThings( things, gd, pipe, camera, - z, shift );

}
