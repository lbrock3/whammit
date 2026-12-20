#!/usr/bin/env python3
"""Build a Just Tap It In course from real-world data.

Inputs
  --geojson  OpenStreetMap golf features: a GeoJSON export from overpass-turbo.eu,
             or the raw JSON from the Overpass API ([out:json] ... out geom;)
             (golf=hole lines with ref/par tags, golf=fairway, green, tee,
             bunker, water_hazard, lateral_water_hazard, rough, natural=wood,
             natural=tree, natural=water ...)
  --dem      optional elevation GeoTIFF, e.g. a USGS 3DEP 1/3 arc-second or
             1 metre DEM tile from apps.nationalmap.gov/downloader
  --utm-zone needed only when the DEM is in UTM metres (1 m 3DEP tiles);
             geographic (degree) DEMs are detected automatically
  --dem-bbox xmin,ymin,xmax,ymax of the DEM in UTM metres, for a TIFF with no
             georeferencing tags (e.g. a 3DEP ImageServer exportImage download)

Output: a single self-contained course JSON (height and terrain grids are
embedded, compressed), ready to drop into the game's courses/ folder and
push to GitHub.

    python3 tools/import_course.py --geojson export.geojson --dem dem.tif \
        --utm-zone 17 --name "My Home Course" --out courses/my_course.json

Needs Python 3 with numpy (and tifffile for --dem):
    pip3 install numpy tifffile
"""

import argparse
import base64
import json
import math
import os
import sys

import numpy as np

import zlib

RES = 2  # grid cells per yard (must match shared/course.js)
ROUGH, FAIRWAY, GREEN, SAND, WATER, TEE, FRINGE, STRAW = range(8)


def point_in_poly(X, Y, poly):
    inside = np.zeros(X.shape, dtype=bool)
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        cond = ((y1 > Y) != (y2 > Y))
        xint = (x2 - x1) * (Y - y1) / ((y2 - y1) or 1e-9) + x1
        inside ^= cond & (X < xint)
    return inside


def box_blur(a, r):
    if r <= 0:
        return a
    out = a
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r + 1, r)
        p = np.pad(out, pad, mode="edge")
        cs = np.cumsum(p, axis=axis, dtype=np.float64)
        n = out.shape[axis]
        out = (cs[2 * r + 1:2 * r + 1 + n] - cs[0:n]) if axis == 0 else (cs[:, 2 * r + 1:2 * r + 1 + n] - cs[:, 0:n])
        out = out / (2 * r + 1)
    return out.astype(np.float32)

YD_PER_M = 1.0936133
M_PER_DEG_LAT = 110574.0

# ---------------------------------------------------------------- geometry

def feature_kind(props):
    g = props.get("golf")
    if g == "hole":
        return "hole"
    if g in ("fairway",):
        return FAIRWAY
    if g == "green":
        return GREEN
    if g == "tee":
        return TEE
    if g == "bunker":
        return SAND
    if g in ("water_hazard", "lateral_water_hazard") or props.get("natural") == "water" \
            or props.get("water") in ("pond", "lake", "river", "stream"):
        return WATER
    if g == "rough":
        return ROUGH
    if props.get("natural") in ("wood", "scrub") or props.get("landuse") == "forest":
        return "wood"
    if props.get("natural") == "tree":
        return "tree"
    if props.get("natural") == "tree_row":
        return "tree_row"
    return None


def rings_of(geom):
    t = geom["type"]
    c = geom["coordinates"]
    if t == "Polygon":
        return [c[0]]
    if t == "MultiPolygon":
        return [p[0] for p in c]
    return []


class LocalFrame:
    """lon/lat <-> local yards around the course centre (equirectangular)."""

    def __init__(self, lon0, lat0):
        self.lon0, self.lat0 = lon0, lat0
        self.kx = math.cos(math.radians(lat0)) * 111320.0 * YD_PER_M
        self.ky = M_PER_DEG_LAT * YD_PER_M

    def to_xy(self, lon, lat):
        return ((np.asarray(lon) - self.lon0) * self.kx, (np.asarray(lat) - self.lat0) * self.ky)

    def to_lonlat(self, x, y):
        return self.lon0 + np.asarray(x) / self.kx, self.lat0 + np.asarray(y) / self.ky


