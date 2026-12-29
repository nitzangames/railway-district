// Board: what is written over the picture. Plain page elements; text is only touched when it changes.
import { PHONE } from '../phone.js';
import { POWERS, POWER_TIME } from '../sim/balance.js';

const make = ( cls, html = '' ) => { const e = document.createElement( 'div' ); e.className = cls; e.innerHTML = html; return e; };
/** Small pictures of the power-ups, in the colours of the things themselves, in a field of 100 by 100. */
const ICONS = {
	magnet: '<path d="M29 45a21 21 0 0 1 42 0v12H57V45a7 7 0 0 0-14 0v12H29z" fill="#c8352b"/><path d="M29 60h14v12H29zM57 60h14v12H57z" fill="#d9d5cc"/>',
	spring_boots: '<path d="M27 31c4 3 10 3 13-1 5 7 13 11 24 12 7 1 10 4 10 9H26c-2-7-1-14 1-20z" fill="#2f9a4a"/><path d="M25 52h50v5H25z" fill="#efeae0"/><path d="M36 61l28 4-28 4 28 4-28 4" fill="none" stroke="#d9d5cc" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/>',
	double_badge: '<circle cx="50" cy="50" r="27" fill="#24409c" stroke="#efeae0" stroke-width="3"/><path d="M36 44c0-9 13-9 13-1 0 6-9 9-13 16h14M54 47l11 12M65 47L54 59" fill="none" stroke="#efeae0" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>'
};
/** Seconds before the end from which a timer warns. */
const WARN = 2;
/** How to play, with a keyboard and with a finger. */
const KEYS = PHONE ? '<dl><div><dt>Swipe <kbd>←</kbd><kbd>→</kbd></dt><dd>change track</dd></div><div><dt>Swipe <kbd>↑</kbd></dt><dd>jump, vault; run up the ramps onto the trains</dd></div><div><dt>Swipe <kbd>↓</kbd></dt><dd>slide; in the air, down at once</dd></div></dl>' : '<dl><div><dt><kbd>←</kbd><kbd>→</kbd></dt><dd>change track</dd></div><div><dt><kbd>↑</kbd> or <kbd>Space</kbd></dt><dd>jump, vault; run up the ramps onto the trains</dd></div><div><dt><kbd>↓</kbd></dt><dd>slide; in the air, down at once</dd></div><div><dt><kbd>Esc</kbd></dt><dd>pause</dd></div><div><dt><kbd>M</kbd></dt><dd>sound on or off</dd></div></dl>';
const GO = PHONE ? 'Tap' : 'Press <kbd>Space</kbd>';
const SPEAKER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.2h3.6L12.4 5v14l-4.8-4.2H4z" fill="currentColor"/><path class="waves" d="M15.4 9a4.4 4.4 0 0 1 0 6M17.8 6.6a7.8 7.8 0 0 1 0 10.8"/><path class="cross" d="M15.6 9.6l4.8 4.8M20.4 9.6l-4.8 4.8"/></svg>';

