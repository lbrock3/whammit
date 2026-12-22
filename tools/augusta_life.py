"""Makes Augusta National's surroundings, trees and water look like the real place.

  python3 tools/augusta_life.py courses/augusta_national.json SRC [--steps buildings,trees,azaleas]

SRC holds augusta_osm.json (the layout the course was imported from: it fixes each hole's
frame), augusta_buildings.json (OpenStreetMap buildings, bridges and the club outline, from
Overpass), naip.tif (USDA NAIP 4-band photo, 1 m, UTM 17N, bbox 404030,3706400,406110,3708310)
and dem.tif (USGS 3DEP, same box).

buildings: every OpenStreetMap building that can be seen from a hole is drawn as scenery: the
  Clubhouse (three storeys, white, with its cupola), Butler Cabin, the Eisenhower Cabin, the
  pro shop and the members' cabins round the 10th tee and the 9th/18th greens in the club's
  white with dark roofs; the neighbourhood beyond in assorted siding and brick.  Buildings
  behind a belt of woods on the photo are left out, as they can't be seen from the course.
  The three stone footbridges over Rae's Creek -- Hogan (to the 12th green), Nelson (to the
  13th tee) and Sarazen (by the 15th green) -- are drawn from their mapped outlines as
  fieldstone bridges with a humped turf deck, a low stone curb and their arches (Hogan two,
  Nelson three, Sarazen one).
trees: see do_trees.  azaleas: see AZ_ZONES.
"""
import json, math, sys, zlib, base64, argparse
import numpy as np, tifffile, cv2
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from hole_frames import hole_frames          # noqa: E402
from pyproj import Transformer               # noqa: E402

PINE, OAK, DOGWOOD, AZALEA, SPRUCE, MAPLE = range(6)
ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW = range(8)
YD = 1 / 0.9144
X0, Y1 = 404030.0, 3708310.0     # the photo's and DEM's top-left (UTM 17N, 1 m pixels)

ap = argparse.ArgumentParser(); ap.add_argument("course"); ap.add_argument("src")
ap.add_argument("--steps", default="trees,buildings,azaleas")
args = ap.parse_args()
steps = set(args.steps.split(","))
spec = json.load(open(args.course))
src = args.src
frames = hole_frames(f"{src}/augusta_osm.json")
toutm = Transformer.from_crs(4326, 32617, always_xy=True)
tolon = Transformer.from_crs(32617, 4326, always_xy=True)
A = tifffile.imread(f"{src}/naip.tif").astype(np.float32)
R_, G_, B_, N_ = (A[..., i] for i in range(4))
DEM = tifffile.imread(f"{src}/dem.tif").astype(np.float32) / 0.9144      # yards
rng = np.random.default_rng(1934)

def hole_to_utm(f, u, v):
    u = np.asarray(u, float); v = np.asarray(v, float)
    lx = f.ax + (u + f.xmin) * math.cos(f.th) + (v + f.ymin) * math.sin(f.th)
    ly = f.ay - (u + f.xmin) * math.sin(f.th) + (v + f.ymin) * math.cos(f.th)
    E, N = toutm.transform(*f.frame.to_lonlat(lx, ly))
    return np.asarray(E), np.asarray(N)
def utm_to_hole(f, E, N):
    lon, lat = tolon.transform(np.asarray(E, float), np.asarray(N, float))
    return f.to_hole(np.asarray(lon), np.asarray(lat))
def px(E, N):
    return np.clip((np.asarray(E) - X0).astype(int), 0, A.shape[1] - 1), np.clip((Y1 - np.asarray(N)).astype(int), 0, A.shape[0] - 1)
def grids(h):
    rows, cols = h["length"] * 2, h["width"] * 2
    q = np.frombuffer(zlib.decompress(base64.b64decode(h["height_u16_z"])), dtype="<u2").reshape(rows, cols).astype(np.int64)
    if h.get("height_delta"):
        q = np.cumsum(q, axis=1) % 65536
    lo, hi = h["height_range"]
    ter = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(rows, cols).copy()
    return lo + q / 65535 * (hi - lo), ter
