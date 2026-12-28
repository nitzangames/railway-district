// The trailer, shot by shot. Every length is in beats of the music. Cameras are written relative to the runner (x to the right, -z is where they run),
// or to a place along the line. Nothing here is recorded: the game plays each moment again and the camera is somewhere else.
export const BEAT = .5;			// 120 a minute
const mix = ( a, b, t ) => a + ( b - a ) * t, soft = ( t ) => t * t * ( 3 - 2 * t );

/** A stumble a little while ago, so that the watchman is at the runner's heels. */
const chased = ( steps ) => ( app ) => { app.game.trip(); for ( let i = 0; i < steps; i ++ ) app.step( 1 / 60 ); };
const slow = ( from, to ) => ( t ) => t < from ? 1 : to;

export const SHOTS = [
	// ------------------------------------------------------------------ quiet: beats 0 to 32
	{ id: 'bolt', beats: 7, place: 330, seed: 9, fadeIn: 1.4, text: 'Every bolt.', cam: ( c ) => ( { p: [ - 1.12, .36, c.z - .42 * c.t ], a: [ - .74, .13, c.z - .42 * c.t - .95 ], fov: 30, focus: 1.05, range: 1.1, bokeh: 3 } ) },
	{ id: 'brick', beats: 5, place: 30, seed: 9, text: 'Every brick.', cam: ( c ) => ( { p: [ - 7.4, 1.7, c.z - .9 * c.t ], a: [ - 11.5, 2.9, c.z - .9 * c.t - 5 ], fov: 40 } ) },
	{ id: 'step', beats: 6, seed: 9, at: 30, speed: .22, text: 'Every step.', followX: 20, cam: ( c ) => ( { p: [ c.x - 1.15, c.y + .30, c.z + .55 - .1 * c.u ], a: [ c.x, c.y + .26, c.z - .15 ], fov: 34, bokeh: 4, range: 1.2 } ) },
	{ id: 'made', beats: 4, black: true, place: 330, text: 'Made entirely from code.', cam: ( c ) => ( { p: [ 0, 2, c.z ], a: [ 0, 2, c.z - 5 ] } ) },
	{ id: 'portrait', beats: 4, seed: 9, at: 0, fadeIn: .5, cam: ( c ) => ( { p: [ c.x + .62 - .05 * c.t, 1.62, c.z + 2.3 - .22 * c.t ], a: [ c.x - .16, 1.42, c.z - 1 ], fov: 34, focus: 2.1, range: 1.6, bokeh: 3 } ) },
	{ id: 'shout', beats: 6, seed: 9, at: 0, back: 216, cues: [ [ .05, ( app ) => app.go() ] ], speed: ( t ) => t < 1.2 ? .8 : 1, followX: 3, cam: ( c ) => ( { p: [ c.x - 3.3, 1.0 + .1 * c.u, c.z - 1.5 ], a: [ c.x + .1, 1.25, c.z + 1.15 ], fov: 44 } ) },
	// ------------------------------------------------------------------ the chase: 32 to 64
	{ id: 'side', beats: 4, seed: 6, at: 5, flash: .3, cam: ( c ) => ( { p: [ c.x - 4.1, .95, c.z + .9 - 1.2 * c.u ], a: [ c.x, 1.02, c.z + .9 - 1.0 * c.u ], fov: 44 } ) },
	{ id: 'shoulder', beats: 4, seed: 9, at: 7, cam: ( c ) => ( { p: [ c.wx + 1.7, 1.6, c.wz + 1.7 ], a: [ c.x + .35, 1.2, c.z - 1.5 ], fov: 46, focus: 4.6, range: 4, bokeh: 1.2 } ) },
	{ id: 'vault', beats: 3, plain: true, seed: 1, at: 187, speed: .7, cam: ( c ) => ( { p: [ c.sx + 2.0, .55, c.z - 3.3 ], a: [ c.sx, .95 + .6 * c.y, c.z ], fov: 48 } ) },
	{ id: 'slide', beats: 5, plain: true, seed: 3, at: 257, speed: ( t ) => t < .8 ? .9 : .42, back: 216, cam: ( c ) => ( { p: [ c.sx + 2.5, .80, c.z + 1.7 - .5 * c.u ], a: [ c.sx, .62, c.z - .5 ], fov: 44 } ) },
	{ id: 'oncoming', beats: 4, seed: 6, at: 352, cam: ( c ) => ( { p: [ c.sx + 1.2, .9, c.z + 3.2 ], a: [ c.sx - .6, 1.25, c.z - 6 ], fov: 56 } ) },
	{ id: 'coins', beats: 4, seed: 14, at: 128, back: 144, cam: ( c ) => ( { p: [ c.sx + .95, c.sy + 1.15, c.z0 - 27 ], a: [ c.sx - .1, c.sy + 2.35, c.z0 - 18 ], fov: 34, focus: mix( 1.7, 9, soft( Math.max( 0, Math.min( 1, c.u * 2 - .6 ) ) ) ), range: 3.6, bokeh: 1.4 } ) },
	{ id: 'magnet', beats: 4, seed: 6, at: 221, followY: 9, cam: ( c ) => ( { p: [ c.sx - 1.9, c.sy + 1.55, c.z + 2.3 ], a: [ c.sx, c.sy + 1.1, c.z - 1.6 ], fov: 46 } ) },
	{ id: 'front', beats: 4, seed: 9, at: 268, back: 216, plain: true, setup: chased( 70 ), cam: ( c ) => ( { p: [ c.sx - 1.45, .8, c.z - 4.6 + .9 * c.u ], a: [ c.sx + .25, 1.1 + .4 * c.y, c.z ], fov: 44 } ) },
	// ------------------------------------------------------------------ the roofs: 64 to 96
	{ id: 'ramp', beats: 5, seed: 14, at: 46, followY: 3, flash: .3, cam: ( c ) => ( { p: [ c.sx + .3, c.sy + 1.1 + .8 * c.u, c.z + 3.6 ], a: [ c.sx, c.sy + 1.35, c.z - 4 ], fov: 54 } ) },
	{ id: 'aerial', beats: 4, seed: 14, at: 76, cam: ( c ) => ( { p: [ c.sx - 7 + 3 * c.u, c.sy + 7.5, c.z + 6 - 5 * c.u ], a: [ c.sx, c.sy + .4, c.z - 2.5 ], fov: 44 } ) },
	{ id: 'leap6', beats: 6, plain: true, seed: 6, at: 286, speed: slow( .45, .3 ), cam: ( c ) => ( { p: [ c.sx + 1.6, c.sy + .5, c.z - 5.2 ], a: [ c.sx, c.sy + 1.0, c.z ], fov: 44 } ) },
	{ id: 'spring', beats: 4, seed: 14, at: 1222, speed: slow( .3, .5 ), cam: ( c ) => ( { p: [ c.sx - 2.4, .7, c.z - 3.4 ], a: [ c.sx, .9 + .85 * c.y, c.z ], fov: 54 } ) },
	{ id: 'tunnel', beats: 4, seed: 11, at: 790, cam: ( c ) => ( { p: [ c.sx + 1.3, .85, c.z + 3.0 ], a: [ c.sx - .5, 1.25, c.z - 6 ], fov: 54 } ) },
	{ id: 'leap', beats: 5, seed: 1, at: 269, speed: slow( .45, .3 ), cam: ( c ) => ( { p: [ c.sx - 4.4, c.sy - .5, c.z - 2.6 ], a: [ c.sx, c.sy + .9, c.z - .5 ], fov: 48 } ) },
	{ id: 'train', beats: 4, seed: 6, at: 340, cam: ( c ) => ( { p: [ - 2.35, .42, c.z0 - 21 ], a: [ - 3.2, 1.35, c.z0 - 40 ], fov: 50 } ) },
	// ------------------------------------------------------------------ caught: 96 to 104
	{ id: 'reach', beats: 4, seed: 9, at: 300, followX: 16, setup: chased( 80 ), cam: ( c ) => ( { p: [ c.sx - 1.9, 1.5 + c.sy, c.z + .1 ], a: [ c.sx + .1, 1.35 + c.sy, c.z + .75 ], fov: 46, bokeh: 2, range: 2 } ) },
	{ id: 'grab', beats: 4, seed: 9, at: 268, back: 216, plain: true, setup: chased( 72 ), cues: [ [ .15, ( app ) => app.game.trip() ] ], speed: .62, cam: ( c ) => ( { p: [ c.sx - 1.9, 1.45 + c.sy, c.z - 1.7 ], a: [ c.sx + .1, 1.3 + c.sy, c.z + .3 ], fov: 42, bokeh: 1.6, range: 3 } ) },
	// ------------------------------------------------------------------ title: 104 to 116
	{ id: 'title', beats: 12, place: 60, seed: 9, fadeIn: 1.0, fadeOut: 1.4, dim: .38, big: 'Railway District', small: 'Play it free in your browser', url: 'nitzan.games', cam: ( c ) => ( { p: [ 1.5, 7.5 + .5 * c.t, c.z + 10 - .8 * c.t ], a: [ 0, 5.2, c.z - 40 ], fov: 40 } ) }
];

