// Inspection scenes: any catalogue asset, or any material, on its own under controlled light. inspect.html
// Address: ?asset=<name> or ?material=<name>, plus view= row= lod= turn= sun= wet=. The page keeps it up to date, so a view can be shared or captured.
import * as THREE from 'three/webgpu';
import { createLoading } from '../loading.js';
import { createEngine, Q } from '../engine.js';
import { PICKUP_SURFACES } from '../render/materials.js';
import { addBlock, clearWorld, createWorld, loadAssets, updateWorld } from '../world/world.js';
import { LODS } from '../world/layout.js';
import { buildStage, STAGE_ASSETS } from './stages.js';
import { createOrbit } from './orbit.js';
import { createViews, VIEWS } from './views.js';
import { createFloor } from './floor.js';

const FAMILIES = [ [ 'vehicles', 'Vehicles' ], [ 'track', 'Track' ], [ 'lineside', 'Lineside' ], [ 'works', 'Station and civil works' ], [ 'buildings', 'Buildings' ], [ 'street', 'Street and yard' ], [ 'paint', 'Paint and print' ], [ 'vegetation', 'Vegetation' ] ];
const ROWS = [ [ 'one', 'Single' ], [ 'worn', 'Three wears', 'The same model weathered three ways, as the game places it' ], [ 'lods', 'Detail levels', 'Every level of detail side by side' ] ];
// Material settings worth trying by hand: key, label, range.
const KNOBS = [ [ 'wear', 'Edge wear', 0, .05 ], [ 'spots', 'Chipped spots', 0, 1.5 ], [ 'rust', 'Rust', 0, .6 ], [ 'runs', 'Rain runs', 0, 1.6 ], [ 'dirt', 'Dirt', 0, 1 ], [ 'dust', 'Dust', 0, 1 ], [ 'vary', 'Colour variation', 0, .3 ], [ 'porous', 'Soaks up water', 0, 1 ] ];
const $ = ( id ) => document.getElementById( id );
const el = ( tag, props = {}, ...kids ) => { const e = Object.assign( document.createElement( tag ), props ); e.append( ...kids ); return e; };
const words = ( s ) => { const t = s.replace( /_/g, ' ' ); return t[ 0 ].toUpperCase() + t.slice( 1 ); };
const num = ( n ) => n >= 1e4 ? Math.round( n / 1000 ) + 'k' : n.toLocaleString( 'en' );

// Sun over the left shoulder of someone looking at the asset's front.
const LIGHT = - 172;
const auto = Q.has( 'auto' ), loading = createLoading( ! auto ), view = $( 'view' );
const catalog = await fetch( 'gen/catalog.json' ).then( ( r ) => r.json() );
const state = { asset: Q.get( 'asset' ), material: Q.get( 'material' ), view: Q.get( 'view' ) || 'lit', row: Q.get( 'row' ) || 'one', lod: Q.has( 'lod' ) ? + Q.get( 'lod' ) : 0, turn: Q.has( 'turn' ) ? + Q.get( 'turn' ) : LIGHT, sun: Q.has( 'sun' ) ? + Q.get( 'sun' ) : 1, wet: Q.has( 'wet' ) ? + Q.get( 'wet' ) : .35, pole: Q.get( 'pole' ) !== '0', spin: false };
if ( ! catalog.assets[ state.asset ] ) state.asset = 'tank_wagon';

const engine = await createEngine( { loading, names: [ 'stage_floor', 'ranging_pole' ], volume: null, turnable: true, surfaces: PICKUP_SURFACES, features: { fog: false, blur: false }, parent: view, size: () => auto && Q.has( 'w' ) ? [ + Q.get( 'w' ), + Q.get( 'h' ) ] : [ view.clientWidth, view.clientHeight ] } );
const { camera, renderer, pipe, M, world: stage, assets, scene } = engine;
camera.fov = 32;
camera.updateProjectionMatrix();
pipe.U.vignette.value = .12;
pipe.U.key = 1.2;
M.lib.studio = createFloor( M, engine.sky, engine.gi );
const exhibit = createWorld( scene, assets, M.lib );
engine.worlds.push( exhibit );
const orbit = createOrbit( camera, renderer.domElement ), standIn = createViews();
const MATERIALS = Object.keys( M.lib ).filter( ( k ) => ! /^studio$/.test( k ) ).sort();
if ( ! M.lib[ state.material ] ) state.material = null;

// --- names -----------------------------------------------------------------------------------------------------------

