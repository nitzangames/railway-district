// The endless line, cut into 72 m stretches. Every module of the railway repeats evenly in that length, so any stretch joins any other;
// which may follow which is decided in sim/routeLogic.js. Pure data: the game places these, and the light bake reads the same lists.
// Local coordinates: z from 0 (near end) to -72 (far end), x as in the game.
import { PITCH, rand } from './layout.js';
import { STRETCH as LENGTH, STRETCHES } from '../sim/balance.js';

export { LENGTH };
const H90 = Math.PI / 2, YARD = - .30, PLAT = 1.10, RAIL = .184, EDGE = 5.86, TOP = 5.4, CUT = 11.3;
export const DECK = PLAT, PLATFORM_EDGE = EDGE, RAIL_TOP = RAIL;

/** Collects items for one stretch: `out`, with random numbers of its own. */
const plot = ( seed ) => ( { R: rand( seed ), out: [] } );
function put( p, a, x, y, z, ry = 0, k = 1, extra ) { p.out.push( { a, p: [ x, y, z ], r: [ 0, ry, 0 ], k, s: + p.R().toFixed( 4 ), ...extra } ); }
function pick( p, a ) { return a[ Math.floor( p.R() * a.length ) ]; }

/** Three tracks, ground, gantries high enough to run under on a roof. points: with a crossover between the middle and the right track. bare: no masts (tunnel). */
function line( p, { points = false, bare = false, wall = false } = {} ) {

	const { R } = p, own = ( z, a, b ) => points && z + 30 < a && z + 30 > b;
	for ( const t of [ - 1, 0, 1 ] ) {

		const x = t * PITCH, timber = t === - 1;
		for ( let i = 0; i < 12; i ++ ) for ( const s of [ - 1, 1 ] ) {

			if ( t >= 0 && own( - 6 * i - 3, 18, - 30 ) ) continue;
			put( p, 'rail', x + s * ( 1.435 / 2 + .036 ), 0, - 6 * i - 3, s > 0 ? 0 : Math.PI );
			if ( timber && i % 2 === 0 ) put( p, 'fishplate', x + s * ( 1.435 / 2 + .036 ), 0, - 6 * i );

		}
		for ( let i = 0; i < 120; i ++ ) {

			const z = - .3 - .6 * i;
			if ( t >= 0 && ( own( z, 6.41, - 18.41 ) || ( t === 1 && own( z, 14.61, 6 ) ) || ( t === 0 && own( z, - 18, - 26.61 ) ) ) ) continue;
			put( p, timber ? 'sleeper_timber' + Math.floor( R() * 3 ) : 'sleeper_concrete', x + ( R() - .5 ) * .02, timber ? ( R() - .5 ) * .008 : 0, z, ( R() - .5 ) * .008 + ( R() < .5 ? Math.PI : 0 ) );

		}
		for ( let i = 0; i < 60; i ++ ) put( p, 'ballast' + Math.floor( R() * 3 ), x, 0, - .6 - 1.2 * i, R() < .5 ? Math.PI : 0 );

	}
	if ( points ) put( p, 'turnout', 0, 0, - 30 );
	for ( let i = 0; i < 6; i ++ ) put( p, 'ground', 0, 0, - 6 - 12 * i );
	for ( const z of [ - 12, - 48 ] ) if ( ! bare ) put( p, 'gantry', 0, 0, z );
	for ( const z of [ - 30, - 66 ] ) if ( ! bare ) put( p, 'feeder', 0, 0, z );
	if ( ! wall ) for ( let i = 0; i < 24; i ++ ) put( p, 'trough', - 7.35, - .30, - 1.5 - 3 * i );

}

