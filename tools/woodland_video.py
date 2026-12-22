"""Woodland Country Club details from the club's hole-by-hole drone flyover
(youtube.com/watch?v=0BEVDT7HhLw), placed with the NAIP aerial photo and 18Birdies' hole maps.

  * Hole 1's big oak, the one in the club's logo: a single spreading oak between the 1st
    fairway and the cart path, about 100 yds short of the green, with its neighbour across the
    path and the tree right of the tee shot.  The aerial (winter, leaf-off) had read each of them
    as a clump of small conifers; they're replaced by single broad trees.  Placed from the
    18Birdies hole 1 map (its tee-to-green line registered on ours) and checked against the video.
  * The white Adirondack chairs on the hill in front of the clubhouse, between the 9th and 18th
    greens: a row of four under the big tree behind the 9th green and three more to the south,
    looking out over the greens and the pond (video at 0:02 and 2:26).
  * The clubhouse complex, as the flyover shows it: the octagonal sunroom at the course end of
    the clubhouse, the north building's white gabled portico on columns with a cupola on the roof
    (facing the course), and the putting green between them.

Run after tools/add_clubhouse_woodland.py (which writes the clubhouse site this adds to).

usage: python3 tools/woodland_video.py courses/woodland.json /path/to/woodland  (osm.json, dem.tif inside)
"""
import json, math, sys, zlib, base64
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from import_course import DEM, latlon_to_utm   # noqa: E402
from hole_frames import hole_frames            # noqa: E402
from pyproj import Transformer                 # noqa: E402

course_path, src = sys.argv[1], sys.argv[2]
YD = 1 / 0.9144
OAK, MAPLE, BIG_OAK = 1, 5, 6

spec = json.load(open(course_path))
osm = json.load(open(f"{src}/osm.json"))
frames = hole_frames(f"{src}/osm.json")
dem = DEM(f"{src}/dem.tif", 16)
to_ll = Transformer.from_crs("EPSG:32616", "EPSG:4326", always_xy=True)
to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32616", always_xy=True)

ch = [e for e in osm["elements"] if e["id"] == 195635101][0]["geometry"]
EX, EY = latlon_to_utm(np.array([p["lat"] for p in ch]), np.array([p["lon"] for p in ch]), 16)
EX, EY = float(EX.mean()), float(EY.mean())     # the clubhouse centre (UTM m); shapes below are metres east/north of it

def frame_xy(f, u, v):
    return (f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th),
            f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th))

def hole_to_utm(n, x, y):
    f = frames[n]
    lon, lat = f.frame.to_lonlat(*frame_xy(f, np.atleast_1d(x), np.atleast_1d(y)))
    E, N = to_utm.transform(lon, lat)
    return np.asarray(E), np.asarray(N)

def utm_to_hole(f, E, N):
    lon, lat = to_ll.transform(np.atleast_1d(E), np.atleast_1d(N))
    x, y = f.to_hole(np.asarray(lon), np.asarray(lat))
    return np.asarray(x, float), np.asarray(y, float)

def m_to_hole(f, pts):
    x, y = utm_to_hole(f, np.array([EX + p[0] for p in pts]), np.array([EY + p[1] for p in pts]))
    return [[round(float(a), 2), round(float(b), 2)] for a, b in zip(x, y)]

