import numpy as np, cv2, json, math, sys
sys.path.insert(0,'.')
from routing import G, HOLES
from pyproj import Transformer
T=Transformer.from_crs(32616,4326,always_xy=True)
def ll(x,y):
    lon,lat=T.transform(681800+x,3717660-y); return [round(lon,7),round(lat,7)]
rgb=cv2.imread("../sat_rgb.png")[:,:,::-1].copy()
Hh,Ww=rgb.shape[:2]
hsv=cv2.cvtColor(rgb,cv2.COLOR_RGB2HSV)
Hc,Sc,Vc=[cv2.blur(hsv[...,i].astype(np.float32),(5,5)) for i in range(3)]
gray=rgb.astype(np.float32).mean(2); m=cv2.blur(gray,(7,7)); tex=np.sqrt(np.maximum(0,cv2.blur(gray*gray,(7,7))-m*m))
feats=[]
def poly_from_mask(mask,props,minarea=20,eps=1.2):
    cs,_=cv2.findContours(mask.astype(np.uint8),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    for c in cs:
        if cv2.contourArea(c)<minarea: continue
        c=cv2.approxPolyDP(c,eps,True)[:,0,:]
        if len(c)<3: continue
        ring=[ll(float(x),float(y)) for x,y in c]; ring.append(ring[0])
        feats.append({"type":"Feature","properties":props,"geometry":{"type":"Polygon","coordinates":[ring]}})
# ---- sand
Vb=cv2.blur(Vc,(41,41))
sand=((Vc>165)&(Vc-Vb>28)&(Hc<31)&(Sc>22)&(Sc<85)).astype(np.uint8)
sand=cv2.morphologyEx(sand,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
grass=((Hc>16)&(Hc<55)&(Sc>40)&(Vc>70)&(Vc<175)&(tex<14))
n,lab,st,_=cv2.connectedComponentsWithStats(sand)
keep=np.zeros(n,bool)
for i in range(1,n):
    x,y,w,h,a=st[i]
    if not (20<=a<=900 and w<60 and h<60): continue
    if a/(w*h)<0.4 or max(w,h)/max(1,min(w,h))>3.2: continue
    sub=(lab[max(0,y-8):y+h+8,max(0,x-8):x+w+8]==i).astype(np.uint8)
    ring=cv2.dilate(sub,np.ones((13,13),np.uint8))-cv2.dilate(sub,np.ones((5,5),np.uint8))
    gr=grass[max(0,y-8):y+h+8,max(0,x-8):x+w+8][ring>0]
    if gr.size and gr.mean()>0.6: keep[i]=True
sand=keep[lab]
# only near the course: within 90 m of any hole line
course=np.zeros((Hh,Ww),np.uint8)
for par,pts,g in HOLES:
    P=np.array(pts+[G[g]],np.int32); cv2.polylines(course,[P],False,1,thickness=150)
sand&=course>0
# remove houses' roofs etc: sand must be surrounded by grass-ish (not grey)
# ---- greens
greens=np.zeros((Hh,Ww),bool)
gm=((Hc>33)&(Sc>45)&(Vc>90)&(tex<12))
for k,(x,y) in G.items():
    r=30; win=np.zeros((Hh,Ww),np.uint8); cv2.circle(win,(x,y),r,1,-1)
    c=(gm&(win>0)).astype(np.uint8)
    c=cv2.morphologyEx(c,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8)); c=cv2.morphologyEx(c,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
    n,lab,st,ce=cv2.connectedComponentsWithStats(c)
    best=None
    for i in range(1,n):
        d=math.dist(ce[i],(x,y))
        if st[i,4]>=180 and d<22 and (best is None or d<best[0]): best=(d,i)
    if best and 180<=st[best[1],4]<=1400:
        g=lab==best[1]; g=cv2.morphologyEx(g.astype(np.uint8),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))>0
        hull=cv2.convexHull(np.argwhere(g)[:,::-1].astype(np.int32)); g2=np.zeros((Hh,Ww),np.uint8); cv2.fillPoly(g2,[hull],1)
        cc=np.zeros((Hh,Ww),np.uint8); cv2.circle(cc,(x,y),17,1,-1)
        g=(g2>0)&(cc>0)&~sand; how='photo'
        if g.sum()<300:
            g=np.zeros((Hh,Ww),np.uint8); cv2.ellipse(g,(x,y),(14,12),0,0,360,1,-1); g=(g>0)&~sand; how='ellipse'
    else:
        g=np.zeros((Hh,Ww),np.uint8); cv2.ellipse(g,(x,y),(14,12),0,0,360,1,-1); g=(g>0)&~sand; how='ellipse'
    greens|=g; print(k,how,int(g.sum()),'m2')
poly_from_mask(greens,{"golf":"green"},minarea=100,eps=1.0)
# ---- tees
tees=np.zeros((Hh,Ww),np.uint8)
for par,pts,g in HOLES:
    (x0,y0),(x1,y1)=pts[0],(pts[1] if len(pts)>1 else G[g])
    a=math.degrees(math.atan2(y1-y0,x1-x0))
    box=cv2.boxPoints(((x0,y0),(34,14),a)).astype(np.int32); cv2.fillPoly(tees,[box],1)
poly_from_mask(tees>0,{"golf":"tee"},minarea=50)
# ---- fairways: mown ground near each hole line
op=np.load("../open.npy")>0; tf=np.load("../turf.npy")>0
mown=((op|tf)|((Hc>18)&(Hc<50)&(Sc>35)&(Sc<120)&(Vc>80)&(tex<13))).astype(np.uint8)
mown=cv2.morphologyEx(mown,cv2.MORPH_OPEN,np.ones((5,5),np.uint8))
fw=np.zeros((Hh,Ww),np.uint8)
for par,pts,g in HOLES:
    P=pts+[G[g]]
    # line from 45 m (par3: none) after tee to 12 m before green
    L=[np.array(p,float) for p in P]
    segs=[];tot=sum(np.linalg.norm(L[i+1]-L[i]) for i in range(len(L)-1))
    s0=tot-30 if par==3 else min(60 if par>3 else 0, tot*0.25); s1=tot-12
    acc=0; line=[]
    for i in range(len(L)-1):
        a,b=L[i],L[i+1]; d=np.linalg.norm(b-a)
        for t in np.linspace(0,1,max(2,int(d/3))):
            s=acc+t*d
            if s0<=s<=s1: line.append((a+(b-a)*t).astype(np.int32))
        acc+=d
    if len(line)<2: continue
    core=np.zeros((Hh,Ww),np.uint8); cv2.polylines(core,[np.array(line)],False,1,thickness=28 if par>3 else 18)
    wide=np.zeros((Hh,Ww),np.uint8); cv2.polylines(wide,[np.array(line)],False,1,thickness=60 if par>3 else 30)
    fw|=core|((wide>0)&(mown>0)).astype(np.uint8)
fw=cv2.morphologyEx(fw,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(11,11)))
fw=cv2.morphologyEx(fw,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)))
fw=(fw>0)&~greens&~(tees>0)
poly_from_mask(fw,{"golf":"fairway"},minarea=300,eps=1.5)
poly_from_mask(sand,{"golf":"bunker"},minarea=20,eps=0.8)
# ---- holes
for i,(par,pts,g) in enumerate(HOLES,1):
    feats.append({"type":"Feature","properties":{"golf":"hole","ref":str(i),"par":str(par)},
      "geometry":{"type":"LineString","coordinates":[ll(*p) for p in pts+[G[g]]]}})
# ---- water from OSM
import xml.etree.ElementTree as ET
r=ET.parse("../map.osm").getroot()
nodes={n.get('id'):(float(n.get('lon')),float(n.get('lat'))) for n in r.iter('node')}
nw=0
for w in r.iter('way'):
    tags={t.get('k'):t.get('v') for t in w.iter('tag')}
    if tags.get('natural')=='water' or tags.get('water') or tags.get('landuse')=='reservoir':
        ring=[list(nodes[nd.get('ref')]) for nd in w.iter('nd') if nd.get('ref') in nodes]
        if len(ring)>3 and ring[0]==ring[-1]:
            feats.append({"type":"Feature","properties":{"natural":"water"},"geometry":{"type":"Polygon","coordinates":[ring]}}); nw+=1
json.dump({"type":"FeatureCollection","features":feats},open("oak.geojson","w"))
print("features",len(feats),"water",nw)
np.save("greens.npy",greens); np.save("sand.npy",sand); np.save("fw.npy",fw)