/** Brick works front, side -1 left or 1 right, from bay a to bay b (4.5 m each). */
function works( p, side, a = 0, b = 16, { ivy = [], pipes = [], escape = - 1, sign = - 1 } = {} ) {

	const { R } = p, X = side * 12.7, ry = - side * H90, BAY = 4.5, ST = 4.2, on = ( d ) => X - side * d;
	for ( let i = a; i < b; i ++ ) {

		const z = - BAY * ( i + .5 ), dock = i % 4 === 1 || i % 4 === 2;
		put( p, dock ? pick( p, [ 'wh_ground0', 'wh_ground2' ] ) : 'wh_ground1', X, YARD, z, ry );
		for ( let f = 1; f < 3; f ++ ) {

			const q = R();
			put( p, q < .72 ? pick( p, [ 'wh_upper0', 'wh_upper1' ] ) : q < .88 ? 'wh_upper2' : 'wh_upper3', X, YARD + f * ST, z, ry );

		}
		for ( let f = 1; f <= 3; f ++ ) put( p, 'wh_band', X, YARD + f * ST, z, ry );
		put( p, 'wh_cornice', X, YARD + 3 * ST + .12, z, ry );
		for ( let f = 0; f < 3; f ++ ) put( p, 'wh_pilaster', X, YARD + f * ST, z + BAY / 2, ry );
		if ( i % 4 === 0 ) for ( let f = 0; f < 3; f ++ ) put( p, 'downpipe', X, YARD + f * ST, z + BAY / 2 - .52, ry );
		if ( ! dock ) for ( const d of [ - .9, .8 ] ) if ( R() < .7 ) put( p, pick( p, [ 'moss0', 'moss1' ] ), on( .115 ), YARD - .005, z + d, ry, .8 + R() * .5 );

	}
	put( p, 'wh_end', side * ( 12.7 + 6.3 ), YARD, - BAY * a + .02, 0 );
	put( p, 'wh_end', side * ( 12.7 + 6.3 ), YARD, - BAY * b - .02, Math.PI );
	if ( escape >= 0 ) for ( let f = 1; f < 3; f ++ ) put( p, 'fire_escape', on( .08 ), YARD + f * ST - .72, - BAY * ( escape + .5 ), ry );
	if ( sign >= 0 ) put( p, 'ghost_sign', on( .082 ), YARD + 3 * ST + .95, - BAY * ( sign + .5 ), ry );
	ivy.forEach( ( i, n ) => put( p, 'ivy' + n % 2, on( .02 ), YARD, - BAY * i, ry, 1.1 + n * .1 ) );
	pipes.forEach( ( k, i ) => k && put( p, 'pipes_' + k, X, YARD + ST + .22, - BAY * ( a + i + 1 ), ry ) );

}

/** Low retaining wall with the street behind it. blocks: [ asset, z, distance from the centre ] */
function street( p, side, z0, z1, blocks = [], trees = [] ) {

	for ( let z = z0 - 2; z > z1; z -= 4 ) put( p, Math.round( z / 4 ) % 3 === 0 ? 'low_wall1' : 'low_wall0', side * CUT, - .42, z, - side * H90 );
	for ( const [ a, z, x = 19.5, y = 1.1 ] of blocks ) put( p, a, side * x, y, z, - side * H90 );
	for ( const z of trees ) put( p, pick( p, [ 'tree0', 'tree1' ] ), side * ( 13.4 + p.R() * .8 ), .9, z, p.R() * 6, .95 + p.R() * .2 );
	for ( let z = z0 - 1; z > z1; z -= 3.6 ) if ( p.R() < .45 ) put( p, pick( p, [ 'moss0', 'moss1' ] ), side * ( CUT - .11 ), - .425, z - p.R(), - side * H90, .9 + p.R() * .5 );

}

/** Walls of a cutting, with the city on top. */
function cutting( p, z0, z1, blocks = [] ) {

	const n = Math.round( ( z0 - z1 ) / 4.5 );
	for ( let i = 0; i < n; i ++ ) for ( const s of [ - 1, 1 ] ) {

		put( p, ( i * 2 + s + 9 ) % 9 === 3 ? 'cutting1' : 'cutting0', s * CUT, - .42, z0 - 4.5 * ( i + .5 ), - s * H90 );
		if ( p.R() < .6 ) put( p, pick( p, [ 'moss0', 'moss1' ] ), s * ( CUT - .11 ), - .425, z0 - 4.5 * i - 1 - p.R() * 2, - s * H90, 1 + p.R() * .5 );

	}
	for ( const [ a, s, z, x = 19.5 ] of blocks ) put( p, a, s * x, TOP - .3, z, - s * H90 );

}