def put_grids(h, H, ter):
    lo = math.floor(float(H.min()) * 1000) / 1000; hi = max(lo + 0.01, math.ceil(float(H.max()) * 1000) / 1000)
    q = np.round((H - lo) / (hi - lo) * 65535).astype(np.int64)
    d = np.diff(q, axis=1, prepend=0) % 65536
    h["height_u16_z"] = base64.b64encode(zlib.compress(d.astype("<u2").tobytes(), 9)).decode()
    h["height_delta"] = True; h["height_range"] = [lo, hi]
    h["terrain_u8_z"] = base64.b64encode(zlib.compress(np.ascontiguousarray(ter, np.uint8).tobytes(), 9)).decode()

# each hole's heights against the DEM: hole height = DEM - offset
OFFSET = {}
for hn, f in frames.items():
    h = spec["holes"][hn - 1]; H, ter = grids(h)
    rr, cc = np.mgrid[0:H.shape[0]:7, 0:H.shape[1]:7]
    E, N = hole_to_utm(f, (cc + 0.5) / 2, (rr + 0.5) / 2)
    c, r = px(E, N)
    OFFSET[hn] = float(np.median(DEM[r, c] - H[rr, cc]))

osm = json.load(open(f"{src}/augusta_buildings.json"))["elements"]
def ring_utm(geom):
    E, N = toutm.transform([q["lon"] for q in geom], [q["lat"] for q in geom])
    return np.c_[E, N]
def outer_rings(e):
    if e["type"] == "way" and e.get("geometry"):
        return [ring_utm(e["geometry"])]
    if e["type"] == "relation":
        return [ring_utm(m["geometry"]) for m in e.get("members", []) if m.get("role") == "outer" and m.get("geometry")]
    return []
club = [ring_utm(e["geometry"]) for e in osm if e.get("tags", {}).get("name") == "Augusta National Golf Club" and e.get("geometry")][0]
def on_property(E, N):
    return cv2.pointPolygonTest(club.astype(np.float32), (float(E), float(N)), False) >= 0

CANOPY = ((N_ - R_) / (N_ + R_ + 1e-6) > 0.3) & ((R_ + G_ + B_) / 3 < 120)
def screened(E0, N0, E1, N1, depth=12):
    """a belt of trees at least depth metres deep stands between the two points on the photo"""
    n = max(2, int(math.hypot(E1 - E0, N1 - N0)))
    c, r = px(np.linspace(E0, E1, n), np.linspace(N0, N1, n))
    along = CANOPY[r, c][int(n * 0.1): int(n * 0.9)]
    run = best = 0
    for v in along:
        run = run + 1 if v else 0; best = max(best, run)
    return best >= depth

WHITE = [240, 238, 230]
NEIGHBOUR = [([224, 216, 196], "siding"), ([236, 232, 222], "siding"), ([196, 184, 160], "siding"),
             ([150, 84, 66], "brick"), ([176, 112, 86], "brick"), ([214, 204, 182], "siding")]
NAMED = {   # storeys, eave (yd), ridge (yd), extras
    "Clubhouse": (3, 9.0, 3.2), "Butler Cabin": (2, 5.6, 2.8), "Eisenhower Cabin": (2, 5.8, 2.8),
    "Members Pro Shop": (1, 3.8, 2.2), "Berckmans Place": (2, 7.0, 3.0), "Media Center": (3, 9.0, 1.2),
    "The Retreat": (1, 3.6, 2.4),
}
ARCHES = {"Ben Hogan Bridge": 2, "Byron Nelson Bridge": 3, "Gene Sarazen Bridge": 1}   # from photos of the bridges
SEE = 140         # yds outside a hole's grid within which its buildings can be drawn

