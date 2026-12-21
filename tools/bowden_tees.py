"""Sets Bowden's back tees to the Blue tees of the 18Birdies hole maps (6,447 yds): each hole
line's first point (its back tee) is slid along the first leg until the hole measures its Blue
yardage.  Run on the output of tools/bowden_prep.py, then re-import.

usage: python3 tools/bowden_tees.py bowden_fixed.json bowden_blue.json
"""
import json, math, sys
BLUE = [412, 417, 327, 162, 511, 405, 505, 213, 396, 505, 606, 158, 352, 265, 303, 139, 364, 407]
j = json.load(open(sys.argv[1]))
lat0, lon0 = 32.8635, -83.569; k = math.cos(math.radians(lat0))
xy = lambda p: ((p['lon'] - lon0) * 111320 * k * 1.0936, (p['lat'] - lat0) * 110574 * 1.0936)
ll = lambda x, y: {'lat': lat0 + y / 110574 / 1.0936, 'lon': lon0 + x / 111320 / k / 1.0936}
for e in j['elements']:
    t = e.get('tags', {})
    if t.get('golf') != 'hole':
        continue
    n = int(t['ref']); pts = [xy(p) for p in e['geometry']]
    L = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
    d = BLUE[n - 1] - L
    (ax, ay), (bx, by) = pts[0], pts[1]; l = math.dist(pts[0], pts[1])
    d = max(d, -(l - 30))
    e['geometry'][0] = ll(ax + (ax - bx) / l * d, ay + (ay - by) / l * d)
    print(f"hole {n:2d}: {L:4.0f} -> {L + d:4.0f} yds (Blue {BLUE[n - 1]})")
json.dump(j, open(sys.argv[2], 'w'))
