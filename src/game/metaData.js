// MetaData: what is kept from one run to the next, in this browser. Apart from GameData, which starts afresh every time.
const BEST = 'railway-district.best', PURSE = 'railway-district.coins', SOUND = 'railway-district.sound';

export function loadMetaData() {

	const md = { best: 0, purse: 0, sound: true };		// best score; coins of all runs together; sound wanted
	try { md.best = + localStorage.getItem( BEST ) || 0; md.purse = + localStorage.getItem( PURSE ) || 0; md.sound = localStorage.getItem( SOUND ) !== 'off'; } catch {}
	return md;

}

/** A run is over. True if it was the best one yet. */
export function keepRun( md, score, coins ) {

	const record = score > md.best;
	if ( record ) md.best = score;
	md.purse += coins;
	try { localStorage.setItem( BEST, md.best ); localStorage.setItem( PURSE, md.purse ); } catch {}
	return record;

}

export function keepSound( md ) { try { localStorage.setItem( SOUND, md.sound ? 'on' : 'off' ); } catch {} }
