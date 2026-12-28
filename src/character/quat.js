// Quaternions (x y z w) and vectors in flat arrays, addressed by offset. Nothing here allocates.

export const mul = ( o, i, a, j, b, k ) => {

	const ax = a[ j ], ay = a[ j + 1 ], az = a[ j + 2 ], aw = a[ j + 3 ], bx = b[ k ], by = b[ k + 1 ], bz = b[ k + 2 ], bw = b[ k + 3 ];
	o[ i ] = aw * bx + ax * bw + ay * bz - az * by;
	o[ i + 1 ] = aw * by - ax * bz + ay * bw + az * bx;
	o[ i + 2 ] = aw * bz + ax * by - ay * bx + az * bw;
	o[ i + 3 ] = aw * bw - ax * bx - ay * by - az * bz;

};

/** conjugate( a ) * b */
export const mulInv = ( o, i, a, j, b, k ) => {

	const ax = - a[ j ], ay = - a[ j + 1 ], az = - a[ j + 2 ], aw = a[ j + 3 ], bx = b[ k ], by = b[ k + 1 ], bz = b[ k + 2 ], bw = b[ k + 3 ];
	o[ i ] = aw * bx + ax * bw + ay * bz - az * by;
	o[ i + 1 ] = aw * by - ax * bz + ay * bw + az * bx;
	o[ i + 2 ] = aw * bz + ax * by - ay * bx + az * bw;
	o[ i + 3 ] = aw * bw - ax * bx - ay * by - az * bz;

};

/** o = q * v, turning a vector. sign -1 turns it back. */
export const turn = ( o, i, q, j, v, k, sign = 1 ) => {

	const x = q[ j ] * sign, y = q[ j + 1 ] * sign, z = q[ j + 2 ] * sign, w = q[ j + 3 ], vx = v[ k ], vy = v[ k + 1 ], vz = v[ k + 2 ];
	const tx = 2 * ( y * vz - z * vy ), ty = 2 * ( z * vx - x * vz ), tz = 2 * ( x * vy - y * vx );
	o[ i ] = vx + w * tx + y * tz - z * ty;
	o[ i + 1 ] = vy + w * ty + z * tx - x * tz;
	o[ i + 2 ] = vz + w * tz + x * ty - y * tx;

};

export const axis = ( o, i, x, y, z, a ) => {

	const s = Math.sin( a / 2 );
	o[ i ] = x * s; o[ i + 1 ] = y * s; o[ i + 2 ] = z * s; o[ i + 3 ] = Math.cos( a / 2 );

};

/** Turn about X by a, after Z by c, after Y by b: how every ball joint is described (bend, spread, twist). */
export const bend = ( o, i, a, c, b ) => {

	const sa = Math.sin( a / 2 ), ca = Math.cos( a / 2 ), sc = Math.sin( c / 2 ), cc = Math.cos( c / 2 ), sb = Math.sin( b / 2 ), cb = Math.cos( b / 2 );
	// z*y
	const x = - sc * sb, y = cc * sb, z = sc * cb, w = cc * cb;
	o[ i ] = ca * x + sa * w;
	o[ i + 1 ] = ca * y - sa * z;
	o[ i + 2 ] = ca * z + sa * y;
	o[ i + 3 ] = ca * w - sa * x;

};

/** The three angles of `bend` back from a quaternion: o[ 0..2 ] = a, c, b. */
export const unbend = ( o, i, q, j ) => {

	const x = q[ j ], y = q[ j + 1 ], z = q[ j + 2 ], w = q[ j + 3 ];
	const r01 = 2 * ( x * y - w * z ), r11 = 1 - 2 * ( x * x + z * z ), r21 = 2 * ( y * z + w * x ), r00 = 1 - 2 * ( y * y + z * z ), r02 = 2 * ( x * z + w * y );
	o[ i ] = Math.atan2( r21, r11 );
	o[ i + 1 ] = - Math.asin( Math.max( - 1, Math.min( 1, r01 ) ) );
	o[ i + 2 ] = Math.atan2( r02, r00 );

};

/** Yaw (left), then pitch (forward), then roll (to the right): how trunk and head are described. */
export const lean = ( o, i, yaw, pitch, roll ) => {

	const sy = Math.sin( yaw / 2 ), cy = Math.cos( yaw / 2 ), sx = Math.sin( - pitch / 2 ), cx = Math.cos( pitch / 2 ), sz = Math.sin( - roll / 2 ), cz = Math.cos( roll / 2 );
	// x*z
	const x = sx * cz, y = - sx * sz, z = cx * sz, w = cx * cz;
	o[ i ] = cy * x + sy * z;
	o[ i + 1 ] = cy * y + sy * w;
	o[ i + 2 ] = cy * z - sy * x;
	o[ i + 3 ] = cy * w - sy * y;

};

export const slerp = ( o, i, a, j, b, k, t ) => {

	let d = a[ j ] * b[ k ] + a[ j + 1 ] * b[ k + 1 ] + a[ j + 2 ] * b[ k + 2 ] + a[ j + 3 ] * b[ k + 3 ], s = 1;
	if ( d < 0 ) { d = - d; s = - 1; }
	let u = 1 - t, v = t;
	if ( d < .9995 ) {

		const th = Math.acos( d ), q = 1 / Math.sin( th );
		u = Math.sin( u * th ) * q;
		v = Math.sin( t * th ) * q;

	}
	v *= s;
	const x = a[ j ] * u + b[ k ] * v, y = a[ j + 1 ] * u + b[ k + 1 ] * v, z = a[ j + 2 ] * u + b[ k + 2 ] * v, w = a[ j + 3 ] * u + b[ k + 3 ] * v, l = 1 / Math.hypot( x, y, z, w );
	o[ i ] = x * l; o[ i + 1 ] = y * l; o[ i + 2 ] = z * l; o[ i + 3 ] = w * l;

};

/** From three orthonormal columns. */
export const fromColumns = ( o, i, ax, ay, az, bx, by, bz, cx, cy, cz ) => {

	const t = ax + by + cz;
	let x, y, z, w;
	if ( t > 0 ) { const s = .5 / Math.sqrt( t + 1 ); w = .25 / s; x = ( bz - cy ) * s; y = ( cx - az ) * s; z = ( ay - bx ) * s; }
	else if ( ax > by && ax > cz ) { const s = 2 * Math.sqrt( 1 + ax - by - cz ); w = ( bz - cy ) / s; x = .25 * s; y = ( bx + ay ) / s; z = ( cx + az ) / s; }
	else if ( by > cz ) { const s = 2 * Math.sqrt( 1 + by - ax - cz ); w = ( cx - az ) / s; x = ( bx + ay ) / s; y = .25 * s; z = ( cy + bz ) / s; }
	else { const s = 2 * Math.sqrt( 1 + cz - ax - by ); w = ( ay - bx ) / s; x = ( cx + az ) / s; y = ( cy + bz ) / s; z = .25 * s; }
	o[ i ] = x; o[ i + 1 ] = y; o[ i + 2 ] = z; o[ i + 3 ] = w;

};

export const clamp = ( x, a = 0, b = 1 ) => x < a ? a : x > b ? b : x;
export const ease = ( a, b, x ) => { const t = clamp( ( x - a ) / ( b - a ) ); return t * t * ( 3 - 2 * t ); };
export const mix = ( a, b, t ) => a + ( b - a ) * t;
export const RAD = Math.PI / 180, TAU = Math.PI * 2;
