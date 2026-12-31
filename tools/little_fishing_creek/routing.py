# Little Fishing Creek (Milledgeville, GA) routing, from the 18Birdies GPS hole maps laid over the
# Esri World Imagery photo (each hole placed by matching its greens, ponds and buildings).
# lfc_sat.png pixel coords, 1 px = 1 m (UTM 17N, origin 286450 E, 3664950 N)
M = {  # hole: [tee, corners..., green] in the 0.5 m mosaic's pixels
 1: [(852,1706),(1349,2006),(1681,2012),(1856,1974)],
 2: [(1770,1880),(1424,1744)],
 3: [(1491,1608),(1510,1101),(1441,908)],
 4: [(1376,776),(1289,1199),(1329,1448)],
 5: [(1157,1401),(1226,901),(1309,628)],
 6: [(1408,683),(1631,964)],
 7: [(1625,1100),(1712,1611),(1919,1840)],
 8: [(1812,1856),(1400,1865),(1141,1668),(1049,1621)],
 9: [(1335,1569),(953,1456),(669,1675)],
 10: [(598,1769),(243,1335),(89,1150),(31,1082)],
 11: [(110,994),(498,876),(690,950)],
 12: [(692,1003),(427,1118)],
 13: [(338,1296),(732,1185),(912,1081)],
 14: [(1015,963),(805,722),(459,689)],
 15: [(586,540),(892,366),(1039,172)],
 16: [(1290,-60),(1131,360),(829,523)],
 17: [(924,729),(1190,566)],
 18: [(1153,786),(1004,1158),(736,1336),(645,1559)],
}
GOLD = [587,197,400,382,440,208,438,458,414,501,356,158,349,363,332,436,176,523]   # 18Birdies (6,718)
PARS = [5,3,4,4,4,3,4,5,4,5,4,3,4,4,4,4,3,5]
import math
G = {h: (round(p[-1][0]/2), round(p[-1][1]/2)) for h, p in M.items()}
def _fit(pts, g, yds, maxgrow=1.35):
    P = [list(map(float, p)) for p in pts] + [list(map(float, G[g]))]
    L = sum(math.dist(P[k], P[k+1]) for k in range(len(P)-1))
    d = min(yds/1.0936133 - L, L*(maxgrow-1))
    if abs(d) > 2:
        a, b = P[0], P[1]; l = math.dist(a, b); ux, uy = (a[0]-b[0])/l, (a[1]-b[1])/l
        if d < 0: d = max(d, -(l-25))
        P[0] = [a[0]+ux*d, a[1]+uy*d]
    return [tuple(round(v) for v in p) for p in P[:-1]]
HOLES = [(PARS[h-1], _fit([(x/2, y/2) for x, y in M[h][:-1]], h, GOLD[h-1]), h) for h in range(1, 19)]