// Variants of one generator are told apart by the parameters in which they differ.
const label = {}, NAMES = { emu_car: 'Commuter train car', portal: 'Overhead line portal', feeder: 'Overhead feeder cable', drum_group: 'Oil drums', band: 'Brick band course' };
for ( const g in catalog.generators ) {

	const names = Object.keys( catalog.assets ).filter( ( n ) => catalog.assets[ n ].generator === g && ! catalog.assets[ n ].own ), P = catalog.generators[ g ].params;
	const differ = Object.keys( P ).filter( ( k ) => k !== 'seed' && new Set( names.map( ( n ) => JSON.stringify( catalog.assets[ n ].params[ k ] ) ) ).size > 1 );
	// A name painted on it says enough by itself.
	const own = differ.find( ( k ) => typeof P[ k ].default === 'string' && new Set( names.map( ( n ) => catalog.assets[ n ].params[ k ] ) ).size === names.length );
	const text = names.map( ( n ) => ( own ? [ own ] : differ ).filter( ( k ) => ! [ 'outline', 'fill', 'design', 'line', 'width', 'depth' ].includes( k ) ).map( ( k ) => { const v = catalog.assets[ n ].params[ k ]; return typeof v === 'boolean' ? ( v ? k : 'no ' + k ) : typeof v === 'number' ? `${k} ${v}` : v; } ).join( ', ' ) );
	names.forEach( ( n, i ) => {

		const same = text.filter( ( t ) => t === text[ i ] ).length > 1 ? ` ${text.slice( 0, i + 1 ).filter( ( t ) => t === text[ i ] ).length}` : '';
		label[ n ] = ( NAMES[ g ] ?? words( g ) ) + ( text[ i ] ? ` · ${text[ i ]}` : '' ) + same;

	} );
	for ( const n in catalog.assets ) if ( catalog.assets[ n ].own && catalog.assets[ n ].generator === g ) label[ n ] = `${NAMES[ g ] ?? words( g )} · yours: ${n}`;

}

// --- putting something on the stage ----------------------------------------------------------------------------------

let turn = 0, paused = true, shown = null;
const box = new THREE.Box3();

async function show( { refit = true } = {} ) {

	const mine = ++ turn, name = state.material ? 'material_test' : state.asset, info = catalog.assets[ name ], gen = catalog.generators[ info.generator ];
	$( 'busy' ).classList.add( 'on' );
	const need = [ name, ...STAGE_ASSETS[ gen.stage ] ].filter( ( n ) => ! assets[ n ] );
	try { if ( need.length ) Object.assign( assets, await loadAssets( need ) ); } catch ( e ) {

		// The first one is reported by the loading screen; later ones where the asset's details would be.
		$( 'busy' ).classList.remove( 'on' );
		if ( ! shown ) throw e;
		$( 'info' ).prepend( el( 'p', { className: 'bad', role: 'alert', textContent: 'Not shown: ' + e.message } ) );
		return;

	}
	while ( paused && shown ) await new Promise( ( r ) => setTimeout( r, 15 ) );
	if ( mine !== turn ) return;
	paused = true;

	clearWorld( stage );
	clearWorld( exhibit );
	const { items, at, floor } = buildStage( gen.stage, info );
	const size = info.max.map( ( v, i ) => v - info.min[ i ] ), n = info.tris.length, copies = [];
	const lods = state.row === 'lods' && n > 1, count = lods ? n : state.row === 'worn' ? 3 : 1;
	// Rolling stock takes the neighbouring tracks; everything else lines up to the right.
	// Vehicles are drawn heading away; here their front faces the viewer.
	const turned = gen.stage === 'rail' ? Math.PI : 0;
	const step = gen.stage === 'rail' ? 4.2 : size[ 0 ] + Math.max( .25, size[ 0 ] * .12 );
	for ( let i = 0; i < count; i ++ ) copies.push( { a: name, p: [ at[ 0 ] + ( i - ( count - 1 ) / 2 ) * step, at[ 1 ], at[ 2 ] ], r: [ 0, turned, 0 ], s: lods ? .3 : [ .3, .71, .08 ][ i ], lod: lods ? i : Math.min( state.lod, n - 1 ) } );
	const lo = [ ...info.min ], hi = [ ...info.max ];
	if ( turned ) for ( const k of [ 0, 2 ] ) lo[ k ] = - info.max[ k ], hi[ k ] = - info.min[ k ];
	box.min.fromArray( lo ).add( new THREE.Vector3( ...copies[ 0 ].p ) );
	box.max.fromArray( hi ).add( new THREE.Vector3( ...copies.at( - 1 ).p ) );
	if ( state.pole && ! state.material && gen.stage !== 'wall' && size[ 1 ] > .3 ) items.push( { a: 'ranging_pole', p: [ box.max.x + .35, gen.stage === 'rail' || gen.stage === 'track' ? - .06 : Math.max( floor, gen.stage === 'platform' ? 0 : floor ), Math.min( box.max.z, 6 ) ], s: 0 } );
	addBlock( stage, items, LODS );
	exhibit.materials = standIn( state.view ) ?? ( state.material ? { ...M.lib, swatch: M.lib[ state.material ] } : M.lib );
	addBlock( exhibit, copies );
	if ( refit || ! shown ) {

		// Long things are seen three-quarter from the end, flat things from the front.
		const wall = gen.stage === 'wall' || size[ 2 ] < size[ 0 ] * .25, long = size[ 2 ] > size[ 0 ] * 2;
		orbit.fit( box, state.material ? 14 : count > 1 ? ( gen.stage === 'rail' ? 24 : 12 ) : wall ? 18 : long ? 40 : 32, state.material ? 11 : size[ 1 ] < .2 ? 38 : gen.stage === 'track' || size[ 1 ] < .6 ? 20 : 9, floor );

	}
	for ( const w of engine.worlds ) updateWorld( w, camera.position );
	engine.submit.invalidate();
	pipe.cut();
	await pipe.compile();
	shown = name;
	paused = false;
	if ( mine === turn ) $( 'busy' ).classList.remove( 'on' );

}

