// What the watchman shouts and when, in seconds after the event. The sound and the mouth both go by this.
import { EVENT } from '../sim/gameData.js';

export const CRIES = Object.freeze( {
	[ EVENT.START ]: { cry: 'oi', at: .06, blow: 'whistle', then: .82 },
	[ EVENT.STUMBLE ]: { cry: 'hey', at: .38, blow: 'whistle_short', then: 1.05 }
} );
