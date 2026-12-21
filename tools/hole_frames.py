"""Hole frames of an imported course, recomputed exactly as tools/import_course.py builds them:
for each hole, how map coordinates (lon/lat) become the hole's own yards (x across, y from
behind the tee toward the green).  Used to place map features (like buildings) on holes.

    from hole_frames import hole_frames
    frames = hole_frames("osm.json", margin=60)   # {hole number: frame}
    x, y = frames[1].to_hole(lon, lat)
"""
import json, math, sys
import numpy as np
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from import_course import LocalFrame, overpass_to_features   # noqa: E402


class HoleFrame:
    def __init__(self, frame, ax, ay, th, xmin, ymin, W, L):
        self.frame, self.ax, self.ay, self.th, self.xmin, self.ymin, self.W, self.L = frame, ax, ay, th, xmin, ymin, W, L

    def to_hole(self, lon, lat):
        lx, ly = self.frame.to_xy(lon, lat)
        dx, dy = np.asarray(lx) - self.ax, np.asarray(ly) - self.ay
        ca, sa = math.cos(self.th), math.sin(self.th)
        return dx * ca - dy * sa - self.xmin, dx * sa + dy * ca - self.ymin


def hole_frames(osm_path, margin=60.0):
    feats = overpass_to_features(json.load(open(osm_path)))
    holes = [(f["properties"], f["geometry"]["coordinates"]) for f in feats
             if f["properties"].get("golf") == "hole" and f["geometry"]["type"] == "LineString"]

    def no(h):
        try:
            return int(str(h[0].get("ref", "99")).split(";")[0])
        except ValueError:
            return 99
    best = {}
    for h in holes:
        n, line = no(h), h[1]
        length = sum(math.dist(line[i], line[i + 1]) for i in range(len(line) - 1))
        if n not in best or length > best[n][0]:
            best[n] = (length, h)
    holes = sorted((b[1] for b in best.values()), key=no)
    allpts = np.array([p for _, line in holes for p in line])
    frame = LocalFrame(allpts[:, 0].mean(), allpts[:, 1].mean())
    out = {}
    for props, line in holes:
        lx, ly = frame.to_xy([p[0] for p in line], [p[1] for p in line])
        ax, ay, bx, by = lx[0], ly[0], lx[-1], ly[-1]
        th = math.atan2(bx - ax, by - ay)
        ca, sa = math.cos(th), math.sin(th)
        dx, dy = np.asarray(lx) - ax, np.asarray(ly) - ay
        hx, hy = dx * ca - dy * sa, dx * sa + dy * ca
        xmin, xmax = hx.min() - margin, hx.max() + margin
        ymin, ymax = -25.0, hy.max() + 55.0
        out[no((props, line))] = HoleFrame(frame, ax, ay, th, xmin, ymin, int(math.ceil(xmax - xmin)), int(math.ceil(ymax - ymin)))
    return out