function light() {

	engine.light( state.turn * Math.PI / 180, state.sun );
	M.env.wet.value = state.wet;
	engine.submit.invalidate();

}

// --- page ------------------------------------------------------------------------------------------------------------

function address() {

	const q = new URLSearchParams( state.material ? { material: state.material } : { asset: state.asset } );
	for ( const [ k, d ] of [ [ 'view', 'lit' ], [ 'row', 'one' ], [ 'lod', 0 ], [ 'turn', LIGHT ], [ 'sun', 1 ], [ 'wet', .35 ] ] ) if ( state[ k ] !== d ) q.set( k, state[ k ] );
	if ( ! auto ) history.replaceState( null, '', '?' + q );

}

function set( change, options ) {

	Object.assign( state, change );
	address();
	paintPage();
	return show( options );

}

const segment = ( options, value, pick, name ) => {

	const d = el( 'div', { className: 'seg', role: 'group', ariaLabel: name } );
	for ( const [ k, text, hint ] of options ) d.append( el( 'button', { type: 'button', textContent: text, title: hint ?? '', ariaPressed: String( k === value ), onclick: () => pick( k ) } ) );
	return d;

};

function paintList() {

	const rows = $( 'rows' ), find = $( 'find' ).value.trim().toLowerCase(), hit = ( ...t ) => ! find || t.join( ' ' ).toLowerCase().includes( find );
	rows.replaceChildren();
	const row = ( text, small, current, pick, dot ) => {

		const b = el( 'button', { type: 'button', className: 'row', title: text, onclick: pick } );
		if ( current ) b.setAttribute( 'aria-current', 'true' );
		if ( dot ) { const i = el( 'i' ); i.style.background = dot; b.append( i ); }
		b.append( el( 'span', { textContent: text } ), el( 'small', { textContent: small } ) );
		rows.append( b );

	};
	if ( state.material ) for ( const m of MATERIALS ) {

		const c = M.lib[ m ].userData.recipe?.tint ?? M.lib[ m ].userData.bake?.color ?? M.lib[ m ].userData.bake?.tint;
		if ( hit( m ) ) row( m, '', m === state.material, () => set( { material: m }, { refit: false } ), c ? `rgb(${c.map( ( v ) => Math.min( 255, Math.round( v * 200 ) ) )})` : '#6b665c' );

	} else for ( const [ f, title ] of FAMILIES ) {

		const names = Object.keys( catalog.assets ).filter( ( n ) => catalog.generators[ catalog.assets[ n ].generator ].family === f && n !== 'apron' && hit( n, label[ n ], title ) );
		if ( ! names.length ) continue;
		rows.append( el( 'h3', { textContent: title } ) );
		for ( const n of names ) row( label[ n ], num( catalog.assets[ n ].tris[ 0 ] ), n === state.asset, () => set( { asset: n, material: null, lod: 0 } ) );

	}
	if ( ! rows.children.length ) rows.append( el( 'h3', { textContent: 'Nothing by that name' } ) );
	rows.querySelector( '[aria-current]' )?.scrollIntoView( { block: 'nearest' } );

}

function table( rows ) {

	return el( 'table', {}, el( 'tbody', {}, ...rows.map( ( [ k, v, note ] ) => el( 'tr', {}, el( 'td', {}, k, ...( note ? [ el( 'small', { textContent: note } ) ] : [] ) ), el( 'td', {}, v ) ) ) ) );

}

