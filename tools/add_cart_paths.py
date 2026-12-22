"""Lays a course's cart paths into its holes as the Cart path surface (free relief).
Paths come from OpenStreetMap ways (golf=cartpath, or highway=... with golf_cart=yes/designated),
or from a GeoJSON of LineStrings (traced paths).  A path is about 2.6 yds wide (an 8 ft path) and
is laid over rough, pine straw and fairway, never over greens, tees, bunkers or water.
usage: python3 tools/add_cart_paths.py course.json FRAMES.json PATHS.json [--width 2.6] [--geojson-frames]
  FRAMES.json: the layout the course was imported from (fixes each hole's frame)
  PATHS.json:  Overpass JSON (out geom) or a GeoJSON FeatureCollection of LineStrings"""
import json, sys, math, zlib, base64, argparse
import numpy as np, cv2
sys.path.insert(0, __file__.rsplit("/", 1)[0])
import hole_frames as HF

ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW, CART = range(9)
RES = 2
ap = argparse.ArgumentParser(); ap.add_argument("course"); ap.add_argument("frames"); ap.add_argument("paths")
ap.add_argument("--width", type=float, default=2.6); ap.add_argument("--geojson-frames", action="store_true")
ap.add_argument("--out")
a = ap.parse_args()
spec = json.load(open(a.course))
if a.geojson_frames:
    HF.overpass_to_features = lambda j: j["features"]
frames = HF.hole_frames(a.frames)
P = json.load(open(a.paths))
lines = []
if "features" in P:
    for f in P["features"]:
        g = f["geometry"]
        if g["type"] == "LineString": lines.append(g["coordinates"])
else:
    for e in P["elements"]:
        t = e.get("tags", {})
        cart = t.get("golf") == "cartpath" or t.get("golf_cart") in ("yes", "designated")
        if e["type"] == "way" and cart and e.get("geometry"):
            lines.append([[q["lon"], q["lat"]] for q in e["geometry"]])
print(len(lines), "paths")
tot = 0
for hn, f in frames.items():
    h = spec["holes"][hn - 1]
    rows, cols = h["length"] * RES, h["width"] * RES
    ter = np.frombuffer(zlib.decompress(base64.b64decode(h["terrain_u8_z"])), dtype=np.uint8).reshape(rows, cols).copy()
    ter[ter == CART] = ROUGH            # re-laying: start clean
    m = np.zeros((rows, cols), np.uint8)
    for ln in lines:
        x, y = f.to_hole(np.array([p[0] for p in ln]), np.array([p[1] for p in ln]))
        x, y = np.asarray(x), np.asarray(y)
        if x.max() < -5 or x.min() > h["width"] + 5 or y.max() < -5 or y.min() > h["length"] + 5:
            continue
        pts = np.c_[x * RES, y * RES].astype(np.int32)
        cv2.polylines(m, [pts], False, 1, thickness=max(2, int(round(a.width * RES))))
    lay = (m > 0) & np.isin(ter, [ROUGH, STRAW, FAIRWAY])
    ter[lay] = CART
    n = int(lay.sum())
    if n:
        h["terrain_u8_z"] = base64.b64encode(zlib.compress(ter.tobytes(), 9)).decode()
        keep = []
        for tr in h.get("extra_trees", []):
            r_, c_ = int(tr[1] * RES), int(tr[0] * RES)
            if 0 <= r_ < rows and 0 <= c_ < cols and lay[max(0, r_ - 1):r_ + 2, max(0, c_ - 1):c_ + 2].any():
                continue
            keep.append(tr)
        h["extra_trees"] = keep
    tot += n
    print(f"hole {hn:2d}: {n / RES / RES:.0f} sq yd of cart path")
json.dump(spec, open(a.out or a.course, "w"), separators=(",", ":"))
print("total", round(tot / RES / RES), "sq yd")
