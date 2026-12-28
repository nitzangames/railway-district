"""Contact sheet of texture previews. Usage: python sheet.py out.png cols cell name..."""
import sys, os, struct, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from textures import PRE, write_png

def read_png(p):
    b = open(p, 'rb').read()
    w, h = struct.unpack('>II', b[16:24])
    i, z = 8, b''
    while i < len(b):
        L, t = struct.unpack('>I4s', b[i:i + 8])
        if t == b'IDAT': z += b[i + 8:i + 8 + L]
        i += 12 + L
    return np.frombuffer(zlib.decompress(z), np.uint8).reshape(h, w * 3 + 1)[:, 1:].reshape(h, w, 3)

out, cols, cell, names = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
rows = -(-len(names) // cols)
S = np.zeros((rows * (cell + 6), cols * (cell + 6), 3), np.uint8)
for i, nm in enumerate(names):
    im = read_png(os.path.join(PRE, nm + '.png'))
    k = im.shape[0] // cell
    im = im[:cell * k, :cell * k].reshape(cell, k, cell, k, 3).mean((1, 3)).astype(np.uint8)
    y, x = i // cols * (cell + 6), i % cols * (cell + 6)
    S[y:y + cell, x:x + cell] = im
write_png(out, S)
