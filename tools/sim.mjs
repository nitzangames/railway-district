// The rules on their own, for tests: a run without graphics.
import { allocateGameData } from '../src/sim/gameData.js';
import { resetGame, startRun } from '../src/sim/gameLogic.js';

/** GameData of a run that has just begun. */
export function newRun( seed ) { const gd = allocateGameData(); resetGame( gd, seed ); startRun( gd ); return gd; }