def building_list():
    out = []
    for e in osm:
        t = e.get("tags", {})
        if "building" not in t:
            continue
        for ring in outer_rings(e):
            if len(ring) < 4:
                continue
            E, N = ring[:, 0], ring[:, 1]
            if not (X0 + 5 < E.mean() < X0 + 2075 and Y1 - 1905 < N.mean() < Y1 - 5):
                continue
            area = abs(cv2.contourArea(ring.astype(np.float32)))
            if area < 25:
                continue
            out.append(dict(name=t.get("name", ""), ring=ring, area=area, tags=t,
                            prop=on_property(E.mean(), N.mean())))
    return out

def roof_colour(ring):
    c, r = px(ring[:, 0], ring[:, 1])
    m = np.zeros(A.shape[:2], np.uint8)
    cv2.fillPoly(m, [np.c_[c, r].astype(np.int32)], 1)
    m = cv2.erode(m, np.ones((3, 3), np.uint8))
    sel = m.astype(bool)
    if sel.sum() < 4:
        sel = cv2.dilate(m, np.ones((3, 3), np.uint8)).astype(bool)
    col = [float(np.median(A[..., k][sel])) for k in range(3)]
    return [int(np.clip(v * 0.92, 40, 210)) for v in col]

def convexity(ring):
    hull = cv2.convexHull(ring.astype(np.float32))
    return abs(cv2.contourArea(ring.astype(np.float32))) / max(1e-6, cv2.contourArea(hull))

