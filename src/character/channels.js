// A pose is a flat list of numbers: metres and radians, one per degree of freedom, addressed by the integers below.
const BODY = [ 'px', 'py', 'pz', 'pyaw', 'ppitch', 'proll', 'spitch', 'syaw', 'sroll', 'hpitch', 'hyaw', 'hroll' ];	// pelvis, spine against pelvis, head against the direction of travel
const ARM = [ 'shrug', 'reach', 'flex', 'out', 'turn', 'elbow', 'palm', 'wrist', 'wristSide', 'curl' ];
const LEG = [ 'hip', 'spread', 'hipTurn', 'knee', 'ankle', 'ankleRoll', 'ankleYaw', 'toe' ];

export const C = Object.freeze( Object.fromEntries( BODY.map( ( n, i ) => [ n, i ] ) ) );
export const A = Object.freeze( Object.fromEntries( ARM.map( ( n, i ) => [ n, i ] ) ) );
export const L = Object.freeze( Object.fromEntries( LEG.map( ( n, i ) => [ n, i ] ) ) );
export const ARMS = BODY.length, NA = ARM.length, LEGS = ARMS + 2 * NA, NL = LEG.length, COUNT = LEGS + 2 * NL;
export const NAMES = [ ...BODY, ...[ 'r', 'l' ].flatMap( ( s ) => ARM.map( ( n ) => n + '.' + s ) ), ...[ 'r', 'l' ].flatMap( ( s ) => LEG.map( ( n ) => n + '.' + s ) ) ];
