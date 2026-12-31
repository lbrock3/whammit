"""TPC Sawgrass: sabal (cabbage) palms, as in the aerial photos.  The NAIP photo can't tell a palm
from a pine, so: lone trees near the tees, greens and lake banks become palms (about half of them),
and the clumps of palms the 18Birdies photos show are planted: along the 3rd and 13th tees, behind
the 13th green, around the 17th tee and behind its green, and by the 18th tee.  Run after the import.

usage: python3 tools/tpc_sawgrass/palms.py courses/tpc_sawgrass.json
"""
import json, math, sys, zlib, base64
import numpy as np
P = sys.argv[1]; c = json.load(open(P)); PALM = 10
rng = np.random.default_rng(1980)
n_conv = n_new = 0
def ter(h):
    return np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(h["length"] * 2, h["width"] * 2)
def palm(x, y): return [round(float(x), 1), round(float(y), 1), round(float(rng.uniform(12, 17)), 1), round(float(rng.uniform(2.2, 2.9)), 1), PALM]
# clumps: hole -> [(where, dx, dy, count, spread)], from the tee or the green centre (yds; +y toward the green)
CLUMPS = {3: [("tee", -16, 10, 6, 9), ("tee", 16, 25, 4, 7)], 13: [("green", 0, 24, 6, 10), ("tee", 18, 8, 4, 6)],
          17: [("tee", 10, -4, 3, 4), ("tee", -14, -6, 3, 4), ("green", 0, 30, 4, 10)], 18: [("tee", 14, 0, 3, 5)],
          6: [("green", -16, 10, 4, 6)], 16: [("green", -14, 18, 3, 5)]}
for i, h in enumerate(c["holes"], 1):
    T = ter(h); rows, cols = T.shape
    tees = list({tuple(v) for v in h.get("tees", {}).values()} | {tuple(h["tee"])}); g = h["green"]["center"]
    water = T == 4
    trees = h.get("extra_trees", [])
    xy = np.array([[t[0], t[1]] for t in trees]) if trees else np.zeros((0, 2))
    for k, t in enumerate(trees):
        if t[4] == PALM: continue
        near = np.sum(np.hypot(xy[:, 0] - t[0], xy[:, 1] - t[1]) < 8) - 1
        if near > 1: continue                                        # in the woods: stays a pine or oak
        d = min([math.dist((t[0], t[1]), p) for p in tees] + [math.dist((t[0], t[1]), g)])
        r0, c0 = int(t[1] * 2), int(t[0] * 2)
        wet = water[max(0, r0 - 30):r0 + 30, max(0, c0 - 30):c0 + 30].any()
        if (d < 50 or wet) and rng.random() < 0.55:
            trees[k] = palm(t[0], t[1]); n_conv += 1
    for where, dx, dy, cnt, sp in CLUMPS.get(i, []):
        bx, by = (tees[0] if where == "tee" else g)
        if where == "tee": bx, by = h["tee"]
        for _ in range(cnt):
            for _try in range(20):
                x, y = bx + dx + rng.normal(0, sp / 2), by + dy + rng.normal(0, sp / 2)
                if 1 < x < h["width"] - 1 and 1 < y < h["length"] - 1 and T[int(y * 2), int(x * 2)] in (0, 7) \
                        and all(math.dist((x, y), (q[0], q[1])) > 3.5 for q in trees):
                    trees.append(palm(x, y)); n_new += 1; break
    h["extra_trees"] = trees
json.dump(c, open(P, "w"), separators=(",", ":"))
print(f"palms: {n_conv} trees turned into palms, {n_new} planted in clumps")