def do_buildings():
    blds = building_list()
    bridges = [e for e in osm if e.get("tags", {}).get("man_made") == "bridge" and e.get("geometry")]
    total = 0
    for hn, f in frames.items():
        h = spec["holes"][hn - 1]; H, ter = grids(h); rows, cols = ter.shape
        W, L = h["width"], h["length"]
        play = np.isin(ter, [FAIRWAY, GREEN, SAND, TEE, FRINGE])
        sites = []
        # where the hole is watched from: its tee, its line and its green
        gc = h["green"]["center"]; views = [h["tee"], [(h["tee"][0] + gc[0]) / 2, (h["tee"][1] + gc[1]) / 2], gc]
        vE, vN = hole_to_utm(f, [p[0] for p in views], [p[1] for p in views])
        for b in blds:
            ring = b["ring"]; cE, cN = ring[:, 0].mean(), ring[:, 1].mean()
            ux, uy = utm_to_hole(f, ring[:, 0], ring[:, 1]); ux, uy = np.asarray(ux), np.asarray(uy)
            cx, cy = ux.mean(), uy.mean()
            out = max(0, -cx, cx - W, -cy, cy - L)
            if out > SEE:
                continue
            # not on the playing surfaces
            inside = (ux >= 0) & (ux < W) & (uy >= 0) & (uy < L)
            if inside.any():
                m = np.zeros((rows, cols), np.uint8)
                cv2.fillPoly(m, [np.c_[ux * 2, uy * 2].astype(np.int32)], 1)
                if (play & m.astype(bool)).sum() > 6:
                    continue
            # seen from somewhere on the hole, not hidden behind the woods
            if not b["name"] and all(screened(e, n, cE, cN) for e, n in zip(vE, vN)):
                continue
            c, r = px(ring[:, 0], ring[:, 1])
            ground = float(np.median(DEM[r, c])) - OFFSET[hn]
            nm = b["name"]
            if nm in NAMED:
                storeys, eave, ridge = NAMED[nm]
            else:
                lv = b["tags"].get("building:levels")
                storeys = int(float(lv)) if lv and lv.replace(".", "").isdigit() else (1 if b["area"] < 140 else 2)
                storeys = max(1, min(storeys, 4))
                eave = (3.4 if storeys == 1 else 3.0 * storeys) * YD * rng.uniform(0.95, 1.06)
                ridge = rng.uniform(2.2, 3.2) * YD
            if b["prop"]:
                wall, tex = WHITE, "siding"
            else:
                wall, tex = NEIGHBOUR[int(rng.integers(len(NEIGHBOUR)))]
            poly = [[round(float(p), 1), round(float(q), 1)] for p, q in zip(ux, uy)]
            if math.dist(poly[0], poly[-1]) < 0.3:
                poly = poly[:-1]
            bld = {"name": nm or "building", "poly": poly, "eave": round(eave, 2),
                   "roof": "hip" if convexity(ring) > 0.82 and len(poly) <= 12 else "mansard", "inset": 3,
                   "ridge": round(ridge, 2), "wall": wall, "roofColor": roof_colour(ring),
                   "storeys": storeys, "texture": tex}
            if b["prop"]:
                bld["shutters"] = [38, 66, 46]       # the club's dark green shutters
            if b["area"] > 2500 and nm not in ("Clubhouse",):
                bld["roof"], bld["parapet"] = "flat", 0.4
            if nm == "Clubhouse":
                # the white cupola on the roof of the old house (the north-west block)
                k = int(np.argmin(ux * 0 + (ring[:, 0] - ring[:, 0].min()) + (ring[:, 1].max() - ring[:, 1])))
                bld["roofColor"] = [78, 84, 82]
                bld["units"] = []
                bld["unitColor"] = WHITE
            xs, ys = [p[0] for p in poly], [p[1] for p in poly]
            box = [min(xs) - 6, min(ys) - 6, max(xs) + 6, max(ys) + 6]
            if b["prop"] and out > 0:
                # the club's lawns: open ground on the photo from the hole out to the building
                ex, ey = min(max(cx, 0), W), min(max(cy, 0), L)
                eE, eN = hole_to_utm(f, [ex], [ey])
                if not screened(float(eE[0]), float(eN[0]), cE, cN, depth=8):
                    box = [min(box[0], ex - 4), min(box[1], ey - 4), max(box[2], ex + 4), max(box[3], ey + 4)]
            sites.append({"name": nm or "building", "z": round(ground, 2),
                          "clear": [round(v, 1) for v in box],
                          "patches": [], "buildings": [bld]})
        # the stone footbridges over the creek
        for e in bridges:
            ring = ring_utm(e["geometry"])
            (cx, cy), (w, l), ang = cv2.minAreaRect(ring.astype(np.float32))
            if w > l:
                w, l = l, w; ang += 90
            a = math.radians(ang + 90)
            dE, dN = math.cos(a) * l / 2, math.sin(a) * l / 2
            ends = utm_to_hole(f, [cx - dE, cx + dE], [cy - dN, cy + dN])
            (ax_, bx_), (ay_, by_) = ends
            if not all(-2 < x < W + 2 and -2 < y < L + 2 for x, y in ((ax_, ay_), (bx_, by_))):
                continue
            # heights along it: the deck sits on the higher bank, the walls go down to the water
            ss = np.linspace(0, 1, 24)
            hx, hy = ax_ + (bx_ - ax_) * ss, ay_ + (by_ - ay_) * ss
            r_ = np.clip((hy * 2).astype(int), 0, rows - 1); c_ = np.clip((hx * 2).astype(int), 0, cols - 1)
            zs = H[r_, c_]
            deck = float(max(zs[:3].mean(), zs[-3:].mean())) + 0.25
            base = float(zs.min()) - 0.6
            nm = e["tags"].get("name", "bridge")
            sites.append({"name": nm, "z": round(deck, 2),
                          "clear": [round(min(ax_, bx_) - 3, 1), round(min(ay_, by_) - 3, 1), round(max(ax_, bx_) + 3, 1), round(max(ay_, by_) + 3, 1)],
                          "patches": [], "buildings": [],
                          "bridges": [{"name": nm, "a": [round(float(ax_), 1), round(float(ay_), 1)], "b": [round(float(bx_), 1), round(float(by_), 1)],
                                       "width": round(float(np.clip(w * YD, 2.0, 2.6)), 2), "deck": round(deck, 2), "base": round(base, 2),
                                       "arches": ARCHES.get(nm, 1), "hump": round(min(1.3, l * YD * 0.045), 2),
                                       "wall": [168, 156, 136], "deckColor": [82, 128, 60]}]})
            # no tree in the way of a bridge
            h["extra_trees"] = [t for t in h["extra_trees"] if seg_dist(t[0], t[1], ax_, ay_, bx_, by_) > 2.5]
        # trees standing in a building
        for s in sites:
            for b in s["buildings"]:
                P = np.array(b["poly"], np.float32)
                h["extra_trees"] = [t for t in h["extra_trees"] if cv2.pointPolygonTest(P, (float(t[0]), float(t[1])), True) < -1.5]
        keep = [s for s in h.get("scenery", []) if False]
        h["scenery"] = keep + sites
        if not h["scenery"]:
            h.pop("scenery")
        total += len(sites)
        print(f"hole {hn:2d}: {sum(1 for s in sites if s['buildings'])} buildings, {sum(1 for s in sites if s.get('bridges'))} bridges"
              + "".join(f", {s['name']}" for s in sites if s["name"] not in ("building",)))
    print("scenery sites:", total)

