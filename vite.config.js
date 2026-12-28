import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
// Named up front so the server never has to stop and re-bundle when an import is added, which would reload an open page.
const addons = [ 'lights/SunLight', 'lights/SunLightNode', 'lights/SunShadowNode', 'loaders/GLTFLoader', 'tsl/utils/TAAUtils', ...[ 'BloomNode', 'DepthOfFieldNode', 'GTAONode', 'MotionBlur', 'RecurrentDenoiseNode', 'ReprojectedBeautyNode', 'SSRNode', 'SharpenNode', 'TAAUNode', 'TRAANode', 'TemporalReprojectNode' ].map( ( n ) => 'tsl/display/' + n ) ];
// Generated files come straight from disk. Vite lists the public folder once at the start and answers with index.html for anything
// built after that, so a new model would arrive as a web page. Unchanged files are answered with 304.
const generated = {
	name: 'generated-files',
	configureServer( server ) {

		const root = path.resolve( 'public/gen' ), type = { '.json': 'application/json', '.glb': 'model/gltf-binary' };
		server.middlewares.use( '/gen', ( req, res ) => {

			const file = path.join( root, decodeURIComponent( req.url.split( '?' )[ 0 ] ) );
			const info = file.startsWith( root + path.sep ) ? fs.statSync( file, { throwIfNoEntry: false } ) : null;
			if ( ! info?.isFile() ) { res.statusCode = 404; return res.end( 'Not built' ); }
			const tag = `"${info.mtimeMs.toString( 36 )}-${info.size}"`;
			res.setHeader( 'ETag', tag );
			res.setHeader( 'Cache-Control', 'no-cache' );
			if ( req.headers[ 'if-none-match' ] === tag ) { res.statusCode = 304; return res.end(); }
			res.setHeader( 'Content-Type', type[ path.extname( file ) ] ?? 'application/octet-stream' );
			res.setHeader( 'Content-Length', info.size );
			fs.createReadStream( file ).on( 'error', () => res.destroy() ).pipe( res );

		} );

	}
};
// The published build (--mode web, made by tools/web/build.mjs) holds the game only, and reads packed files listed in .web/index.json.
const packed = { name: 'packed-index', resolveId: ( id ) => id === 'virtual:packed-index' ? '\0' + id : null, load: ( id ) => id === '\0virtual:packed-index' ? 'export default ' + fs.readFileSync( '.web/index.json', 'utf8' ) : null };
// Relative base so the build also runs from file:// inside Electron.
export default defineConfig( ( { mode } ) => ( {
	base: './',
	publicDir: mode === 'web' ? '.web/public' : 'public',
	plugins: [ generated, packed ],
	server: { port: 5199, strictPort: true, watch: { ignored: [ '**/shots/**', '**/public/gen/**', '**/tools/**', '**/.tools/**', '**/.web/**', '**/dist/**' ] } },
	optimizeDeps: { include: [ 'three', 'three/webgpu', 'three/tsl', ...addons.map( ( n ) => `three/addons/${n}.js` ) ] },
	build: { target: 'esnext', chunkSizeWarningLimit: 4000, rollupOptions: { input: mode === 'web' ? [ 'index.html' ] : [ 'index.html', 'scene.html', 'inspect.html', 'character.html' ] } }
} ) );
