// Movement studio: the runner on an endless floor, at any speed, from any side. character.html
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createLoading } from '../loading.js';
import { createEngine, Q } from '../engine.js';
import { createFloor } from '../inspect/floor.js';
import { createOrbit } from '../inspect/orbit.js';
import { LEGS } from '../sim/balance.js';
import { ACT, allocateBodies } from '../sim/gameData.js';
import { fall, jump, placeBody, rise, slide, stumble, updateBody, vault as leap } from '../sim/bodyLogic.js';
import { SHADOW_LAYER } from '../world/world.js';
import { coverPerson, createPerson, loadPerson, PERSON_SURFACES, resetPerson, updatePerson } from './person.js';
import { OUTFITS, TONES } from './materials.js';
import { STANCE } from './motionData.js';
import { L } from './channels.js';
import { MOOD, SAY } from './moods.js';
import { blink, feel, pinFace, speak } from './faceLogic.js';

const $ = ( id ) => document.getElementById( id );
const el = ( tag, props = {}, ...kids ) => { const e = Object.assign( document.createElement( tag ), props ); e.append( ...kids ); return e; };
const auto = Q.has( 'auto' ), loading = createLoading( ! auto ), view = $( 'view' );
if ( auto ) document.body.style.display = 'block', $( 'side' ).remove(), $( 'bar' ).remove();

const person_ = loadPerson( Q.get( 'person' ) || 'runner' );
person_.catch( () => {} );
const engine = await createEngine( { loading, names: [ 'stage_floor', 'barrier' ], surfaces: PERSON_SURFACES, volume: null, turnable: true, features: { fog: false, blur: ! auto || Q.has( 'blur' ) }, parent: view, size: () => auto && Q.has( 'w' ) ? [ + Q.get( 'w' ), + Q.get( 'h' ) ] : [ view.clientWidth, view.clientHeight ] } );
const { camera, renderer, pipe, M, scene, assets } = engine;
view.prepend( renderer.domElement );
pipe.U.vignette.value = .12;
pipe.U.key = 1.2;

const centre = uniform( new THREE.Vector2() );
M.lib.studio = createFloor( M, engine.sky, engine.gi, { centre, grid: true } );
// The floor travels along; its pattern stays where it is.
const floor = new THREE.Mesh( assets.stage_floor[ 0 ][ 0 ].geometry, M.lib.studio );
floor.receiveShadow = true;
floor.frustumCulled = false;
scene.add( floor );
// Something to vault over, put down where it is needed.
const blocks = Array.from( { length: 3 }, () => {

	const g = new THREE.Group();
	for ( const { geometry, material } of assets.barrier[ 0 ] ) {

		geometry.attributes.iSeed ??= new THREE.BufferAttribute( new Float32Array( geometry.attributes.position.count * 2 ), 2 );
		const m = new THREE.Mesh( geometry, M.lib[ material ] );
		m.castShadow = m.receiveShadow = true;
		m.layers.enable( SHADOW_LAYER );
		g.add( m );

	}
	g.position.y = - 50;
	scene.add( g );
	return g;

} );
let block = 0;
function vault() {

	const ahead = LEGS.vaultReach;
	if ( ! leap( S, ME, LEGS, .905, ahead ) ) return;
	blocks[ block = ( block + 1 ) % blocks.length ].position.set( S.x[ ME ] + .35, 0, S.z[ ME ] - ahead - .10 );

}
/** One body, on level ground. */
const S = allocateBodies( 1 ), ME = 0, level = () => 0, loaded = await person_;
const outfit = OUTFITS[ Q.get( 'outfit' ) ] ? Q.get( 'outfit' ) : 'ember', tone = TONES[ Q.get( 'tone' ) ] ? Q.get( 'tone' ) : 'light';
const person = createPerson( scene, loaded, M, { outfit, tone } );
const orbit = createOrbit( camera, renderer.domElement );
engine.light( + ( Q.get( 'turn' ) ?? 70 ) * Math.PI / 180, 1 );

