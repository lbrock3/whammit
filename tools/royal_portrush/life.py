"""Royal Portrush: the sea, the beach and the buildings around the Dunluce Links.

1. The sea and White Rocks beach.  Each hole's ground is sampled again from the elevation
   (absolute metres): rough below 0.3 m is the sea (water), and rough up to 2.5 m within
   40 yds of it is beach sand.
2. Buildings from OpenStreetMap within 160 yds of a hole (caravans 260), drawn as scenery (balls pass through):
   the Royal Portrush clubhouse (white walls, red tiled roof), Dunluce Lodge, the Rathmore
   clubhouse, the houses of Portrush (white render, slate roofs) and the static caravans of
   the parks beside holes 1, 2 and 18 (low, white, flat-roofed).

usage: python3 tools/royal_portrush/life.py courses/royal_portrush.json dunluce_osm.json dem.tif E0,N0,E1,N1
"""
import json, math, sys, zlib, base64
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 2)[0])
import hole_frames as HF                              # noqa: E402
from import_course import DEM, YD_PER_M               # noqa: E402

cpath, opath, dpath, bbox = sys.argv[1], sys.argv[2], sys.argv[3], [float(v) for v in sys.argv[4].split(",")]
spec = json.load(open(cpath)); osm = json.load(open(opath))
frames = HF.hole_frames(opath)
dem = DEM(dpath, 29, bbox)
rng = np.random.default_rng(29)
ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW, CART = range(9)
SEE = 160          # yds beyond the hole for houses; caravan parks are drawn out to 260
SEE_CARAVAN = 260

def grids(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"): q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    ter = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(rows, cols).copy()
    return lo + q / 65535 * (hi - lo), ter

def to_lonlat(f, u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    lx = f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th)
    ly = f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)
    return f.frame.to_lonlat(lx, ly)

# ---- buildings
blds = []
for e in osm["elements"]:
    t = e.get("tags", {})
    if "building" not in t or e["type"] != "way" or "geometry" not in e: continue
    ring = [(p["lon"], p["lat"]) for p in e["geometry"]]
    if ring[0] == ring[-1]: ring = ring[:-1]
    if len(ring) < 3: continue
    blds.append((t, ring))
print("osm buildings", len(blds))

def style(t, area_m2):
    name, kind = t.get("name", ""), t["building"]
    if name == "Dunluce Golf Starter":
        return dict(name="starter", eave=2.8, roof="hip", ridge=1.6, wall=[226, 214, 190], roofColor=[96, 70, 52], storeys=1, texture="plain")
    if name == "Royal Portrush Golf Club":
        return dict(name="clubhouse", eave=8.0, roof="hip", ridge=4.2, wall=[238, 234, 226], roofColor=[150, 70, 52], storeys=2, texture="stucco")
    if name in ("Dunluce Lodge", "Rathmore Golf Club", "Golflinks Hotel", "Royal Court Hotel") or kind in ("hotel", "school", "apartments"):
        return dict(name="hotel", eave=8.5, roof="hip", ridge=3.0, wall=[240, 238, 232], roofColor=[78, 82, 90], storeys=3, texture="stucco")
    if kind == "static_caravan":
        return dict(name="caravan", eave=2.6, roof="flat", wall=[226, 228, 226], roofColor=[150, 154, 158], storeys=1, texture="siding")
    if kind in ("industrial", "storage_tank", "shed", "farm_auxiliary", "roof", "construction"):
        return dict(name="shed", eave=4.0, roof="flat", wall=[186, 188, 184], roofColor=[120, 124, 126], storeys=1, texture="plain")
    one = area_m2 < 70
    w = [[240, 238, 230], [232, 226, 212], [244, 242, 238], [214, 206, 190]][int(rng.integers(4))]
    return dict(name="house", eave=(3.0 if one else 5.6) * rng.uniform(0.95, 1.08), roof="hip" if rng.random() < 0.4 else "gable",
                ridge=rng.uniform(2.6, 3.6), wall=w, roofColor=[int(v) for v in rng.integers(58, 84, 3)], storeys=1 if one else 2, texture="stucco")

# distance to the sea (m), from the elevation's sea (below -0.5 m)
from scipy import ndimage
from import_course import latlon_to_utm
SEA = dem.z < -0.5
DSEA = ndimage.distance_transform_edt(~SEA) * dem.sx
def seadist(lon, lat):
    X, Y = latlon_to_utm(np.asarray(lat), np.asarray(lon), 29)
    c = np.clip(((np.asarray(X) - dem.x0) / dem.sx).astype(int), 0, DSEA.shape[1] - 1)
    r = np.clip(((dem.y0 - np.asarray(Y)) / dem.sy).astype(int), 0, DSEA.shape[0] - 1)
    return DSEA[r, c]