def latlon_to_utm(lat, lon, zone):
    """WGS84 lat/lon (degrees, arrays ok) -> UTM easting/northing (metres), northern hemisphere."""
    a = 6378137.0
    f = 1 / 298.257223563
    k0 = 0.9996
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    lat = np.radians(lat)
    lon = np.radians(lon)
    lon0 = math.radians((zone - 1) * 6 - 180 + 3)
    N = a / np.sqrt(1 - e2 * np.sin(lat) ** 2)
    T = np.tan(lat) ** 2
    C = ep2 * np.cos(lat) ** 2
    A = np.cos(lat) * (lon - lon0)
    M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * lat
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * np.sin(2 * lat)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * np.sin(4 * lat)
             - (35 * e2 ** 3 / 3072) * np.sin(6 * lat))
    east = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000.0
    north = k0 * (M + N * np.tan(lat) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
                                          + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720))
    return east, north


class DEM:
    def __init__(self, path, utm_zone=None, bbox=None):
        import tifffile
        with tifffile.TiffFile(path) as tf:
            page = tf.pages[0]
            self.z = page.asarray().astype(np.float32)
            if self.z.ndim > 2:
                self.z = self.z[..., 0]
            tags = page.tags
            geo = "ModelPixelScaleTag" in tags and "ModelTiepointTag" in tags
            if geo:
                scale = tags["ModelPixelScaleTag"].value
                tie = tags["ModelTiepointTag"].value
        h, w = self.z.shape
        if bbox:                                   # explicit extent wins
            x0, y0, x1, y1 = bbox
            self.sx, self.sy = (x1 - x0) / w, (y1 - y0) / h
            self.x0, self.y0 = x0, y1
        elif geo:
            self.sx, self.sy = scale[0], scale[1]
            self.x0, self.y0 = tie[3] - tie[0] * self.sx, tie[4] + tie[1] * self.sy
        else:
            sys.exit("This TIFF has no georeferencing: pass --dem-bbox xmin,ymin,xmax,ymax (UTM metres).")
        self.geographic = self.sx < 0.01
        if not self.geographic and utm_zone is None:
            sys.exit("This DEM is in projected metres: pass --utm-zone (Georgia is 17).")
        self.zone = utm_zone
        nod = (self.z < -1000) | ~np.isfinite(self.z)
        if nod.any():
            self.z[nod] = np.nanmedian(self.z[~nod])

    def sample(self, lon, lat):
        if self.geographic:
            X, Y = lon, lat
        else:
            X, Y = latlon_to_utm(lat, lon, self.zone)
        c = (np.asarray(X) - self.x0) / self.sx - 0.5
        r = (self.y0 - np.asarray(Y)) / self.sy - 0.5
        h, w = self.z.shape
        c = np.clip(c, 0, w - 1.001)
        r = np.clip(r, 0, h - 1.001)
        c0, r0 = c.astype(int), r.astype(int)
        tx, ty = c - c0, r - r0
        z = self.z
        top = z[r0, c0] * (1 - tx) + z[r0, c0 + 1] * tx
        bot = z[r0 + 1, c0] * (1 - tx) + z[r0 + 1, c0 + 1] * tx
        return (top * (1 - ty) + bot * ty) * YD_PER_M


class Canopy:
    """Tree canopy from a 4-band (R, G, B, near-infrared) aerial photo such as USDA NAIP:
    leaves are bright in infrared and darker than turf in visible light."""
    def __init__(self, path, utm_zone, bbox, fairways=None):
        import tifffile
        from scipy import ndimage
        a = tifffile.imread(path).astype(np.float32)
        if a.ndim != 3 or a.shape[2] < 4:
            sys.exit("--canopy needs a 4-band image (red, green, blue, near-infrared).")
        h, w = a.shape[:2]
        x0, y0, x1, y1 = bbox
        self.sx, self.sy, self.x0, self.y0, self.zone = (x1 - x0) / w, (y1 - y0) / h, x0, y1, utm_zone
        r, g, b, nir = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
        ndvi = (nir - r) / (nir + r + 1e-6)
        br = (r + g + b) / 3
        if fairways:
            # photos differ in exposure and season: judge trees against this photo's own fairways.
            # Trees are darker than mown turf and much more textured.
            fw = np.zeros((h, w), bool)
            for ring in fairways:
                X, Y = latlon_to_utm(np.array([p[1] for p in ring]), np.array([p[0] for p in ring]), utm_zone)
                cs, rs = (X - x0) / self.sx, (y1 - Y) / self.sy
                rr, cc = np.mgrid[max(0, int(rs.min())):min(h, int(rs.max()) + 1), max(0, int(cs.min())):min(w, int(cs.max()) + 1)]
                if rr.size:
                    fw[rr, cc] |= point_in_poly(cc + 0.5, rr + 0.5, list(zip(cs, rs)))
            mean = ndimage.uniform_filter(br, 5)
            tex = np.sqrt(np.maximum(ndimage.uniform_filter(br * br, 5) - mean * mean, 0))
            tex = ndimage.uniform_filter(tex, 7)
            b10, t50 = np.percentile(br[fw], 10), np.percentile(tex[fw], 50)
            m = (ndvi > 0.12) & (br < b10 - 6) & ((tex > t50 * 1.6) | (br < b10 - 30))
        else:
            m = (ndvi > 0.15) & (br < 115)
        m = ndimage.binary_opening(m, np.ones((3, 3), bool))
        m = ndimage.binary_closing(m, np.ones((5, 5), bool))
        self.m = m

    def sample(self, lon, lat):
        X, Y = latlon_to_utm(lat, lon, self.zone)
        h, w = self.m.shape
        c = np.clip(((np.asarray(X) - self.x0) / self.sx).astype(int), 0, w - 1)
        r = np.clip(((self.y0 - np.asarray(Y)) / self.sy).astype(int), 0, h - 1)
        return self.m[r, c]


