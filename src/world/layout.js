// Deterministic placement for the benchmark corridor. Pure data: used by the runtime and, through JSON, by the Cycles bake.
export const PITCH = 4.2;
export const Z0 = 18, Z1 = - 138;          // world extent along the track, camera travels towards -Z

export function rand( seed ) {

	let a = seed >>> 0;
	return () => {

		a = ( a + 0x6D2B79F5 ) | 0;
		let t = Math.imul( a ^ ( a >>> 15 ), 1 | a );
		t = ( t + Math.imul( t ^ ( t >>> 7 ), 61 | t ) ) ^ t;
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;

	};

}

export function buildLayout( seed = 7 ) {

	const R = rand( seed ), out = [];
	const put = ( a, x, y, z, ry = 0, k = 1, extra ) => out.push( { a, p: [ x, y, z ], r: [ 0, ry, 0 ], k, s: + R().toFixed( 4 ), ...extra } );

	for ( const t of [ - 1, 0, 1 ] ) {

		const x = t * PITCH, timber = t === - 1;
		// The crossover brings its own rails over 18..-30 and its own bearers where the two routes share or part.
		const own = ( z, a, b ) => t >= 0 && z < a && z > b;
		for ( let z = Z0; z > Z1; z -= 6 ) for ( const s of [ - 1, 1 ] ) {

			if ( own( z - 3, 18, - 30 ) ) continue;
			put( 'rail', x + s * ( 1.435 / 2 + .036 ), 0, z - 3, s > 0 ? 0 : Math.PI );
			if ( timber && Math.round( ( Z0 - z ) / 6 ) % 2 === 0 ) put( 'fishplate', x + s * ( 1.435 / 2 + .036 ), 0, z );

		}
		for ( let z = Z0 - .3, i = 0; z > Z1; z -= .6, i ++ ) {

			if ( own( z, 6.41, - 18.41 ) || ( t === 1 && own( z, 14.61, 6 ) ) || ( t === 0 && own( z, - 18, - 26.61 ) ) ) continue;
			const jx = ( R() - .5 ) * .02, jr = ( R() - .5 ) * .008;
			put( timber ? 'sleeper_timber' + Math.floor( R() * 3 ) : 'sleeper_concrete', x + jx, timber ? ( R() - .5 ) * .008 : 0, z, jr + ( R() < .5 ? Math.PI : 0 ) );

		}
		for ( let z = Z0 - .6; z > Z1; z -= 1.2 ) put( 'ballast' + Math.floor( R() * 3 ), x, 0, z, R() < .5 ? Math.PI : 0 );

	}

	put( 'turnout', 0, 0, 0 );
	for ( let z = Z0 - 6; z > Z1; z -= 12 ) put( 'ground', 0, 0, z );

	const YARD = - .30, PLAT = 1.10, H90 = Math.PI / 2;
	const pick = ( a ) => a[ Math.floor( R() * a.length ) ];

	// --- vehicles: freight on the left siding, a commuter set waiting at the platform ----------------------------
	const RAIL = .184;
	put( 'tank_wagon', - PITCH, RAIL, - 8.4 );
	put( 'container_wagon', - PITCH, RAIL, - 23.1, 0, 1, { s: .11 } );
	put( 'hopper', - PITCH, RAIL, - 37.3, 0, 1, { s: .47 } );
	put( 'tank_cream', - PITCH, RAIL, - 50.8, Math.PI );
	put( 'container_pair', - PITCH, RAIL, - 64.8, 0, 1, { s: .83 } );
	put( 'emu_cab', PITCH, RAIL, - 35.5, Math.PI );
	put( 'emu_mid', PITCH, RAIL, - 55.5, 0 );
	put( 'emu_mid', PITCH, RAIL, - 75.5, Math.PI );

	// --- ironworks -----------------------------------------------------------------------------------------------
	const FX = - 12.7, BAY = 4.5, ST = 4.2, bays = 16, zb = 16;
	for ( let i = 0; i < bays; i ++ ) {

		const z = zb - BAY * ( i + .5 ), dock = i % 4 === 1 || i % 4 === 2;
		put( dock ? pick( [ 'wh_ground0', 'wh_ground2' ] ) : 'wh_ground1', FX, YARD, z, H90 );
		for ( let f = 1; f < 3; f ++ ) {

			const q = R();
			put( q < .72 ? pick( [ 'wh_upper0', 'wh_upper1' ] ) : q < .88 ? 'wh_upper2' : 'wh_upper3', FX, YARD + f * ST, z, H90 );

		}
		for ( let f = 1; f <= 3; f ++ ) put( 'wh_band', FX, YARD + f * ST, z, H90 );
		put( 'wh_cornice', FX, YARD + 3 * ST + .12, z, H90 );
		for ( let f = 0; f < 3; f ++ ) put( 'wh_pilaster', FX, YARD + f * ST, z + BAY / 2, H90 );
		if ( i % 4 === 0 ) for ( let f = 0; f < 3; f ++ ) put( 'downpipe', FX, YARD + f * ST, z + BAY / 2 - .52, H90 );

	}
	for ( let f = 1; f < 3; f ++ ) put( 'fire_escape', FX + .08, YARD + f * ST - .72, zb - BAY * 5.5, H90 );
	put( 'ghost_sign', FX + .082, YARD + 3 * ST + .95, zb - BAY * 8.5, H90 );
	put( 'ivy0', FX + .02, YARD, zb - BAY * 3.9, H90, 1.1 );
	put( 'ivy1', FX + .02, YARD, zb - BAY * 8.1, H90, 1.25 );
	put( 'ivy0', FX + .02, YARD, zb - BAY * 12, H90, 1.35 );

	// Steam main and air line above the ground storey, one module per pilaster; they break off where the fire escape comes down.
	const pipes = [ 'wall', 'valve', 'drop', null, null, null, 'wall', 'plain', 'loop', 'plain', 'valve', 'plain', 'loop', 'plain', 'drop' ];
	pipes.forEach( ( k, i ) => k && put( 'pipes_' + k, FX, YARD + ST + .22, zb - BAY * ( i + 1 ), H90 ) );

	// --- platform and station ------------------------------------------------------------------------------------
	const PX = 5.86;
	for ( let z = 12; z > - 72; z -= 12 ) put( 'platform', PX, PLAT, z );
	for ( let z = - 13; z > - 56; z -= 6 ) put( 'canopy', PX, PLAT, z );
	for ( const z of [ - 16, - 34, - 52 ] ) put( 'station_sign', PX + 2.0, PLAT + 2.55, z, 0 );
	for ( let z = 15.75; z > - 72; z -= 4.5 ) put( 'boundary_wall', PX + 5.0, PLAT, z, - H90 );
	for ( const z of [ 3, - 7, - 22, - 40 ] ) put( 'bench', PX + 4.35, PLAT, z, - H90 );
	put( 'ticket_machine', PX + 4.42, PLAT, - 11.2, - H90 );
	put( 'ticket_machine', PX + 4.42, PLAT, - 12.3, - H90 );
	for ( const z of [ - 12.9, - 36.9 ] ) put( 'clock', PX + 2.0, PLAT + 2.72, z );
	for ( const [ z, k ] of [ [ 5.2, 0 ], [ - 3.7, 1 ], [ - 14.6, 2 ], [ - 17.4, 0 ], [ - 26, 1 ], [ - 31.4, 2 ], [ - 44, 0 ] ] ) put( 'poster' + k, PX + 4.978, PLAT + 1.42, z, - H90 );
	for ( const z of [ 0, - 19, - 46 ] ) put( 'bin', PX + 4.3, PLAT, z );
	for ( const z of [ 8, - 6, - 60 ] ) put( 'lamp_post', PX + 3.9, PLAT, z, Math.PI );

	// --- paint left by visitors: long pieces on the hidden platform face and the wagons, quick tags by the benches ---
	for ( const [ z, g, s ] of [ [ 2, 'graf0', .2 ], [ - 6, 'graf1', .6 ], [ - 14, 'graf0', .7 ], [ - 16, 'tag2', .1 ], [ - 22, 'graf1', .3 ] ] ) put( g, PX + .216, PLAT - .72, z, - H90, .52, { s } );
	put( 'graf2', - PITCH + 1.210, 2.72, - 20.6, H90, 1, { s: .4 } );
	put( 'graf3', - PITCH + 1.210, 2.36, - 61.73, H90, 1, { s: .8 } );
	for ( const [ z, g, y ] of [ [ 1.4, 'tag0', 1.35 ], [ - 5.4, 'tag1', 1.5 ], [ - 9.4, 'tag2', 1.2 ], [ - 19.6, 'tag0', 1.4 ], [ - 24, 'tag1', 1.3 ] ] ) put( g, PX + 4.994, PLAT + y, z, - H90 );

	// --- overhead line -------------------------------------------------------------------------------------------
	for ( const z of [ 10, - 26, - 62, - 98, - 134 ] ) put( 'portal', 0, 0, z );
	for ( const z of [ 28, - 8, - 44, - 80, - 116 ] ) {

		for ( const t of [ - 1, 0, 1 ] ) put( 'catenary', t * PITCH, 0, z );
		put( 'feeder', 0, 0, z );

	}

	// --- cess and yard -------------------------------------------------------------------------------------------
	for ( let z = 15; z > - 70; z -= 3 ) put( 'trough', - 7.35, - .30, z );
	for ( const z of [ 6, - 12, - 30, - 48, - 66 ] ) put( 'lamp_post', - 10.55, YARD - .02, z );
	put( 'cabinet', - 8.75, - .26, - .8, H90 );
	put( 'cabinet', - 8.75, - .26, - 32.5, H90 );
	put( 'signal', 2.1, - .06, - 22.6 );
	put( 'signal', - 2.1, - .06, - 58 );
	put( 'pallets', - 11.2, YARD, - 1.6, .2 );
	put( 'pallets', - 11.4, YARD, - 21.8, 1.75 );
	put( 'drums', - 11.1, YARD, 3.8, 1.1 );
	put( 'drums', - 11.3, YARD, - 16.6, - .4 );
	put( 'cable_drum', - 9.3, YARD - .08, - 5.3, .5 );
	put( 'sleeper_stack', - 9.2, - .33, - 18.5, .05 );
	put( 'spare_rails', - 8.7, - .33, - 25.5, .02 );
	put( 'buffer_stop', 0, .03, - 44, 0 );
	for ( const [ x, z ] of [ [ - 1.55, - 41.2 ], [ .1, - 40.6 ], [ 1.5, - 41.4 ], [ - 9.9, 1.2 ], [ - 10.1, - 9.4 ] ] ) put( 'cone', x, x < - 5 ? YARD - .02 : - .03, z, R() * 6 );
	put( 'fence', 9.4, PLAT, - 66.2 );
	put( 'bag_open', - 9.55, - .40, - 29.0, .3 );
	put( 'bag_closed', - 9.35, - .40, - 30.3, 1.1 );
	put( 'bag_closed', - 10.4, - .37, - 29.9, 2.2 );
	put( 'rubble', - 10.2, - .40, - 54.6, .4 );
	put( 'spoil', 8.6, - .40, - 90.5, 1.2 );
	put( 'sleeper_stack', - 8.9, - .36, - 92, .1 );

	// --- wagon workshop, and the walled cutting that leads into the tunnel ---------------------------------------
	put( 'workshop', - 12.7, YARD, - 64.6, H90 );
	const CUT = 11.3, TOP = 5.4;
	for ( let i = 0; i < 11; i ++ ) for ( const s of [ - 1, 1 ] ) put( ( i * 2 + s ) % 9 === 3 ? 'cutting1' : 'cutting0', s * CUT, - .42, - 87.9 - 4.5 * i, - s * H90 );
	for ( const s of [ - 1, 1 ] ) put( 'terrace', s * ( CUT + 1.0 ), TOP - .22, - 111, - s * H90 );
	const mossy = ( x, y, z, ry, k ) => put( pick( [ 'moss0', 'moss1' ] ), x, y, z, ry, k );
	for ( const i of [ 0, 3, 4, 7, 8, 11, 12, 15 ] ) for ( const d of [ - .9, .8 ] ) if ( R() < .75 ) mossy( FX + .115, YARD - .005, zb - BAY * ( i + .5 ) + d, H90, .8 + R() * .5 );
	for ( let i = 0; i < 11; i ++ ) for ( const s of [ - 1, 1 ] ) if ( R() < .6 ) mossy( s * ( CUT - .11 ), - .425, - 87.4 - 4.5 * i - R() * 1.5, - s * H90, 1 + R() * .5 );

	// --- bridge and city -----------------------------------------------------------------------------------------
	put( 'overbridge', 0, 0, - 79 );
	put( 'tunnel_portal', 0, 0, Z1 + 1 );
	put( 'city0', 19, 1.1, - 9, - H90 );
	// Low blocks here: the evening sun comes over them and rakes across the yard.
	put( 'city6', 18.5, 1.1, - 33, - H90 );
	put( 'city7', 20, 1.1, - 58, - H90 );
	put( 'apron', 0, - .62, - 200 );
	put( 'city2', 19, 1.1, 14, - H90 );
	put( 'city3', - 34, 0, - 38, H90 );
	put( 'city5', - 32, 0, - 4, H90 );
	put( 'city1', - 19.5, TOP - .3, - 99, H90 );
	put( 'city0', 19.5, TOP - .3, - 98, - H90 );
	put( 'city2', - 19.5, TOP - .3, - 119, H90 );
	put( 'city5', 19.5, TOP - .3, - 123, - H90 );
	put( 'city4', 30, 0, - 175, - .5 );
	put( 'city4', - 40, 0, - 215, .3 );
	put( 'city3', - 14, 0, - 205, 0 );
	put( 'city5', 14, 0, - 240, 0, 1.3 );
	put( 'city4', - 8, 0, - 330, .1, 1.5 );
	put( 'city3', 52, 0, - 260, - .3, 1.3 );
	put( 'city1', - 62, 0, - 160, .6, 1.4 );

	// --- vegetation: roots where water and fines collect --------------------------------------------------------
	for ( const [ x, z, k ] of [ [ 13.6, - 1, 1 ], [ 13.9, - 21, 1.1 ], [ 13.5, - 46, 1 ], [ 13.8, 11, .95 ], [ - 13.7, - 91, .95 ], [ 13.7, - 94, 1 ], [ - 13.7, - 109, 1.05 ], [ 13.7, - 114, .95 ] ] ) put( pick( [ 'tree0', 'tree1' ] ), x, z < - 72 ? TOP - .3 : .9, z, R() * 6, k );
	for ( const [ x, z ] of [ [ - 11.9, 9.5 ], [ - 11.8, - 27.5 ], [ - 8.0, - 14.6 ], [ - 11.7, - 45 ], [ - 11.9, - 73.2 ], [ - 8.3, - 71 ], [ 6.9, - 86 ], [ 7.6, - 95 ], [ - 8.2, - 88 ] ] ) put( pick( [ 'shrub0', 'shrub1' ] ), x, - .34, z, R() * 6, .75 + R() * .5 );
	for ( const [ x, z ] of [ [ 9.4, - .5 ], [ 8.2, 1.6 ], [ 9.6, - 3.4 ], [ 9.7, 9.5 ], [ 9.5, - 20.5 ], [ 9.4, - 45 ], [ - 11.4, 8.4 ], [ - 10.2, 10.5 ], [ - 11.5, - 26.5 ], [ - 11.2, - 11.8 ], [ - 9.8, - 14.8 ] ] ) put( pick( [ 'litter0', 'litter1' ] ), x, x > 0 ? PLAT : YARD, z, R() * 6.28, .8 + R() * .5 );
	const tuft = ( x, z, y, d, k = 1 ) => R() < d && put( R() < .62 ? pick( [ 'grass0', 'grass1', 'grass2' ] ) : pick( [ 'weed0', 'weed1', 'weed2' ] ), x, y, z, R() * 6.28, k * ( .6 + R() * .7 ) );
	for ( let z = 16; z > - 134; z -= .42 ) {

		// Patchy: density drifts along the line.
		const dens = Math.max( 0, Math.sin( z * .21 ) * .5 + Math.sin( z * .083 + 2 ) * .6 + .25 );
		tuft( - 7.75 - R() * .5, z, - .40, dens * .9 );
		tuft( - 6.75 + ( R() - .5 ) * .5, z, - .30, dens * .45, .8 );
		tuft( - 8.6 - R() * 1.6, z, - .37, dens * .4 );
		tuft( - 12.25 + R() * .25, z, - .30, .5 * dens + .08 );
		tuft( - 2.1 + ( R() - .5 ) * .9, z, - .13, dens * .16, .7 );
		tuft( 2.1 + ( R() - .5 ) * .9, z, - .13, z > - 20 && z < 12 ? 0 : dens * .12, .7 );
		tuft( - PITCH + ( R() - .5 ) * 2.6, z, - .07, dens * .22, .65 );
		if ( z < - 70 ) tuft( 7 + R() * 3, z, - .38, dens * .9 );

	}
	return out;

}

