"""Adds Woodland Country Club's clubhouse complex to the holes that can see it.

Sources: the clubhouse outline is OpenStreetMap way 195635101 (golf=clubhouse); the north
building, its white flat-roofed section, the pool deck and pool and the parking lot are traced
from the USDA NAIP aerial photo (1.5 m pixels) used for the course's trees, checked against
current Google Maps satellite imagery (the clubhouse now has a white flat roof with rooftop
units inside a grey sloped roof).  The look (cream walls, white trim, grey shingle roofs, big
windows toward the course) is from photos of the clubhouse on its Google Maps listing.  Ground
heights come from the same USGS 3DEP elevation model as the course; the buildings' heights are
estimates for a two-storey clubhouse.

Each hole within SEE yards of the clubhouse gets hole["scenery"]: the site's ground level in
the hole's own height datum, a clearing (no woods drawn there), ground patches and buildings,
all in the hole's yards.  The renderers draw it (public/js/scenery.js); play isn't affected:
everything is outside the holes' playing areas.

usage: python3 tools/add_clubhouse_woodland.py courses/woodland.json /path/to/woodland  (osm.json, dem.tif inside)
"""
import json, math, sys, zlib, base64
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from import_course import DEM, latlon_to_utm   # noqa: E402
from hole_frames import hole_frames            # noqa: E402
from pyproj import Transformer                 # noqa: E402

course_path, src = sys.argv[1], sys.argv[2]
SEE = 160            # yds from a hole's area within which the clubhouse is added
YD = 1 / 0.9144

spec = json.load(open(course_path))
osm = json.load(open(f"{src}/osm.json"))
frames = hole_frames(f"{src}/osm.json")
dem = DEM(f"{src}/dem.tif", 16)
to_ll = Transformer.from_crs("EPSG:32616", "EPSG:4326", always_xy=True)

ch = [e for e in osm["elements"] if e["id"] == 195635101][0]["geometry"]
ch_lon = np.array([p["lon"] for p in ch]); ch_lat = np.array([p["lat"] for p in ch])
EX, EY = latlon_to_utm(ch_lat, ch_lon, 16)
EX, EY = float(EX.mean()), float(EY.mean())     # UTM origin of the traced shapes below (m)

def ll(poly_m):
    """shape traced on the photo, metres east/north of the clubhouse centre -> lon, lat"""
    xs = np.array([EX + p[0] for p in poly_m]); ys = np.array([EY + p[1] for p in poly_m])
    lon, lat = to_ll.transform(xs, ys)
    return np.asarray(lon), np.asarray(lat)

# ---- the site, traced from the aerial (metres from the clubhouse centre, east / north)
NORTH_WING = [(-12, 44), (-14, 74), (-4, 90), (10, 94), (26, 88), (30, 70), (26, 50), (10, 42)]   # stops short of the 1st tees
WHITE_ROOF = [(0, 62), (22, 62), (22, 80), (0, 80)]
POOL_DECK = [(-58, 40), (-58, 90), (-30, 94), (-10, 88), (-8, 50), (-20, 38)]
POOL = [(-48, 52), (-47, 74), (-26, 77), (-13, 66), (-14, 55), (-30, 49)]
PARKING = [(-28, 46), (-55, 49), (-72, 30), (-86, -5), (-76, -42), (-46, -42), (-28, -26), (-20, -12), (-24, 18)]
PATIO = [(-4, -30), (24, -24), (36, -14), (12, -36), (-6, -38)]      # the terrace on the course side

WALL = [232, 228, 214]       # cream-white siding (photos of the clubhouse)
SHINGLE = [86, 90, 96]       # grey shingle roofs
WHITE = [228, 230, 228]      # white flat roofs (satellite)

def hole_xy(f, poly_m=None, lonlat=None):
    lon, lat = lonlat if lonlat is not None else ll(poly_m)
    x, y = f.to_hole(lon, lat)
    return [[round(float(a), 1), round(float(b), 1)] for a, b in zip(x, y)]

def decode_heights(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"):
        q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    return lo + q / 65535 * (hi - lo)

rng = np.random.default_rng(56)
units = [(float(rng.uniform(-22, 32)), float(rng.uniform(-22, 10))) for _ in range(26)]   # rooftop units on the flat roof
added = []
for n, f in frames.items():
    h = spec["holes"][n - 1]
    main = hole_xy(f, lonlat=(ch_lon, ch_lat))
    xs = [p[0] for p in main]; ys = [p[1] for p in main]
    gap = max(0, -max(xs), min(xs) - h["width"], -max(ys), min(ys) - h["length"])
    if gap > SEE:
        continue
    # ground level: the elevation model at the clubhouse, in this hole's height datum (the
    # hole's heights are the model's minus a constant, found at the tee)
    H = decode_heights(h)
    tx, ty = h["tee"]
    tee_lon, tee_lat = f.frame.to_lonlat(*(lambda u, v: (f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th),
                                                          f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)))(tx, ty))
    offset = float(dem.sample(np.array([tee_lon]), np.array([tee_lat]))[0]) - float(H[int(ty * 2), int(tx * 2)])
    base = float(dem.sample(ch_lon, ch_lat).mean()) - offset
    cl = lambda p: [round(min(xs) - 35, 1), round(min(ys) - 35, 1), round(max(xs) + 35, 1), round(max(ys) + 35, 1)]
    north = hole_xy(f, NORTH_WING)
    allx = xs + [p[0] for p in north] + [p[0] for p in hole_xy(f, PARKING)] + [p[0] for p in hole_xy(f, POOL_DECK)]
    ally = ys + [p[1] for p in north] + [p[1] for p in hole_xy(f, PARKING)] + [p[1] for p in hole_xy(f, POOL_DECK)]
    scen = {
        "name": "Woodland Country Club clubhouse",
        "z": round(base, 2),
        "clear": [round(min(allx) - 22, 1), round(min(ally) - 22, 1), round(max(allx) + 22, 1), round(max(ally) + 22, 1)],
        "patches": [
            {"kind": "asphalt", "poly": hole_xy(f, PARKING)},
            {"kind": "deck", "poly": hole_xy(f, POOL_DECK)},
            {"kind": "pool", "poly": hole_xy(f, POOL)},
            {"kind": "deck", "poly": hole_xy(f, PATIO)},
        ],
        "buildings": [
            {"name": "clubhouse", "poly": main, "eave": 7.6 * YD, "roof": "mansard", "ridge": 2.8 * YD, "inset": 6.0 * YD,
             "wall": WALL, "roofColor": SHINGLE, "flatColor": WHITE, "storeys": 2, "texture": "siding",
             "units": [[*hole_xy(f, [u])[0], 2.2 * YD, 1.6 * YD, 1.3 * YD] for u in units]},
            {"name": "north wing", "poly": north, "eave": 6.0 * YD, "roof": "hip", "ridge": 3.4 * YD,
             "wall": WALL, "roofColor": SHINGLE, "storeys": 2, "texture": "siding"},
            {"name": "north wing (flat roof)", "poly": hole_xy(f, WHITE_ROOF), "eave": 6.8 * YD, "roof": "flat", "parapet": 0.5 * YD,
             "wall": WALL, "roofColor": WHITE, "storeys": 2, "texture": "siding"},
        ],
    }
    h["scenery"] = [scen]
    added.append(f"hole {n} ({gap:.0f} yds from its area, ground {base:.1f})")
json.dump(spec, open(course_path, "w"), separators=(",", ":"))
print("clubhouse added to", ", ".join(added))
