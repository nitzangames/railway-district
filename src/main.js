import { createLoading } from './loading.js';
import { createEngine, Q } from './engine.js';
import { buildLayout, LODS } from './world/layout.js';
import { addBlock, updateWorld } from './world/world.js';
import { CAMERAS } from './cameras.js';
import { createFlycam } from './flycam.js';
import { loadPerson, PERSON_SURFACES } from './character/person.js';
import { createRide } from './character/ride.js';

const loading = createLoading( ! Q.has( 'auto' ) );
const t0 = performance.now();
const log = ( ...a ) => console.log( `[${( ( performance.now() - t0 ) / 1000 ).toFixed( 2 )}s]`, ...a );

const layout = buildLayout();
const fixed = Q.has( 'w' );
const [ engine, runner ] = await Promise.all( [
	createEngine( { loading, names: [ ...new Set( layout.map( i => i.a ) ) ], surfaces: PERSON_SURFACES, size: () => fixed ? [ + Q.get( 'w' ), + Q.get( 'h' ) ] : [ innerWidth, innerHeight ] } ),
	loadPerson( Q.get( 'person' ) || undefined )
] );
const { renderer, camera, world, pipe } = engine;
addBlock( world, layout, LODS );
const ride = createRide( engine, runner );
engine.before.push( ride.update );
log( 'world', JSON.stringify( world.stats ), 'chunks', world.chunkCount );

function setCamera( name ) {

	// "ride:shot,seconds": along with the runner, from some way into the run.
	if ( name.startsWith( 'ride' ) ) { const [ shot, t = 0 ] = name.slice( 5 ).split( ',' ); return ride.start( shot || 'chase', + t ); }
	ride.stop();
	// "orbit:azimuth,elevation,distance,targetY,fov[,targetX,targetZ]" or a named review view.
	let c = CAMERAS[ name ] ?? CAMERAS.hero;
	if ( name.startsWith( 'orbit' ) ) {

		const [ az, el, d, ty = 1.5, fov = 40, tx = 0, tz = 0 ] = name.slice( 6 ).split( ',' ).map( Number );
		const a = az * Math.PI / 180, e = el * Math.PI / 180;
		c = { fov, t: [ tx, ty, tz ], p: [ tx + d * Math.sin( a ) * Math.cos( e ), ty + d * Math.sin( e ), tz - d * Math.cos( a ) * Math.cos( e ) ] };

	}
	camera.fov = c.fov;
	camera.position.fromArray( c.p );
	camera.lookAt( ...c.t );
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld();
	pipe.cut();

}

// Build the scene pipelines on driver threads up front instead of one by one inside the first frame.
const t1 = performance.now();
setCamera( Q.get( 'cam' ) || 'hero' );
updateWorld( world, camera.position );
await loading.to( .72, 'Preparing the graphics', 2.5 );
ride.person.group.visible = true;
const built = await pipe.compile( ( share ) => loading.to( .72 + .25 * share ) );
ride.person.group.visible = ride.on;
log( built, 'pipelines', ( ( performance.now() - t1 ) / 1000 ).toFixed( 1 ) + 's' );

// Automation hooks used by tools/.
window.app = Object.assign( engine, { setCamera, ride } );

if ( ! Q.has( 'auto' ) ) {

	const fly = createFlycam( camera, renderer.domElement, setCamera, ride );
	if ( ! fixed ) addEventListener( 'resize', engine.resize );
	let last = performance.now(), settle = 40;
	renderer.setAnimationLoop( ( t ) => {

		const dt = Math.min( .05, ( t - last ) / 1000 );
		last = t;
		fly( dt );
		engine.frame( dt );
		// The first frames still collect samples; show the scene once they have settled.
		if ( settle > 0 && -- settle === 0 ) loading.done();

	} );
	if ( location.hash === '#runner' ) ride.start();
	loading.to( 1, 'Ready' );

}
window.ready = true;
