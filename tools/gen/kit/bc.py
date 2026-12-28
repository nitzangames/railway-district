"""Block compression in NumPy: BC7 mode 6 (RGBA) and BC5 (two channels), plus decoders used to verify them."""
import numpy as np

W4 = np.array([0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64], np.float32)


def _blocks(img):
    h, w, c = img.shape
    return img.reshape(h // 4, 4, w // 4, 4, c).transpose(0, 2, 1, 3, 4).reshape(-1, 16, c)


def _unblocks(b, h, w):
    c = b.shape[-1]
    return b.reshape(h // 4, w // 4, 4, 4, c).transpose(0, 2, 1, 3, 4).reshape(h, w, c)


def bc7(img, weights=(1.0, 1.0, 1.0, 1.0)):
    """img: HxWx4 uint8. weights bias the endpoint fit towards the channels that matter."""
    x = _blocks(img).astype(np.float32)
    w = np.sqrt(np.asarray(weights, np.float32))
    y = x * w
    mean = y.mean(1, keepdims=True)
    d = y - mean
    cov = np.einsum('nij,nik->njk', d, d)
    v = np.ones((len(x), 4), np.float32) * 0.5
    for _ in range(8):
        v = np.einsum('njk,nk->nj', cov, v)
        v /= np.linalg.norm(v, axis=1, keepdims=True) + 1e-6
    t = np.einsum('nij,nj->ni', d, v)
    lo, hi = t.min(1), t.max(1)
    inset = (hi - lo) / 48
    e0 = (mean[:, 0] + v * (lo + inset)[:, None]) / w
    e1 = (mean[:, 0] + v * (hi - inset)[:, None]) / w

    def quant(e):
        # 7 bits + shared p-bit: choose the p-bit with the lower error.
        best = None
        for p in (0, 1):
            q = np.clip(np.round((e - p) / 2), 0, 127)
            err = (((q * 2 + p - e) * w) ** 2).sum(1)
            if best is None:
                best = [q, np.zeros(len(e)), err]
            else:
                m = err < best[2]
                best = [np.where(m[:, None], q, best[0]), np.where(m, p, best[1]), None]
        return best[0].astype(np.uint64), best[1].astype(np.uint64)

    for it in range(2):
        q0, p0 = quant(np.clip(e0, 0, 255))
        q1, p1 = quant(np.clip(e1, 0, 255))
        c0 = (q0 * 2 + p0[:, None]).astype(np.float32)
        c1 = (q1 * 2 + p1[:, None]).astype(np.float32)
        ax = (c1 - c0) * w
        s = np.einsum('nij,nj->ni', (x - c0[:, None]) * w, ax) / ((ax * ax).sum(1)[:, None] + 1e-6)
        idx = np.clip(np.searchsorted((W4[1:] + W4[:-1]) / 128, s.ravel()).reshape(s.shape), 0, 15)
        if it == 0:
            # Least-squares endpoint refit for the chosen indices.
            b = W4[idx] / 64
            a = 1 - b
            aa, bb, ab = (a * a).sum(1), (b * b).sum(1), (a * b).sum(1)
            det = aa * bb - ab * ab
            ok = det > 1e-3
            det = np.where(ok, det, 1)
            xa, xb = np.einsum('ni,nij->nj', a, x), np.einsum('ni,nij->nj', b, x)
            r0 = (xa * bb[:, None] - xb * ab[:, None]) / det[:, None]
            r1 = (xb * aa[:, None] - xa * ab[:, None]) / det[:, None]
            e0 = np.where(ok[:, None], r0, e0)
            e1 = np.where(ok[:, None], r1, e1)

    # The anchor index must have its top bit clear.
    sw = idx[:, 0] > 7
    idx = np.where(sw[:, None], 15 - idx, idx).astype(np.uint64)
    q0, q1 = np.where(sw[:, None], q1, q0), np.where(sw[:, None], q0, q1)
    p0, p1 = np.where(sw, p1, p0), np.where(sw, p0, p1)

    lo64 = np.full(len(x), 1 << 6, np.uint64)
    pos = 7
    for c in range(4):
        lo64 |= q0[:, c] << np.uint64(pos)
        lo64 |= q1[:, c] << np.uint64(pos + 7)
        pos += 14
    lo64 |= p0 << np.uint64(63)
    hi64 = p1.copy()
    hi64 |= idx[:, 0] << np.uint64(1)
    pos = 4
    for i in range(1, 16):
        hi64 |= idx[:, i] << np.uint64(pos)
        pos += 4
    return np.stack([lo64, hi64], 1).astype('<u8').tobytes()


def bc7_decode(data, h, w):
    b = np.frombuffer(data, '<u8').reshape(-1, 2)
    lo, hi = b[:, 0], b[:, 1]
    assert ((lo & np.uint64(0x7f)) == 64).all()
    g = lambda v, s, m: ((v >> np.uint64(s)) & np.uint64(m)).astype(np.int64)
    p0, p1 = g(lo, 63, 1), g(hi, 0, 1)
    e0 = np.stack([g(lo, 7 + 14 * c, 127) * 2 + p0 for c in range(4)], 1)
    e1 = np.stack([g(lo, 14 + 14 * c, 127) * 2 + p1 for c in range(4)], 1)
    idx = np.stack([g(hi, 1, 7)] + [g(hi, 4 * i, 15) for i in range(1, 16)], 1)
    wt = W4[idx].astype(np.int64)[..., None]
    return _unblocks(((64 - wt) * e0[:, None] + wt * e1[:, None] + 32 >> 6).astype(np.uint8), h, w)


def _bc4(ch):
    x = ch.reshape(-1, 16).astype(np.float32)
    lo, hi = x.min(1), x.max(1)
    flat = hi - lo < 1
    hi = np.where(flat, np.minimum(lo + 1, 255), hi)
    lo = np.where(flat, hi - 1, lo)
    r0, r1 = np.round(hi), np.round(lo)
    t = np.clip(np.round((r0[:, None] - x) / (r0 - r1)[:, None] * 7), 0, 7).astype(np.int64)
    code = np.array([0, 2, 3, 4, 5, 6, 7, 1], np.uint64)[t]
    v = r0.astype(np.uint64) | (r1.astype(np.uint64) << np.uint64(8))
    for i in range(16):
        v |= code[:, i] << np.uint64(16 + 3 * i)
    return v


def bc5(img):
    """img: HxWx2 uint8."""
    b = _blocks(img)
    return np.stack([_bc4(b[..., 0]), _bc4(b[..., 1])], 1).astype('<u8').tobytes()


def bc5_decode(data, h, w):
    b = np.frombuffer(data, '<u8').reshape(-1, 2)
    out = []
    for c in range(2):
        v = b[:, c]
        r0 = (v & np.uint64(255)).astype(np.float32)
        r1 = ((v >> np.uint64(8)) & np.uint64(255)).astype(np.float32)
        pal = np.stack([r0, r1] + [((7 - i) * r0 + i * r1) / 7 for i in range(1, 7)], 1)
        idx = np.stack([((v >> np.uint64(16 + 3 * i)) & np.uint64(7)).astype(np.int64) for i in range(16)], 1)
        out.append(np.take_along_axis(pal, idx, 1))
    return _unblocks(np.stack(out, -1).round().astype(np.uint8), h, w)