nb = nsea = nbeach = 0
for hn, f in frames.items():
    if not 1 <= hn <= len(spec["holes"]): continue
    h = spec["holes"][hn - 1]
    H, TER = grids(h); rows, cols = TER.shape
    W, L = h["width"], h["length"]
    # ---- sea and beach: inside the grid (beach sand on low rough near the sea) and a coarse map
    # of the surroundings, 8 yds a cell, 400 yds beyond each edge (1 sea, 2 beach), for the views
    vv, uu = np.mgrid[0:rows, 0:cols]
    lon, lat = to_lonlat(f, (uu + 0.5) / 2, (vv + 0.5) / 2)
    zoff = float(np.median(dem.sample(lon[::8, ::8], lat[::8, ::8]) - H[::8, ::8]))     # yds: absolute minus hole height
    zabs = dem.sample(lon, lat) / YD_PER_M
    dsea = seadist(lon, lat)
    rough = np.isin(TER, [ROUGH, STRAW])
    beach = rough & (zabs < 3.0) & (dsea < 60)
    if beach.any():
        TER[beach] = SAND; nbeach += int(beach.sum())
        h["terrain_u8_z"] = base64.b64encode(zlib.compress(TER.tobytes(), 9)).decode()
        h["extra_trees"] = [t for t in h.get("extra_trees", []) if not beach[min(rows - 1, int(t[1] * 2)), min(cols - 1, int(t[0] * 2))]]
    C, M = 8, 400
    gy, gx = np.mgrid[-M:L + M:C, -M:W + M:C]
    glon, glat = to_lonlat(f, gx + C / 2, gy + C / 2)
    gz = dem.sample(glon, glat) / YD_PER_M; gd = seadist(glon, glat)
    code = np.where(gz < -0.5, 1, np.where((gz < 3.0) & (gd < 60), 2, 0))
    if (code == 1).any():
        h["sea"] = {"x0": -M, "y0": -M, "cell": C, "w": int(gx.shape[1]), "h": int(gx.shape[0]), "z": round(-zoff, 2),
                    "map": "".join("012"[v] for v in code.ravel())}
        nsea += int((code == 1).sum())
    else:
        h.pop("sea", None)
    # ---- buildings near the hole
    cand = []
    for t, ring in blds:
        x, y = f.to_hole([p[0] for p in ring], [p[1] for p in ring])
        x, y = np.asarray(x), np.asarray(y)
        cx, cy = x.mean(), y.mean()
        out = max(0.0, -cx, cx - W, -cy, cy - L)
        if out > (SEE_CARAVAN if t['building'] == 'static_caravan' else SEE): continue
        if 0 <= cx < W and 0 <= cy < L:
            r0, c0 = int(cy * 2), int(cx * 2)
            win = TER[max(0, r0 - 6):r0 + 6, max(0, c0 - 6):c0 + 6]
            if np.isin(win, [FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE]).any(): continue
        area_m2 = abs(0.5 * np.sum(x * np.roll(y, 1) - np.roll(x, 1) * y)) / 1.196
        cand.append((out, t, x, y, cx, cy, area_m2))
    cand.sort(key=lambda c: c[0])
    sites = []
    for out, t, x, y, cx, cy, a in cand[:320]:
        st = style(t, a)
        z = float(dem.sample(*to_lonlat(f, [cx], [cy]))[0]) - zoff
        b = {"name": st["name"], "poly": [[round(float(p), 1), round(float(q), 1)] for p, q in zip(x, y)],
             "eave": round(st["eave"] * 1.0936, 2), "roof": st["roof"], "wall": st["wall"], "roofColor": st["roofColor"],
             "storeys": st["storeys"], "texture": st["texture"]}
        if st["roof"] != "flat": b["ridge"] = round(st.get("ridge", 3) * 1.0936, 2)
        if st["roof"] == "gable" and len(b["poly"]) != 4: b["roof"] = "hip"
        pad = 1.5 if st["name"] == "caravan" else 4
        sites.append({"name": st["name"], "z": round(z, 2),
                      "clear": [round(float(x.min()) - pad, 1), round(float(y.min()) - pad, 1), round(float(x.max()) + pad, 1), round(float(y.max()) + pad, 1)],
                      "patches": [], "buildings": [b]})
    if sites: h["scenery"] = sites
    else: h.pop("scenery", None)
    nb += len(sites)
spec["source"] = spec.get("source", "").split("; sea")[0] + "; sea, beach and buildings (OpenStreetMap) added by tools/royal_portrush/life.py"
json.dump(spec, open(cpath, "w"), separators=(",", ":"))
print(f"buildings placed {nb}, sea cells {nsea}, beach cells {nbeach}")