def canopy_trees(C, ter, tee, rng, oaks=0.25, clear=0.0, aim=None):
    """Turn a canopy mask on a hole's grid into trees: lone trees and small clumps where they
    really stand, woods filled with trees (on pine straw where they're mostly pines).
    oaks: share of hardwoods.  clear: yards kept between crowns and mown grass, and with aim
    (the green) a clear lane straight off the tee."""
    from scipy import ndimage
    C = C & ((ter == ROUGH) | (ter == STRAW))
    if clear > 0:
        C = ndimage.binary_erosion(C, np.ones((3, 3), bool))      # photo crowns + shadows run large
    lab, n = ndimage.label(C, np.ones((3, 3), bool))
    out = []
    if not n:
        return out
    idx = np.arange(1, n + 1)
    areas = ndimage.sum(C, lab, idx) / (RES * RES)                # square yards
    cents = ndimage.center_of_mass(C, lab, idx)
    for k, area, (cy, cx) in zip(idx, areas, cents):
        if area < 3:
            continue
        x, y = (cx + 0.5) / RES, (cy + 0.5) / RES
        if area < 110:                                             # one tree
            if math.hypot(x - tee[0], y - tee[1]) < 10:
                continue
            rad = float(np.clip(math.sqrt(area / math.pi), 1.8, 6.0))
            oak = rng.random() < oaks if oaks > 0.5 else (rad > 3.6 and rng.random() < 0.7)
            th = 10 + 6 * rng.random() if oak else 16 + 11 * rng.random()
            out.append([round(x, 1), round(y, 1), round(th, 1), round(rad if oak else min(rad, 3.6), 1), 1 if oak else 0])
            continue
        ys, xs = np.nonzero(lab == k)
        if area > 1200 and oaks < 0.5:
            ter[ys, xs] = STRAW
        y0, y1, x0, x1 = ys.min() / RES, ys.max() / RES, xs.min() / RES, xs.max() / RES
        for yy in np.arange(y0 + 3, y1, 6.0):
            for xx in np.arange(x0 + 3, x1, 6.0):
                jx, jy = xx + rng.uniform(-2.5, 2.5), yy + rng.uniform(-2.5, 2.5)
                r_, c_ = int(jy * RES), int(jx * RES)
                if not (0 <= r_ < lab.shape[0] and 0 <= c_ < lab.shape[1]) or lab[r_, c_] != k:
                    continue
                if math.hypot(jx - tee[0], jy - tee[1]) < 10:
                    continue
                oak = rng.random() < oaks
                th = 10 + 6 * rng.random() if oak else 16 + 11 * rng.random()
                rad = 4.0 + 2 * rng.random() if oak else 2.6 + rng.random()
                out.append([round(float(jx), 1), round(float(jy), 1), round(th, 1), round(rad, 1), 1 if oak else 0])
    if clear > 0:
        short = (ter == FAIRWAY) | (ter == TEE) | (ter == GREEN) | (ter == FRINGE)
        dist = ndimage.distance_transform_edt(~short) / RES
        keep = []
        ux, uy = (aim[0] - tee[0], aim[1] - tee[1]) if aim else (0, 1)
        un = math.hypot(ux, uy) or 1
        ux, uy = ux / un, uy / un
        for t in out:
            r_, c_ = min(int(t[1] * RES), ter.shape[0] - 1), min(int(t[0] * RES), ter.shape[1] - 1)
            if dist[r_, c_] < clear + t[3] * 0.5:
                continue
            dx, dy = t[0] - tee[0], t[1] - tee[1]
            along, lat = dx * ux + dy * uy, abs(dx * uy - dy * ux)
            if aim and 0 < along < 45 and lat < 12:
                continue
            keep.append(t)
        out = keep
    return out


