// Where generated files come from. While working on the game: straight from public/gen. In the published build (vite --mode web): the much
// smaller files that tools/web/pack.mjs makes of them, see packed/files.js. Both hand over the same data.
const plain = {
	/** The renderer's device, needed by the packed files only. */
	device() {},
	json: ( path ) => fetch( `gen/${path}` ).then( ( r ) => r.json() ),
	/** rank: how urgent it is, 0 most of all. Counts for packed files only. */
	bytes: ( path, rank ) => fetch( `gen/${path}` ).then( ( r ) => r.arrayBuffer() ),
	/** A texture set: { meta, buffer }, and texels: true if it is not block-compressed (phones, packed files only). */
	surface: ( name ) => Promise.all( [ plain.json( `tex/${name}.json` ), plain.bytes( `tex/${name}.bin` ) ] ).then( ( [ meta, buffer ] ) => ( { meta, buffer } ) ),
	/** A GLB file. */
	model: async ( path ) => {

		const r = await fetch( `gen/${path}` );
		if ( ! r.ok ) throw new Error( `${r.status} for ${path}` );
		return r.arrayBuffer();

	},
	/** What to do about a file that is missing. */
	advice: ( tool ) => `Run ${tool} in the project folder, then reload.`
};
// (Plain Node has no import.meta.env: tools/bake-inputs.mjs.)
export const files = import.meta.env && import.meta.env.MODE === 'web' ? ( await import( './packed/files.js' ) ).files : plain;
