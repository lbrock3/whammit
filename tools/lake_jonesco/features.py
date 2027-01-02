import numpy as np, cv2, json, math, sys
sys.path.insert(0,'/home/claude/whammit/tools/lake_jonesco')
from routing import G, HOLES
DROP_WATER=[]
ADD_POND=[]
GREEN_SHAPE={5:(1058,1155,9.5,7.0,40),9:(1029,948,12.0,11.0,-20)}   # traced from the 18Birdies green views (cx, cy, semi-axes m, angle)
ADD_BUNKER=[(1016,958,3.5,3.0)]   # left of the 9th green
from pyproj import Transformer
T=Transformer.from_crs(32617,4326,always_xy=True)
def ll(x,y):
    lon,lat=T.transform(267870+x,3657880-y); return [round(lon,7),round(lat,7)]
rgb=cv2.imread("jonesco_sat.png")[:,:,::-1].copy()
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
    if gr.size and gr.mean()>0.45: keep[i]=True
sand=keep[lab]
# only near the course: within 90 m of any hole line
course=np.zeros((Hh,Ww),np.uint8)
for par,pts,g in HOLES:
    P=np.array(pts+[G[g]],np.int32); cv2.polylines(course,[P],False,1,thickness=150)
sand&=course>0
for (bx,by,ra,rb) in ADD_BUNKER:
    e=np.zeros((Hh,Ww),np.uint8); cv2.ellipse(e,(bx,by),(int(ra),int(rb)),0,0,360,1,-1); sand|=e>0
# remove houses' roofs etc: sand must be surrounded by grass-ish (not grey)
# ---- greens
greens=np.zeros((Hh,Ww),bool)
gm=((Hc>37)&(Hc<54)&(Sc>62)&(Sc<118)&(Vc>129)&(Vc<180)&(tex<6))   # Esri greens: a little brighter, bluer and smoother than the fairways
for k,(x,y) in G.items():
    if k in GREEN_SHAPE:
        cx,cy,ra,rb,an=GREEN_SHAPE[k]; g=np.zeros((Hh,Ww),np.uint8); cv2.ellipse(g,(cx,cy),(int(ra),int(rb)),an,0,360,1,-1)
        g=(g>0)&~sand; greens|=g; print(k,'traced',int(g.sum()),'m2'); continue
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
op=np.zeros(rgb.shape[:2],bool); tf=op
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
# ---- water from the photo: dark, smooth, big
br=cv2.blur(gray,(9,9)); tx=cv2.blur(tex,(9,9))
wm=((Hc>35)&(Hc<78)&(Sc>40)&(Sc<98)&(Vc<82)&(tx<5)).astype(np.uint8)   # dark, smooth ponds (the woods are more saturated and rougher)
wm=cv2.morphologyEx(wm,cv2.MORPH_OPEN,np.ones((7,7),np.uint8)); wm=cv2.morphologyEx(wm,cv2.MORPH_CLOSE,np.ones((9,9),np.uint8))
n,lab,st,_=cv2.connectedComponentsWithStats(wm); keep=np.zeros(n,bool)
for i in range(1,n):
    x,y,w,h,a=st[i]
    if a<300: continue
    sub=(lab[y:y+h,x:x+w]==i).astype(np.uint8); cs,_=cv2.findContours(sub,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    hull=cv2.contourArea(cv2.convexHull(max(cs,key=cv2.contourArea)))
    cx,cy=x+w/2,y+h/2
    if any(b[0]<cx<b[2] and b[1]<cy<b[3] for b in DROP_WATER): continue
    if a/max(hull,1)>0.55 and min(w,h)>14: keep[i]=True
wm=keep[lab]
for (px,py,rx,ry) in ADD_POND:
    e=np.zeros(wm.shape,np.uint8); cv2.ellipse(e,(px,py),(rx,ry),0,0,360,1,-1); wm|=e>0
wm&=~greens
feats[:]=[f for f in feats if f['properties'].get('golf')!='fairway']
poly_from_mask(fw&~wm,{"golf":"fairway"},minarea=300,eps=1.5)
fw=fw&~wm
nw0=len(feats); poly_from_mask(wm,{"natural":"water"},minarea=300,eps=1.5); nw=len(feats)-nw0
np.save("water.npy",wm)
json.dump({"type":"FeatureCollection","features":feats},open("course.geojson","w"))
print("features",len(feats),"water",nw)
np.save("greens.npy",greens); np.save("sand.npy",sand); np.save("fw.npy",fw)