/** Piers that close the gap between a bridge and the walls that run up to it. */
function piers( p, ...at ) { for ( const z of at ) for ( const s of [ - 1, 1 ] ) put( p, 'pier', s * ( CUT - .3 ), YARD, z, s > 0 ? 0 : Math.PI ); }

function terrace( p, ...at ) { for ( const z of at ) for ( const s of [ - 1, 1 ] ) put( p, 'terrace36', s * ( CUT + 1.0 ), TOP - .22, z, - s * H90 ); }

/** Platform over the middle 48 m, a ramp at each end. */
function station( p, { canopy = [ - 15, - 57 ], sign = 'station_sign', kiosk = true } = {} ) {

	const { R } = p;
	put( p, 'ramp_up', EDGE, PLAT, - 6 );
	for ( let i = 0; i < 4; i ++ ) put( p, 'platform', EDGE, PLAT, - 18 - 12 * i );
	put( p, 'ramp_down', EDGE, PLAT, - 66 );
	for ( let i = 0; i < 10; i ++ ) put( p, 'platform_wall', EDGE + 5, PLAT, - 14.4 - 4.8 * i, - H90 );
	for ( let z = canopy[ 0 ]; z >= canopy[ 1 ]; z -= 6 ) put( p, 'canopy', EDGE, PLAT, z );
	for ( const z of canopy[ 0 ] - canopy[ 1 ] > 30 ? [ - 20, - 36, - 52 ] : [ ( canopy[ 0 ] + canopy[ 1 ] ) / 2 ] ) put( p, sign, EDGE + 2.0, PLAT + 2.55, z );
	for ( const z of [ - 17.4, - 27, - 41.5, - 50.5 ] ) put( p, 'bench', EDGE + 4.35, PLAT, z, - H90 );
	if ( kiosk ) for ( const z of [ - 32, - 33.1 ] ) put( p, 'ticket_machine', EDGE + 4.42, PLAT, z, - H90 );
	put( p, 'clock', EDGE + 2.0, PLAT + 2.72, kiosk ? - 33.9 : - 27.9 );
	[ - 22.2, - 30, - 38.6, - 45, - 54.2 ].forEach( ( z, i ) => put( p, 'poster' + ( i + ( kiosk ? 0 : 1 ) ) % 3, EDGE + 4.978, PLAT + 1.42, z, - H90 ) );
	[ - 24.8, - 36.3, - 47.6 ].forEach( ( z, i ) => put( p, 'tag' + i % 3, EDGE + 4.994, PLAT + 1.35, z, - H90 ) );
	for ( const z of [ - 19.4, - 43.4, - 57.6 ] ) put( p, 'bin', EDGE + 4.3, PLAT, z );
	for ( const z of kiosk ? [ - 6.5, - 65.5 ] : [ - 4, - 13.4, - 58.6, - 68 ] ) put( p, 'lamp_post', EDGE + 4.9, z < - 12 && z > - 60 ? PLAT : - .2, z, Math.PI );
	for ( let i = 0; i < 8; i ++ ) put( p, pick( p, [ 'litter0', 'litter1' ] ), EDGE + 2.2 + R() * 2.2, PLAT, - 14 - R() * 44, R() * 6.28, .8 + R() * .5 );
	for ( const [ z, g ] of [ [ - 16, 'graf0' ], [ - 27.5, 'graf1' ], [ - 39, 'tag2' ], [ - 51, 'graf0' ] ] ) put( p, g, EDGE + .216, PLAT - .72, z, - H90, .52 );

}

/** Things left standing in the yard on one side. */
function clutter( p, side, list ) { for ( const [ a, x, z, ry = 0, y = YARD ] of list ) put( p, a, side * x, y, z, ry ); }