const section = ( title, ...kids ) => el( 'section', {}, el( 'h3', { textContent: title } ), ...kids );
const copyable = ( text ) => [ el( 'pre', { textContent: text } ), el( 'button', { type: 'button', className: 'copy', textContent: 'Copy', onclick: ( e ) => navigator.clipboard.writeText( text ).then( () => { e.target.textContent = 'Copied'; setTimeout( () => e.target.textContent = 'Copy', 1500 ); } ) } ) ];

function paintAsset( info ) {

	const a = catalog.assets[ state.asset ], g = catalog.generators[ a.generator ], show = ( v ) => typeof v === 'boolean' ? ( v ? 'yes' : 'no' ) : String( v );
	const range = ( p ) => 'choices' in p ? p.choices.join( ', ' ) : 'min' in p ? `${p.min} to ${p.max} ${p.note}` : p.note;
	info.append( el( 'div', {}, el( 'h2', { textContent: label[ state.asset ] } ), el( 'p', { textContent: g.doc } ) ) );
	info.append( section( 'Size', table( [ [ 'Width', ( a.max[ 0 ] - a.min[ 0 ] ).toFixed( 2 ) + ' m' ], [ 'Height', ( a.max[ 1 ] - a.min[ 1 ] ).toFixed( 2 ) + ' m' ], [ 'Depth', ( a.max[ 2 ] - a.min[ 2 ] ).toFixed( 2 ) + ' m' ] ] ) ) );
	info.append( section( 'Triangles', table( a.tris.map( ( t, i ) => [ a.tris.length > 1 ? `Level ${i}` : 'Only level', t.toLocaleString( 'en' ) ] ) ) ) );
	const P = Object.entries( g.params );
	info.append( section( 'Parameters', P.length ? table( P.map( ( [ k, p ] ) => [ k.replace( /_$/, '' ), show( a.params[ k ] ), range( p ) ] ) ) : el( 'p', { textContent: 'This generator takes none.' } ) ) );
	const ok = ! a.warnings.length;
	info.append( section( 'Checks', el( 'p', { className: ok ? '' : 'bad', textContent: ok ? 'No inside-out surfaces, broken normals or wasteful detail levels.' : a.warnings.join( '. ' ) } ) ) );
	info.append( section( 'Materials', el( 'div', { className: 'chips' }, ...a.materials.map( ( m ) => el( 'button', { type: 'button', textContent: m, onclick: () => set( { material: m } ) } ) ) ) ) );
	const [ k, p ] = P.find( ( [ , p ] ) => 'min' in p ) ?? P[ 0 ] ?? [];
	if ( k ) info.append( section( 'Make a variation', ...copyable( `.\\assets my_${a.generator}=${a.generator} ${k}=${'min' in p ? + ( ( p.min + p.max ) / 2 ).toFixed( 1 ) : typeof p.default === 'number' ? p.default + 1 : p.default}` ) ) );

}