def tame_greens(H, ter, max_tilt=0.025, p90_target=0.035, p99_target=0.065, smooth=2.0, mean_target=0.0, detail=1.0):
    """Lidar greens carry small bumps and steep collar banks: smooth each green,
    then scale its contours (and overall tilt) down only as far as needed so the
    slopes are puttable.  Heights are in yards on the RES grid."""
    try:
        from scipy import ndimage
    except ImportError:
        print("  (scipy not installed: greens left as measured)")
        return H
    gm = ter == GREEN
    lab, n = ndimage.label(gm)
    out = H.copy()
    rows, cols = H.shape
    Hs = box_blur(H, max(1, int(round(smooth * RES))))          # ~2 yd smoothing by default
    for k in range(1, n + 1):
        m = lab == k
        if m.sum() < 40 * RES * RES:                             # tiny fragments: leave
            continue
        ys, xs = np.nonzero(m)
        r0, r1 = max(0, ys.min() - 6 * RES), min(rows, ys.max() + 6 * RES + 1)
        c0, c1 = max(0, xs.min() - 6 * RES), min(cols, xs.max() + 6 * RES + 1)
        mm = m[r0:r1, c0:c1]
        hs = Hs[r0:r1, c0:c1]
        yy, xx = np.mgrid[r0:r1, c0:c1] / RES                    # yards
        xc, yc = xx[mm].mean(), yy[mm].mean()
        A = np.c_[xx[mm] - xc, yy[mm] - yc, np.ones(mm.sum())]
        a, b, c = np.linalg.lstsq(A, hs[mm], rcond=None)[0]
        plane = c + a * (xx - xc) + b * (yy - yc)
        dev = hs - plane
        tilt = min(1.0, max_tilt / max(math.hypot(a, b), 1e-6))
        best = None
        if mean_target > 0:
            # keep the green's real shape (tiers, ridges, false fronts) and scale the whole
            # surface so its average slope matches the target
            if detail < 1.0:
                # keep the big shapes (tiers, ridges, false fronts: several yards across) and
                # quiet the small bumps
                low = box_blur(hs, 4 * RES)
                hs = low + detail * (hs - low)
            core = mm & (box_blur(mm.astype(np.float32), RES) > 0.99)   # leave out the collar bank
            gy, gx = np.gradient(hs, 1.0 / RES)
            mean_s = float(np.hypot(gx, gy)[core if core.sum() > 20 else mm].mean())
            f = min(1.0, mean_target / max(mean_s, 1e-6))
            hmean = float(hs[mm].mean())
            hn = hmean + f * (hs - hmean)
            gy, gx = np.gradient(hn, 1.0 / RES)
            sl = np.hypot(gx, gy)[mm]
            best = (hn, f, np.percentile(sl, 90), np.percentile(sl, 99))
            tilt = f
        for kk in (() if best else (1.0, 0.85, 0.7, 0.6, 0.5, 0.42, 0.35, 0.28, 0.22, 0.17, 0.13, 0.1)):
            hn = c + tilt * (plane - c) + kk * dev
            gy, gx = np.gradient(hn, 1.0 / RES)
            s = np.hypot(gx, gy)[mm]
            best = (hn, kk, np.percentile(s, 90), np.percentile(s, 99))
            if best[2] <= p90_target and best[3] <= p99_target:
                break
        hn = best[0]
        # feather the new surface into the surroundings over ~2 yards outside the green
        w = np.clip(box_blur(mm.astype(np.float32), 2 * RES) * 2.0, 0, 1)
        w[mm] = 1.0
        out[r0:r1, c0:c1] = out[r0:r1, c0:c1] * (1 - w) + hn * w
        print(f"    green {k}: tilt x{tilt:.2f}, contours x{best[1]:.2f} -> slope p90 {best[2] * 100:.1f}%  p99 {best[3] * 100:.1f}%")
    return out


def packed(arr):
    """zlib-compress a numpy array (row 0 = tee end) and base64 it."""
    return base64.b64encode(zlib.compress(np.ascontiguousarray(arr).tobytes(), 9)).decode()


# ---------------------------------------------------------------- main

AREA_TAGS = ("golf", "natural", "landuse", "water", "leisure")