/** Plants in the cess and between the tracks, patchy along the line. left/right: which verges are open ground. */
function weeds( p, { left = true, right = true, phase = 0, amount = 1 } = {} ) {

	const { R } = p, tuft = ( x, z, y, d, k = 1 ) => R() < d * amount && put( p, R() < .62 ? pick( p, [ 'grass0', 'grass1', 'grass2' ] ) : pick( p, [ 'weed0', 'weed1', 'weed2' ] ), x, y, z, R() * 6.28, k * ( .6 + R() * .7 ) );
	for ( let z = - .3; z > - LENGTH; z -= .42 ) {

		const q = 2 * Math.PI * z / LENGTH, dens = Math.max( 0, Math.sin( q * 2 + phase ) * .5 + Math.sin( q * 3 + phase * 2 ) * .6 + .25 );
		tuft( - 6.75 + ( R() - .5 ) * .5, z, - .30, dens * .45, .8 );
		tuft( - 2.1 + ( R() - .5 ) * .9, z, - .13, dens * .14, .6 );
		tuft( 2.1 + ( R() - .5 ) * .9, z, - .13, dens * .10, .6 );
		tuft( - PITCH + ( R() - .5 ) * 2.6, z, - .07, dens * .2, .6 );
		if ( left ) { tuft( - 7.75 - R() * .5, z, - .40, dens * .9 ); tuft( - 8.6 - R() * 1.6, z, - .37, dens * .4 ); tuft( - 11.1 + R() * .2, z, - .34, .4 * dens + .08 ); }
		if ( right ) { tuft( 8.4 + R() * 2.4, z, - .38, dens * .9 ); tuft( 5.9 + R() * .5, z, - .30, dens * .35, .8 ); }

	}

}

const PIPES = [ 'wall', 'valve', 'drop', null, null, null, 'wall', 'plain', 'loop', 'plain', 'valve', 'plain', 'loop', 'plain', 'drop' ];

