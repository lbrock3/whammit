# Brickyard Golf Club (Riverside CC) routing: club course map + 18Birdies hole maps
# (6's Black tee and line placed by laying its 18Birdies screen over the photo)
# brickyard_sat.png pixel coords, 1 px = 1 m (UTM 17N, origin 243260 E, 3650160 N)
G={1:(1250,860),2:(1249,656),3:(818,462),4:(565,758),5:(720,615),6:(707,1029),7:(659,1387),8:(874,1597),9:(1235,1363),
   10:(889,1385),11:(816,1539),12:(748,1073),13:(828,691),14:(867,620),15:(1145,778),16:(1155,1077),17:(845,960),18:(1262,1218),
   'P1':(1306,1302)}
BLACK=[412,217,453,469,195,566,403,415,477,458,215,488,447,143,423,424,458,489]
GOLD=[412,200,398,436,175,536,372,383,477,428,174,488,392,143,399,424,418,439]
PARS=[4,3,4,4,3,5,4,4,5,4,3,5,4,3,4,4,4,5]
HOLES0=[
 [(1330,1150)],1,
 [(1272,822)],2,
 [(1235,615),(1050,540)],3,
 [(785,445)],4,
 [(600,738)],5,
 [(813,553),(705,873)],6,
 [(570,1040),(575,1250)],7,
 [(620,1430)],8,
 [(900,1560)],9,
 [(1275,1320)],10,
 [(845,1380)],11,
 [(790,1520),(760,1300)],12,
 [(820,1060)],13,
 [(860,750)],14,
 [(850,560)],15,
 [(1165,790)],16,
 [(1200,1150)],17,
 [(880,1115)],18,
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
NOEXT={1,2,4,6,11,18}  # tees hemmed in by greens, trees or the clubhouse
HOLES=[(PARS[i],[tuple(p) for p in HOLES0[2*i]] if i+1 in NOEXT else _fit(HOLES0[2*i],HOLES0[2*i+1],BLACK[i]),HOLES0[2*i+1]) for i in range(18)]