// --- where to look from ----------------------------------------------------------------------------------------------

// Target height, azimuth (0 looks at the back), elevation, distance, field of view.
export const VIEWS = {
	side: { label: 'Side', at: [ 0, .92, 0 ], az: 90, el: 4, d: 4.6, fov: 28 },
	front: { label: 'Front', at: [ 0, .95, 0 ], az: 180, el: 3, d: 4.8, fov: 28 },
	quarter: { label: 'Three-quarter', at: [ 0, .92, 0 ], az: 145, el: 9, d: 4.8, fov: 28 },
	chase: { label: 'Game', at: [ 0, 1.15, - 1.2 ], az: 0, el: 15, d: 4.6, fov: 50 },
	back: { label: 'Back', at: [ 0, 1.0, 0 ], az: 0, el: 6, d: 4.4, fov: 28 },
	feet: { label: 'Feet', at: [ 0, .16, 0 ], az: 100, el: 7, d: 2.0, fov: 30 },
	face: { label: 'Face', at: [ 0, 1.60 * loaded.data.stature / 1.76, 0 ], az: 160, el: 2, d: 1.25, fov: 24 },
	torso: { label: 'Clothes', at: [ 0, 1.18, 0 ], az: 28, el: 8, d: 2.2, fov: 26 }
};
const box = new THREE.Box3( new THREE.Vector3( - .4, 0, - .4 ), new THREE.Vector3( .4, 1.8, .4 ) ), follow = new THREE.Vector3(), base = new THREE.Vector3();
let shot = VIEWS[ Q.get( 'view' ) ] ? Q.get( 'view' ) : 'quarter';
function look( name ) {

	const v = VIEWS[ shot = name ];
	camera.fov = v.fov;
	camera.updateProjectionMatrix();
	orbit.fit( box, 0, 0, 0 );
	orbit.look( v.at, v.az, v.el, v.d );
	pipe.cut();
	mark();

}

// --- running it ------------------------------------------------------------------------------------------------------

const clock = { rate: 1, paused: false, step: 0, demo: null };
function advance( dt ) {

	if ( dt > 0 ) { clock.demo?.( dt ); updateBody( S, ME, LEGS, dt, level ); updatePerson( person, dt, S, ME ); }
	base.set( S.x[ ME ], 0, S.z[ ME ] );
	// Close-ups go with the hips when they leave their usual height.
	const low = person.rig.P[ person.rig.id.pelvis * 3 + 1 ] - .93;
	follow.x += ( S.x[ ME ] - follow.x ) * ( dt > 0 ? 1 - Math.exp( - dt * 6 ) : 0 );
	follow.y += ( ( shot === 'feet' ? 0 : low * .55 ) - follow.y ) * ( dt > 0 ? 1 - Math.exp( - dt * 5 ) : 0 );
	follow.z = S.z[ ME ];
	centre.value.set( follow.x, follow.z );

}
function draw( dt ) {

	orbit.update( dt );
	camera.position.add( follow );
	camera.updateMatrixWorld();
	coverPerson( person, pipe, camera, engine.sun.position );
	engine.frame( dt );

}

// Everything in one go, for looking at while it plays.
const TOUR = [ [ 0, () => { S.goal[ ME ] = 0; } ], [ 2.5, () => { S.goal[ ME ] = 1.4; } ], [ 6, () => { S.goal[ ME ] = 3.2; } ], [ 9, () => { S.goal[ ME ] = 7; } ], [ 12, () => jump( S, ME, LEGS ) ], [ 14, () => slide( S, ME, LEGS ) ], [ 16, vault ], [ 18, () => { S.lane[ ME ] = 2; } ], [ 19.2, () => { S.lane[ ME ] = - 2; } ], [ 20.6, () => { S.lane[ ME ] = 0; } ], [ 22, () => { S.goal[ ME ] = 9.5; } ], [ 25, () => stumble( S, ME, LEGS ) ], [ 28, () => fall( S, ME ) ], [ 31, () => rise( S, ME, LEGS ) ], [ 32.6, () => { S.goal[ ME ] = 0; } ], [ 35, () => {} ] ];
function tour() {

	let t = 0, i = 0;
	clock.demo = ( dt ) => {

		t += dt;
		while ( i < TOUR.length && TOUR[ i ][ 0 ] <= t ) TOUR[ i ++ ][ 1 ]();
		if ( i >= TOUR.length ) { t = 0; i = 0; }
		show();

	};
	mark();

}

