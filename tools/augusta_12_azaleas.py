"""Augusta National's 12th: the bank of azaleas behind the green.

Photos of Golden Bell show a deep, unbroken bank of azaleas (magenta, pink, coral and white)
climbing the slope behind the green, from behind the two back bunkers all the way along to the
right toward the 13th tee, with tall pines standing out of it, and a big mound of pink azaleas
left of the green by the end of the Hogan Bridge, and the big red Japanese maple above the
back-left bunker.  tools/augusta_life.py had laid a single
row along the back edge; this fills the bank in, several plants deep.

usage: python3 tools/augusta_12_azaleas.py courses/augusta_national.json
"""
import json, math, sys
import numpy as np
from scipy import ndimage
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from match_greens import decode   # noqa: E402

PINE, OAK, DOGWOOD, AZALEA = 0, 1, 2, 3
GREEN, FRINGE, SAND, WATER, ROUGH, STRAW = 2, 6, 3, 4, 0, 7
path = sys.argv[1]
c = json.load(open(path))
h = c["holes"][11]
_, t = decode(h)
rng = np.random.default_rng(1212)
gx, gy = h["green"]["center"]
# the green runs along the creek (south-west to north-east); "behind" is away from the water
ax = np.array([0.78, 0.62]); nb = np.array([-0.62, 0.78])
core = (t == GREEN) | (t == FRINGE) | (t == SAND)
dist = ndimage.distance_transform_edt(~core) / 2          # yds from the green complex
ok = (t == ROUGH) | (t == STRAW)

def placeable(x, y):
    r, k = int(y * 2), int(x * 2)
    return 0 <= r < t.shape[0] and 0 <= k < t.shape[1] and ok[r, k]

pts = []
def scatter(test, spacing, tries=6000):
    for _ in range(tries):
        x, y = rng.uniform(0, h["width"]), rng.uniform(gy - 60, min(h["length"] - 1, gy + 60))
        if not placeable(x, y) or not test(x, y):
            continue
        if any((x - p[0]) ** 2 + (y - p[1]) ** 2 < spacing ** 2 for p in pts):
            continue
        pts.append((x, y))

def bank(x, y):
    d = dist[int(y * 2), int(x * 2)]
    a = (x - gx) * ax[0] + (y - gy) * ax[1]; b = (x - gx) * nb[0] + (y - gy) * nb[1]
    return 2.5 <= d <= 13 and b > 4 and -34 <= a <= 44
def mound(x, y):   # left of the green, by the Hogan Bridge's end
    a = (x - gx) * ax[0] + (y - gy) * ax[1]; d = dist[int(y * 2), int(x * 2)]
    b = (x - gx) * nb[0] + (y - gy) * nb[1]
    return -50 <= a <= -24 and 1.5 <= d <= 12 and b > -6
scatter(bank, 1.9, 12000)
n_bank = len(pts)
scatter(mound, 1.8, 6000)
# clear the bank: azaleas re-laid, small trees and spruces out; the tall pines and the dogwoods stay
def in_area(x, y):
    return placeable(x, y) and (bank(x, y) or mound(x, y))
before = len(h["extra_trees"])
h["extra_trees"] = [tr for tr in h["extra_trees"] if not (in_area(tr[0], tr[1]) and tr[4] not in (PINE, DOGWOOD))]
removed = before - len(h["extra_trees"])
order = rng.permutation(len(pts))              # mixed colours along the bank
for i in order:
    x, y = pts[i]
    big = i >= n_bank
    h["extra_trees"].append([round(float(x), 1), round(float(y), 1), round(float(rng.uniform(1.8, 2.8) if big else rng.uniform(1.8, 2.9)), 1),
                             round(float(rng.uniform(2.2, 3.0) if big else rng.uniform(1.9, 2.7)), 1), AZALEA])
# the big red Japanese maple left of the green, above the back-left bunker (masters.com hole photos)
JMAPLE = 7
h["extra_trees"] = [tr for tr in h["extra_trees"] if not (tr[4] == JMAPLE or (math.hypot(tr[0] - 38, tr[1] - 187) < 6 and tr[4] != PINE))]
h["extra_trees"].append([38.0, 187.0, 7.5, 5.5, JMAPLE])
json.dump(c, open(path, "w"), separators=(",", ":"))
print(f"12th: {n_bank} azaleas in the bank behind the green, {len(pts) - n_bank} in the mound by the Hogan Bridge; {removed} plants and small trees replaced")
