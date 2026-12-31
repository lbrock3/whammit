# Brickyard 14 (par 3): clears the trees in front of the tee boxes - every tree whose crown
# comes within 7 yds of the line from any tee to the green's centre, short of the green.
import json, math
P = '/home/claude/whammit/courses/brickyard.json'
c = json.load(open(P)); h = c['holes'][13]
gx, gy = h['green']['center']
def near(t):
    x, y, _, r = t[:4]
    for tx, ty in {tuple(v) for v in h['tees'].values()}:
        dx, dy = gx - tx, gy - ty; L2 = dx * dx + dy * dy
        s = max(0, min(1, ((x - tx) * dx + (y - ty) * dy) / L2))
        if y < gy - 12 and math.hypot(x - tx - s * dx, y - ty - s * dy) < r + 7: return True
    return False
before = len(h['extra_trees'])
h['extra_trees'] = [t for t in h['extra_trees'] if not near(t)]
print(f'removed {before - len(h["extra_trees"])} trees')
json.dump(c, open(P, 'w'), separators=(',', ':'))
# the pine straw under the cleared trees becomes rough
import zlib, base64, numpy as np
t = np.frombuffer(zlib.decompress(base64.b64decode(h['terrain_u8_z'])), np.uint8).copy().reshape(h['length'] * 2, h['width'] * 2)
Y, X = np.mgrid[0:t.shape[0], 0:t.shape[1]]; X = (X + 0.5) / 2; Y = (Y + 0.5) / 2
tx, ty = h['tees']['back']; dx, dy = gx - tx, gy - ty
s = np.clip(((X - tx) * dx + (Y - ty) * dy) / (dx * dx + dy * dy), 0, 1)
m = (np.hypot(X - tx - s * dx, Y - ty - s * dy) < 9) & (Y < gy - 12) & (t == 7)
t[m] = 0; print(f'{int(m.sum())} cells of straw -> rough')
h['terrain_u8_z'] = base64.b64encode(zlib.compress(t.tobytes(), 9)).decode()
json.dump(c, open(P, 'w'), separators=(',', ':'))