const originals = {};
let retry = 0;
function paintMaterial( info ) {

	const m = state.material, mat = M.lib[ m ], r = mat.userData.recipe, users = Object.keys( catalog.assets ).filter( ( n ) => catalog.assets[ n ].materials.includes( m ) && catalog.generators[ catalog.assets[ n ].generator ].family !== 'stage' );
	info.append( el( 'div', {}, el( 'h2', { textContent: m } ), el( 'p', { textContent: r ? `Layered on the ${r.base} surface${r.wear || r.spots ? `, chips down to ${r.under}` : ''}.` : 'Built by its own shader, so it has no weathering settings.' } ) ) );
	if ( r ) {

		originals[ m ] ??= { ...r };
		const recipe = () => `layered( '${m}', { ${Object.entries( M.lib[ m ].userData.recipe ).filter( ( [ , v ] ) => v !== null && v !== false ).map( ( [ k, v ] ) => `${k}: ${JSON.stringify( v ).replace( /"/g, '\'' )}` ).join( ', ' )} } );`;
		const code = copyable( recipe() ), change = ( o ) => {

			M.layered( m, { ...M.lib[ m ].userData.recipe, ...o } );
			code[ 0 ].textContent = recipe();
			clearTimeout( retry );
			retry = setTimeout( () => show( { refit: false } ), 120 );

		};
		const knobs = KNOBS.map( ( [ k, text, lo, hi ] ) => {

			const out = el( 'output', { textContent: ( + r[ k ] ).toFixed( 3 ).replace( /0$/, '' ) } );
			return el( 'label', { className: 'knob' }, text, el( 'input', { type: 'range', min: lo, max: hi, step: ( hi - lo ) / 100, value: r[ k ], oninput: ( e ) => { out.textContent = ( + e.target.value ).toFixed( 3 ).replace( /0$/, '' ); change( { [ k ]: + e.target.value } ); } } ), out );

		} );
		info.append( section( 'Weathering', ...knobs, el( 'button', { type: 'button', className: 'copy', textContent: 'Reset', onclick: () => { change( originals[ m ] ); paintPage(); } } ) ) );
		info.append( section( 'Recipe', ...code ) );

	}
	info.append( section( 'Used by', users.length ? el( 'div', { className: 'chips' }, ...users.map( ( n ) => el( 'button', { type: 'button', textContent: label[ n ], onclick: () => set( { asset: n, material: null, lod: 0 } ) } ) ) ) : el( 'p', { textContent: 'No asset uses it yet.' } ) ) );

}

function paintPage() {

	paintList();
	$( 'tab' ).replaceWith( Object.assign( segment( [ [ 'a', 'Assets' ], [ 'm', 'Materials' ] ], state.material ? 'm' : 'a', ( k ) => set( { material: k === 'm' ? state.material ?? catalog.assets[ state.asset ].materials[ 0 ] : null } ), 'What to inspect' ), { id: 'tab' } ) );
	const info = $( 'info' );
	info.replaceChildren();
	( state.material ? paintMaterial : paintAsset )( info );

	const bar = $( 'bar' ), a = catalog.assets[ state.asset ];
	bar.replaceChildren();
	if ( ! state.material ) {

		bar.append( segment( VIEWS, state.view, ( k ) => set( { view: k }, { refit: false } ), 'View' ) );
		bar.append( segment( a.tris.length > 1 ? ROWS : ROWS.slice( 0, 2 ), state.row, ( k ) => set( { row: k } ), 'Arrangement' ) );
		if ( a.tris.length > 1 && state.row !== 'lods' ) bar.append( segment( a.tris.map( ( _, i ) => [ i, `Level ${i}` ] ), state.lod, ( k ) => set( { lod: k }, { refit: false } ), 'Level of detail' ) );

	}
	const slider = ( text, key, lo, hi, step ) => el( 'label', {}, text, el( 'input', { type: 'range', min: lo, max: hi, step, value: state[ key ], oninput: ( e ) => { state[ key ] = + e.target.value; light(); address(); } } ) );
	bar.append( slider( 'Light from', 'turn', LIGHT - 180, LIGHT + 180, 1 ), slider( 'Sun', 'sun', 0, 1, .01 ), slider( 'Wet', 'wet', 0, 1, .01 ) );
	bar.append( segment( [ [ true, 'Turntable' ] ], state.spin, () => { state.spin = ! state.spin; orbit.spin = state.spin; paintPage(); }, 'Turntable' ) );

}

$( 'find' ).addEventListener( 'input', paintList );
addEventListener( 'keydown', ( e ) => {

	if ( e.target.matches( 'input' ) || e.ctrlKey || e.metaKey || e.altKey || ! /^Arrow(Up|Down)$/.test( e.key ) ) return;
	const rows = [ ...$( 'rows' ).querySelectorAll( '.row' ) ], i = rows.findIndex( ( r ) => r.hasAttribute( 'aria-current' ) );
	rows[ i + ( e.key === 'ArrowDown' ? 1 : - 1 ) ]?.click();
	e.preventDefault();

} );

light();
if ( ! auto ) paintPage();
await loading.to( .7, 'Preparing the graphics', 1.5 );
await show();

/** For tools/: show something and look at it from [ azimuth, elevation, fill ], or close up from [ azimuth, elevation, distance, x, y, z ]. */
window.app = Object.assign( engine, { catalog, label, state, orbit, box, MATERIALS, set: async ( change, cam ) => {

	Object.assign( state, change );
	light();
	await show();
	if ( cam?.length > 4 ) orbit.look( cam.slice( 3 ), cam[ 0 ], cam[ 1 ], cam[ 2 ] );
	else if ( cam ) orbit.fit( box, cam[ 0 ], cam[ 1 ], - .4, true, cam[ 2 ] ?? 1 );

} } );
if ( ! auto ) {

	addEventListener( 'resize', engine.resize );
	let last = performance.now(), settle = 30;
	renderer.setAnimationLoop( ( t ) => {

		const dt = Math.min( .05, ( t - last ) / 1000 );
		last = t;
		if ( paused ) return;
		orbit.update( dt );
		engine.frame( dt );
		if ( settle > 0 && -- settle === 0 ) loading.done();

	} );
	loading.to( 1, 'Ready' );

}
window.ready = true;
