// Fixed review views. Every visual iteration is judged from the same set.
export const CAMERAS = {
	hero: { p: [ .35, 2.55, 6 ], t: [ - .2, 1.35, - 12 ], fov: 52 },
	track: { p: [ .9, .55, 2.2 ], t: [ - .35, .02, - 2.4 ], fov: 42 },
	macro: { p: [ 1.55, .42, .6 ], t: [ .72, .06, - .45 ], fov: 34 },
	high: { p: [ - 3, 6.5, 8 ], t: [ 1, .5, - 16 ], fov: 50 },
	left: { p: [ 2.2, 1.9, 0 ], t: [ - 10, 3.2, - 9 ], fov: 55 },
	right: { p: [ - 2.2, 2.2, 0 ], t: [ 10, 3.0, - 9 ], fov: 55 },
	far: { p: [ 0, 3.2, - 43.5 ], t: [ 0, 3.5, - 83.5 ], fov: 45 }
};