/** What is written over the picture. */
export function title( g, w, h, shot, t, long ) {

	const say = ( s, y, size, from, to, gap = 0, weight = 600 ) => {

		const a = Math.min( 1, Math.max( 0, ( t - from ) / .45 ) ) * Math.min( 1, Math.max( 0, ( to - t ) / .3 ) );
		if ( ! s || a <= 0 ) return;
		g.save();
		g.globalAlpha = a;
		g.font = `${weight} ${size * h}px "Bahnschrift","Segoe UI",sans-serif`;
		g.letterSpacing = `${gap * size * h}px`;
		g.textAlign = 'center'; g.textBaseline = 'middle';
		g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = .05 * h;
		g.fillStyle = '#f6f1e6';
		g.fillText( s, w / 2 + gap * size * h / 2, y * h );
		g.restore();

	};
	if ( shot.text ) say( shot.text, shot.black ? .5 : .80, shot.black ? .062 : .056, shot.black ? .15 : .55, long - .1, .04, 400 );
	if ( shot.big ) { say( shot.big.toUpperCase(), .42, .155, .55, long - .6, .10, 700 ); say( shot.small, .59, .046, 1.4, long - .6, .03, 400 ); say( shot.url, .68, .062, 1.9, long - .6, .04, 600 ); }

}