def seg_dist(px_, py_, ax_, ay_, bx_, by_):
    dx, dy = bx_ - ax_, by_ - ay_; L2 = dx * dx + dy * dy or 1
    t = max(0, min(1, ((px_ - ax_) * dx + (py_ - ay_) * dy) / L2))
    return math.hypot(px_ - ax_ - t * dx, py_ - ay_ - t * dy)

# ---------------------------------------------------------------- trees
def do_trees():
    """Trees where the NAIP photo shows crowns (tools/import_course.py's canopy rules), on pine
    straw where the woods are big.  Species from the near-infrared: loblolly pines' needles are
    darker than broadleaf crowns, so the darker two-thirds of the crowns are pines and the rest
    hardwoods -- oaks, and dogwoods among the small ones at the edge of the woods (most of all on
    2, Pink Dogwood, and 11, White Dogwood).  Azaleas already on the course are kept."""
    from import_course import Canopy, canopy_trees
    C = Canopy(f"{src}/naip.tif", 17, [X0, Y1 - 1910, X0 + 2080, Y1])
    from scipy import ndimage
    Nm = ndimage.median_filter(N_, 5)
    per = {}
    for hn, f in frames.items():
        h = spec["holes"][hn - 1]; H, ter = grids(h); rows, cols = ter.shape
        yy, xx = np.mgrid[0:rows, 0:cols]
        E, N = hole_to_utm(f, (xx + 0.5) / 2, (yy + 0.5) / 2)
        c, r = px(E, N)
        M = C.m[r, c]
        trees = canopy_trees(M, ter, h["tee"], np.random.default_rng(1000 + hn), 0.0, 0.0, None)
        tE, tN = hole_to_utm(f, [t[0] for t in trees], [t[1] for t in trees])
        tc, tr = px(tE, tN)
        per[hn] = (h, H, ter, trees, Nm[tr, tc])
    allv = np.concatenate([v[4] for v in per.values()])
    cut = float(np.percentile(allv, 66))
    counts = np.zeros(6, int)
    for hn, (h, H, ter, trees, nir) in per.items():
        edge = ndimage.distance_transform_edt(np.isin(ter, [ROUGH, STRAW]) & True) / 2
        out = [t for t in h["extra_trees"] if len(t) > 4 and t[4] == AZALEA]
        dog = 0.45 if hn in (2, 11) else 0.18
        for t, v in zip(trees, nir):
            x, y = t[0], t[1]
            if v < cut:
                th = t[2] if t[4] == PINE else float(rng.uniform(17, 27))
                rad = t[3] if t[4] == PINE else float(rng.uniform(2.6, 3.6))
                out.append([x, y, round(th, 1), round(min(rad, 3.6), 1), PINE])
            else:
                rr_, cc_ = min(int(y * 2), ter.shape[0] - 1), min(int(x * 2), ter.shape[1] - 1)
                near_edge = edge[rr_, cc_] < 12
                if near_edge and rng.random() < dog:
                    out.append([x, y, round(float(rng.uniform(5.5, 8.5)), 1), round(float(rng.uniform(2.3, 3.3)), 1), DOGWOOD])
                else:
                    out.append([x, y, round(float(rng.uniform(10, 16)), 1), round(float(rng.uniform(4.2, 6.2)), 1), OAK])
        h["extra_trees"] = out
        h["trees"] = {**h.get("trees", {}), "random": False}
        put_grids(h, H, ter)
        for t in out:
            counts[t[4]] += 1
    print("trees:", ", ".join(f"{n} {nm}" for n, nm in zip(counts, ["pine", "oak", "dogwood", "azalea", "spruce", "maple"]) if n))