/** kind -> { build, deep: below street level, platform: [ z from, z to ] at full height, around: what the light bake puts before and after } */
export const SEGMENTS = {
	kestrel: { platform: [ - 12, - 60 ], around: [ 'mill', 'sheds' ], build( p ) {

		line( p, { points: true } );
		works( p, - 1, 0, 16, { ivy: [ 3.9, 8.1, 12 ], pipes: PIPES, escape: 5, sign: 8 } );
		station( p );
		street( p, 1, 0, - 12 );
		street( p, 1, - 60, - 72 );
		for ( const [ a, z, x ] of [ [ 'city2', - 5, 19 ], [ 'city0', - 27, 19 ], [ 'city6', - 50, 18.5 ] ] ) put( p, a, x, 1.1, z, - H90 );
		put( p, 'city5', - 32, 0, - 22, H90 );
		put( p, 'city3', - 34, 0, - 56, H90 );
		for ( const z of [ - 12.5, - 34, - 47, - 64 ] ) put( p, pick( p, [ 'tree0', 'tree1' ] ), 13.6, .9, z, p.R() * 6 );
		clutter( p, - 1, [ [ 'cabinet', 8.75, - 18.8, H90, - .26 ], [ 'pallets', 11.2, - 19.6, .2 ], [ 'drums', 11.1, - 14.2, 1.1 ], [ 'cable_drum', 9.3, - 23.3, .5, - .38 ], [ 'sleeper_stack', 9.2, - 36.5, .05, - .33 ], [ 'spare_rails', 8.7, - 43.5, .02, - .33 ], [ 'bag_open', 9.55, - 52, .3, - .40 ], [ 'bag_closed', 9.35, - 53.3, 1.1, - .40 ], [ 'shrub0', 11.8, - 60, 2, - .34 ] ] );
		for ( const z of [ - 12, - 30, - 48, - 66 ] ) put( p, 'lamp_post', - 10.55, YARD - .02, z );
		weeds( p, { right: false } );

	} },
	sheds: { around: [ 'kestrel', 'halt' ], build( p ) {

		line( p );
		put( p, 'workshop', - 12.7, YARD, - 14, H90 );
		put( p, 'workshop', - 12.7, YARD, - 33, H90 );
		works( p, - 1, 10, 16, { ivy: [ 13 ] } );
		street( p, 1, 0, - 72, [ [ 'city7', - 13, 20 ], [ 'city2', - 36, 19 ], [ 'city6', - 58, 18.5 ] ], [ - 3, - 24, - 47, - 69 ] );
		put( p, 'city1', - 36, 0, - 12, H90 );
		put( p, 'city5', - 34, 0, - 44, H90 );
		clutter( p, - 1, [ [ 'pallets', 9.6, - 4, 1.7 ], [ 'pallets', 9.2, - 23.6, .3 ], [ 'pallets', 10.8, - 23.2, .1 ], [ 'cable_drum', 9.1, - 41.8, .9, - .38 ], [ 'cable_drum', 10.2, - 43.4, .3, - .38 ], [ 'drums', 11.3, - 42.5, - .4 ], [ 'rubble', 10, - 52, .4, - .40 ], [ 'sleeper_stack', 9.4, - 62, .05, - .33 ], [ 'spoil', 9.6, - 67.5, 1.2, - .40 ], [ 'cabinet', 8.75, - 30, H90, - .26 ], [ 'shrub1', 11.6, - 24.6, 1, - .34 ], [ 'shrub0', 11.9, - 43.8, 3, - .34 ] ] );
		clutter( p, 1, [ [ 'spare_rails', 9.4, - 20, .03, - .36 ], [ 'bag_closed', 9.8, - 39, .6, - .40 ], [ 'bag_open', 9.7, - 40.4, 2, - .40 ], [ 'shrub1', 10.1, - 55, 2, - .36 ] ] );
		for ( const z of [ - 6, - 24, - 42, - 60 ] ) put( p, 'lamp_post', - 10.0, YARD - .02, z );
		weeds( p, { phase: 1.3 } );

	} },
	halt: { platform: [ - 12, - 60 ], around: [ 'sheds', 'gate_in' ], build( p ) {

		line( p );
		station( p, { canopy: [ - 27, - 39 ], sign: 'halt_sign', kiosk: false } );
		street( p, 1, 0, - 12 );
		street( p, 1, - 60, - 72 );
		street( p, - 1, 0, - 72, [ [ 'city0', - 14, 19 ], [ 'city7', - 38, 20 ], [ 'city2', - 61, 19 ] ], [ - 2, - 26, - 50 ] );
		put( p, 'city7', 20, 1.1, - 16, - H90 );
		put( p, 'city6', 18.5, 1.1, - 42, - H90 );
		put( p, 'city3', 36, 0, - 60, - H90 );
		for ( const z of [ - 3, - 29, - 54, - 68 ] ) put( p, pick( p, [ 'tree0', 'tree1' ] ), 13.6, .9, z, p.R() * 6 );
		clutter( p, - 1, [ [ 'sleeper_stack', 9.1, - 9, .06, - .33 ], [ 'spare_rails', 8.9, - 27, .02, - .33 ], [ 'cabinet', 8.75, - 45, H90, - .26 ], [ 'shrub0', 10.4, - 20, 1, - .36 ], [ 'shrub1', 10.2, - 56, 2, - .36 ] ] );
		for ( const z of [ - 18, - 36, - 54 ] ) put( p, 'lamp_post', - 9.6, YARD - .04, z );
		weeds( p, { right: false, phase: 2.6 } );

	} },
	mill: { around: [ 'gate_out', 'kestrel' ], build( p ) {

		line( p, { points: true } );
		works( p, 1, 0, 16, { ivy: [ 2.2, 9.6 ], pipes: [ null, 'wall', 'loop', 'plain', 'valve', 'drop', null, null, null, null, 'wall', 'plain', 'valve', 'drop' ], escape: 7, sign: 11 } );
		street( p, - 1, 0, - 72, [ [ 'city6', - 11, 18.5 ], [ 'city0', - 34, 19 ], [ 'city7', - 59, 20 ] ], [ - 22, - 46, - 71 ] );
		put( p, 'city5', 34, 0, - 20, - H90 );
		put( p, 'city1', - 38, 0, - 50, H90 );
		clutter( p, 1, [ [ 'pallets', 10.9, - 12.6, 1.4 ], [ 'pallets', 11.1, - 14.2, 1.7 ], [ 'drums', 10.6, - 26.4, 2.2 ], [ 'cable_drum', 9.7, - 38.4, .4, - .38 ], [ 'bag_closed', 10.2, - 47, .4, - .38 ], [ 'pallets', 10.8, - 62, .2 ], [ 'shrub1', 11.7, - 33, 1, - .34 ] ] );
		clutter( p, - 1, [ [ 'spoil', 9.4, - 16, .6, - .40 ], [ 'cabinet', 8.75, - 33, H90, - .26 ], [ 'sleeper_stack', 9.3, - 55, .03, - .33 ], [ 'shrub0', 10.3, - 42, 1, - .36 ] ] );
		for ( const z of [ - 10, - 30, - 50, - 70 ] ) put( p, 'lamp_post', 10.6, YARD - .02, z, Math.PI );
		weeds( p, { phase: 3.9 } );

	} },
	viaduct: { around: [ 'sheds', 'gate_in' ], build( p ) {

		line( p );
		put( p, 'viaduct', 0, 0, - 30 );
		piers( p, - 20.2, - 39.8 );
		street( p, - 1, 0, - 20, [ [ 'city2', - 9, 19 ] ], [ - 2 ] );
		street( p, - 1, - 40, - 72, [ [ 'city0', - 53, 19 ] ], [ - 41, - 67 ] );
		street( p, 1, 0, - 20, [ [ 'city6', - 9, 18.5 ] ], [ - 1 ] );
		street( p, 1, - 40, - 72, [ [ 'city7', - 55, 20 ] ], [ - 42, - 70 ] );
		put( p, 'city3', - 40, 0, - 34, H90 );
		put( p, 'city5', 40, 0, - 26, - H90 );
		clutter( p, - 1, [ [ 'rubble', 9.6, - 14, .3, - .40 ], [ 'pallets', 9.3, - 47, 1 ], [ 'cabinet', 8.75, - 6, H90, - .26 ], [ 'shrub0', 10.2, - 62, 1, - .36 ] ] );
		clutter( p, 1, [ [ 'spoil', 9.6, - 50, .6, - .40 ], [ 'bag_open', 9.5, - 12, 2, - .40 ], [ 'shrub1', 10.2, - 8, 2, - .36 ] ] );
		for ( const z of [ - 16, - 44, - 60 ] ) put( p, 'lamp_post', - 9.6, YARD - .04, z );
		weeds( p, { phase: 5 } );

	} },
	gate_in: { around: [ 'halt', 'cutting' ], build( p ) {

		line( p );
		put( p, 'overbridge', 0, 0, - 52 );
		piers( p, - 58.2 );
		works( p, - 1, 0, 10, { ivy: [ 5 ], pipes: [ 'wall', 'plain', 'loop', 'valve', 'drop' ] } );
		street( p, - 1, - 44, - 48 );
		street( p, 1, 0, - 48, [ [ 'city2', - 10, 19 ], [ 'city0', - 33, 19 ] ], [ - 1, - 21, - 43 ] );
		cutting( p, - 58.5, - 72, [ [ 'city1', - 1, - 67.6 ], [ 'city6', 1, - 68 ] ] );
		clutter( p, - 1, [ [ 'pallets', 10.9, - 7, .3 ], [ 'drums', 11.1, - 24, 2 ], [ 'cabinet', 8.75, - 36, H90, - .26 ], [ 'shrub1', 8.6, - 60, 1, - .36 ] ] );
		clutter( p, 1, [ [ 'sleeper_stack', 9.6, - 15, .1, - .36 ], [ 'rubble', 9.8, - 62, 1, - .42 ] ] );
		for ( const z of [ - 14, - 34 ] ) put( p, 'lamp_post', - 10.2, YARD - .02, z );
		weeds( p, { phase: .7 } );

	} },
	cutting: { deep: true, around: [ 'gate_in', 'tunnel' ], build( p ) {

		line( p );
		terrace( p, - 18, - 54 );
		cutting( p, 0, - 72, [ [ 'city0', - 1, - 15.2 ], [ 'city5', 1, - 16.7 ], [ 'city2', - 1, - 36 ], [ 'city7', 1, - 38.75 ], [ 'city6', - 1, - 55.4 ], [ 'city6', 1, - 59.3 ] ] );
		for ( const [ s, z ] of [ [ - 1, - 4 ], [ 1, - 5 ], [ - 1, - 26 ], [ 1, - 30 ], [ - 1, - 48 ], [ 1, - 53 ] ] ) put( p, pick( p, [ 'tree0', 'tree1' ] ), s * 13.7, TOP - .3, z, p.R() * 6 );
		clutter( p, - 1, [ [ 'sleeper_stack', 9, - 20, .1, - .36 ], [ 'shrub0', 8.7, - 9, 1, - .36 ], [ 'shrub1', 9.2, - 44, 2, - .36 ], [ 'cabinet', 8.75, - 57, H90, - .26 ] ] );
		clutter( p, 1, [ [ 'spoil', 9.4, - 26, 1.2, - .40 ], [ 'shrub1', 9.5, - 13, 2, - .36 ], [ 'shrub0', 9.7, - 50, 3, - .36 ] ] );
		weeds( p, { phase: 2, amount: 1.2 } );

	} },
	tunnel: { deep: true, dark: true, around: [ 'cutting', 'gate_out' ], build( p ) {

		line( p, { bare: true, wall: true } );
		put( p, 'tunnel_mouth', 0, 0, - .6 );
		for ( let i = 0; i < 4; i ++ ) put( p, 'tunnel_bore', 0, 0, - 18 - 12 * i );
		put( p, 'tunnel_mouth', 0, 0, - 71.4, Math.PI );
		weeds( p, { left: false, right: false, amount: .25 } );

	} },
	gate_out: { around: [ 'tunnel', 'mill' ], build( p ) {

		line( p );
		cutting( p, 0, - 13.5, [ [ 'city7', - 1, - 4 ], [ 'city2', 1, - 5 ] ] );
		put( p, 'overbridge', 0, 0, - 20 );
		piers( p, - 13.8 );
		street( p, - 1, - 24, - 72, [ [ 'city0', - 41, 19 ], [ 'city6', - 63, 18.5 ] ], [ - 29, - 53, - 71 ] );
		street( p, 1, - 24, - 72, [ [ 'city7', - 36.9, 20 ], [ 'city0', - 58.45, 19 ] ], [ - 30, - 54 ] );
		put( p, 'city5', - 36, 0, - 50, H90 );
		clutter( p, - 1, [ [ 'cable_drum', 9.2, - 35, .4, - .38 ], [ 'pallets', 9.5, - 49, 1.2 ], [ 'shrub1', 8.7, - 7, 1, - .36 ] ] );
		clutter( p, 1, [ [ 'spare_rails', 9.4, - 40, .02, - .36 ], [ 'bag_closed', 9.6, - 58, 1, - .40 ], [ 'shrub0', 9.4, - 10, 1, - .36 ] ] );
		for ( const z of [ - 34, - 52, - 70 ] ) put( p, 'lamp_post', - 9.6, YARD - .04, z );
		weeds( p, { phase: 4.4 } );

	} }
};
/** The same kinds in the same order as the rules know them by number. */
export const KINDS = STRETCHES;

