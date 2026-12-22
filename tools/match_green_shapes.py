"""Redraws each green's outline from its 18Birdies green-map thumbnail (the coloured map is the
green's exact shape, drawn with the hole running up the screen, as the hole frames are).  The
thumbnails have no scale, so each new green keeps the old green's area and centre; only the
shape changes.  The new green gets the old one's tilt, blended into the ground round it.  Old green outside the new outline becomes collar or the ground round it, a
1.5 yd collar (fringe) is laid round the new green, bunkers and water are left alone, and trees
on the new green are removed.  Run tools/match_greens.py afterwards to give the new greens their
slopes and re-cut the holes.
usage: python3 tools/match_green_shapes.py course.json out.json THUMB_DIR [holes]"""
import json, sys, zlib, base64, math
import numpy as np
from scipy import ndimage
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from match_greens import decode, green_mask, thumb, encode   # noqa: E402

RES = 2
ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW = range(8)
src, dst, TD = sys.argv[1:4]
ONLY = set(int(x) for x in sys.argv[4].split(",")) if len(sys.argv) > 4 else None
c = json.load(open(src))
for i, h in enumerate(c["holes"]):
    if ONLY and i + 1 not in ONLY:
        continue
    z, t = decode(h); t = t.copy(); g = green_mask(h, t)
    mt, _ = thumb(f"{TD}/t{i + 1}.png")
    # thumbnail -> frame: same area, same centroid; thumbnail rows run from the far side down
    gy, gx = np.nonzero(g); ty, tx = np.nonzero(mt)
    k = math.sqrt(mt.sum() / g.sum())                    # thumbnail px per grid cell
    cgx, cgy = gx.mean(), gy.mean(); ctx, cty = tx.mean(), ty.mean()
    rows, cols = t.shape
    pad = int(max(np.ptp(gy), np.ptp(gx)) * 0.9) + 10
    r0, r1, c0, c1 = max(0, gy.min() - pad), min(rows, gy.max() + pad), max(0, gx.min() - pad), min(cols, gx.max() + pad)
    yy, xx = np.mgrid[r0:r1, c0:c1]
    py = np.round(cty - (yy - cgy) * k).astype(int); px = np.round(ctx + (xx - cgx) * k).astype(int)
    ok = (py >= 0) & (py < mt.shape[0]) & (px >= 0) & (px < mt.shape[1])
    new = np.zeros_like(g); sub = np.zeros(yy.shape, bool); sub[ok] = mt[py[ok], px[ok]]
    new[r0:r1, c0:c1] = sub
    new &= ~np.isin(t, [SAND, WATER])
    new = ndimage.binary_opening(new, iterations=1)
    lab, n = ndimage.label(new)
    if n > 1:
        sizes = ndimage.sum(new, lab, range(1, n + 1)); new = lab == (1 + int(np.argmax(sizes)))
    # what the old green and collar become: the ground round them (nearest cell that is neither)
    old = g | (ndimage.binary_dilation(g, iterations=4) & (t == FRINGE))
    other = ~np.isin(t, [GREEN, FRINGE]) & ~old
    idx = ndimage.distance_transform_edt(~other, return_indices=True)[1]
    around = t[idx[0], idx[1]]
    near_fw = ndimage.binary_dilation(t == FAIRWAY, iterations=12)        # fairway within 6 yds
    t[old] = np.where(near_fw[old] | np.isin(around[old], [SAND, WATER, TEE]), FAIRWAY, around[old])
    collar = ndimage.binary_dilation(new, iterations=3) & ~new & ~np.isin(t, [SAND, WATER, TEE])
    t[collar] = FRINGE
    t[new] = GREEN
    iou = (new & g).sum() / (new | g).sum()
    # level the old green's surface into what's round it where it is no longer green: the shaping
    # step (match_greens) then tilts the new green to the map
    # the new green's surface: the old green's tilt (a plane fitted to it) carried over the new
    # outline, faded into the ground round it over 5 yds; match_greens then shapes it to the map
    oy, ox = np.nonzero(g)
    Am = np.c_[ox, oy, np.ones(len(ox))]
    pa = np.linalg.lstsq(Am, z[g], rcond=None)[0]
    Y, X = np.mgrid[0:rows, 0:cols]
    P = pa[0] * X + pa[1] * Y + pa[2]
    d = ndimage.distance_transform_edt(~new) / RES
    w = np.clip(1 - d / 5, 0, 1); w = w * w * (3 - 2 * w)
    keepz = np.isin(t, [WATER, SAND]) & ~new
    z = np.where(keepz, z, z * (1 - w) + P * w)
    encode(h, z)
    ys, xs = np.nonzero(new)
    h["green"] = {"center": [round(float(xs.mean() + 0.5) / RES, 1), round(float(ys.mean() + 0.5) / RES, 1)],
                  "rx": round(float(np.ptp(xs) + 1) / RES / 2, 1), "ry": round(float(np.ptp(ys) + 1) / RES / 2, 1)}
    h["terrain_u8_z"] = base64.b64encode(zlib.compress(t.astype(np.uint8).tobytes(), 9)).decode()
    # no tree on the new green or its collar
    keep = []
    for tr in h["extra_trees"]:
        r_, c_ = int(tr[1] * RES), int(tr[0] * RES)
        if 0 <= r_ < rows and 0 <= c_ < cols and (new | collar)[max(0, r_ - 3):r_ + 4, max(0, c_ - 3):c_ + 4].any():
            continue
        keep.append(tr)
    h["extra_trees"] = keep
    print(f"{i + 1:2d}: overlap with the old green {iou:.2f}, {new.sum() / 4:.0f} sq yd")
json.dump(c, open(dst, "w"), separators=(",", ":"))
