import sys, time, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
from kit import bc, noise as N
n = 512
a, b, c = (N.spectral(n, 2.2, 2, 120, s) for s in (1, 2, 3))
col = (np.stack([a * .5 + .2, a * .4 + b * .1 + .15, a * .3 + .1, a], -1) * 255).astype(np.uint8)
psnr = lambda x, y: 10 * np.log10(255 ** 2 / np.mean((x.astype(float) - y) ** 2))
t = time.time(); e = bc.bc7(col); t1 = time.time() - t
print('bc7 bytes/px', len(e) / n / n, 'psnr %.1f dB' % psnr(bc.bc7_decode(e, n, n), col), '%.2fs' % t1)
nrm = ((N.normals(a * .004, 1 / n) * .5 + .5) * 255).round().astype(np.uint8)
e = bc.bc5(nrm); print('bc5 bytes/px', len(e) / n / n, 'psnr %.1f dB' % psnr(bc.bc5_decode(e, n, n), nrm))
seam = lambda x: np.abs(x[:, 0].astype(float) - x[:, -1]).mean() / np.abs(np.diff(x.astype(float), axis=1)).mean()
print('tile seam ratio (1 = seamless): spectral %.2f  worley %.2f  cracks %.2f' % (seam(a), seam(N.worley(n, 12, 5)[0]), seam(N.cracks(n, 6, 7) + a)))