const ACTIONS = [ [ 'Jump', 'Space', () => jump( S, ME, LEGS ) ], [ 'Slide', 'S', () => slide( S, ME, LEGS ) ], [ 'Vault', 'V', vault ], [ 'Stumble', 'X', () => stumble( S, ME, LEGS ) ], [ 'Step left', 'A', () => { S.lane[ ME ] -= 1.4; } ], [ 'Step right', 'D', () => { S.lane[ ME ] += 1.4; } ], [ 'Fall', 'F', () => S.act[ ME ] === ACT.DOWN ? rise( S, ME, LEGS ) : fall( S, ME ) ], [ 'High jump', 'J', () => jump( S, ME, LEGS, 2.2 ) ] ];
/** Moods to hold; the first lets the face do what it does by itself. */
const FACES = [ [ 'By itself', null ], [ 'Smile', { smile: 1, open: .05, lids: .18, up: .4 } ], [ 'Effort', { wide: .9, knit: .9, lids: .25 } ], [ 'Startled', { lids: - .32, up: 1, open: .5, round: .2 } ], [ 'Angry', { knit: 1, wide: .25, lids: .1 } ], [ 'Out of breath', { open: .55, up: .3, lids: .26, knit: .2 } ], [ 'Eyes shut', { lids: 1 } ] ];
const PACES = [ [ 'Stand', 0 ], [ 'Walk', 1.4 ], [ 'Jog', 3 ], [ 'Run', 5.6 ], [ 'Sprint', 9.5 ] ];

// --- panel -----------------------------------------------------------------------------------------------------------

