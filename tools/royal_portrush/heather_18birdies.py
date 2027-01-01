# Royal Portrush: where the heather (deep rough) is, read off the 18Birdies hole maps.
# Each screenshot shows a hole on Google's aerial photo, turned so the tee (the ball icon) is at
# the bottom and the green (a white dot) straight above it.  The photo is placed on the game's
# hole from those two points, then nudged (turn, scale, shift) until its fairways and greens line
# up with the game's.  Every rough or heather cell the photo covers then becomes heather where the
# photo shows brown, un-mown grass and mown rough where it shows green grass, the threshold set per
# hole halfway-ish between the hole's own fairways and its deep rough.
#   python3 tools/royal_portrush/heather_18birdies.py courses/royal_portrush.json SHOTS_DIR
import json, sys, os, glob
import numpy as np, cv2
from scipy import ndimage
sys.path.insert(0, os.path.dirname(__file__))
RES = 2
P, D = sys.argv[1], sys.argv[2]
src = open(os.path.join(os.path.dirname(__file__), 'realism.py')).read()
ns = {}; exec(src[src.index('def decode'):src.index('rng = ')], {'np': np, 'zlib': __import__('zlib'), 'base64': __import__('base64'), 'RES': RES}, ns)
decode, encode = ns['decode'], ns['encode']
# screenshot file -> hole, and the tee / green marker pixels (1320x2868 screens).  The 2nd and 7th
# are long enough that the tee or green is off the screen: there they come from the two aim
# circles and the yardages 18Birdies prints between them (about 4 px a yard).
SHOTS = {
 1: ('b5745fd6', (657, 2300), (659, 631)),  2: ('be0a2691', (654, 2625), (658, 402)),
 3: ('251000d2', (657, 2290), (659, 737)),  4: ('79e19e3f', (658, 2519), (659, 508)),
 5: ('b3cd4eee', (657, 2290), (659, 737)),  6: ('0803ca58', (657, 2290), (659, 737)),
 7: ('7a186d8e', (659, 2748), (659, 292)),  8: ('4606ad6a', (658, 2348), (659, 679)),
 9: ('fb52ba0b', (657, 2356), (659, 671)), 10: ('127777b5', (658, 2362), (659, 665)),
11: ('f2f48d53', (657, 2442), (659, 585)), 12: ('580eca79', (657, 2537), (659, 490)),
13: ('8e81fc71', (657, 2290), (659, 737)), 14: ('4858fbd0', (658, 2446), (659, 581)),
15: ('e0714708', (658, 2296), (659, 730)), 16: ('ab2d4aa6', (657, 2290), (659, 737)),
17: ('03bb75f5', (658, 2329), (659, 698)), 18: ('c386c1d7', (657, 2400), (659, 627)),
}
c = json.load(open(P))
def shot(f):
    im = cv2.imread(f)
    if im is None:
        from PIL import Image, ImageOps
        im = np.array(ImageOps.exif_transpose(Image.open(f)).convert('RGB'))[:, :, ::-1].copy()
    return im
