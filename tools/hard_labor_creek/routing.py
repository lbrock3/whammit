# The Creek at Hard Labor Creek State Park (Social Circle / Rutledge, GA) routing.
# Each hole was placed by matching its 18Birdies GPS hole map (rotated, scaled to the card yardage)
# against the Esri World Imagery photo: open-turf masks correlated over every angle, then checked by eye.
# hlc_sat.png pixel coords, 1 px = 1 m (UTM 17N, origin 257031 E, 3728594 N)
M = {  # hole: [tee, corners..., green]

1:[(742,664),(970,660),(1086,719)],
2:[(1142,787),(1261,911),(1302,1034)],
3:[(1330,1060),(1448,1072)],
4:[(1462,1100),(1478,1340),(1522,1575)],
5:[(1488,1600),(1382,1482)],
6:[(1356,1433),(1094,1365),(1006,1339)],
7:[(1022,1252),(1247,1202),(1401,1312)],
8:[(1429,1250),(1242,1072),(1173,966)],
9:[(1126,986),(1017,772),(857,725),(749,712)],
10:[(680,748),(925,855),(1017,967)],
11:[(1074,960),(940,1078),(914,1208)],
12:[(945,1200),(815,1250)],
13:[(840,1282),(715,1421),(671,1543)],
14:[(640,1560),(460,1555)],
15:[(440,1540),(430,1140)],
16:[(499,1028),(539,880),(515,733)],
17:[(554,685),(596,949),(570,1107),(554,1159)],
18:[(604,1188),(678,958),(665,804)],
}
BLUE = [392,330,136,521,175,397,459,421,563,451,340,159,346,188,444,330,527,433]   # 18Birdies (6,612)
PARS = [4,4,3,5,3,4,4,4,5,4,4,3,4,3,5,4,5,4]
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