def _stitch(segments):
    """Join way segments (lists of [lon, lat]) end to end into closed rings."""
    segs = [s[:] for s in segments if len(s) > 1]
    rings = []
    while segs:
        ring = segs.pop(0)
        changed = True
        while ring[0] != ring[-1] and changed:
            changed = False
            for i, s in enumerate(segs):
                if s[0] == ring[-1]: ring += s[1:]
                elif s[-1] == ring[-1]: ring += s[::-1][1:]
                elif s[-1] == ring[0]: ring = s[:-1] + ring
                elif s[0] == ring[0]: ring = s[::-1][:-1] + ring
                else: continue
                segs.pop(i); changed = True; break
        if len(ring) >= 4:
            rings.append(ring)
    return rings


def overpass_to_features(data):
    """Raw Overpass API JSON (out geom) -> GeoJSON-like features."""
    feats = []
    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        if el["type"] == "node":
            feats.append({"properties": tags, "geometry": {"type": "Point", "coordinates": [el["lon"], el["lat"]]}})
        elif el["type"] == "way" and el.get("geometry"):
            pts = [[g["lon"], g["lat"]] for g in el["geometry"] if g]
            closed = len(pts) > 3 and pts[0] == pts[-1]
            is_line = tags.get("golf") == "hole" or "waterway" in tags or tags.get("natural") == "tree_row"
            geom = {"type": "Polygon", "coordinates": [pts]} if closed and not is_line else {"type": "LineString", "coordinates": pts}
            feats.append({"properties": tags, "geometry": geom})
        elif el["type"] == "relation" and tags.get("type") == "multipolygon":
            outers = [[[g["lon"], g["lat"]] for g in m.get("geometry") or [] if g]
                      for m in el.get("members", []) if m.get("role") in ("outer", "") and m.get("type") == "way"]
            rings = _stitch(outers)
            if rings:
                feats.append({"properties": tags, "geometry": {"type": "MultiPolygon", "coordinates": [[r] for r in rings]}})
    return feats