/** Detail levels dissolve into each other over the last part of their distance: from this share of it on (render/materials.js does it). */
export const DISSOLVE = .75;

/** What is small enough to be left out altogether beyond its last distance. Everything else keeps its last detail level however far away it is. */
export const LEAVES = /^(ballast|grass|weed|litter|fishplate|moss)\d*$/;

export const LODS = {
	default: [ 30, 70 ], magnet: [ 13 ], rail: [ 40 ], sleeper_concrete: [ 9, 30 ], sleeper_timber: [ 9, 30 ], fishplate: [ 30 ],
	turnout: [ 20 ], ballast: [ 9, 19, 38 ], ground: [ 46 ],
	tank_wagon: [ 15, 46 ], tank_cream: [ 15, 46 ], hopper: [ 15, 46 ], container_wagon: [ 15, 46 ], container_pair: [ 15, 46 ], emu_cab: [ 15, 46 ], emu_mid: [ 15, 46 ], loading_ramp: [ 24, 70 ],
	wh_upper: [ 20, 48 ], wh_ground: [ 16, 42 ], wh_cornice: [ 26, 60 ], wh_pilaster: [ 1e4 ], wh_band: [ 1e4 ], downpipe: [ 20 ], fire_escape: [ 18 ], ghost_sign: [ 1e4 ], apron: [ 1e4 ],
	platform: [ 14 ], platform_wall: [ 45, 70 ], ramp_up: [ 55, 70 ], ramp_down: [ 55, 70 ], canopy: [ 16, 44 ], boundary_wall: [ 20 ], station_sign: [ 1e4 ], overbridge: [ 40 ], pier: [ 24 ],
	portal: [ 34 ], gantry: [ 22 ], catenary: [ 24 ], feeder: [ 1e4 ], lamp_post: [ 22 ], fence: [ 16 ],
	city: [ 46 ], tree: [ 16, 45 ], shrub: [ 16 ], ivy: [ 16 ], moss: [ 12, 26, 48, 70 ], grass: [ 9, 50 ], weed: [ 9, 40 ],
	tunnel_portal: [ 1e4 ], clock: [ 60 ], graf: [ 1e4 ], tag: [ 1e4 ], poster: [ 60 ], litter: [ 14, 40 ],
	cone: [ 120 ], block: [ 22, 60 ], block_short: [ 22, 60 ], low_bar: [ 20, 55 ], trolley: [ 14, 40 ], cable_drum: [ 14, 40 ], bag_closed: [ 9, 34 ], signal: [ 18, 60 ], buffer_stop: [ 14, 40 ], bench: [ 60 ], bin: [ 60 ], sleeper_stack: [ 70 ], spare_rails: [ 70 ]
};