report = []
for n, h in enumerate(c['holes'], 1):
    key, ts, gs = SHOTS[n]
    fs = glob.glob(os.path.join(D, key + '*'))
    im = shot(fs[0]).astype(np.float32)
    Hs, Ws = im.shape[:2]
    Bc, Gc, Rc = im[..., 0], im[..., 1], im[..., 2]
    gn = cv2.blur(Gc - Rc, (21, 21))   # greenness: mown grass is greener than red; heather is brown (and G-R ignores the app's blue tint over the sea)
    # what the photo can't show: the app's buttons, labels, the hole line and the status bar
    u8 = im.astype(np.uint8)
    ui = ((u8.min(axis=2) > 200) & (u8.max(axis=2) - u8.min(axis=2) < 30)) | ((u8.max(axis=2) < 70) & (u8.max(axis=2) - u8.min(axis=2) < 12))
    ui = cv2.dilate(ui.astype(np.uint8), np.ones((31, 31), np.uint8)) > 0
    ui[:400] = True; ui[2480:] = True; ui[2150:, 1110:] = True; ui[300:560, 1000:] = True
    z, t = decode(h)
    rows, cols = t.shape
    tg = np.array(h['tees']['blue'], float); gg = np.array(h['green']['center'], float)
    zs = complex(gs[0] - ts[0], -(gs[1] - ts[1])); zg = complex(*(gg - tg))
    k0 = zg / zs
    Y, X = np.mgrid[0:rows, 0:cols]; Xc = (X + 0.5) / RES; Yc = (Y + 0.5) / RES
    play = np.isin(t, [1, 2, 5, 6])
    def sample(k, dx, dy):
        w = ((Xc - tg[0] - dx) + 1j * (Yc - tg[1] - dy)) / k
        u = ts[0] + w.real; v = ts[1] - w.imag
        ok = (u >= 0) & (u < Ws - 1) & (v >= 0) & (v < Hs - 1)
        ui_ = np.ones_like(ok); g_ = np.zeros(ok.shape, np.float32)
        ui_[ok] = ui[v[ok].astype(int), u[ok].astype(int)]
        g_[ok] = gn[v[ok].astype(int), u[ok].astype(int)]
        return ok & ~ui_, g_
    # refine: the turn, scale and shift that best line the photo's green grass up with the game's
    def search(angs, scs, shifts, around=None):
        best = None
        for ang in np.radians(angs):
            for sc in scs:
                k = k0 * sc * complex(np.cos(ang), np.sin(ang))
                for dx in shifts:
                    for dy in shifts:
                        ok, g_ = sample(k, dx, dy)
                        if ok.sum() < 2000: continue
                        sc_ = np.corrcoef(g_[ok], play[ok].astype(np.float32))[0, 1]
                        if best is None or sc_ > best[0]: best = (sc_, k, dx, dy, ang, sc)
        return best
    best = search(np.arange(-4, 4.1, 1), (0.95, 0.975, 1, 1.025, 1.05), range(-8, 9, 4))
    if best[0] < 0.45:   # a poor fit: the app's tee is not where the game's is; look wider, coarse then fine
        b2 = search(np.arange(-15, 15.1, 3), (0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15), range(-32, 33, 8))
        if b2[0] > best[0]:
            a0, s0, x0, y0 = np.degrees(b2[4]), b2[5], b2[2], b2[3]
            b3 = search(np.arange(a0 - 2, a0 + 2.1, 1), (s0 - 0.025, s0, s0 + 0.025), [x0 + d for d in range(-4, 5, 2)])
            best = max(b2, b3, key=lambda q: q[0])
    r, k, dx, dy, ang, sc = best
    ok, g_ = sample(k, dx, dy)
    rough = np.isin(t, [0, 9])
    F = np.median(g_[ok & play]); Hh = np.median(g_[ok & (t == 9)]) if (ok & (t == 9)).sum() > 200 else np.percentile(g_[ok & rough], 25)
    thr = Hh + 0.4 * (F - Hh)
    heath = ndimage.median_filter((g_ < thr).astype(np.uint8), 5).astype(bool)   # ragged edges, no speckle
    if r < 0.3: report.append(f'hole {n:2d}: fit too poor ({r:.2f}), left as it was'); continue
    # keep a strip of mown rough (at least 1.5 yds) against every playing surface, as the photos show
    dist = ndimage.distance_transform_edt(~np.isin(t, [1, 2, 3, 5, 6, 8])) / RES
    new = t.copy()
    m = ok & rough
    new[m & heath & (dist > 1.5)] = 9
    new[m & ~(heath & (dist > 1.5))] = 0
    before = int((t == 9).sum()); after = int((new == 9).sum())
    cov = int((ok & rough).sum()) / max(1, int(rough.sum()))
    report.append(f"hole {n:2d}: fit r={r:.2f} turn {np.degrees(ang):+.0f} scale {sc:.3f} shift {dx:+d},{dy:+d}  photo covers {cov*100:.0f}% of the rough; heather {before/4:.0f} -> {after/4:.0f} sq yd  (thr {thr:.1f}: fairway {F:.1f}, heather {Hh:.1f})")
    encode(h, z, new)
    # a picture for checking: the photo warped onto the hole, with the new heather outlined
    if os.environ.get('SHOW'):
        w = ((Xc - tg[0] - dx) + 1j * (Yc - tg[1] - dy)) / k
        mx = (ts[0] + w.real).astype(np.float32); my = (ts[1] - w.imag).astype(np.float32)
        warp = cv2.remap(im.astype(np.uint8), mx, my, cv2.INTER_LINEAR)
        edge = cv2.morphologyEx((new == 9).astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
        pl = cv2.morphologyEx(play.astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
        warp[edge] = (0, 0, 255); warp[pl] = (255, 255, 0)
        cv2.imwrite(os.path.join(os.environ['SHOW'], f'h{n:02d}.jpg'), warp[::-1])
json.dump(c, open(P, 'w'), separators=(',', ':'))
print("\n".join(report))
