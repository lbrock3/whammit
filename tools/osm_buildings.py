"""Buildings from an Overpass export drawn as scenery around each hole of an imported course
(balls pass through them).  The club's clubhouse (golf=clubhouse) gets a cream stucco front and a
red tiled roof; grandstands and tents are low and white; houses, shops and offices get hip or gable
roofs in their usual colours.  Each building goes on every hole it stands within SEE yds of, never on
the hole's own fairways, greens, tees, bunkers or water, and trees standing on it are removed.

usage: python3 tools/osm_buildings.py courses/x.json osm.json dem.tif ZONE E0,N0,E1,N1 [SEE]
"""
import json, math, sys, zlib, base64
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
import hole_frames as HF                              # noqa: E402
from import_course import DEM                         # noqa: E402

cpath, opath, dpath, zone = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
bbox = [float(v) for v in sys.argv[5].split(",")]
SEE = float(sys.argv[6]) if len(sys.argv) > 6 else 160
spec = json.load(open(cpath)); osm = json.load(open(opath))
frames = HF.hole_frames(opath)
dem = DEM(dpath, zone, bbox)
rng = np.random.default_rng(17)
YD = 1.0936

def grids(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"): q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    ter = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(rows, cols)
    return lo + q / 65535 * (hi - lo), ter

def to_lonlat(f, u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    lx = f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th)
    ly = f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)
    return f.frame.to_lonlat(lx, ly)

def style(t, a):
    kind, name = t.get("building", "yes"), t.get("name", "")
    if t.get("golf") == "clubhouse":
        return dict(name="clubhouse", eave=9.0, roof="hip", ridge=4.5, wall=[236, 222, 196], roofColor=[176, 86, 56], storeys=2, texture="stucco")
    if kind in ("grandstand", "roof", "tent") or a > 2500 and not name:
        return dict(name="stand", eave=4.5, roof="flat", wall=[238, 238, 236], roofColor=[236, 236, 234], storeys=1, texture="plain")
    if kind in ("commercial", "retail", "supermarket", "school", "office", "hotel", "apartments") or a > 600:
        return dict(name="building", eave=7.0, roof="flat", wall=[222, 214, 198], roofColor=[150, 150, 148], storeys=2, texture="stucco")
    one = a < 120
    return dict(name="house", eave=(3.2 if one else 5.8) * rng.uniform(0.95, 1.08), roof="hip" if rng.random() < 0.6 else "gable",
                ridge=rng.uniform(2.6, 3.6), wall=[[236, 228, 210], [226, 214, 190], [244, 240, 232], [210, 200, 182]][int(rng.integers(4))],
                roofColor=[[150, 80, 56], [96, 92, 90], [120, 110, 98]][int(rng.integers(3))], storeys=1 if one else 2, texture="stucco")

blds = []
for e in osm["elements"]:
    t = e.get("tags", {})
    if "building" not in t or e["type"] != "way" or "geometry" not in e: continue
    ring = [(p["lon"], p["lat"]) for p in e["geometry"]]
    if ring[0] == ring[-1]: ring = ring[:-1]
    if len(ring) >= 3: blds.append((t, ring))
nb = 0
for hn, f in frames.items():
    if not 1 <= hn <= len(spec["holes"]): continue
    h = spec["holes"][hn - 1]
    H, TER = grids(h); rows, cols = TER.shape; W, L = h["width"], h["length"]
    vv, uu = np.mgrid[0:rows:16, 0:cols:16]
    zoff = float(np.median(dem.sample(*to_lonlat(f, (uu + 0.5) / 2, (vv + 0.5) / 2)) - H[::16, ::16]))
    sites = [s for s in h.get("scenery", []) if not s.get("osm")]
    for t, ring in blds:
        x, y = (np.asarray(v) for v in f.to_hole([p[0] for p in ring], [p[1] for p in ring]))
        cx, cy = float(x.mean()), float(y.mean())
        if max(0.0, -cx, cx - W, -cy, cy - L) > SEE: continue
        bad = False
        for px, py in list(zip(x, y)) + [(cx, cy)]:
            if 0 <= px < W and 0 <= py < L and TER[int(py * 2), int(px * 2)] in (1, 2, 3, 4, 5, 6): bad = True
        if bad: continue
        a = abs(0.5 * np.sum(x * np.roll(y, 1) - np.roll(x, 1) * y)) / 1.196
        st = style(t, a)
        b = {"name": st["name"], "poly": [[round(float(p), 1), round(float(q), 1)] for p, q in zip(x, y)],
             "eave": round(st["eave"] * YD, 2), "roof": st["roof"], "wall": st["wall"], "roofColor": st["roofColor"],
             "storeys": st["storeys"], "texture": st["texture"]}
        if st["roof"] != "flat": b["ridge"] = round(st["ridge"] * YD, 2)
        if b["roof"] == "gable" and len(b["poly"]) != 4: b["roof"] = "hip"
        z = float(dem.sample(*to_lonlat(f, [cx], [cy]))[0]) - zoff
        x0, y0, x1, y1 = float(x.min()) - 4, float(y.min()) - 4, float(x.max()) + 4, float(y.max()) + 4
        sites.append({"name": st["name"], "osm": True, "z": round(z, 2), "clear": [round(x0, 1), round(y0, 1), round(x1, 1), round(y1, 1)],
                      "patches": [], "buildings": [b]})
        h["extra_trees"] = [tr for tr in h.get("extra_trees", []) if not (x0 < tr[0] < x1 and y0 < tr[1] < y1)]
        nb += 1
    if sites: h["scenery"] = sites
json.dump(spec, open(cpath, "w"), separators=(",", ":"))
print("buildings placed", nb)