/** What stands in one stretch, in local coordinates. */
export function buildSegment( kind ) {

	const p = plot( 101 + KINDS.indexOf( kind ) * 37 );
	SEGMENTS[ kind ].build( p );
	return p.out;

}

/** City beyond the line: far enough to travel with the runner, relative to them. */
export function buildSkyline() {

	const p = plot( 9 );
	put( p, 'apron', 0, - .62, - 60 );
	for ( const [ a, x, z, ry, k ] of [ [ 'city4', 62, - 430, - .5, 1.5 ], [ 'city4', - 74, - 470, .3, 1.7 ], [ 'city3', - 22, - 520, 0, 1.6 ], [ 'city5', 26, - 560, 0, 1.9 ], [ 'city4', 4, - 640, .1, 2.0 ], [ 'city3', 118, - 480, - .3, 1.6 ], [ 'city1', - 136, - 400, .6, 1.8 ], [ 'city5', - 120, - 560, .2, 2.0 ], [ 'city4', 150, - 600, - .2, 1.6 ] ] ) put( p, a, x, 0, z, ry, k );
	return p.out;

}

const all = new Set( buildSkyline().map( ( i ) => i.a ) );
for ( const k of KINDS ) for ( const i of buildSegment( k ) ) all.add( i.a );
export const SEGMENT_ASSETS = [ ...all ];
