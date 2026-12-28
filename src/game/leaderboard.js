// Everybody's best runs, kept by nitzan.games through its PlaySDK. Only the game's own page there answers the SDK, so anywhere else
// (this computer, other sites) there is no board: nothing is loaded and nothing is sent.
const BOARD = 'best-score', TOP = 7, NEAR = 3, PATIENCE = 12000;

/** null, or the leaderboard: { top(), send( score, details ) }. Both resolve to { rows, total, mine }, or null when there is nothing to show. */
export function createLeaderboard() {

	if ( window === window.top || ! /\/games\/[^/]+\//.test( location.pathname ) ) return null;
	const inTime = ( p ) => Promise.race( [ p, new Promise( ( r ) => setTimeout( r, PATIENCE, null ) ) ] ).catch( () => null );
	const sdk = inTime( new Promise( ( done ) => {

		const s = document.createElement( 'script' );
		s.src = '/play-sdk.js';
		s.onerror = () => done( null );
		s.onload = () => window.PlaySDK.onReady( () => done( window.PlaySDK ) );
		document.head.append( s );

	} ) );
	/** The best ones and, for somebody further down, the runs around theirs. The SDK answers with an empty list when the site can't be reached. */
	async function read( S ) {

		const [ top, near ] = await Promise.all( [ S.getLeaderboard( BOARD, TOP ), S.isSignedIn ? S.getLeaderboardAroundMe( BOARD, NEAR ) : null ] );
		const row = ( e ) => ( { rank: e.rank, name: e.isMe ? 'You' : String( e.metadata?.name || 'Somebody' ), score: e.value, me: e.isMe } );
		const rows = top.entries.map( row ), mine = [ ...rows, ...( near?.entries ?? [] ).map( row ) ].find( ( e ) => e.me ) ?? null;
		if ( mine && mine.rank > TOP ) rows.push( ...near.entries.map( row ).filter( ( e ) => e.rank > TOP ) );
		return rows.length ? { rows, total: top.total, mine } : null;

	}
	return {
		async top() {

			const S = await sdk;
			return S && inTime( read( S ) );

		},
		/** The site keeps the best run of each player, so a worse one changes nothing. */
		async send( score, details ) {

			const S = await sdk;
			const kept = S && await inTime( S.submitScore( BOARD, score, 'desc', details ) );
			if ( ! kept ) return null;
			return await inTime( read( S ) ) ?? { rows: [], total: kept.total, mine: { rank: kept.rank } };

		}
	};

}