let mark = () => {}, show = () => {};
const set = { bones: false, clay: false };
if ( ! auto ) {

	const act = ( f ) => () => { clock.demo = null; f(); mark(); }, state = { outfit, tone, face: 'By itself' };
	const shout = ( line ) => { state.face = 'By itself'; pinFace( person.face ); speak( person.face, SAY[ line ], .1 ); if ( shot !== 'face' ) look( 'face' ); };
	const seg = ( items, cls = '' ) => { const d = el( 'div', { className: 'seg ' + cls } ); for ( const [ text, on, f ] of items ) { const b = el( 'button', { textContent: text, onclick: () => { f(); mark(); } } ); b.on = on; d.append( b ); } return d; };
	// The slider runs from one named pace to the next in equal steps.
	const pace = ( x ) => { const i = Math.min( Math.floor( x ), PACES.length - 2 ), a = PACES[ i ][ 1 ], b = PACES[ i + 1 ][ 1 ]; return a + ( b - a ) * ( x - i ); };
	const notch = ( v ) => { const i = Math.max( 0, PACES.findLastIndex( ( p, k ) => p[ 1 ] <= v && k < PACES.length - 1 ) ), a = PACES[ i ][ 1 ], b = PACES[ i + 1 ][ 1 ]; return i + ( v - a ) / ( b - a ); };
	const speed = el( 'input', { id: 'speed', type: 'range', min: 0, max: PACES.length - 1, step: .02, value: 0, oninput: () => { clock.demo = null; S.goal[ ME ] = pace( + speed.value ); show(); mark(); } } );
	speed.setAttribute( 'aria-label', 'Speed' );
	const now = el( 'div', { className: 'big' } ), note = el( 'p' );
	const facts = [ 'Steps a minute', 'Step length', 'Foot on the ground', 'Knee, right', 'Hip height' ].map( ( n ) => { const v = el( 'td' ); return { row: el( 'tr', {}, el( 'td', { textContent: n } ), v ), v }; } );
	const check = ( text, k ) => { const i = el( 'input', { type: 'checkbox', onchange: () => { set[ k ] = i.checked; if ( k === 'clay' ) clay( i.checked ); } } ); return el( 'label', { className: 'check' }, i, text ); };
	$( 'side' ).append(
		el( 'div', {}, el( 'h2', { textContent: 'Movement studio' } ), el( 'p', {}, el( 'a', { href: './', textContent: 'Railway' } ), el( 'a', { href: './#runner', textContent: 'Runner on the platform' } ), el( 'a', { href: 'inspect.html', textContent: 'Assets' } ) ) ),
		el( 'section', {}, now, note, speed, el( 'div', { className: 'ticks' }, ...PACES.map( ( [ n, v ] ) => el( 'button', { textContent: n, onclick: act( () => { S.goal[ ME ] = v; speed.value = notch( v ); } ) } ) ) ) ),
		el( 'section', {}, el( 'h3', { textContent: 'Actions' } ), el( 'div', { className: 'acts' }, ...ACTIONS.map( ( [ n, k, f ] ) => el( 'button', { onclick: act( f ) }, n, el( 'kbd', { textContent: k } ) ) ) ) ),
		el( 'section', {}, el( 'h3', { textContent: 'Play' } ), seg( [ [ 'Tour of everything', () => !! clock.demo, () => clock.demo ? clock.demo = null : tour() ] ] ), el( 'div', { style: 'height:6px' } ), seg( [ [ 'Pause', () => clock.paused, () => { clock.paused = ! clock.paused; } ], [ 'Next frame', () => false, () => { clock.paused = true; clock.step = 1; } ], ...[ [ '1/8', .125 ], [ '1/4', .25 ], [ '1/2', .5 ], [ 'Real', 1 ] ].map( ( [ n, v ] ) => [ n, () => clock.rate === v, () => { clock.rate = v; clock.paused = false; } ] ) ], 'wrap' ) ),
		el( 'section', {}, el( 'h3', { textContent: 'Face' } ), seg( FACES.map( ( [ n, f ] ) => [ n, () => state.face === n, () => { state.face = n; pinFace( person.face, f ); if ( f && shot !== 'face' ) look( 'face' ); } ] ), 'wrap' ), el( 'div', { style: 'height:6px' } ),
			seg( [ [ 'Blink', () => false, () => blink( person.face ) ], [ '“Oi!”', () => false, () => shout( 'oi' ) ], [ '“Hey!”', () => false, () => shout( 'hey' ) ] ] ) ),
		el( 'section', {}, el( 'h3', { textContent: 'Clothes' } ), seg( Object.entries( OUTFITS ).map( ( [ k, o ] ) => [ o.label, () => state.outfit === k, () => { state.outfit = k; person.materials.wear( k ); } ] ), 'wrap' ), el( 'div', { style: 'height:6px' } ), seg( Object.keys( TONES ).map( ( k ) => [ k[ 0 ].toUpperCase() + k.slice( 1 ), () => state.tone === k, () => { state.tone = k; person.materials.tone( k ); } ] ) ) ),
		el( 'section', {}, el( 'h3', { textContent: 'Show' } ), check( 'Bones and planted feet', 'bones' ), check( 'Plain clay', 'clay' ) ),
		el( 'section', {}, el( 'h3', { textContent: 'Measured' } ), el( 'table', {}, ...facts.map( ( f ) => f.row ) ) )
	);
	fetch( 'gen/human/people.json' ).then( ( r ) => r.json() ).then( ( all ) => {

		if ( all.length < 2 ) return;
		const me = loaded.name, go = ( n ) => { const q = new URLSearchParams( { person: n, outfit: state.outfit, tone: state.tone } ); location.search = q; };
		$( 'side' ).children[ 3 ].after( el( 'section', {}, el( 'h3', { textContent: 'Person' } ), seg( all.map( ( n ) => [ n[ 0 ].toUpperCase() + n.slice( 1 ), () => n === me, () => n !== me && go( n ) ] ), 'wrap' ) ) );
		mark();

	} ).catch( () => {} );
	$( 'bar' ).append( seg( Object.entries( VIEWS ).map( ( [ k, v ] ) => [ v.label, () => shot === k, () => look( k ) ] ) ) );
	mark = () => document.querySelectorAll( '.seg button' ).forEach( ( b ) => b.setAttribute( 'aria-pressed', !! b.on?.() ) );
	const names = [ 'Running', 'In the air', 'Sliding', 'Vaulting', 'Stumbling', 'Falling', 'Down', 'Getting up' ];
	let shown = 0;
	show = ( t = performance.now() ) => {

		if ( t - shown < 90 ) return;
		shown = t;
		const v = Math.hypot( S.vx[ ME ], S.vz[ ME ] ), g = person.motion.g, still = v < .1, a = S.act[ ME ];
		now.replaceChildren( v.toFixed( 1 ), el( 'small', { textContent: ` m/s · ${( v * 3.6 ).toFixed( 0 )} km/h` } ) );
		note.textContent = a ? names[ a ] : still ? 'Standing' : v < 2.1 ? 'Walking' : v < 4.2 ? 'Jogging' : v < 7.5 ? 'Running' : 'Sprinting';
		if ( clock.demo ) speed.value = notch( S.goal[ ME ] );
		[ still ? '0' : ( 120 / g[ 0 ] ).toFixed( 0 ), still ? '0' : ( v * g[ 0 ] / 2 ).toFixed( 2 ) + ' m', still ? 'Both' : ( g[ 1 ] * 100 ).toFixed( 0 ) + '% of a stride', ( person.motion.legs.a[ 0 ][ L.knee ] * 180 / Math.PI ).toFixed( 0 ) + '°', ( person.rig.P[ person.rig.id.pelvis * 3 + 1 ] * 100 ).toFixed( 0 ) + ' cm' ].forEach( ( t, i ) => { facts[ i ].v.textContent = t; } );

	};
	addEventListener( 'keydown', ( e ) => {

		if ( e.repeat || e.ctrlKey || e.metaKey || e.target.type === 'range' && /^Arrow/.test( e.key ) ) return;
		const k = e.key === ' ' ? 'Space' : e.key.toUpperCase(), a = ACTIONS.find( ( a ) => a[ 1 ] === k );
		if ( a ) { e.preventDefault(); act( a[ 2 ] )(); }
		else if ( k === 'P' ) { clock.paused = ! clock.paused; mark(); }
		else if ( k === '.' ) { clock.paused = true; clock.step = 1; mark(); }
		else if ( k >= '1' && k <= '8' ) look( Object.keys( VIEWS )[ k - 1 ] );

	} );
	mark();
	show();

}

