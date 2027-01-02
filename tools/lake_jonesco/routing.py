# Lake Jonesco Golf Course (Gray, GA) routing.
# Each hole was placed by matching its 18Birdies GPS hole map (rotated, scaled to the card yardage)
# against the Esri World Imagery photo: open-turf masks correlated over every angle (hole 10 searched
# only along Highway 22, where it runs), then checked by eye; greens nudged onto the greens in the photo.
# Holes 5 and 9: green shapes and positions from the 18Birdies green views, fitted to the photo by the
# causeway (5) and the clubhouse, cart barn and maintenance building (9).
# jonesco_sat.png pixel coords, 1 px = 1 m (UTM 17N, origin 267870 E, 3657880 N)
M = {  # hole: [tee, corners..., green]
1:[(1031,931),(749,911),(604,931)],
2:[(512,931),(673,1088),(754,1173)],
3:[(813,1159),(763,997)],
4:[(655,963),(888,1003),(1024,1062)],
5:[(970,1074),(1058,1155)],
6:[(986,1222),(1059,1460),(1128,1482)],
7:[(1028,1478),(1163,1612),(1244,1699)],
8:[(1268,1647),(1126,1389),(1063,1251),(1044,1205)],
9:[(1129,1214),(1082,1033),(1029,948)],
10:[(1196,881),(1409,893),(1585,897)],
11:[(1672,967),(1529,968),(1387,964)],
12:[(1412,1086),(1533,1207)],
13:[(1575,1130),(1635,1306),(1518,1422)],
14:[(1553,1420),(1392,1589),(1283,1683)],
15:[(1280,1588),(1300,1405),(1233,1253)],
16:[(1183,1298),(1192,1128)],
17:[(1243,1126),(1365,1319),(1383,1459),(1366,1507)],
18:[(1400,1525),(1457,1293),(1368,1159),(1305,1078)],
}
BLUE = [470,375,180,420,130,400,335,540,325,466,315,187,395,415,375,168,460,550]   # 18Birdies / GolfPass (6,506)
PARS = [5,4,3,4,3,4,4,5,4,4,4,3,4,4,4,3,5,5]
import math
G = {h: p[-1] for h, p in M.items()}
def _fit(pts, g, yds, maxgrow=1.35):
    P = [list(map(float, p)) for p in pts] + [list(map(float, G[g]))]
    L = sum(math.dist(P[k], P[k+1]) for k in range(len(P)-1))
    d = min(yds/1.0936133 - L, L*(maxgrow-1))
    if abs(d) > 2:
        a, b = P[0], P[1]; l = math.dist(a, b); ux, uy = (a[0]-b[0])/l, (a[1]-b[1])/l
        if d < 0: d = max(d, -(l-25))
        P[0] = [a[0]+ux*d, a[1]+uy*d]
    return [tuple(round(v) for v in p) for p in P[:-1]]
HOLES = [(PARS[h-1], _fit(M[h][:-1], h, BLUE[h-1]), h) for h in range(1, 19)]
if __name__ == "__main__":
    for par, pts, g in HOLES:
        P = pts + [G[g]]; L = sum(math.dist(P[k], P[k+1]) for k in range(len(P)-1)) * 1.0936
        print(g, par, BLUE[g-1], round(L), pts[0], '<-', M[g][0])
