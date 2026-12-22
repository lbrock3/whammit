# Oak Mountain routing, matched to 18Birdies hole maps (2, 3, 4, 5, 15, 16 and 17 re-routed round their doglegs
# after laying the game over the 18Birdies screenshots) (sat_rgb.png pixel coords, 1 px = 1 m)
G={'A':(1231,807),'B':(1350,858),'C':(1684,940),'D':(2150,922),'E':(2271,965),'F':(2231,1384),'G':(1715,1403),'H':(1794,1552),'J':(1395,1764),'K':(1435,1808),'L':(985,1648),'M':(1050,1486),'N':(1068,1169),'N2':(1115,1150),'O':(482,1333),'P':(530,1080),'Q':(770,940),'R':(1237,1538),'I':(1848,1578)}
GOLD=[615,465,535,377,158,455,377,199,396,568,367,183,431,251,376,417,505,427]
WHITE=[585,412,478,332,118,419,341,171,327,533,318,134,380,171,325,372,465,365]
PARS=[5,4,5,4,3,4,4,3,4,5,4,3,4,3,4,4,5,4]
# (par, [tee, waypoints...], green); tees are pushed back along the first leg to the Gold yardage
HOLES0=[
 [(1840,1600),(1620,1760)],'K',
 [(1400,1790),(1150,1825)],'L',
 [(900,1610),(790,1440),(680,1345)],'O',
 [(380,1400),(415,1175)],'P',
 [(628,942)],'Q',     # 5: played west to east along the pond (was traced from the subdivision to the south)
 [(830,925),(1000,880)],'A',
 [(1110,885),(1060,1030)],'N',
 [(1230,1355)],'R',
 [(1430,1620)],'G',
 [(1800,1490),(2150,1470)],'F',
 [(2222,1340)],'E',
 [(2310,920)],'D',
 [(2110,920)],'C',
 [(1575,860)],'B',
 [(1250,860),(1200,925),(1162,1045)],'N2',
 [(852,1222),(950,1295),(1040,1345)],'M',
 [(1003,1613),(1200,1700)],'J',   # 17: the tee south of the houses, where 18Birdies has it
 [(1450,1760),(1620,1690)],'H',
]
import math
def _fit(pts,g,yds,maxgrow=1.35):
    P=[list(map(float,p)) for p in pts]+[list(map(float,G[g]))]
    L=sum(math.dist(P[k],P[k+1]) for k in range(len(P)-1))
    want=yds/1.0936133
    d=min(want-L, L*(maxgrow-1))
    if abs(d)>2:
        a,b=P[0],P[1]; l=math.dist(a,b); ux,uy=(a[0]-b[0])/l,(a[1]-b[1])/l
        if d<0: d=max(d,-(l-25))
        P[0]=[a[0]+ux*d,a[1]+uy*d]
    return [tuple(round(v) for v in p) for p in P[:-1]]
NOEXT={7,16,17}  # hemmed in by trees/greens/houses: keep the traced tee
HOLES=[(PARS[i],[tuple(p) for p in HOLES0[2*i]] if i+1 in NOEXT else _fit(HOLES0[2*i],HOLES0[2*i+1],GOLD[i]),HOLES0[2*i+1]) for i in range(18)]