var plain = new THREE.MeshPhysicalNodeMaterial( { color: 0xb8afa3, roughness: .8, side: THREE.DoubleSide } );
if ( Q.has( 'clay' ) ) clay( true );
function clay( on ) { for ( const m of person.group.children ) { m.userData.mat ??= m.material; m.material = on ? plain : m.userData.mat; } }

// Bones, and the ground each planted foot is fixed to, drawn over the picture.
const lines = $( 'lines' ), ink = lines.getContext( '2d' ), _a = new THREE.Vector3(), _b = new THREE.Vector3();
let drawn = false;
function overlay() {

	if ( ! set.bones ) { if ( drawn ) ink.clearRect( 0, 0, lines.width, lines.height ), drawn = false; return; }
	const w = view.clientWidth, h = view.clientHeight, { rig, motion: { legs } } = person;
	if ( lines.width !== w || lines.height !== h ) lines.width = w, lines.height = h;
	ink.clearRect( 0, 0, w, h );
	drawn = true;
	const at = ( v, i ) => { v.set( rig.P[ i * 3 ] + S.x[ ME ], rig.P[ i * 3 + 1 ], rig.P[ i * 3 + 2 ] + S.z[ ME ] ).project( camera ); v.x = ( v.x + 1 ) / 2 * w; v.y = ( 1 - v.y ) / 2 * h; return v; };
	ink.lineWidth = 2;
	for ( let i = 1; i < rig.count; i ++ ) {

		if ( /twist|hood|cord|clavicle/.test( rig.names[ i ] ) ) continue;
		at( _a, rig.parent[ i ] ); at( _b, i );
		ink.strokeStyle = /_r$/.test( rig.names[ i ] ) ? '#ffb35c' : /_l$/.test( rig.names[ i ] ) ? '#7ec8ff' : '#fff';
		ink.beginPath(); ink.moveTo( _a.x, _a.y ); ink.lineTo( _b.x, _b.y ); ink.stroke();

	}
	for ( let s = 0; s < 2; s ++ ) if ( legs.mode[ s ] === STANCE ) {

		_a.fromArray( legs.at[ s ] ).project( camera );
		ink.fillStyle = s ? '#7ec8ff' : '#ffb35c';
		ink.beginPath(); ink.arc( ( _a.x + 1 ) / 2 * w, ( 1 - _a.y ) / 2 * h, 5, 0, 7 ); ink.fill();

	}

}

