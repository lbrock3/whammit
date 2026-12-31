# Royal Portrush realism pass (from photos of the Dunluce Links):
#  - deep rough: rough more than about 5 yds (ragged) from any fairway, green, tee, fringe, bunker or
#    path becomes HEATHER (terrain 9), waist-high heather and fescue; the first cut stays rough
#  - the 16th, Calamity Corner: the slope off the right of the hole becomes a cliff into the chasm
#  - the 2nd: a post-and-wire boundary fence behind the green
# Run once on courses/royal_portrush.json (it checks it hasn't been run already).
import json, zlib, base64, sys
import numpy as np
from scipy import ndimage
RES = 2
P = sys.argv[1] if len(sys.argv) > 1 else 'courses/royal_portrush.json'
c = json.load(open(P))
if c.get('realism_pass'): sys.exit('already done')
def decode(h):
    rows, cols = int(round(h['length'] * RES)), int(round(h['width'] * RES))
    u = np.frombuffer(zlib.decompress(base64.b64decode(h['height_u16_z'])), dtype='<u2').astype(np.int64).reshape(rows, cols)
    if h.get('height_delta'): u = np.cumsum(u, axis=1) % 65536
    lo, hi = h['height_range']; z = lo + u / 65535 * (hi - lo)
    t = np.frombuffer(zlib.decompress(base64.b64decode(h['terrain_u8_z'])), np.uint8).reshape(rows, cols).copy()
    return z, t
def encode(h, z, t):
    lo = np.floor(z.min() * 1000) / 1000; hi = max(lo + 0.01, np.ceil(z.max() * 1000) / 1000)
    q = np.round((z - lo) / (hi - lo) * 65535).astype(np.int64)
    d = np.diff(np.c_[np.zeros((q.shape[0], 1), np.int64), q], axis=1) & 0xffff
    h['height_u16_z'] = base64.b64encode(zlib.compress(d.astype('<u2').tobytes(), 9)).decode()
    h['height_delta'] = True; h['height_range'] = [float(lo), float(hi)]
    h['terrain_u8_z'] = base64.b64encode(zlib.compress(t.astype(np.uint8).tobytes(), 9)).decode()
rng = np.random.default_rng(16)
sstep = lambda a, b, x: (lambda u: u * u * (3 - 2 * u))(np.clip((x - a) / (b - a), 0, 1))
tot = 0
for n, h in enumerate(c['holes'], 1):
    z, t = decode(h)
    rows, cols = t.shape
    play = (t != 0) & (t != 7) & (t != 4)                       # anything but rough, straw and water
    dist = ndimage.distance_transform_edt(~play) / RES           # yds to the nearest playing surface
    noise = ndimage.gaussian_filter(rng.standard_normal(t.shape), 6)
    noise = noise / (noise.std() + 1e-9)
    cut = 5.0 + 1.6 * noise                                      # the first cut, 2-8 yds wide
    m = (t == 0) & (dist > np.clip(cut, 2, 9))
    t[m] = 9; tot += int(m.sum())
    if n == 16:   # Calamity Corner: a cliff down the right side into the chasm
        Y, X = np.mgrid[0:rows, 0:cols]; X = (X + 0.5) / RES; Y = (Y + 0.5) / RES
        xe = 86
        ce = int(xe * RES)
        top = z[:, ce][:, None]; bot = z[:, ce:].min(axis=1)[:, None]
        jag = ndimage.gaussian_filter(rng.standard_normal(t.shape), 2.5); jag /= jag.std() + 1e-9
        edge = xe + 3 + 1.5 * jag                               # a ragged cliff top
        prof = bot + (top - bot) * (1 - sstep(edge, edge + 7, X))
        prof -= 0.5 * np.abs(jag) * sstep(edge, edge + 2, X) * (1 - sstep(edge + 6, edge + 9, X))   # broken rock ledges
        w = sstep(130, 160, Y) * (1 - sstep(285, 298, Y)) * sstep(xe - 2, xe, X)
        new = np.minimum(z, prof)
        z = z + (new - z) * w
        g = np.hypot(*np.gradient(z, 1 / RES))
        print('hole 16 cliff: max slope', round(float(g.max()), 2), 'drop', round(float((top - bot).max()), 1), 'yds')
    if n == 2:    # a stock fence behind the green
        ys = 624.0; pts = []
        for x in np.arange(-20, h['width'] + 21, 10.0):
            cc = int(np.clip(x * RES, 0, cols - 1)); rr = int(np.clip(ys * RES, 0, rows - 1))
            pts.append([round(float(x), 1), ys, round(float(z[rr, cc]), 2)])
        h.setdefault('scenery', []).append({'name': 'fence', 'z': pts[0][2], 'clear': [0, 0, 0.5, 0.5],
            'fences': [{'pts': pts, 'style': 'wire', 'color': [128, 106, 78]}]})
    encode(h, z, t)
c['realism_pass'] = 1
json.dump(c, open(P, 'w'), separators=(',', ':'))
print('heather cells', tot)