export function createHud() {

	const root = make( 'hud' ), top = make( 'top', '<div class="score"><b></b><span class="times"></span></div><div class="coins"><i></i><b></b></div>' ), powers = make( 'powers', POWERS.map( ( p ) => `<div><svg viewBox="0 0 100 100"><circle class="back" cx="50" cy="50" r="44"/>${ICONS[ p.name ]}<circle class="left" cx="50" cy="50" r="44" pathLength="1"/></svg><span>${p.label}</span></div>` ).join( '' ) ), note = make( 'note' ), panel = make( 'panel' ), board = make( 'board' ), speaker = document.createElement( 'button' );
	speaker.className = 'speaker';
	speaker.type = 'button';
	speaker.innerHTML = SPEAKER;
	// (A keyboard has Escape for this.)
	const pause = document.createElement( 'button' );
	pause.className = 'halt';
	pause.type = 'button';
	pause.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3.2"/></svg>';
	pause.setAttribute( 'aria-label', 'Pause' );
	if ( PHONE ) root.classList.add( 'touch' );
	root.append( top, powers, note, panel, board, speaker, ...( PHONE ? [ pause ] : [] ) );
	document.body.append( root );
	const score = top.querySelector( '.score b' ), times = top.querySelector( '.times' ), coins = top.querySelector( '.coins b' ), purse = top.querySelector( '.coins' ), dials = [ ...powers.children ], rings = dials.map( ( e ) => e.querySelector( '.left' ) );
	/** What is written there now. */
	const was = { points: - 1, got: - 1, worth: 0, gone: new Int16Array( POWERS.length ).fill( - 1 ) };
	let mode = '', timer = 0;
	const hud = {
		root,
		/** mode: title, play, pause, over. d: numbers for the end of a run. */
		show( m, d = {} ) {

			if ( m === mode ) return;
			mode = m;
			root.dataset.mode = m;
			if ( m === 'title' ) panel.innerHTML = `<h1>Railway District</h1><p class="go">${GO} to run</p>${KEYS}${d.best ? `<p class="best">Best run <b>${d.best.toLocaleString( 'en' )}</b> points${d.purse ? `, ${d.purse.toLocaleString( 'en' )} coins in all` : ''}</p>` : ''}`;
			if ( m === 'pause' ) panel.innerHTML = `<h2>Paused</h2><p class="go">${GO} to carry on</p>${KEYS}`;
			if ( m === 'over' ) panel.innerHTML = `<h2>${d.caught ? ( d.record ? 'Caught, but your best run yet' : 'Caught' ) : d.record ? 'Your best run yet' : 'End of the line'}</h2><p class="sum"><b>${d.score.toLocaleString( 'en' )}</b> points</p><table><tr><td>Coins</td><td>${d.coins.toLocaleString( 'en' )}</td></tr><tr><td>Distance</td><td>${d.distance.toLocaleString( 'en' )} m</td></tr><tr><td>Best run</td><td>${d.best.toLocaleString( 'en' )} points</td></tr><tr><td>Coins in all</td><td>${d.purse.toLocaleString( 'en' )}</td></tr></table><p class="go">${GO} to run again</p>`;

		},
		/**
		 * The leaderboard beside the title and the end of a run. b: null takes it away, a string is a message, else what leaderboard.js hands over.
		 * Names come from other people, so they are only ever written as text.
		 */
		board( b ) {

			board.classList.toggle( 'on', !! b );
			if ( ! b ) return;
			board.innerHTML = '<h3>Leaderboard</h3>';
			const line = ( text ) => { const p = document.createElement( 'p' ); p.textContent = text; board.append( p ); };
			if ( typeof b === 'string' ) return line( b );
			const list = document.createElement( 'table' );
			let last = 0;
			for ( const e of b.rows ) {

				const tr = list.insertRow();
				tr.className = ( e.me ? 'me' : '' ) + ( e.rank > last + 1 ? ' gap' : '' );
				for ( const t of [ e.rank.toLocaleString( 'en' ), e.name, e.score.toLocaleString( 'en' ) ] ) tr.insertCell().textContent = t;
				last = e.rank;

			}
			board.append( list );
			if ( b.mine ) line( `Your best run is number ${b.mine.rank.toLocaleString( 'en' )} of ${b.total.toLocaleString( 'en' )}.` );

		},
		/** The button for the sound, and what it shows. */
		onPause( f ) { pause.addEventListener( 'click', () => { pause.blur(); f(); } ); },
		onSound( f ) { speaker.addEventListener( 'click', ( e ) => { f(); if ( e.detail ) speaker.blur(); } ); },
		sound( on ) { speaker.classList.toggle( 'off', ! on ); speaker.setAttribute( 'aria-pressed', on ); speaker.setAttribute( 'aria-label', 'Sound' ); speaker.title = on ? 'Sound is on (M)' : 'Sound is off (M)'; },
		/** Text is only made of a number when it is another one than last time. */
		numbers( points, got, worth ) {

			if ( points !== was.points ) score.textContent = ( was.points = points ).toLocaleString( 'en' );
			if ( worth !== was.worth ) { was.worth = worth; times.textContent = worth > 1 ? '×' + worth : ''; }
			if ( got === was.got ) return;
			coins.textContent = ( was.got = got ).toLocaleString( 'en' );
			if ( got ) { purse.classList.remove( 'on' ); void purse.offsetWidth; purse.classList.add( 'on' ); }

		},
		/** left: seconds of each power-up. */
		powers( left ) {

			for ( let i = 0; i < dials.length; i ++ ) {

				// How far round the ring has run, in thousandths; -1: not there.
				const on = left[ i ] > 0, gone = on ? Math.round( 1000 * ( 1 - left[ i ] / POWER_TIME[ i ] ) ) : - 1, late = on && left[ i ] < WARN;
				if ( gone === was.gone[ i ] ) continue;
				was.gone[ i ] = gone;
				dials[ i ].classList.toggle( 'on', on );
				dials[ i ].classList.toggle( 'last', late );
				if ( on ) rings[ i ].style.strokeDashoffset = gone / 1000;

			}

		},
		/** tone: '', 'shout' for what somebody calls out, 'danger' for warnings; both stay a little longer. */
		say( text, tone = '' ) {

			note.textContent = text;
			note.className = 'note ' + tone;
			void note.offsetWidth;
			note.classList.add( 'on' );
			clearTimeout( timer );
			timer = setTimeout( () => note.classList.remove( 'on' ), tone ? 1700 : 900 );

		}
	};
	return hud;

}