// --- start -----------------------------------------------------------------------------------------------------------

advance( 1 / 60 );
look( shot );
orbit.update( 0 );
await loading.to( .72, 'Preparing the graphics', 2.5 );
await pipe.compile( ( share ) => loading.to( .72 + .25 * share ) );
window.app = Object.assign( engine, {
	person, look, clock, advance, draw, orbit, vault, ACT, VIEWS,
	/** The face: held in a shape (names as in F, in small letters), shut for a moment, moved by something, or saying something. */
	pin: ( shape, yaw, pitch ) => pinFace( person.face, shape, yaw, pitch ), blink: () => blink( person.face ), feel: ( mood, amount, seconds ) => feel( person.face, MOOD[ mood ], amount, seconds ), say: ( line ) => speak( person.face, SAY[ line ] ),
	/** The body everything follows, and what it can do. */
	body: S, jump: ( height ) => jump( S, ME, LEGS, height ), slide: () => slide( S, ME, LEGS ), stumble: () => stumble( S, ME, LEGS ), fall: () => fall( S, ME ), rise: () => rise( S, ME, LEGS ),
	/** Start over, already moving at a speed. */
	reset( speed = 0 ) {

		placeBody( S, ME, 0, 0, 0 );
		S.goal[ ME ] = speed;
		S.vz[ ME ] = - speed;
		resetPerson( person );
		follow.set( 0, 0, 0 );
		advance( 1 / 60 );

	}
} );

if ( ! auto ) {

	addEventListener( 'resize', engine.resize );
	if ( Q.has( 'speed' ) ) S.goal[ ME ] = + Q.get( 'speed' ); else tour();
	let last = performance.now(), settle = 40;
	renderer.setAnimationLoop( ( t ) => {

		const dt = Math.min( .05, Math.max( .001, ( t - last ) / 1000 ) );
		last = t;
		const go = clock.paused ? clock.step ? 1 / 60 : 0 : dt * clock.rate;
		clock.step = 0;
		advance( go );
		draw( dt );
		overlay();
		show();
		if ( settle > 0 && -- settle === 0 ) loading.done();

	} );
	loading.to( 1, 'Ready' );

}
window.ready = true;