def build(args):
    with open(args.geojson) as f:
        gj = json.load(f)
    feats = gj["features"] if "features" in gj else overpass_to_features(gj)
    holes = []
    areas = []
    trees = []
    pins_osm = []  # golf=pin points: (ref, [lon, lat])
    creeks = []   # streams mapped as lines: (half-width in yards, [[lon, lat], ...])
    for ft in feats:
        props = ft.get("properties", {}) or {}
        props = {**props, **(props.get("tags") or {})}
        kind = feature_kind(props)
        geom = ft.get("geometry") or {}
        if kind == "hole" and geom.get("type") == "LineString":
            holes.append((props, geom["coordinates"]))
        elif kind in (FAIRWAY, GREEN, TEE, SAND, WATER, ROUGH, "wood"):
            for ring in rings_of(geom):
                areas.append((kind, ring))
        elif props.get("golf") == "pin" and geom.get("type") == "Point":
            pins_osm.append((str(props.get("ref", "")), geom["coordinates"]))
        elif kind == "tree" and geom.get("type") == "Point":
            trees.append(geom["coordinates"])
        elif kind == "tree_row" and geom.get("type") == "LineString":
            trees.extend(geom["coordinates"])
        elif props.get("waterway") in ("stream", "river", "ditch", "drain", "canal") and geom.get("type") == "LineString":
            half = {"river": 6.0, "canal": 5.0, "stream": 2.2}.get(props["waterway"], 1.2)
            creeks.append((half, geom["coordinates"]))
    if not holes:
        sys.exit("No golf=hole lines found. In overpass-turbo, include ways with golf=hole.")

    def hole_no(h):
        try:
            return int(str(h[0].get("ref", "99")).split(";")[0])
        except ValueError:
            return 99
    # the same hole number twice (e.g. a par-3 course next door): keep the longest line for each number
    best = {}
    for h in holes:
        n_, line = hole_no(h), h[1]
        length = sum(math.dist(line[i], line[i + 1]) for i in range(len(line) - 1))
        if n_ not in best or length > best[n_][0]:
            best[n_] = (length, h)
    if len(best) < len(holes):
        print(f"note: {len(holes) - len(best)} extra hole lines with repeated numbers skipped (kept the longest of each)")
    holes = [b[1] for b in best.values()]
    holes.sort(key=hole_no)

    allpts = np.array([p for _, line in holes for p in line])
    frame = LocalFrame(allpts[:, 0].mean(), allpts[:, 1].mean())
    bbox = [float(v) for v in args.dem_bbox.split(",")] if args.dem_bbox else None
    dem = DEM(args.dem, args.utm_zone, bbox) if args.dem else None
    canopy = None
    if args.canopy:
        cb = [float(v) for v in (args.canopy_bbox or args.dem_bbox).split(",")]
        canopy = Canopy(args.canopy, args.utm_zone, cb,
                        [ring for k, ring in areas if k == FAIRWAY] if args.canopy_auto else None)

    out_holes = []
    for props, line in holes:
        n = hole_no((props, line))
        lx, ly = frame.to_xy([p[0] for p in line], [p[1] for p in line])
        ax, ay, bx, by = lx[0], ly[0], lx[-1], ly[-1]
        th = math.atan2(bx - ax, by - ay)          # bearing of tee -> green
        ca, sa = math.cos(th), math.sin(th)

        def to_hole(x, y):                          # local yards -> hole frame
            dx, dy = np.asarray(x) - ax, np.asarray(y) - ay
            return dx * ca - dy * sa, dx * sa + dy * ca

        hx, hy = to_hole(lx, ly)
        pad = args.margin
        xmin, xmax = hx.min() - pad, hx.max() + pad
        ymin, ymax = -25.0, hy.max() + 55.0
        W = int(math.ceil(xmax - xmin))
        L = int(math.ceil(ymax - ymin))

        def frame_pts(x, y):
            u, v = to_hole(x, y)
            return u - xmin, v - ymin

        rows, cols = L * RES, W * RES
        gx = (np.arange(cols) + 0.5) / RES
        gy = (np.arange(rows) + 0.5) / RES
        X, Y = np.meshgrid(gx, gy)
        ter = np.full((rows, cols), ROUGH, dtype=np.uint8)
        wood = np.zeros((rows, cols), dtype=bool)
        greens = []
        order = {ROUGH: 0, "wood": 1, FAIRWAY: 2, TEE: 3, GREEN: 4, SAND: 5, WATER: 6}
        for kind, ring in sorted(areas, key=lambda a: order[a[0]]):
            rx, ry = frame_pts(*frame.to_xy([p[0] for p in ring], [p[1] for p in ring]))
            if rx.max() < 0 or rx.min() > W or ry.max() < 0 or ry.min() > L:
                continue
            m = point_in_poly(X, Y, list(zip(rx, ry)))
            if kind == "wood":
                if canopy is None:          # the aerial photo's canopy replaces mapped woods
                    wood |= m
            else:
                ter[m] = kind
            if kind == GREEN:
                greens.append((rx, ry))
        ter[wood & (ter == ROUGH)] = STRAW
        # creeks mapped as lines become a strip of water
        for half, line in creeks:
            cx, cy = frame_pts(*frame.to_xy([p[0] for p in line], [p[1] for p in line]))
            for i in range(len(cx) - 1):
                x1, y1, x2, y2 = cx[i], cy[i], cx[i + 1], cy[i + 1]
                if max(x1, x2) < -half or min(x1, x2) > W + half or max(y1, y2) < -half or min(y1, y2) > L + half:
                    continue
                ca_ = max(0, int((min(x1, x2) - half) * RES)); cb_ = min(cols, int((max(x1, x2) + half) * RES) + 1)
                ra_ = max(0, int((min(y1, y2) - half) * RES)); rb_ = min(rows, int((max(y1, y2) + half) * RES) + 1)
                if ca_ >= cb_ or ra_ >= rb_:
                    continue
                sx, sy = X[ra_:rb_, ca_:cb_], Y[ra_:rb_, ca_:cb_]
                dx, dy = x2 - x1, y2 - y1
                t = np.clip(((sx - x1) * dx + (sy - y1) * dy) / max(dx * dx + dy * dy, 1e-9), 0, 1)
                d = np.hypot(sx - (x1 + t * dx), sy - (y1 + t * dy))
                ter[ra_:rb_, ca_:cb_][d < half] = WATER

        # tee and green positions
        tee_x, tee_y = frame_pts(ax, ay)
        if ter[int(tee_y * RES), int(tee_x * RES)] != TEE:  # no mapped tee box: stamp one
            ter[(np.abs(X - tee_x) < 5) & (np.abs(Y - tee_y) < 4)] = TEE
        end_x, end_y = frame_pts(bx, by)
        if greens:
            g = min(greens, key=lambda g: math.hypot(g[0].mean() - end_x, g[1].mean() - end_y))
            gcx, gcy = float(g[0].mean()), float(g[1].mean())
            grx = max(6.0, float(g[0].max() - g[0].min()) * 0.4)
            gry = max(6.0, float(g[1].max() - g[1].min()) * 0.4)
        else:
            gcx, gcy, grx, gry = end_x, end_y, 12.0, 14.0
            m = ((X - gcx) / grx) ** 2 + ((Y - gcy) / gry) ** 2 < 1
            ter[m] = GREEN

        # heights
        if dem is not None:
            # hole frame -> local yards -> lon/lat
            u = X + xmin
            v = Y + ymin
            wx = ax + u * ca + v * sa
            wy = ay - u * sa + v * ca
            lon, lat = frame.to_lonlat(wx, wy)
            H = dem.sample(lon, lat).astype(np.float32)
            H = box_blur(H, 1)
            if not args.raw_greens:
                H = tame_greens(H, ter, args.green_tilt, args.green_p90, args.green_p99, args.green_smooth, args.green_mean, args.green_detail)
        else:
            H = np.zeros((rows, cols), dtype=np.float32)
        H -= H.min()
        hi = max(float(H.max()), 1.0)
        q = np.round(H / hi * 65535).astype(np.int64)
        # store differences along each row: smooth ground compresses far better
        dq = np.diff(q, axis=1, prepend=0).astype(np.int64) % 65536
        q = dq.astype("<u2")

        # trees from OSM points, plus a scattering inside mapped woods
        extra = []
        for lon_, lat_ in (trees if canopy is None else []):   # the photo already has these trees
            tx_, ty_ = frame_pts(*frame.to_xy(lon_, lat_))
            if 1 < tx_ < W - 1 and 1 < ty_ < L - 1:
                extra.append([round(float(tx_), 1), round(float(ty_), 1), 20.0, 3.2])
        rng = np.random.default_rng(n)
        if canopy is not None and dem is not None:
            extra += canopy_trees(canopy.sample(lon, lat), ter, (tee_x, tee_y), rng, args.canopy_oaks,
                                  args.canopy_clear, (end_x, end_y) if args.canopy_clear > 0 else None)
        if wood.any():
            for y in np.arange(3, L, 7.0):
                for x in np.arange(3, W, 7.0):
                    jx, jy = x + rng.uniform(-3, 3), y + rng.uniform(-3, 3)
                    if 0 < jx < W and 0 < jy < L and wood[int(jy * RES), int(jx * RES)] \
                            and ter[int(jy * RES), int(jx * RES)] == STRAW:
                        extra.append([round(float(jx), 1), round(float(jy), 1),
                                      round(float(rng.uniform(17, 27)), 1), round(float(rng.uniform(2.6, 3.6)), 1)])

        # hole length along the mapped line (follows doglegs), in yards
        yardage = int(round(sum(math.hypot(lx[i + 1] - lx[i], ly[i + 1] - ly[i]) for i in range(len(lx) - 1))))
        # pins: the mapped pin for this hole if there is one, plus three more spread over the green
        gmask = (ter == GREEN) & (((X - gcx) / (grx * 1.8)) ** 2 + ((Y - gcy) / (gry * 1.8)) ** 2 < 1)
        inner = gmask & (box_blur(gmask.astype(np.float32), 3 * RES) > 0.97)   # at least ~3 yds from the edge
        pins = []
        cands = [p for r, p in pins_osm if r == str(n)]
        if cands:
            best_p = min(cands, key=lambda p: math.hypot(*(np.subtract(frame_pts(*frame.to_xy(p[0], p[1])), (gcx, gcy)))))
            px_, py_ = frame_pts(*frame.to_xy(best_p[0], best_p[1]))
            if 0 <= px_ < W and 0 <= py_ < L and gmask[int(py_ * RES), int(px_ * RES)]:
                pins.append([round(float(px_), 1), round(float(py_), 1)])
        if args.pin_max_slope:
            # hole locations only where a ball can stop: cut on the flatter parts of the green
            gy_, gx_ = np.gradient(H, 1.0 / RES)
            flat = np.hypot(gx_, gy_) <= args.pin_max_slope
            flat = box_blur(flat.astype(np.float32), RES) > 0.99          # flat for about a yard around
            if pins and not flat[int(pins[0][1] * RES), int(pins[0][0] * RES)]:
                pins = []
            if (inner & flat).sum() > 20:
                inner = inner & flat
        ys, xs = np.nonzero(inner if inner.sum() > 20 else gmask)
        prng = np.random.default_rng(100 + n)
        for _ in range(400):
            if len(pins) >= 4 or not len(xs):
                break
            k = prng.integers(len(xs))
            p = [round(float((xs[k] + 0.5) / RES), 1), round(float((ys[k] + 0.5) / RES), 1)]
            if all(math.hypot(p[0] - q[0], p[1] - q[1]) > 7 for q in pins):
                pins.append(p)

        par = int(props.get("par", 4) or 4)
        # dogleg corners along the hole's line (not the tee or the green end), for aiming
        rx_, ry_ = frame_pts(lx, ly)
        route = [[round(float(rx_[i]), 1), round(float(ry_[i]), 1)] for i in range(1, len(lx) - 1)]
        out_holes.append({
            "yardage": yardage,
            "route": route,
            "pins": pins,
            "name": props.get("name", ""),
            "par": par,
            "width": W,
            "length": L,
            "tee": [round(float(tee_x), 1), round(float(tee_y), 1)],
            "green": {"center": [round(gcx, 1), round(gcy, 1)], "rx": round(grx, 1), "ry": round(gry, 1)},
            "height_u16_z": packed(q),
            "height_delta": True,
            "terrain_u8_z": packed(ter.astype(np.uint8)),
            "height_range": [0, round(hi, 3)],
            "extra_trees": extra,
            # mapped woods/trees are always used; extra trees fill unmapped deep rough
            "trees": {"random": not (args.mapped_trees_only or canopy is not None), "clearance": args.clearance},
        })
        print(f"hole {n:2d}: par {par}  {W}x{L} yds  relief {hi * 3:.0f} ft  trees {len(extra)}")

    course = {"name": args.name, "seed": 1, "source": "OpenStreetMap contributors (ODbL); USGS 3DEP (public domain)",
              "holes": out_holes}
    with open(args.out, "w") as f:
        json.dump(course, f)
    print(f"wrote {args.out}  ({os.path.getsize(args.out) / 1e6:.1f} MB, {len(out_holes)} holes)")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--geojson", required=True)
    ap.add_argument("--dem")
    ap.add_argument("--utm-zone", type=int)
    ap.add_argument("--dem-bbox", help="xmin,ymin,xmax,ymax of the DEM in UTM metres (for TIFFs without geo tags)")
    ap.add_argument("--name", default="Imported Course")
    ap.add_argument("--out", required=True)
    ap.add_argument("--margin", type=float, default=60.0, help="yards of land either side of the hole")
    ap.add_argument("--clearance", type=float, default=14.0,
                    help="yards kept clear of generated trees around fairways and greens")
    ap.add_argument("--raw-greens", action="store_true",
                    help="keep green heights exactly as measured (lidar greens are usually too bumpy to putt)")
    ap.add_argument("--canopy", help="4-band aerial photo (USDA NAIP: red, green, blue, infrared) covering the "
                    "same box as the DEM: trees go where the real ones are, instead of random ones")
    ap.add_argument("--canopy-bbox", help="xmin,ymin,xmax,ymax of the --canopy image in UTM metres (default: --dem-bbox)")
    ap.add_argument("--green-tilt", type=float, default=0.025, help="cap on a green's overall tilt (default 2.5%%)")
    ap.add_argument("--green-p90", type=float, default=0.035, help="90th-percentile slope a green is scaled to (default 3.5%%)")
    ap.add_argument("--green-p99", type=float, default=0.065, help="99th-percentile slope a green is scaled to (default 6.5%%)")
    ap.add_argument("--green-smooth", type=float, default=2.0, help="yards of smoothing before taming (default 2)")
    ap.add_argument("--green-mean", type=float, default=0.0,
                    help="instead of capping slopes, keep each green's real shape and scale it to this average slope (e.g. 0.026)")
    ap.add_argument("--green-detail", type=float, default=1.0,
                    help="with --green-mean: how much of the small bumps (under ~4 yd) to keep (e.g. 0.4)")
    ap.add_argument("--pin-max-slope", type=float, default=0.0, help="only cut holes where the green is flatter than this (e.g. 0.03)")
    ap.add_argument("--canopy-oaks", type=float, default=0.25,
                    help="share of hardwoods in the photo's woods (0.25 = mostly pines; 0.85 for an oak/maple course)")
    ap.add_argument("--canopy-clear", type=float, default=0.0,
                    help="yards kept between tree crowns and mown grass, plus a clear lane off each tee")
    ap.add_argument("--canopy-auto", action="store_true",
                    help="judge trees against this photo's own fairways (for darker or greener photos)")
    ap.add_argument("--mapped-trees-only", action="store_true",
                    help="don't generate trees in unmapped rough")
    args = ap.parse_args()
    build(args)


if __name__ == "__main__":
    main()
