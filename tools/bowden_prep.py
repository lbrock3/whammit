import json,math,sys
j=json.load(open('bowden_osm.json'))
lat0=32.8635; lon0=-83.569; k=math.cos(math.radians(lat0))
def xy(p): return ((p['lon']-lon0)*111320*k*1.0936,(p['lat']-lat0)*110574*1.0936)
def ll(x,y): return {'lat':lat0+y/110574/1.0936,'lon':lon0+x/111320/k/1.0936}
CARD={1:388,2:382,3:294,4:151,5:522,6:367,7:461,8:194,9:364,10:463,11:544,12:188,13:322,14:270,15:274,16:127,17:332,18:365}
els=j['elements']
tees=[];greens=[];holes={}
for e in els:
    t=e.get('tags',{})
    if 'geometry' not in e: continue
    pts=[xy(p) for p in e['geometry']]
    c=(sum(p[0] for p in pts)/len(pts),sum(p[1] for p in pts)/len(pts))
    if t.get('golf')=='tee': tees.append(c)
    if t.get('golf')=='green': greens.append(c)
    if t.get('golf')=='hole': holes[int(t['ref'])]=(e,pts)
L=lambda pts:sum(math.dist(pts[i],pts[i+1]) for i in range(len(pts)-1))
# hole 12: tee nearest (820,-218) to the green nobody uses
used=[min(greens,key=lambda g:math.dist(g,p[-1])) for _,p in holes.values()]
g12=[g for g in greens if g not in used][0]
t12=min(tees,key=lambda t:abs(math.dist(t,g12)-CARD[12]) if math.dist(t,(820,-218))<60 else 1e9)
print('hole 12 tee',[round(v) for v in t12],'green',[round(v) for v in g12],round(math.dist(t12,g12)))
els.append({'type':'way','id':-12,'tags':{'golf':'hole','ref':'12','par':'3'},'geometry':[ll(*t12),ll(*g12)]})
holes[12]=(els[-1],[t12,g12])
starts={n:p[0] for n,(e,p) in holes.items()}
for n in sorted(holes):
    e,pts=holes[n]; s=pts[0]; d0=(pts[1][0]-s[0],pts[1][1]-s[1]); d0n=math.hypot(*d0)
    base=L(pts); best=None
    for t in tees:
        v=(s[0]-t[0],s[1]-t[1]); dv=math.hypot(*v)
        if dv<8 or dv>170: continue
        cos=(v[0]*d0[0]+v[1]*d0[1])/dv/d0n
        if cos<0.55: continue
        # don't steal another hole's tee
        if any(m!=n and math.dist(t,st)<10 for m,st in starts.items()): continue
        tot=base+dv; err=abs(tot-CARD[n])
        if err<(65 if n==11 else 45) and (best is None or err<best[0]): best=(err,t,tot)
    if best:
        e['geometry'].insert(0,ll(*best[1])); 
        print(f"{n:2d} {base:4.0f} -> {best[2]:4.0f} (card {CARD[n]})")
    else: print(f"{n:2d} {base:4.0f}         (card {CARD[n]})")
json.dump(j,open('bowden_fixed.json','w'))