# ---------------------------------------------------------------- azaleas
# Where the club's azaleas bloom on the Masters broadcasts: beds along the edge of the woods,
# facing the hole.  (hole, y from, y to, side): side "L"/"R" of the hole's centre line, or "B"
# round the back of the green.  No aerial photo shows them (the photos are from summer and
# winter), so these follow the well-known spots rather than mapped plants.
AZ_ZONES = [(13, 170, 520, "L"), (13, None, None, "B"), (12, None, None, "B"), (11, None, None, "B"),
            (10, None, None, "B"), (16, None, None, "B"), (14, None, None, "B"),
]
def do_azaleas():
    from scipy import ndimage
    n = 0
    for hn, y0, y1, side in AZ_ZONES:
        h = spec["holes"][hn - 1]; H, ter = grids(h); rows, cols = ter.shape
        trees = h["extra_trees"]
        woods = np.zeros((rows, cols), bool)
        for t in trees:
            if t[4] != AZALEA:
                r_, c_ = int(t[1] * 2), int(t[0] * 2)
                if 0 <= r_ < rows and 0 <= c_ < cols:
                    woods[r_, c_] = True
        woods = ndimage.binary_dilation(woods, iterations=8) & np.isin(ter, [ROUGH, STRAW])
        open_ = np.isin(ter, [ROUGH, FAIRWAY, FRINGE, GREEN]) & ~woods
        d = ndimage.distance_transform_edt(~open_) / 2           # yards into the woods
        band = woods & (d > 1.5) & (d < 6)
        gc = h["green"]["center"]
        yy, xx = np.mgrid[0:rows, 0:cols] / 2
        if side == "B":
            zone = (np.hypot(xx - gc[0], yy - gc[1]) < 34) & (yy > gc[1] - 6)
        else:
            # the hole's line at this distance: tee -> corners -> green
            pts = [h["tee"]] + h.get("route", []) + [gc]
            cx = np.interp(yy, [p[1] for p in pts], [p[0] for p in pts])
            zone = (yy >= y0) & (yy <= y1) & ((xx < cx) if side == "L" else (xx > cx))
        cand = np.argwhere(band & zone)
        rng.shuffle(cand)
        placed = []
        for r_, c_ in cand:
            x, y = (c_ + 0.5) / 2, (r_ + 0.5) / 2
            if any(math.hypot(x - p[0], y - p[1]) < 2.6 for p in placed[-400:]):
                continue
            placed.append((x, y))
            rad = float(rng.uniform(1.2, 2.1))
            trees.append([round(x, 1), round(y, 1), round(rad * rng.uniform(0.85, 1.1), 1), round(rad, 1), AZALEA])
        n += len(placed)
        print(f"hole {hn}: {len(placed)} azaleas ({side})")
    print("azaleas:", n)

if "trees" in steps:
    do_trees()
if "azaleas" in steps:
    do_azaleas()
if "buildings" in steps:
    do_buildings()
json.dump(spec, open(args.course, "w"), separators=(",", ":"))
