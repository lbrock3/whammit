"""Little Fishing Creek: the clubhouse and the club's buildings, traced by hand from the Esri photo
(0.5 m mosaic pixels, origin 286450 E, 3664950 N), added as scenery to every hole within 150 yds:
the clubhouse (dark shingle roof, with its flat-roofed pro shop wing), the cart barn (metal roof),
the maintenance sheds, and the parking lot.  Runs after tools/course_life.py, which adds the houses
it finds in the photo and sorts the trees into pines and hardwoods.

usage: python3 tools/little_fishing_creek/buildings.py courses/little_fishing_creek.json course.geojson dem.tif
"""
import json, math, sys, zlib, base64
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 2)[0])
import hole_frames as HF                      # noqa: E402
from import_course import DEM                 # noqa: E402
from pyproj import Transformer                # noqa: E402

cpath, gpath, dpath = sys.argv[1:4]
spec = json.load(open(cpath))
HF.overpass_to_features = lambda j: j["features"]
frames = HF.hole_frames(gpath)
dem = DEM(dpath, 17, [286155, 3663712, 287647, 3665151])
tl = Transformer.from_crs(32617, 4326, always_xy=True)
YD = 1 / 0.9144
E0, N0 = 286450, 3664950
def ll(x, y): return tl.transform(E0 + np.asarray(x) / 2, N0 - np.asarray(y) / 2)   # mosaic px -> lon, lat
SITES = [
    ("clubhouse", [[(760, 1870), (795, 1865), (800, 1896), (763, 1901)]], dict(eave=4.0, roof="hip", ridge=3.0, wall=[214, 204, 182], roofColor=[62, 64, 66], storeys=1, texture="siding"),
     [("asphalt", [(745, 1858), (830, 1852), (838, 1910), (750, 1915)])]),
    ("pro shop", [[(795, 1862), (822, 1860), (825, 1893), (800, 1896)]], dict(eave=3.6, roof="flat", wall=[226, 220, 204], roofColor=[200, 198, 188], storeys=1, texture="siding"), []),
    ("cart barn", [[(585, 1859), (615, 1852), (640, 1905), (608, 1918)]], dict(eave=4.4, roof="gable", ridge=1.4, wall=[200, 202, 200], roofColor=[196, 198, 196], storeys=1, texture="plain"), []),
    ("maintenance", [[(628, 2041), (687, 2078), (678, 2097), (622, 2056)]], dict(eave=4.0, roof="gable", ridge=1.2, wall=[190, 192, 190], roofColor=[176, 178, 178], storeys=1, texture="plain"), []),
    ("parking", [], {}, [("asphalt", [(680, 1975), (890, 1962), (892, 2040), (684, 2050)])]),
    ("grounds", [], {}, [("lawn", [(560, 1840), (905, 1830), (905, 2060), (560, 2060)])]),   # open lawn: no woods drawn here
]
# the other buildings around the course from OpenStreetMap (osm_buildings.json: [kind, name, ring]
# with ring points as ((lon + 83.3) * 1e5, (lat - 33.08) * 1e5)): the industrial park south and east
tu = Transformer.from_crs(4326, 32617, always_xy=True)
OSM = json.load(open(__file__.rsplit("/", 1)[0] + "/osm_buildings.json"))
HAND = [(780, 1885), (612, 1885), (655, 2068), (617, 2097)]          # already traced above (the second shed is OSM's)
for kind, name, ring in OSM:
    q = []
    for x, y in ring[:-1]:
        e, nn = tu.transform(-83.3 + x / 1e5, 33.08 + y / 1e5); q.append(((e - E0) * 2, (N0 - nn) * 2))
    cx, cy = np.mean([p[0] for p in q]), np.mean([p[1] for p in q])
    if any(math.dist((cx, cy), hp) < 25 for hp in HAND[:3]): continue
    a = abs(sum(q[i][0] * q[i - 1][1] - q[i - 1][0] * q[i][1] for i in range(len(q)))) / 2 / 4     # m2
    big = kind == "i" or a > 800
    st = dict(eave=7.0, roof="flat", wall=[204, 206, 204], roofColor=[186, 188, 188], storeys=1, texture="plain") if big else \
         dict(eave=3.4, roof="hip", ridge=2.6, wall=[226, 218, 198], roofColor=[70, 70, 72], storeys=1, texture="siding")
    SITES.append((name or ("plant" if big else "building"), [q], st, []))
def grids(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"): q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    return lo + q / 65535 * (hi - lo)
def to_lonlat(f, u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    lx = f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th)
    ly = f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)
    return f.frame.to_lonlat(lx, ly)
