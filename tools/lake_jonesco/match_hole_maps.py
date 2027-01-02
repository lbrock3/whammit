# Match each 18Birdies hole map (rotated, scaled to its card yardage) against the Esri photo.
import cv2, numpy as np, sys, math
SAT = cv2.imread('jonesco_sat.png')
OX, OY, X1, Y1 = 380, 760, 1780, 1860
M = SAT[OY:Y1, OX:X1]
K = 1320 / 1186                       # stored screenshot px per displayed px
def tex(img, win):
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    m = cv2.blur(g, (win, win)); m2 = cv2.blur(g * g, (win, win))
    return np.sqrt(np.maximum(m2 - m * m, 0))
def openmap(img, win, q=0.45):
    t = tex(img, win); thr = np.quantile(t, q)
    o = (t < thr).astype(np.float32)
    o = cv2.morphologyEx(o, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    return cv2.GaussianBlur(o, (0, 0), 2)
OM = openmap(M, 7, 0.40)
cv2.imwrite('/tmp/om.jpg', (OM * 255).astype(np.uint8))
# yards, [aim points], green, tee  (displayed 1186-wide coords)
T0 = (593, 2060); G0 = (593, 662)
H = {1: (470, [(660, 1108)], (593, 620)), 2: (375, [(583, 1143)], G0), 3: (180, [], G0), 4: (420, [(513, 1198)], G0),
     5: (130, [], (582, 602), (582, 2000)), 6: (400, [(819, 1077)], G0), 7: (335, [(589, 1190)], G0),
     8: (540, [(567, 1226), (585, 795)], G0), 9: (325, [(696, 1176)], G0), 10: (466, [(595, 1363)], G0),
     11: (315, [(589, 1366)], G0), 12: (187, [], G0), 13: (395, [(208, 1330)], G0), 14: (415, [(571, 1199)], G0),
     15: (375, [(800, 1305)], G0), 16: (168, [], G0), 17: (460, [(396, 1286), (487, 802)], G0),
     18: (550, [(913, 1400), (732, 943)], G0)}
def run(h, step=3):
    yd, aims, grn, *tee = H[h]; tee = tee[0] if tee else T0
    pts = [tee] + aims + [grn]
    L = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
    f = (yd * 0.9144) / L                              # metres (= sat px) per displayed px
    S = cv2.resize(cv2.imread(f's{h:02d}.jpg'), (1186, 2576), interpolation=cv2.INTER_AREA)
    gs = cv2.cvtColor(S, cv2.COLOR_BGR2GRAY)
    ui = ((gs > 225) | (gs < 28)).astype(np.uint8); ui = cv2.dilate(ui, np.ones((31, 31), np.uint8))
    valid = np.zeros(gs.shape, np.uint8); valid[380:2290, 10:1176] = 1
    valid[360:740, 980:1186] = 0; valid[1980:2576, 980:1186] = 0; valid[2290:, :] = 0
    valid[ui > 0] = 0
    S2 = cv2.resize(S, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
    V = cv2.resize(valid.astype(np.float32), (S2.shape[1], S2.shape[0]))
    OS = openmap(S2, 7, 0.40)
    P = [np.array(p) * f for p in pts]
    res = []
    for ang in np.arange(0, 360, step):
        hS, wS = OS.shape
        R = cv2.getRotationMatrix2D((wS / 2, hS / 2), ang, 1.0)
        cos, sin = abs(R[0, 0]), abs(R[0, 1]); nW = int(hS * sin + wS * cos); nH = int(hS * cos + wS * sin)
        R[0, 2] += nW / 2 - wS / 2; R[1, 2] += nH / 2 - hS / 2
        T = cv2.warpAffine(OS, R, (nW, nH)); Mk = cv2.warpAffine(V, R, (nW, nH))
        ys, xs = np.where(Mk > 0.5); a, b, c, d = ys.min(), ys.max(), xs.min(), xs.max()
        T = T[a:b, c:d]; Mk = (Mk[a:b, c:d] > 0.5).astype(np.float32)
        if T.shape[0] >= OM.shape[0] or T.shape[1] >= OM.shape[1]: continue
        r = cv2.matchTemplate(OM, T, cv2.TM_CCOEFF_NORMED, mask=Mk)
        r = np.nan_to_num(r, nan=-1, posinf=-1, neginf=-1)
        for _ in range(3):
            _, mx, _, loc = cv2.minMaxLoc(r)
            mp = lambda p: (R @ np.array([p[0], p[1], 1])) - np.array([c, a]) + np.array(loc) + np.array([OX, OY])
            res.append((mx, ang, [tuple(int(v) for v in mp(p)) for p in P]))
            cv2.circle(r, loc, 25, -1, -1)
    res.sort(key=lambda t: -t[0])
    out = []
    for b in res:
        if any(math.dist(b[2][-1], o[2][-1]) < 30 and math.dist(b[2][0], o[2][0]) < 30 for o in out): continue
        out.append(b)
        if len(out) >= 4: break
    for b in out: print(h, '%.3f' % b[0], b[1], b[2], flush=True)
for h in map(int, sys.argv[1:]): run(h)
