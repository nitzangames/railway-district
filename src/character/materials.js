// Cloth, skin, eyes and shoes. Everything is looked up by the garment's own pattern coordinates, so it moves with the body.
// Vertex data (tools/gen/human): colour R occlusion, G wear and dirt, B part, A extra; uv metres along the cloth; uv1 metres to the nearest seam, and along it.
import * as THREE from 'three/webgpu';
import {
	texture, uv, vec2, vec3, vec4, float, normalMap, uniform, mix, smoothstep, clamp, max, min as min_, abs, fract, sin, atan, step, fwidth, floor, dFdx, dFdy, cross, sign,
	normalView, positionView, positionViewDirection, faceDirection, diffuseContribution, positionGeometry, normalGeometry
} from 'three/tsl';

import { lettering } from './lettering.js';

/** What someone wears. sRGB. */
export const OUTFITS = {
	ember: { label: 'Ecru and ember', hoodie: [ .755, .715, .635 ], trousers: [ .195, .205, .225 ], hat: [ .70, .285, .105 ], tee: [ .52, .53, .54 ], sock: [ .84, .83, .80 ], shoe: [ .56, .585, .59 ], panel: [ .20, .22, .25 ], flash: [ .86, .40, .12 ], sole: [ .90, .88, .84 ], tread: [ .20, .20, .20 ], lace: [ .86, .42, .14 ] },
	harbour: { label: 'Harbour blue', hoodie: [ .25, .305, .36 ], trousers: [ .56, .545, .50 ], hat: [ .16, .17, .19 ], tee: [ .82, .80, .76 ], sock: [ .16, .17, .19 ], shoe: [ .82, .80, .75 ], panel: [ .70, .675, .62 ], flash: [ .16, .34, .48 ], sole: [ .92, .90, .86 ], tread: [ .62, .40, .22 ], lace: [ .90, .88, .84 ] },
	signal: { label: 'Signal green', hoodie: [ .17, .18, .19 ], trousers: [ .20, .205, .215 ], hat: [ .50, .60, .20 ], tee: [ .50, .50, .49 ], sock: [ .50, .60, .20 ], shoe: [ .15, .16, .17 ], panel: [ .10, .105, .115 ], flash: [ .60, .72, .20 ], sole: [ .16, .165, .17 ], tread: [ .56, .68, .20 ], lace: [ .62, .74, .24 ] },
	watch: { label: 'Night watch', hoodie: [ .115, .135, .19 ], trousers: [ .150, .160, .185 ], hat: [ .16, .17, .19 ], tee: [ .42, .43, .45 ], sock: [ .20, .20, .21 ], shoe: [ .15, .15, .16 ], panel: [ .10, .10, .11 ], flash: [ .80, .93, .13 ], sole: [ .20, .20, .20 ], tread: [ .115, .112, .108 ], lace: [ .58, .47, .20 ], vest: [ .80, .94, .12 ], helmet: [ .88, .875, .85 ], leather: [ .235, .150, .092 ] }
};

/** Skin and hair colours. */
export const TONES = { light: { skin: [ .745, .565, .47 ], hair: [ .20, .135, .085 ], iris: [ .30, .38, .40 ] }, tan: { skin: [ .625, .455, .355 ], hair: [ .085, .062, .045 ], iris: [ .25, .16, .085 ] }, dark: { skin: [ .37, .235, .165 ], hair: [ .045, .036, .032 ], iris: [ .16, .095, .05 ] }, weathered: { skin: [ .70, .495, .395 ], hair: [ .36, .34, .32 ], iris: [ .30, .36, .38 ] } };

// Light that enters skin comes out a little further on, red travelling furthest: the terminator turns warm and soft instead of dark.
class SkinLight extends THREE.PhysicalLightingModel {

	direct( input, builder ) {

		super.direct( input, builder );
		const { lightDirection, lightColor, reflectedLight } = input, nl = normalView.dot( lightDirection ), w = vec3( .17, .065, .035 );
		const soft = nl.add( w ).div( w.add( 1 ) ).max( 0 ).pow( w.mul( .6 ).add( 1.0 ) ).sub( nl.max( 0 ) ).max( 0 );
		reflectedLight.directDiffuse.addAssign( soft.mul( lightColor ).mul( diffuseContribution ).div( Math.PI ) );

	}

}