n = 0
for hn, f in frames.items():
    h = spec["holes"][hn - 1]; H = grids(h)
    TER = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(H.shape)
    rows, cols = H.shape
    vv, uu = np.mgrid[0:rows:16, 0:cols:16]
    zoff = float(np.median(dem.sample(*to_lonlat(f, (uu + 0.5) / 2, (vv + 0.5) / 2)) - H[::16, ::16]))
    sites = [s for s in h.get("scenery", []) if s.get("name") not in [x[0] for x in SITES]]
    for name, polys, st, patches in SITES:
        allp = [p for q in polys for p in q] + [p for _, q in patches for p in q]
        hx, hy = f.to_hole(*ll([p[0] for p in allp], [p[1] for p in allp]))
        cx, cy = float(np.mean(hx)), float(np.mean(hy))
        if max(0, -cx, cx - h["width"], -cy, cy - h["length"]) > 150: continue
        bad = False
        for q in polys:                                                  # a building on the hole's grid: only on rough
            bx_, by_ = f.to_hole(*ll([p[0] for p in q], [p[1] for p in q]))
            for x_, y_ in zip(list(bx_) + [np.mean(bx_)], list(by_) + [np.mean(by_)]):
                if 0 <= x_ < h["width"] and 0 <= y_ < h["length"] and TER[int(y_ * 2), int(x_ * 2)] in (1, 2, 3, 4, 5, 6): bad = True
        if bad: continue
        conv = lambda q: [[round(float(a), 1), round(float(b), 1)] for a, b in zip(*f.to_hole(*ll([p[0] for p in q], [p[1] for p in q])))]
        z = float(dem.sample(*to_lonlat(f, [cx], [cy]))[0]) - zoff
        bl = []
        for q in polys:
            b = {"name": name, "poly": conv(q), "eave": round(st["eave"] * YD, 2), "roof": st["roof"], "wall": st["wall"],
                 "roofColor": st["roofColor"], "storeys": st["storeys"], "texture": st["texture"]}
            if "ridge" in st: b["ridge"] = round(st["ridge"] * YD, 2)
            bl.append(b)
        pts = [p for b in bl for p in b["poly"]] + [p for _, q in patches for p in conv(q)]
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        sites.append({"name": name, "z": round(z, 2), "clear": [round(min(xs) - 3, 1), round(min(ys) - 3, 1), round(max(xs) + 3, 1), round(max(ys) + 3, 1)],
                      "patches": [{"kind": k, "poly": conv(q)} for k, q in patches], "buildings": bl})
        n += 1
        x0, y0, x1, y1 = sites[-1]["clear"]          # no trees standing in the building or its yard
        h["extra_trees"] = [t for t in h.get("extra_trees", []) if not (x0 - 1 < t[0] < x1 + 1 and y0 - 1 < t[1] < y1 + 1)]
    # the club's buildings stand on one level (the grounds'), so overlapping sites don't step the lawn
    club = [st_ for st_ in sites if st_["name"] in ("clubhouse", "pro shop", "cart barn", "maintenance", "parking", "grounds")]
    if club:
        zc = round(float(np.mean([st_["z"] for st_ in club])), 2)
        for st_ in club: st_["z"] = zc
        sites = [st_ for st_ in sites if st_["name"] != "grounds"] + [st_ for st_ in sites if st_["name"] == "grounds"]
    # the photo's own guesses at houses that are really one of these buildings go
    cen = lambda b: (np.mean([p[0] for p in b["poly"]]), np.mean([p[1] for p in b["poly"]]))
    ours = [cen(b) for st_ in sites if st_["name"] != "house" for b in st_["buildings"]]
    sites = [st_ for st_ in sites if st_["name"] != "house" or all(math.dist(cen(st_["buildings"][0]), o) > 18 for o in ours)]
    if sites: h["scenery"] = sites
# the clubhouse grounds (lawn, drive and parking around the clubhouse and cart barn) are open
GROUNDS = [(560, 1840), (905, 1830), (905, 2060), (560, 2060)]
from matplotlib.path import Path
for hn, f in frames.items():
    h = spec["holes"][hn - 1]
    gx, gy = f.to_hole(*ll([p[0] for p in GROUNDS], [p[1] for p in GROUNDS]))
    P = Path(np.c_[gx, gy]); before = len(h.get("extra_trees", []))
    h["extra_trees"] = [t for t in h.get("extra_trees", []) if not P.contains_point((t[0], t[1]))]
    if before - len(h["extra_trees"]): print(f"hole {hn}: {before - len(h['extra_trees'])} trees off the clubhouse grounds")
json.dump(spec, open(cpath, "w"), separators=(",", ":"))
print("club buildings placed", n)
