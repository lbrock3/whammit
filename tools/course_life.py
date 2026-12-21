"""Tree species, houses and clubhouses for courses traced from a plain RGB aerial photo
(Oak Mountain, Brickyard): the RGB counterpart of tools/woodland_life.py.

1. Built ground.  Roofs, streets and drives are picked out of the photo (grey-blue shingle or light,
   unsaturated pixels).  Any tree standing on them goes: the photo-traced canopy had no way to tell
   a dark roof from a tree crown.
2. Species.  The photos are autumn / winter: pines stay green, hardwoods have turned brown or
   lost their leaves.  So a crown whose sunlit top is clearly green is a loblolly pine, otherwise
   an oak (or, for a third of the small crowns, a maple-shaped hardwood such as sweetgum).
3. Buildings.  Each compact built blob of 90-3500 m2 becomes a house (or, when large, the
   clubhouse or another club building) with a hip roof in its own colour from the photo; pools
   (bright cyan) are drawn as pool patches.  Scenery only: balls pass through.

usage: python3 tools/course_life.py courses/x.json course.geojson photo.png ZONE E0 N0
       (photo pixel (x, y) = UTM (E0 + x, N0 - y), 1 m pixels)
"""
import json, math, sys, zlib, base64, tempfile
import numpy as np, cv2
sys.path.insert(0, __file__.rsplit("/", 1)[0])
import hole_frames as HF                      # noqa: E402
from pyproj import Transformer                # noqa: E402

PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE = range(6)
course_path, geo_path, photo, zone, E0, N0 = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), float(sys.argv[5]), float(sys.argv[6])
spec = json.load(open(course_path))
HF.overpass_to_features = lambda j: j["features"]          # the traced GeoJSON is already features
frames = HF.hole_frames(geo_path)
img = cv2.imread(photo)[:, :, ::-1].copy()
tu = Transformer.from_crs(4326, 32600 + zone, always_xy=True)
tl = Transformer.from_crs(32600 + zone, 4326, always_xy=True)
rng = np.random.default_rng(97)
YD = 1 / 0.9144

def h2p(f, u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    lx = f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th)
    ly = f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)
    E, N = tu.transform(*f.frame.to_lonlat(lx, ly))
    return np.asarray(E) - E0, N0 - np.asarray(N)

def p2h(f, x, y):
    lon, lat = tl.transform(E0 + np.asarray(x, float), N0 - np.asarray(y, float))
    return f.to_hole(np.asarray(lon), np.asarray(lat))