def heights(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"):
        q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    return lo + q / 65535 * (hi - lo)

def ground(n, h, H, E, N):
    """ground height at a UTM point in hole n's datum: the hole's own grid where it covers the
    point, else the elevation model less the hole's offset (found at its tee)"""
    f = frames[n]
    x, y = utm_to_hole(f, E, N)
    x, y = float(x[0]), float(y[0])
    r, c = int(y * 2), int(x * 2)
    if 0 <= r < H.shape[0] and 0 <= c < H.shape[1]:
        return float(H[r, c])
    tx, ty = h["tee"]
    tlon, tlat = f.frame.to_lonlat(*frame_xy(f, np.array([tx]), np.array([ty])))
    off = float(dem.sample(tlon, tlat)[0]) - float(H[int(ty * 2), int(tx * 2)])
    lon, lat = to_ll.transform(np.array([E]), np.array([N]))
    return float(dem.sample(lon, lat)[0]) - off

# ---- hole 1's trees, from the 18Birdies map (in hole 1's yards): x, y, height, crown radius, kind
H1_TREES = [
    (104.6, 238.0, 21.0, 13.0, BIG_OAK), # the big oak, left of the cart path: a lone specimen oak, wider than tall
    (159.3, 228.8, 17.0, 9.0, OAK),      # its neighbour right of the path
    (127.2, 111.8, 14.0, 6.0, MAPLE),    # right of the tee shot
]
# open grass round the big oak, between the 1st fairway and the cart path (18Birdies, Google Earth 3D):
# nothing else stands there (hole 1's yards: x0, y0, x1, y1)
H1_OPEN = (92, 212, 150, 268)
trees_utm = []
for x, y, th, r, k in H1_TREES:
    E, N = hole_to_utm(1, x, y)
    trees_utm.append((float(E[0]), float(N[0]), th, r, k))
# the big oak on the hill between the 9th and 18th greens with chairs at its foot (Google Earth
# 3D): the winter aerial had made it a clump of small conifers.  Metres from the clubhouse centre.
for mx, my, th, r, k in [(54, 13, 19.0, 10.0, OAK)]:
    trees_utm.append((EX + mx, EY + my, th, r, k))

# ---- the chairs (metres from the clubhouse centre) and the way they look
CHAIRS = [((50, 45), (1.0, 0.15), 4),    # behind the 9th green, under the big tree
          ((61, 10), (1.0, -0.4), 4)]    # at the foot of the big oak between the greens, over the pond toward the 18th green
LAWN = (64, 9, 16 * YD)    # metres from the clubhouse centre, and its radius (yds)
# ---- the clubhouse complex, traced from Google's satellite view (metres from the clubhouse centre;
# tools/data/woodland_clubhouse.json) and shaped from its 3D view and Street View:
#  * the clubhouse: a big flat white roof with its rooftop units inside a steep grey cedar-shingle
#    mansard band, white walls with tall windows; the octagonal pavilion with a pointed roof at
#    the course end; the terrace on the course side with its pergolas, two lawn-bowling courts,
#    the round fire-pit patio and patio umbrellas
#  * the north building behind the 9th green: white, two storeys, a cluster of big hipped grey
#    shingle roofs round a flat roof, a cupola, and pergolas along the front facing the putting green
#  * the practice putting green between them
CH = json.load(open(__file__.rsplit("/", 1)[0] + "/data/woodland_clubhouse.json"))
PUTTING = CH["putting"]
NORTH = [  # name, outline, eave (m), roof, ridge (m)
    ("north building west wing", [(-15.5, 76.1), (-6.4, 78.2), (-3.9, 51.5), (-11.5, 53.3)], 6.5, "hip", 3.6),
    ("north building centre", [(-6.1, 76.7), (20.6, 69.4), (16.1, 55.2), (3.3, 58.2)], 7.2, "flat", 0),
    ("north building east wing", [(20.0, 71.8), (25.5, 70.9), (24.5, 59.4), (18.2, 60.9)], 6.5, "hip", 3.0),
    ("north building pavilion", [(14.8, 60.0), (27.9, 59.4), (27.6, 50.3), (15.8, 50.3)], 6.3, "hip", 4.2),
    ("north building south wing", [(-10.6, 53.3), (5.8, 56.4), (13.3, 40.0), (-8.2, 39.4)], 6.5, "hip", 4.0),
]
NORTH_PERGOLA = [(-6, 39.2), (11, 39.8), (11.3, 36.4), (-6, 35.8)]
CUPOLA = [(19.9, 53.4), (23.5, 53.4), (23.5, 57.0), (19.9, 57.0)]
OCTA = [(CH["octc"][0] + 5.3 * math.cos(a), CH["octc"][1] + 5.3 * math.sin(a)) for a in np.arange(8) * math.pi / 4 + math.pi / 8]
WALL, SHINGLE, WHITE = [238, 238, 232], [124, 120, 112], [244, 244, 240]
WOOD = [122, 92, 64]
OLD = ("clubhouse", "north wing", "north wing (flat roof)", "sunroom", "portico", "cupola", "pavilion")

done = []
for n, f in frames.items():
    h = spec["holes"][n - 1]
    H = None
    # the trees, in every hole whose grid holds them
    changed = 0
    for E, N, th, r, k in trees_utm:
        x, y = utm_to_hole(f, E, N)
        x, y = float(x[0]), float(y[0])
        if not (-r <= x <= h["width"] + r and -r <= y <= h["length"] + r):
            continue
        before = len(h["extra_trees"])
        # a single tree there: nothing else under its crown or crowding its edge
        h["extra_trees"] = [t for t in h["extra_trees"] if math.hypot(t[0] - x, t[1] - y) > r + (3 if r > 8 else 0)]
        h["extra_trees"].append([round(x, 1), round(y, 1), th, r, k])
        changed += before - len(h["extra_trees"]) + 1
    # the open lawn sloping from the big oak's chairs down to the pond: no other trees
    lx, ly = utm_to_hole(f, EX + LAWN[0], EY + LAWN[1])
    lx, ly = float(lx[0]), float(ly[0])
    if -LAWN[2] <= lx <= h["width"] + LAWN[2] and -LAWN[2] <= ly <= h["length"] + LAWN[2]:
        before = len(h["extra_trees"])
        h["extra_trees"] = [t for t in h["extra_trees"] if (t[3] >= 10 and t[4] == OAK) or math.hypot(t[0] - lx, t[1] - ly) > LAWN[2]]
        changed += before - len(h["extra_trees"])
    if n == 1:
        x0, y0, x1, y1 = H1_OPEN
        before = len(h["extra_trees"])
        h["extra_trees"] = [t for t in h["extra_trees"] if t[4] == BIG_OAK or not (x0 <= t[0] <= x1 and y0 <= t[1] <= y1)]
        changed += before - len(h["extra_trees"])
    # the clubhouse site's additions
    sites = [s for s in h.get("scenery", []) if s.get("name") == "Woodland Country Club clubhouse"]
    if sites:
        site = sites[0]
        H = heights(h)
        # the old terrace patch (traced from the winter aerial) gives way to the one from the satellite view
        oc = m_to_hole(f, [(12, -30)])[0]
        site["patches"] = [p for p in site["patches"] if not p.get("video") and p.get("kind") != "putting" and
                           not (p.get("kind") == "deck" and math.hypot(sum(q[0] for q in p["poly"]) / len(p["poly"]) - oc[0],
                                                                        sum(q[1] for q in p["poly"]) / len(p["poly"]) - oc[1]) < 12)]
        circ = lambda c, r, k=16: [(c[0] + r * math.cos(2 * math.pi * i / k), c[1] + r * math.sin(2 * math.pi * i / k)) for i in range(k)]
        site["patches"] += [{"kind": "deck", "poly": m_to_hole(f, CH["terrace"]), "video": 1},
                            {"kind": "deck", "poly": m_to_hole(f, circ(CH["firepit"], 4.2)), "video": 1}] + \
                           [{"kind": "putting", "poly": m_to_hole(f, c), "video": 1} for c in CH["courts"]] + \
                           [{"kind": "putting", "poly": m_to_hole(f, PUTTING), "video": 1}]
        old = {b.get("name"): b for b in site["buildings"]}
        units = old.get("clubhouse", {}).get("units", [])
        site["buildings"] = [b for b in site["buildings"] if b.get("name") not in OLD and not b.get("video")]
        site["buildings"] += [
            {"name": "clubhouse", "poly": m_to_hole(f, CH["outer"]), "eave": 7.4 * YD, "roof": "mansard", "ridge": 2.6 * YD, "inset": 2.6 * YD,
             "miter": True, "wall": WALL, "roofColor": SHINGLE, "flatColor": WHITE, "storeys": 2, "texture": "siding", "units": units, "video": 1},
            {"name": "pavilion", "poly": m_to_hole(f, OCTA), "eave": 5.0 * YD, "roof": "hip", "apex": True, "ridge": 4.6 * YD,
             "wall": WALL, "roofColor": [112, 110, 106], "storeys": 1, "texture": "siding", "video": 1},
        ]
        for name, poly, eave, roof, ridge in NORTH:
            b = {"name": name, "poly": m_to_hole(f, poly), "eave": eave * YD, "roof": roof, "wall": WALL, "roofColor": SHINGLE if roof != "flat" else WHITE,
                 "storeys": 2, "texture": "siding", "video": 1}
            if roof == "flat": b["parapet"] = 0.4 * YD
            else: b["ridge"] = ridge * YD
            site["buildings"].append(b)
        site["buildings"] += [
            {"name": "cupola", "poly": m_to_hole(f, CUPOLA), "base": 9.6 * YD, "eave": 1.5 * YD, "roof": "hip", "apex": True, "ridge": 1.6 * YD,
             "wall": WHITE, "roofColor": SHINGLE, "storeys": 1, "video": 1},
            {"name": "pergola", "poly": m_to_hole(f, NORTH_PERGOLA), "eave": 2.8 * YD, "roof": "flat", "open": True, "post": 0.3,
             "roofColor": WOOD, "postColor": WOOD, "wall": WOOD, "video": 1},
        ] + [{"name": "pergola", "poly": m_to_hole(f, pg), "eave": 2.8 * YD, "roof": "flat", "open": True, "post": 0.3,
              "roofColor": WOOD, "postColor": WOOD, "wall": WOOD, "video": 1} for pg in CH["pergolas"]]
        props = []
        for (cx, cy), (dx, dy), k in CHAIRS:
            at = m_to_hole(f, [(cx, cy)])[0]
            ahead = m_to_hole(f, [(cx + dx * 5, cy + dy * 5)])[0]
            props.append({"type": "chairs", "at": at, "face": [round(ahead[0] - at[0], 3), round(ahead[1] - at[1], 3)], "n": k, "gap": 1.3,
                          "z": round(ground(n, h, H, EX + cx, EY + cy), 2)})
        for ux, uy in CH["umbrellas"]:
            props.append({"type": "umbrella", "at": m_to_hole(f, [(ux, uy)])[0], "r": 1.5, "h": 2.6,
                          "z": round(site["z"], 2), "color": [40, 68, 52]})
        site["props"] = props
    if changed or sites:
        done.append(f"hole {n}" + (f" ({changed} trees)" if changed else "") + (" (clubhouse)" if sites else ""))
json.dump(spec, open(course_path, "w"), separators=(",", ":"))
print("updated:", ", ".join(done))
