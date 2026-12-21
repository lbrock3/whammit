"""Makes Woodland Country Club's trees and surroundings look like the real place.

1. Tree species.  The course's trees come from the USDA NAIP canopy (tools/import_course.py),
   which only knows "tree".  Photos of the course (18Birdies / Google satellite) show a parkland
   mix: big shade oaks and maples, and long planted rows of Norway and blue spruce screening the
   property lines and splitting the fairways.  In NAIP's near-infrared band, broadleaf crowns are
   bright and conifers are dark, so each tree's sunlit crown (85th-percentile NIR under it) sorts
   it: dark -> spruce, bright -> oak or maple (old big crowns mostly oak).  Spruce crowns are
   narrower cones, so a wide canopy blob that turns out to be spruce becomes two or three trees
   in a row.  The old loblolly-pine fill (kind 0) is gone from this course.
2. Houses.  The neighbourhoods around the course are drawn: roofs are found on the NAIP photo
   (low NDVI, compact, house-sized, not on the course), and each becomes a two-storey house with
   a hip roof in the roof's own colour from the photo, siding or brick walls, and a lawn round it.

usage: python3 tools/woodland_life.py courses/woodland.json /path/to/woodland  (naip.tif, osm.json)
"""
import json, math, sys, zlib, base64
import numpy as np, tifffile, cv2
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from hole_frames import hole_frames          # noqa: E402
from pyproj import Transformer               # noqa: E402

PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE = range(6)
course_path, src = sys.argv[1], sys.argv[2]
spec = json.load(open(course_path))
frames = hole_frames(f"{src}/osm.json")
A = tifffile.imread(f"{src}/naip.tif").astype(np.float32)
X0, Y0, PX = 573443.75, 4424590.0, 1.5          # NAIP tile: UTM 16N, 1.5 m pixels
R_, G_, B_, N_ = (A[..., i] for i in range(4))
toutm = Transformer.from_crs(4326, 32616, always_xy=True)
tolon = Transformer.from_crs(32616, 4326, always_xy=True)
rng = np.random.default_rng(1964)
YD = 1 / 0.9144

def hole_to_px(f, u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    lx = f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th)
    ly = f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)
    E, N = toutm.transform(*f.frame.to_lonlat(lx, ly))
    return (np.asarray(E) - X0) / PX, (Y0 - np.asarray(N)) / PX

def px_to_hole(f, c, r):
    lon, lat = tolon.transform(X0 + np.asarray(c, float) * PX, Y0 - np.asarray(r, float) * PX)
    return f.to_hole(np.asarray(lon), np.asarray(lat))

