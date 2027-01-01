# Royal Portrush: links bunkers, the way Harry Colt built them.
# The Dunluce has about 60 bunkers, the fewest on the Open rota, and they are not the stacked-sod
# (revetted) pot bunkers of Muirfield or Lytham: Colt's bunkers are sand-faced, with irregular
# shapes and natural, ragged edges, cut into slopes and dunes, and the contours round them gather
# balls in.  The imported course only painted sand on the elevation data (the 10 m model had
# smoothed the hollows away: a median depth of 6 in).  This carves each bunker:
#  - a floor sunk below its rim: a pot (under 40 sq yd) about 1.4 yd, a mid-sized one about
#    1.1 yd, a big one about 0.8 yd
#  - a steep face on the side toward the green (the side you play out over), with the sand
#    flashed up it and a low lip of ground above it; a gentle slope on the side you come in from
#  - the ground round it sloping into it a little for a couple of yards, so it gathers balls
#  - wispy fescue (heather, terrain 9) on the lip above the face where it was rough
# Run once:  python3 tools/royal_portrush/links_bunkers.py courses/royal_portrush.json
import json, sys, os
import numpy as np
from scipy import ndimage
RES = 2
P = sys.argv[1]
src = open(os.path.join(os.path.dirname(__file__), 'realism.py')).read()
ns = {}; exec(src[src.index('def decode'):src.index('rng = ')], {'np': np, 'zlib': __import__('zlib'), 'base64': __import__('base64'), 'RES': RES}, ns)
decode, encode = ns['decode'], ns['encode']
c = json.load(open(P))
if c.get('links_bunkers'): sys.exit('already done')
sstep = lambda a, b, x: (lambda u: u * u * (3 - 2 * u))(np.clip((x - a) / (b - a), 0, 1))
rng = np.random.default_rng(59)
stats = []
for n, h in enumerate(c['holes'], 1):
    z, t = decode(h)
    rows, cols = t.shape
    gx, gy = h['green']['center']
    lab, nb = ndimage.label(t == 3)
    Y, X = np.mgrid[0:rows, 0:cols]; Xc = (X + 0.5) / RES; Yc = (Y + 0.5) / RES
    z0 = z.copy()
    for i in range(1, nb + 1):
        m = lab == i
        area = m.sum() / RES ** 2
        if area < 4 or area > 600: continue     # specks, and big sandy waste ground, left alone
        ys, xs = np.where(m); pad = 12 * RES
        r0, r1, c0, c1 = max(0, ys.min() - pad), min(rows, ys.max() + pad + 1), max(0, xs.min() - pad), min(cols, xs.max() + pad + 1)
        mm = m[r0:r1, c0:c1]; zz = z[r0:r1, c0:c1]; tt = t[r0:r1, c0:c1]
        XX, YY = Xc[r0:r1, c0:c1], Yc[r0:r1, c0:c1]
        cx, cy = XX[mm].mean(), YY[mm].mean()
        ux, uy = gx - cx, gy - cy; L = np.hypot(ux, uy) or 1; ux /= L; uy /= L   # toward the green
        din = ndimage.distance_transform_edt(mm) / RES        # yds in from the edge
        dout = ndimage.distance_transform_edt(~mm) / RES      # yds out from the edge
        ring = (dout > 0) & (dout < 2.5)
        rim = np.median(zz[ring])
        depth = 1.4 if area < 40 else 1.1 if area < 150 else 0.8
        depth *= 0.9 + 0.2 * rng.random()
        # which side of the bunker each cell is on: +1 toward the green (the face), -1 the way in
        side = ((XX - cx) * ux + (YY - cy) * uy) / (np.sqrt(area) / 2 + 1e-6)
        face = sstep(-0.1, 0.5, side)
        wall = 0.5 + (2.6 - 0.5) * (1 - face)                  # yds from the edge to the floor: steep face, gentle entry
        floor = rim - depth                                    # a flat floor, the depth below the rim
        inside = floor + depth * (1 - sstep(0, 1, din / wall))
        zn = np.where(mm, np.minimum(zz, inside), zz)
        # the lip above the face: ground a little raised, the sand flashed up the first half yard
        lipm = (dout > 0) & (dout < 2.2) & (face > 0.5)
        lip = 0.35 * face * (1 - sstep(0.6, 2.2, dout))
        flash = (dout > 0) & (dout <= 0.6) & (face > 0.6) & np.isin(tt, [0, 9, 1])
        zn = np.where(lipm, np.maximum(zn, rim + lip), zn)
        # gathering: a few inches of fall into the bunker over the 2.5 yds round the way in
        gather = (dout > 0) & (dout < 2.5) & (face <= 0.5) & ~np.isin(tt, [2, 4, 5])
        zn = np.where(gather, zn - 0.18 * (1 - dout / 2.5), zn)
        z[r0:r1, c0:c1] = zn
        tt = tt.copy()
        tt[flash] = 3
        # wispy fescue on the lip above the face, where it was rough
        tt[(dout > 0.6) & (dout < 1.8) & (face > 0.6) & (tt == 0)] = 9
        t[r0:r1, c0:c1] = tt
        stats.append((n, area, depth))
    encode(h, z, t)
c['links_bunkers'] = 1
json.dump(c, open(P, 'w'), separators=(',', ':'))
a = np.array([s[1] for s in stats]); dd = np.array([s[2] for s in stats])
print(f"{len(stats)} bunkers carved; area median {np.median(a):.0f} sq yd; depth {dd.min():.2f}-{dd.max():.2f} yd")
