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
# ---- the clubhouse additions (metres from the clubhouse centre)
OCTA = [(38 + 6.5 * math.cos(a), 2 + 6.5 * math.sin(a)) for a in np.arange(8) * math.pi / 4 + math.pi / 8]
PORTICO = [(30, 60), (36, 60), (36, 69), (30, 69)]       # on the north building's east face
CUPOLA = [(6, 66), (10, 66), (10, 70), (6, 70)]
PUTTING = [(8, 18), (24, 16), (38, 22), (42, 32), (34, 42), (22, 38), (14, 44), (4, 38), (2, 26)]
WALL, SHINGLE, WHITE = [232, 228, 214], [86, 90, 96], [242, 242, 238]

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
        site["patches"] = [p for p in site["patches"] if p.get("kind") != "putting"] + [{"kind": "putting", "poly": m_to_hole(f, PUTTING)}]
        site["buildings"] = [b for b in site["buildings"] if b.get("name") not in ("sunroom", "portico", "cupola")]
        site["buildings"] += [
            {"name": "sunroom", "poly": m_to_hole(f, OCTA), "eave": 4.6 * YD, "roof": "hip", "ridge": 3.0 * YD,
             "wall": WALL, "roofColor": [104, 88, 74], "storeys": 1, "texture": "siding"},
            {"name": "portico", "poly": m_to_hole(f, PORTICO), "eave": 4.8 * YD, "roof": "gable", "ridge": 2.2 * YD, "open": True,
             "post": 0.45, "roofColor": SHINGLE, "gableColor": WHITE, "wall": WHITE},
            {"name": "cupola", "poly": m_to_hole(f, CUPOLA), "base": 8.6 * YD, "eave": 1.6 * YD, "roof": "hip", "ridge": 1.4 * YD,
             "wall": WHITE, "roofColor": SHINGLE, "storeys": 1},
        ]
        props = []
        for (cx, cy), (dx, dy), k in CHAIRS:
            at = m_to_hole(f, [(cx, cy)])[0]
            ahead = m_to_hole(f, [(cx + dx * 5, cy + dy * 5)])[0]
            props.append({"type": "chairs", "at": at, "face": [round(ahead[0] - at[0], 3), round(ahead[1] - at[1], 3)], "n": k, "gap": 1.3,
                          "z": round(ground(n, h, H, EX + cx, EY + cy), 2)})
        site["props"] = props
    if changed or sites:
        done.append(f"hole {n}" + (f" ({changed} trees)" if changed else "") + (" (clubhouse)" if sites else ""))
json.dump(spec, open(course_path, "w"), separators=(",", ":"))
print("updated:", ", ".join(done))
