# TPC Sawgrass 2 (par 5): clears the trees in front of the tee boxes - every tree whose crown
# comes within 12 yds of the line from any tee toward the dogleg, short of where the fairway
# starts (about 200 yds out).  The trees lining the left of the fairway beyond that stay.
# The pine straw left bare in front of the tees (within 15 yds of the line) becomes rough.
import json, math, zlib, base64
import numpy as np
P = 'courses/tpc_sawgrass.json'
c = json.load(open(P)); h = c['holes'][1]
cx, cy = h['route'][0]
FAIRWAY_FROM = 200
tees = {tuple(v) for v in h['tees'].values()}
def off_line(x, y):
    best = 1e9
    for tx, ty in tees:
        dx, dy = cx - tx, cy - ty; L2 = dx * dx + dy * dy
        s = max(0, min(1, ((x - tx) * dx + (y - ty) * dy) / L2))
        best = min(best, math.hypot(x - tx - s * dx, y - ty - s * dy))
    return best
gone = [t for t in h['extra_trees'] if t[1] < FAIRWAY_FROM and off_line(t[0], t[1]) - t[3] < 12]
h['extra_trees'] = [t for t in h['extra_trees'] if t not in gone]
print(f'removed {len(gone)} trees')
RES = 2; rows, cols = int(round(h['length'] * RES)), int(round(h['width'] * RES))
t = np.frombuffer(zlib.decompress(base64.b64decode(h['terrain_u8_z'])), np.uint8).copy().reshape(rows, cols)
Y, X = np.mgrid[0:rows, 0:cols]; X = (X + 0.5) / RES; Y = (Y + 0.5) / RES
off = np.full(t.shape, 1e9)
for tx, ty in tees:
    dx, dy = cx - tx, cy - ty; s_ = np.clip(((X - tx) * dx + (Y - ty) * dy) / (dx * dx + dy * dy), 0, 1)
    off = np.minimum(off, np.hypot(X - tx - s_ * dx, Y - ty - s_ * dy))
m = (off < 15) & (t == 7) & (Y < FAIRWAY_FROM)
t[m] = 0; print(f'{int(m.sum()) // 4} sq yd of straw -> rough')
h['terrain_u8_z'] = base64.b64encode(zlib.compress(t.tobytes(), 9)).decode()
json.dump(c, open(P, 'w'), separators=(',', ':'))