def grids(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"):
        q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    ter = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(rows, cols)
    return lo + q / 65535 * (hi - lo), ter

# ---------------------------------------------------------------- 1. tree species
def crown(px, py, rad):
    rp = max(1.5, rad / YD / PX)
    s = np.s_[max(0, int(py - rp)):int(py + rp) + 1, max(0, int(px - rp)):int(px + rp) + 1]
    n = N_[s].ravel()
    if n.size == 0:
        return 190.0, 0.0
    top = n >= np.percentile(n, 70)
    return float(np.percentile(n, 85)), float((B_[s].ravel()[top] - G_[s].ravel()[top]).mean())

counts = np.zeros(6, int)
for hn, f in frames.items():
    h = spec["holes"][hn - 1]
    out = []
    T = h["extra_trees"]
    if not T:
        continue
    pxs, pys = hole_to_px(f, [t[0] for t in T], [t[1] for t in T])
    for t, px, py in zip(T, pxs, pys):
        x, y, th, rad = t[:4]
        kind = t[4] if len(t) > 4 else PINE
        if kind in (AZALEA, DOGWOOD):
            out.append(t); continue
        nir, blue = crown(px, py, rad)
        conifer = nir < 158 or (nir < 168 and (blue > 2 or rng.random() < 0.35))
        if conifer:
            sth = float(np.clip(th * rng.uniform(0.8, 1.0), 8, 15))
            srad = float(np.clip(rad * 0.62, 2.0, 4.2))
            k = max(1, min(3, round(rad / srad)))                 # a wide blob of spruce is a row of them
            a = rng.uniform(0, math.pi)
            for j in range(k):
                o = (j - (k - 1) / 2) * srad * 1.5
                out.append([round(x + o * math.cos(a), 1), round(y + o * math.sin(a), 1),
                            round(sth * rng.uniform(0.9, 1.08), 1), round(srad * rng.uniform(0.9, 1.1), 1), SPRUCE])
        else:
            big = rad >= 5.3
            k = OAK if rng.random() < (0.65 if big else 0.35) else MAPLE
            out.append([x, y, th, rad, k])
    h["extra_trees"] = out
    for t in out:
        counts[t[4]] += 1
print("trees:", ", ".join(f"{n} {nm}" for n, nm in zip(counts, ["pine", "oak", "dogwood", "azalea", "spruce", "maple"]) if n))

# ---------------------------------------------------------------- 2. houses
nd = (N_ - R_) / (N_ + R_ + 1e-6); br = (R_ + G_ + B_) / 3
m = ((nd < 0.16) & (br < 200) & (br > 40)).astype(np.uint8)
m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
k, lab, st, _ = cv2.connectedComponentsWithStats(m)
roofs = []
for i in range(1, k):
    x, y, w, hh, a = st[i]
    if not (45 <= a <= 450):           # 100-1000 m2: houses, not sheds or shopping centres
        continue
    sel = lab[y:y + hh, x:x + w] == i
    cs, _ = cv2.findContours(sel.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cnt = (max(cs, key=cv2.contourArea) + np.array([x, y])).astype(np.float32)
    (cx, cy), (rw, rh), ang = cv2.minAreaRect(cnt)
    if max(rw, rh) / max(1, min(rw, rh)) > 2.4 or a / (rw * rh + 1) < 0.6 or min(rw, rh) < 5:
        continue
    col = [float(np.median(A[y:y + hh, x:x + w, c][sel])) for c in range(3)]
    roofs.append((cv2.boxPoints(((cx, cy), (rw, rh), ang)), (cx, cy), a, col))

WALLS = [([224, 216, 196], "siding"), ([236, 232, 222], "siding"), ([196, 184, 160], "siding"), ([170, 176, 178], "siding"),
         ([150, 84, 66], "brick"), ([176, 112, 86], "brick"), ([214, 204, 182], "siding")]
SEE = 110            # yds outside a hole's grid within which its houses are drawn
used = 0
for hn, f in frames.items():
    h = spec["holes"][hn - 1]
    H, TER = grids(h)
    rows, cols = TER.shape
    base = [s for s in h.get("scenery", []) if "house" not in s.get("name", "")]
    clear_old = [s["clear"] for s in base]
    sites = []
    for box, (cx, cy), a, col in roofs:
        ux, uy = px_to_hole(f, [cx], [cy]); ux, uy = float(ux[0]), float(uy[0])
        out = max(0, -ux, ux - h["width"], -uy, uy - h["length"])
        if out > SEE:
            continue
        if any(c[0] - 5 < ux < c[2] + 5 and c[1] - 5 < uy < c[3] + 5 for c in clear_old):
            continue                     # the clubhouse site
        # not on the course: nothing but rough (or the woods) within 14 yds inside the grid
        c0, r0 = int(ux * 2), int(uy * 2)
        win = TER[max(0, r0 - 28):max(0, r0 + 28), max(0, c0 - 28):max(0, c0 + 28)]
        if win.size and np.isin(win, [1, 2, 3, 5, 6]).any():
            continue
        bx, by = px_to_hole(f, box[:, 0], box[:, 1])
        poly = [[round(float(p), 1), round(float(q), 1)] for p, q in zip(bx, by)]
        z = float(H[min(rows - 1, max(0, r0)), min(cols - 1, max(0, c0))])
        wall, tex = WALLS[int(rng.integers(len(WALLS)))]
        roof = [int(np.clip(v * 0.95, 40, 200)) for v in col]
        one = a < 70
        xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
        sites.append({"name": "house", "z": round(z, 2),
                      "clear": [round(min(xs) - 9, 1), round(min(ys) - 9, 1), round(max(xs) + 9, 1), round(max(ys) + 9, 1)],
                      "patches": [],
                      "buildings": [{"name": "house", "poly": poly, "eave": round((3.4 if one else 6.0) * YD * rng.uniform(0.95, 1.08), 2),
                                     "roof": "hip", "ridge": round(rng.uniform(2.4, 3.4) * YD, 2), "wall": wall, "roofColor": roof,
                                     "storeys": 1 if one else 2, "texture": tex}]})
    h["scenery"] = base + sites
    if not h["scenery"]:
        h.pop("scenery")
    used += len(sites)
    print(f"hole {hn}: {len(sites)} houses")
spec["source"] = spec["source"].split("; houses")[0] + "; houses and tree species from USDA NAIP (public domain)"
json.dump(spec, open(course_path, "w"), separators=(",", ":"))
print("houses:", used)