class SkinMaterial extends THREE.MeshPhysicalNodeMaterial {

	setupLightingModel() { return new SkinLight(); }

}

/** Tilt a view-space normal by a height in metres that varies over the surface. */
const relief = ( n, h ) => {

	const px = dFdx( positionView ), py = dFdy( positionView ), r1 = cross( py, n ), r2 = cross( n, px ), det = px.dot( r1 ).mul( faceDirection ), g = sign( det ).mul( r1.mul( dFdx( h ) ).add( r2.mul( dFdy( h ) ) ) );
	return n.mul( abs( det ) ).sub( g ).normalize();

};

export function createPersonMaterials( M, { outfit = 'ember', tone = 'light', uniform: working = false } = {} ) {

	const { surf, env, helpers: { vcol, occ, grime, pid, extra, hash, masks } } = M;
	const U = {}, st = uv(), seam = uv( 1 );
	const tint = ( k ) => ( U[ k ] ??= uniform( new THREE.Color() ) );
	const mask = ( q ) => texture( masks, q );
	const tangent = ( n, k = 1 ) => { const t = n.mul( k ); return normalMap( vec3( t, float( 1 ).sub( t.dot( t ) ).max( .05 ).sqrt() ).mul( .5 ).add( .5 ) ); };
	const lib = {};

	/** Dust and grime picked up on the way: knees, hems, elbows. */
	const soil = ( c, amount, q ) => {

		const m = mask( q.mul( 2.3 ) ).g.mul( .6 ).add( mask( q.mul( 9 ) ).r.mul( .4 ) ), t = smoothstep( .42, 1.05, grime.mul( .85 ).add( m.mul( .55 ) ) ).mul( amount );
		return mix( c, mix( c, vec3( .115, .093, .072 ), .72 ), t );

	};

	/** Stitches in a line `at` metres from a seam: thread lying in the cloth. Returns how much thread, and its relief. */
	const stitches = ( at, pitch = .0034 ) => {

		const d = abs( seam.x.sub( at ) ), px = fwidth( seam.x ), p = fract( seam.y.div( pitch ) ), w = max( float( .00042 ), px.mul( .7 ) );
		const on = smoothstep( w.mul( 1.4 ), w.mul( .5 ), d ).mul( smoothstep( .04, .14, p ) ).mul( smoothstep( .80, .70, p ) ).mul( float( .00042 ).div( w ).clamp() );
		return on;

	};

	/** 1 where d is positive, with an edge one pixel wide. */
	const edged = ( d ) => { const px = fwidth( d ).mul( .7 ).max( 1e-5 ); return smoothstep( px.negate(), px, d ); };
	/** Silver tape full of tiny glass beads, in a woven diamond pattern. */
	const tape = ( q ) => { const w = abs( fract( q.x.add( q.y ).mul( 160 ) ).sub( .5 ) ).add( abs( fract( q.x.sub( q.y ).mul( 160 ) ).sub( .5 ) ) ), clear = smoothstep( .004, .0012, fwidth( q.x ).add( fwidth( q.y ) ) ); return vec3( .60, .615, .63 ).mul( w.sub( .5 ).mul( .16 ).mul( clear ).add( mask( q.mul( 5 ) ).g.sub( .5 ).mul( .22 ) ).add( 1 ) ); };

	function cloth( name, { base = 'jersey', k = 1, color, gain = 1, fleck = .10, pile = .5, rough = [ .96, 0 ], lines = [], fold = .0011, soilAmount = .6, normal = 1, thread = .82, side = THREE.FrontSide, bands = false } ) {

		const m = new THREE.MeshPhysicalNodeMaterial( { side } );
		m.name = 'person_' + name;
		const L = surf( base, st, k, .5 ), big = mask( st.mul( 1.3 ).add( .3 ) ), fine = mask( st.mul( 14 ) );
		let c = L.c.mul( tint( color ) ).mul( gain );
		// Yarns are never dyed quite alike, and cloth fades where it is handled.
		c = c.mul( big.r.sub( .5 ).mul( .10 ).add( fine.a.sub( .5 ).mul( fleck ) ).add( 1 ) );
		let h = float( 0 ), sewn = float( 0 );
		for ( const at of lines ) { const s = stitches( at ); sewn = max( sewn, s ); h = h.add( s.mul( .00016 ) ); }
		if ( lines.length || fold ) {

			// Layers turned under at the seam make a low ridge, with a groove where they meet.
			const d = seam.x, clear = smoothstep( .0028, .0009, fwidth( d ) );	// too small to see: leave it out before it sparkles
			h = h.add( smoothstep( .0105, .0085, d ).mul( fold * .45 ).mul( clear ) ).sub( smoothstep( .0016, 0, d ).mul( fold ).mul( clear ) );
			const pucker = sin( seam.y.mul( 520 ).add( big.g.mul( 9 ) ) ).mul( smoothstep( .016, .002, d ) ).mul( clear ).mul( .00012 );
			h = h.add( pucker );
			c = c.mul( smoothstep( .0012, .0001, d ).mul( clear.mul( .22 ).add( .08 ) ).oneMinus() );

		}
		c = mix( c, tint( color ).mul( thread ), sewn.mul( .8 ) );
		let shiny = float( 0 );
		if ( bands ) {

			// Reflecting tape sewn round the shins.
			const d = extra.sub( .5 ).mul( .08 );
			shiny = edged( d ).mul( step( .02, extra ) );
			c = mix( c, tape( st ), shiny );
			h = h.add( shiny.mul( .0004 ) );

		}
		c = soil( c, soilAmount, st );
		m.colorNode = vec4( c, 1 );
		m.normalNode = relief( tangent( L.n, normal ), h );
		m.roughnessNode = mix( L.r.mul( rough[ 0 ] ).add( rough[ 1 ] ).clamp( .3, 1 ), float( .42 ), shiny );
		m.metalnessNode = float( 0 );
		m.aoNode = L.ao.mul( occ );
		m.specularIntensity = .55;
		// Loose fibres catch light at the outline.
		m.sheenNode = tint( color ).mul( .55 ).add( .06 ).mul( pile );
		m.sheenRoughnessNode = float( .52 );
		return lib[ name ] = m;

	}

	cloth( 'fleece', { k: .92, color: 'hoodie', lines: [ .0040, .0088 ], fleck: .16, pile: .75 } );
	cloth( 'rib', { base: 'ribknit', k: .92, color: 'hoodie', gain: .97, lines: [ .0040 ], pile: .6, fold: .0009 } );
	cloth( 'jersey', { bands: working, k: 1.05, color: 'trousers', lines: [ .0040, .0080 ], fleck: .22, pile: .55, soilAmount: .75, fold: .0006 } );
	cloth( 'legrib', { base: 'ribknit', k: 1.05, color: 'trousers', lines: [ .0040 ], pile: .5, soilAmount: .7 } );
	cloth( 'tee', { k: 1.4, color: 'tee', lines: [ .0030 ], pile: .3, fold: .0006 } );
	cloth( 'sock', { base: 'ribknit', k: 1.5, color: 'sock', lines: [], fold: 0, pile: .5, soilAmount: .5 } );
	cloth( 'beanie', { base: 'ribknit', k: .62, color: 'hat', lines: [], fold: 0, pile: .8, normal: 1.1, soilAmount: .15 } );
	cloth( 'cord', { k: 1.3, color: 'hoodie', gain: 1.08, lines: [], fold: 0, pile: .4, soilAmount: 0 } );
	cloth( 'lace', { k: 1.7, color: 'lace', lines: [], fold: 0, pile: .3, soilAmount: .3 } );
	cloth( 'tongue', { base: 'meshknit', color: 'shoe', gain: .92, lines: [], fold: 0, pile: .2 } );

	{ // Shoe upper: open knit, with smooth welded panels over toe, heel and lacing.
		const m = lib.shoe = new THREE.MeshPhysicalNodeMaterial();
		const K = surf( 'meshknit', st, 1, .8 ), P = surf( 'paint', st, 2.2 ); // Two slanted bands on either side, drawn straight in the pattern so that they stay crisp.
		const q = st.x.sub( st.y.mul( .55 ) ), half = float( .0072 ), band = max( half.sub( abs( q.sub( .078 ) ) ), half.sub( abs( q.sub( .102 ) ) ) ).min( float( .101 ).sub( st.y ) ).toVar();
		const over = max( seam.x, band ).toVar(), px = fwidth( over ), on = smoothstep( px.mul( - .6 ), px.mul( .6 ).add( .0002 ), over ), flash = smoothstep( - .0002, .0002, band );
		const s = stitches( .0024, .0030 ), panel = mix( tint( 'panel' ), tint( 'flash' ), flash );
		let c = mix( K.c.mul( tint( 'shoe' ) ), panel.mul( P.c.dot( vec3( .333 ) ).mul( .25 ).add( .8 ) ), on );
		c = mix( c, panel.mul( 1.35 ).add( .02 ), s.mul( on ).mul( flash.oneMinus() ).mul( .8 ) );
		c = c.mul( smoothstep( .0014, 0, abs( over ) ).mul( .35 ).oneMinus() );
		c = soil( c, .8, st );
		m.colorNode = vec4( c, 1 );
		const h = smoothstep( - .0004, .0008, over ).mul( .0010 ).add( s.mul( on ).mul( .00018 ) );
		m.normalNode = relief( mix( tangent( K.n, 1 ), tangent( P.n, .5 ), on ).normalize(), h );
		m.roughnessNode = mix( K.r, float( .52 ).add( P.r.sub( .5 ).mul( .2 ) ), on ).add( grime.mul( .15 ) ).clamp( .2, 1 );
		m.aoNode = mix( K.ao, float( 1 ), on ).mul( occ );
		m.sheenNode = tint( 'shoe' ).mul( .25 ).mul( on.oneMinus() );
		m.sheenRoughnessNode = float( .5 );
	}
	{ // Foam with a skin from the mould, yellowed and scuffed low down.
		const m = lib.foam = new THREE.MeshPhysicalNodeMaterial(), P = surf( 'concrete', st, 9 ), scuff = mask( st.mul( vec2( 3, 11 ) ) ).g;
		let c = tint( 'sole' ).mul( P.c.dot( vec3( .333 ) ).mul( .12 ).add( .92 ) );
		c = mix( c, vec3( .23, .19, .145 ), smoothstep( .55, 1.15, grime.mul( .75 ).add( scuff.mul( .62 ) ) ).mul( .85 ) );
		m.colorNode = vec4( c, 1 );
		m.normalNode = tangent( P.n, .35 );
		m.roughnessNode = float( .66 ).add( scuff.mul( .2 ) );
		m.aoNode = occ;
	}
	{
		const m = lib.outsole = new THREE.MeshPhysicalNodeMaterial(), g = mask( st.mul( 6 ) );
		m.colorNode = vec4( mix( tint( 'tread' ), vec3( .15, .125, .10 ), g.g.mul( .55 ).add( .1 ) ), 1 );
		m.roughnessNode = float( .82 );
		m.aoNode = occ;
	}
	for ( const [ n, c ] of [ [ 'eyelet', .42 ], [ 'aglet', .55 ] ] ) {

		const m = lib[ n ] = new THREE.MeshPhysicalNodeMaterial();
		m.colorNode = vec4( vec3( c ), 1 );
		m.metalnessNode = float( .9 );
		m.roughnessNode = float( .34 );
		m.aoNode = occ;

	}
	{ // Woven label: a signal lamp over a rail, in the trousers' colour on the hoodie's.
		const m = lib.label = new THREE.MeshPhysicalNodeMaterial( { side: THREE.DoubleSide } ), q = st.sub( .5 ).mul( vec2( 1.68, 1 ) ), px = fwidth( q.y ).mul( .7 );
		const ring = ( r, w ) => smoothstep( px, px.negate(), abs( q.sub( vec2( 0, .09 ) ).length().sub( r ) ).sub( w ) ), bar = ( y, w, l ) => smoothstep( px, px.negate(), max( abs( q.y.sub( y ) ).sub( w ), abs( q.x ).sub( l ) ) );
		const mark = max( max( ring( .19, .035 ), ring( .0, .075 ) ), max( bar( - .22, .028, .46 ), bar( - .31, .028, .46 ) ) );
		const weave = sin( st.x.mul( 420 ) ).mul( sin( st.y.mul( 260 ) ) ).mul( .05 ).add( .97 ), s = stitches( .0014, .0026 );
		m.colorNode = vec4( mix( mix( tint( 'hoodie' ), tint( 'panel' ).mul( .8 ), mark ), tint( 'flash' ), s ).mul( weave ), 1 );
		m.roughnessNode = float( .62 );
		m.aoNode = occ;
	}

	{ // Skin.
		const m = lib.skin = new SkinMaterial();
		const S1 = surf( 'skin', st, 1 ), S2 = surf( 'skin', st.mul( 1 ).add( .37 ), .37 ), big = mask( st.mul( 5 ) ), dots = mask( st.mul( 27 ) ).a, comb = mask( vec2( st.x.mul( 30 ), st.y.mul( 9 ) ) );
		const lip = smoothstep( .45, 1, extra ), nail = smoothstep( .12, .45, extra ).mul( smoothstep( .75, .6, extra ) ), hair = pid;
		const base = tint( 'skin' );
		let c = base.mul( mix( S1.c, S2.c, .4 ).mul( 1.12 ) );
		c = c.mul( big.r.sub( .5 ).mul( .12 ).add( mask( st.mul( 21 ) ).g.sub( .5 ).mul( .08 ) ).add( 1 ) );
		// Blood close to the surface: cheeks, nose, ears, knuckles.
		c = mix( c, c.mul( vec3( 1.05, .78, .75 ) ), grime.sub( .28 ).mul( 1.1 ).clamp( 0, .8 ).mul( big.r.mul( .4 ).add( .8 ) ) );
		c = mix( c, base.mul( vec3( .84, .43, .44 ) ).mul( S1.c.g.mul( .4 ).add( .64 ) ), lip.mul( .62 ) );
		c = mix( c, base.mul( vec3( 1.08, .93, .88 ) ), nail.mul( .8 ) );
		// Stubble is a scatter of dots, cropped hair a thick one.
		const beard = smoothstep( .02, .28, hair ), crop = smoothstep( .45, .8, hair );
		const cover = max( smoothstep( float( .66 ).sub( beard.mul( .12 ) ), float( .84 ).sub( beard.mul( .12 ) ), dots ).mul( beard ).mul( .6 ), smoothstep( .30, .62, comb.a.mul( .65 ).add( comb.g.mul( .35 ) ) ).mul( crop ) );
		c = c.mul( mix( vec3( 1 ), vec3( .84, .85, .89 ), beard.mul( big.g.mul( .5 ).add( .5 ) ) ) );
		c = mix( c, c.mul( .5 ), crop.mul( .75 ) );
		c = mix( c, tint( 'hair' ), cover.mul( mix( float( .62 ), float( .92 ), crop ) ) );
		m.colorNode = vec4( c, 1 );
		m.normalNode = relief( tangent( S1.n.add( S2.n.mul( .5 ) ), float( .62 ).sub( lip.mul( .3 ) ) ), cover.mul( .00012 ) );
		m.roughnessNode = mix( mix( S1.r.mul( .62 ).add( .16 ), float( .36 ), lip.mul( .8 ) ), float( .30 ), nail ).add( hair.mul( .18 ) ).sub( grime.sub( .3 ).mul( .06 ) ).clamp( .28, .9 );
		m.metalnessNode = float( 0 );
		m.aoNode = S1.ao.mul( occ );
		m.ior = 1.42;
		// Fine down.
		m.sheenNode = base.mul( .10 );
		m.sheenRoughnessNode = float( .45 );
	}
	lib.face = lib.skin;								// the same skin on a mesh of its own, which has the expressions
	{ // Inside the mouth: gums, tongue and teeth, wet all over. Little light gets in, and hardly any to the back.
		const m = lib.mouth = new SkinMaterial(), tooth = smoothstep( .6, .9, pid ), tongue = smoothstep( .1, .2, pid ).mul( smoothstep( .5, .4, pid ) ), spots = mask( st.mul( 26 ) );
		const flesh = mix( vec3( .47, .145, .125 ), vec3( .55, .215, .19 ).mul( spots.g.mul( .35 ).add( .8 ) ), tongue ), enamel = mix( vec3( .80, .73, .62 ), vec3( .70, .60, .46 ), spots.b.mul( .5 ) );
		m.colorNode = vec4( mix( flesh, enamel, tooth ).mul( occ.pow( mix( mix( float( 1.25 ), float( .75 ), tongue ), float( .70 ), tooth ) ) ), 1 );
		m.roughnessNode = mix( float( .34 ), float( .20 ), tooth );
		m.aoNode = occ;
		m.ior = 1.45;
		// Seen along its surface it would mirror what lies behind the head. That way there is only the throat.
		m.specularIntensityNode = occ.mul( smoothstep( .30, .85, normalView.dot( positionViewDirection ) ) );
	}
	const look = uniform( new THREE.Vector2() );		// where the lids are, seen from the eye: how far it looks down, and how far they are shut
	{ // Eyes: iris behind a clear, wet cornea.
		const m = lib.eye = new THREE.MeshPhysicalNodeMaterial(), a = extra.mul( Math.PI ), q = st, th = atan( q.y, q.x );
		const streak = mask( vec2( th.mul( 1.9 ), a.mul( 1.1 ) ) ).g.mul( .6 ).add( mask( vec2( th.mul( 5.3 ), a.mul( .7 ).add( .4 ) ) ).a.mul( .4 ) ), px = fwidth( a );
		const iris = tint( 'iris' ).mul( streak.mul( 1.5 ).add( .35 ) ).mul( smoothstep( .46, .34, a ).mul( .75 ).add( .25 ) );
		const vein = mask( vec2( th.mul( .8 ), a.mul( .5 ) ) ).b;
		const white = mix( vec3( .58, .54, .51 ), vec3( .50, .30, .27 ), smoothstep( .75, 1.5, a ).mul( .55 ).add( vein.mul( .14 ) ) );
		let c = mix( iris, white, smoothstep( float( .43 ), px.add( .50 ), a ) );
		c = c.mul( smoothstep( float( .155 ), px.add( .185 ), a ) );
		// The lids and lashes shade the ball where they meet it, the upper one most.
		const up = st.y.sub( look.x ), lid = smoothstep( float( .40 ).sub( look.y ), float( .16 ).sub( look.y ), up ).mul( smoothstep( - .40, - .20, up ) );
		c = c.mul( lid.mul( .72 ).add( .28 ) );
		m.colorNode = vec4( c, 1 );
		m.roughnessNode = mix( float( .5 ), float( .06 ), lid );
		m.aoNode = occ.mul( lid.mul( .8 ).add( .2 ) );
		m.specularIntensityNode = lid;
		m.ior = 1.376;
	}
	{
		const m = lib.hair = new THREE.MeshPhysicalNodeMaterial( { side: THREE.DoubleSide } );
		m.colorNode = vec4( tint( 'hair' ).mul( extra.mul( .5 ).add( .75 ) ), 1 );
		m.roughnessNode = float( .52 );
		m.aoNode = occ;
	}
	if ( working ) {

		{ // Fluorescent mesh with silver tape round the body and over the shoulders. uv: metres round the body and up from the hem; uv1: metres to the edge, and across.
			const m = lib.vest = new THREE.MeshPhysicalNodeMaterial(), L = surf( 'meshknit', st, 1.3, .7 ), big = mask( st.mul( 1.7 ).add( .4 ) ), fine = mask( st.mul( 11 ) ), y = st.y, back = step( .5, pid );
			const round = max( float( .0255 ).sub( abs( y.sub( .165 ) ) ), float( .0255 ).sub( abs( y.sub( .345 ) ) ) ), over = min_( float( .0255 ).sub( abs( abs( seam.y ).sub( .094 ) ) ), y.sub( .345 ) ), d = max( round, over ).toVar(), silver = edged( d );
			const word = lettering( [ 'RAILWAY', 'SECURITY' ] ), wide = .268, q = vec2( st.x.sub( back.mul( 3 ) ).div( wide ).add( .5 ), y.sub( .255 ).div( wide / word.aspect ).add( .5 ) );
			const inside = step( abs( q.x.sub( .5 ) ), .5 ).mul( step( abs( q.y.sub( .5 ) ), .5 ) ).mul( back ), t = texture( word.texture, q ).r, w = fwidth( t ).mul( .7 ).max( .004 ), ink = smoothstep( float( .5 ).sub( w ), float( .5 ).add( w ), t ).mul( inside );
			const bind = edged( float( .0095 ).sub( seam.x ) ), sew = max( stitches( .0078, .0040 ), smoothstep( .0011, .0005, abs( d.sub( .0028 ) ) ).mul( step( .3, fract( y.add( st.x ).mul( 260 ) ) ) ).mul( smoothstep( .0016, .0006, fwidth( y ) ) ) );
			let c = tint( 'vest' ).mul( L.c.dot( vec3( .333 ) ).mul( .5 ).add( .62 ) ).mul( big.r.sub( .5 ).mul( .16 ).add( 1 ) );
			// Printed letters crack where the cloth folds.
			c = mix( c, vec3( .022, .024, .028 ), ink.mul( smoothstep( .80, .62, fine.g.mul( .7 ).add( big.g.mul( .4 ) ) ).mul( .55 ).add( .45 ) ) );
			c = mix( c, tape( st ), silver );
			c = mix( c, tint( 'panel' ).mul( 1.4 ).add( .015 ), bind );
			c = mix( c, vec3( .58, .60, .56 ), sew.mul( .55 ) );
			c = soil( c, .85, st );
			m.colorNode = vec4( c, 1 );
			m.normalNode = relief( mix( tangent( L.n, .8 ), normalView, max( silver, bind ).mul( .75 ) ).normalize(), silver.mul( .0005 ).add( bind.mul( .0007 ) ).sub( sew.mul( .0002 ) ) );
			m.roughnessNode = mix( mix( float( .82 ), float( .40 ), silver ), float( .8 ), bind ).add( grime.mul( .12 ) ).clamp( .25, 1 );
			m.aoNode = mix( L.ao, float( 1 ), max( silver, bind ) ).mul( occ );
			m.sheenNode = tint( 'vest' ).mul( .20 ).mul( silver.oneMinus() );
			m.sheenRoughnessNode = float( .5 );
		}
		{ // Hard hat: moulded plastic that has been dropped, stacked and left in the sun.
			const m = lib.helmet = new THREE.MeshPhysicalNodeMaterial(), P = surf( 'paint', st, 3 ), big = mask( st.mul( 2.1 ) ), scr = mask( vec2( st.x.mul( 3 ), st.y.mul( 17 ) ) ), scr2 = mask( vec2( st.x.mul( 13 ).add( st.y.mul( 6 ) ), st.y.mul( 2.5 ) ) ), shell = step( .5, pid );
			const strip = edged( float( .0075 ).sub( abs( st.y.sub( .0215 ) ) ).min( float( .021 ).sub( abs( fract( st.x.div( .0535 ) ).sub( .5 ).mul( .0535 ) ) ) ) ).mul( shell );
			const scuff = max( smoothstep( .74, .86, scr.a ), smoothstep( .78, .88, scr2.a ) ).mul( big.g.mul( .8 ).add( .2 ) );
			let c = tint( 'helmet' ).mul( P.c.dot( vec3( .333 ) ).mul( .16 ).add( .90 ) ).mul( big.r.sub( .5 ).mul( .07 ).add( 1 ) );
			c = mix( c, vec3( .30, .28, .25 ), scuff.mul( .42 ) );
			c = mix( c, tape( st ), strip );
			c = mix( c, c.mul( vec3( .30, .27, .23 ) ), smoothstep( .28, 1.0, grime.mul( .9 ).add( big.b.mul( .42 ) ).sub( .1 ) ).mul( .75 ) );
			m.colorNode = vec4( mix( c.mul( .35 ), c, shell ), 1 );
			m.normalNode = tangent( P.n, .22 );
			m.roughnessNode = float( .33 ).add( scuff.mul( .22 ) ).add( grime.mul( .30 ) ).add( big.a.mul( .10 ) ).clamp( .2, 1 );
			m.aoNode = occ;
		}
		{ // Boots.
			const m = lib.leather = new THREE.MeshPhysicalNodeMaterial(), G = surf( 'skin', st, 2.2, .6 ), big = mask( st.mul( 5 ) ), fine = mask( st.mul( 23 ) ), on = edged( seam.x.min( .2 ) ).mul( step( - .4, seam.x ) ).mul( step( seam.x, .4 ) );
			const s = max( stitches( .0024, .0034 ), stitches( .0058, .0034 ) ).mul( on ), worn = smoothstep( .45, 1.0, extra.mul( .85 ).add( fine.g.mul( .35 ) ).add( big.a.mul( .20 ) ) );
			let c = tint( 'leather' ).mul( G.c.dot( vec3( .333 ) ).mul( .9 ).add( .35 ) ).mul( big.r.sub( .5 ).mul( .35 ).add( 1 ) );
			c = mix( c, vec3( .20, .155, .11 ), worn.mul( .55 ) );
			c = mix( c, vec3( .30, .24, .13 ), s.mul( .6 ) );
			c = c.mul( smoothstep( .0014, 0, abs( seam.x ) ).mul( .5 ).oneMinus() );
			c = soil( c, 1, st );
			m.colorNode = vec4( c, 1 );
			m.normalNode = relief( tangent( G.n, 1.1 ), smoothstep( - .0004, .0008, seam.x ).mul( .0013 ).mul( step( seam.x, .4 ) ).add( s.mul( .0002 ) ) );
			m.roughnessNode = float( .46 ).add( worn.mul( .20 ) ).add( grime.mul( .28 ) ).add( fine.r.sub( .5 ).mul( .12 ) ).clamp( .25, 1 );
			m.aoNode = occ;
		}
		{
			const m = lib.plastic = new THREE.MeshPhysicalNodeMaterial(), g = mask( st.mul( 14 ) );
			m.colorNode = vec4( vec3( .030, .031, .034 ).mul( g.g.mul( .5 ).add( .8 ) ), 1 );
			m.roughnessNode = float( .52 ).add( g.r.sub( .5 ).mul( .2 ) );
			m.aoNode = occ;
		}
		{ // Torch: black anodised aluminium, cross-cut grip, bare metal where it has been knocked.
			const m = lib.metal = new THREE.MeshPhysicalNodeMaterial(), a = st.x.mul( 700 ), b = st.y.mul( 700 ), cut = max( abs( sin( a.add( b ) ) ), abs( sin( a.sub( b ) ) ) ), clear = smoothstep( .0016, .0006, fwidth( st.y ).add( fwidth( st.x ) ) ), bare = smoothstep( .74, .84, mask( st.mul( vec2( 9, 5 ) ) ).a );
			m.colorNode = vec4( mix( vec3( .060, .062, .068 ), vec3( .62, .61, .60 ), bare.mul( .8 ) ), 1 );
			m.metalnessNode = float( .92 );
			m.normalNode = relief( normalView, cut.mul( clear ).mul( extra ).mul( .00022 ) );
			m.roughnessNode = float( .34 ).add( extra.mul( .14 ) );
			m.aoNode = occ;
		}
		{
			const m = lib.lens = new THREE.MeshPhysicalNodeMaterial(), r = st.length(), rings = sin( r.mul( 38 ) ).mul( .12 ).add( .88 );
			m.colorNode = vec4( .8, .8, .78, 1 );
			m.emissiveNode = vec3( 1, .93, .78 ).mul( smoothstep( .75, .0, r ).mul( 60 ).add( 7 ) ).mul( rings );
			m.roughnessNode = float( .12 );
		}

	}
	for ( const n in lib ) { lib[ n ].name ||= 'person_' + n; lib[ n ].metalnessNode ??= float( 0 ); }
	void [ env, hash, clamp, step, floor, positionViewDirection, positionGeometry, normalGeometry, vcol ];

	const set = ( o ) => { for ( const k in o ) U[ k ]?.value.setRGB( ...o[ k ], THREE.SRGBColorSpace ); };
	const wear = ( name ) => { const { label, ...c } = OUTFITS[ name ]; void label; set( c ); };
	wear( outfit );
	set( TONES[ tone ] );
	return { lib, wear, tone: ( n ) => set( TONES[ n ] ), set, look: look.value };

}
