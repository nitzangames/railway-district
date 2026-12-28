// Logic: writing down what has happened, for sound and picture. A ring: whoever reads keeps count of how far they have got.
import { MAX, RUNNER } from './balance.js';

export function emit( gd, kind, value = 0, x = gd.body.x[ RUNNER ], z = gd.body.z[ RUNNER ] ) {

	const i = gd.eventHead ++ & MAX.events - 1;
	gd.eventKind[ i ] = kind; gd.eventValue[ i ] = value; gd.eventX[ i ] = x; gd.eventZ[ i ] = z;

}