def grids(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"):
        q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    ter = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(rows, cols)
    return lo + q / 65535 * (hi - lo), ter

f32 = img.astype(np.float32); R, G, B = f32[..., 0], f32[..., 1], f32[..., 2]
hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV).astype(np.float32)
S, V = hsv[..., 1], hsv[..., 2]
built = (((B - R > 3) & (S < 120) & (V > 28)) | ((S < 40) & (V > 100))).astype(np.uint8)
built = cv2.morphologyEx(built, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
pool = ((B > 150) & (B - R > 60) & (G > 120)).astype(np.uint8)
greenx = G - (R + B) / 2
gthr = float(np.percentile(greenx[(S > 60) & (V < 120)], 60))     # "clearly green" for this photo's season

# ---------------------------------------------------------------- buildings
blob = cv2.morphologyEx(built, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))   # drops streets and paths
k, lab, st, _ = cv2.connectedComponentsWithStats(blob)
blds = []
for i in range(1, k):
    x, y, w, hh, a = st[i]
    if not (90 <= a <= 3500):
        continue
    sel = lab[y:y + hh, x:x + w] == i
    cs, _ = cv2.findContours(sel.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cnt = (max(cs, key=cv2.contourArea) + np.array([x, y])).astype(np.float32)
    (cx, cy), (rw, rh), ang = cv2.minAreaRect(cnt)
    if a / (rw * rh + 1) < 0.5 or min(rw, rh) < 8 or max(rw, rh) / max(1, min(rw, rh)) > 3:
        continue
    big = a > 1000
    poly = cv2.approxPolyDP(cnt, 2.5, True)[:, 0, :] if big else cv2.boxPoints(((cx, cy), (rw * 0.92, rh * 0.92), ang))
    col = [float(np.median(img[y:y + hh, x:x + w, c][sel])) for c in range(3)]
    blds.append((poly, (cx, cy), a, col, big))
kp, plab, pst, _ = cv2.connectedComponentsWithStats(cv2.morphologyEx(pool, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)))
pools = []
for i in range(1, kp):
    if 60 <= pst[i, 4] <= 2500:
        cs, _ = cv2.findContours((plab == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        pools.append(cv2.approxPolyDP(max(cs, key=cv2.contourArea), 1.5, True)[:, 0, :].astype(float))

WALLS = [([226, 218, 198], "siding"), ([238, 234, 224], "siding"), ([200, 188, 164], "siding"), ([176, 180, 182], "siding"),
         ([156, 86, 66], "brick"), ([176, 114, 86], "brick"), ([214, 204, 182], "siding")]
SEE = 110
counts = np.zeros(6, int); dropped = nb = 0
for hn, f in frames.items():
    h = spec["holes"][hn - 1]
    H, TER = grids(h)
    rows, cols = TER.shape
    sites, foot = [], []
    for poly, (cx, cy), a, col, big in blds:
        ux, uy = (float(v[0]) for v in p2h(f, [cx], [cy]))
        if max(0, -ux, ux - h["width"], -uy, uy - h["length"]) > SEE:
            continue
        c0, r0 = int(ux * 2), int(uy * 2)
        win = TER[max(0, r0 - 16):max(0, r0 + 16), max(0, c0 - 16):max(0, c0 + 16)]
        if win.size and np.isin(win, [1, 2, 3, 4, 5, 6]).any():
            continue                                      # bunkers, greens and the like aren't buildings
        bx, by = p2h(f, poly[:, 0], poly[:, 1])
        hp = [[round(float(p), 1), round(float(q), 1)] for p, q in zip(bx, by)]
        z = float(H[min(rows - 1, max(0, r0)), min(cols - 1, max(0, c0))])
        wall, tex = ([232, 226, 210], "siding") if big else WALLS[int(rng.integers(len(WALLS)))]
        one = a < 140
        xs = [p[0] for p in hp]; ys = [p[1] for p in hp]
        patches = []
        for pp in pools:
            if np.hypot(pp[:, 0].mean() - cx, pp[:, 1].mean() - cy) < (70 if big else 30):
                qx, qy = p2h(f, pp[:, 0], pp[:, 1])
                patches.append({"kind": "pool", "poly": [[round(float(p), 1), round(float(q), 1)] for p, q in zip(qx, qy)]})
                xs += list(qx); ys += list(qy)
        sites.append({"name": "clubhouse" if big else "house", "z": round(z, 2),
                      "clear": [round(min(xs) - 9, 1), round(min(ys) - 9, 1), round(max(xs) + 9, 1), round(max(ys) + 9, 1)],
                      "patches": patches,
                      "buildings": [{"name": "clubhouse" if big else "house", "poly": hp,
                                     "eave": round((7.0 if big else 3.4 if one else 6.0) * YD * rng.uniform(0.95, 1.08), 2),
                                     "roof": "hip", "ridge": round((3.6 if big else rng.uniform(2.4, 3.4)) * YD, 2), "wall": wall,
                                     "roofColor": [int(np.clip(v * 0.95, 40, 210)) for v in col],
                                     "storeys": 1 if one else 2, "texture": tex}]})
        foot.append((min(xs) - 3, min(ys) - 3, max(xs) + 3, max(ys) + 3))
    h["scenery"] = sites
    if not sites:
        h.pop("scenery")
    nb += len(sites)
    # ---- trees: off the roofs and streets, then sorted by species
    T = h["extra_trees"]
    if not T:
        continue
    px, py = h2p(f, [t[0] for t in T], [t[1] for t in T])
    out = []
    for t, x, y in zip(T, px, py):
        xi, yi = int(round(x)), int(round(y))
        if not (0 <= xi < img.shape[1] and 0 <= yi < img.shape[0]):
            out.append(t); continue
        if any(a0 < t[0] < a1 and b0 < t[1] < b1 for a0, b0, a1, b1 in foot):
            dropped += 1; continue
        rp = max(1.5, t[3] / YD * 0.7)
        s = np.s_[max(0, int(y - rp)):int(y + rp) + 1, max(0, int(x - rp)):int(x + rp) + 1]
        if built[s].mean() > 0.55:
            dropped += 1; continue
        kind = t[4] if len(t) > 4 else PINE
        if kind in (AZALEA, DOGWOOD):
            out.append(t); continue
        g = float(np.percentile(greenx[s], 75))
        if g > gthr:
            th, rad = (t[2], t[3]) if kind == PINE else (rng.uniform(17, 26), rng.uniform(2.6, 3.6))
            out.append([t[0], t[1], round(th, 1), round(rad, 1), PINE])
        else:
            th, rad = (t[2], t[3]) if kind == OAK else (rng.uniform(10, 16), rng.uniform(4.4, 6.4))
            k2 = MAPLE if rad < 5.2 and rng.random() < 0.33 else OAK
            out.append([t[0], t[1], round(th, 1), round(rad, 1), k2])
    h["extra_trees"] = out
    for t in out:
        counts[t[4]] += 1
spec["source"] = spec.get("source", "").split("; buildings")[0] + "; buildings and tree species from the aerial photo"
json.dump(spec, open(course_path, "w"), separators=(",", ":"))
print(f"buildings: {nb}, trees removed from roofs and streets: {dropped}, green threshold {gthr:.1f}")
print("trees:", ", ".join(f"{n} {nm}" for n, nm in zip(counts, ["pine", "oak", "dogwood", "azalea", "spruce", "maple"]) if n))
