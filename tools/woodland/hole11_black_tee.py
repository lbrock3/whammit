# Woodland 11: the black tee, 559 yds as 18Birdies and the club's card have it. The hole's grid
# started 25 yds behind the old back tee (525), so it is extended EXT yds backward (heights from the
# 3DEP tile, rough, trees from the course tracing left out) and everything on the hole shifts up EXT.
# Note: after this, hole 11's grid starts EXT yds before the OpenStreetMap hole frame used by the tools.
import sys,json,math,zlib,base64,numpy as np
sys.path.insert(0,'/home/claude/whammit/tools');import hole_frames as HF
from match_greens import decode
from import_course import DEM
EXT=40;WANT=559
C='/home/claude/whammit/courses/woodland.json';c=json.load(open(C));h=c['holes'][10]
assert not h.get('ext_back'),'already extended'
f=HF.hole_frames('/home/claude/woodland/osm.json')[11]
z,t=decode(h);rows,cols=t.shape;lo,hi=h['height_range']
dem=DEM('/home/claude/woodland/dem.tif',16)
def demz(v0,v1):
    Y,X=np.mgrid[0:int((v1-v0)*2),0:cols];u=(X+.5)/2;v=v0+(Y+.5)/2
    lx=f.ax+(u+f.xmin)*math.cos(f.th)+(v+f.ymin)*math.sin(f.th);ly=f.ay-(u+f.xmin)*math.sin(f.th)+(v+f.ymin)*math.cos(f.th)
    lon,lat=f.frame.to_lonlat(lx,ly);return dem.sample(lon,lat)
ref=demz(0,30);off=np.median(z[:60]-ref);print('offset',off,'resid',np.percentile(np.abs(z[:60]-ref-off),90))
new=np.maximum(demz(-EXT,0)+off,0)
# blend the seam
Z=np.concatenate([new,z],0)
for k in range(8):
    r=EXT*2-4+k;Z[r]=(Z[r-1]+Z[r+1])/2
T=np.concatenate([np.zeros((EXT*2,cols),np.uint8),t],0)
sh=lambda p:[p[0],round(p[1]+EXT,2)]
for k in ('tee',):h[k]=sh(h[k])
h['tees']={k:sh(v) for k,v in h['tees'].items()}
h['route']=[sh(p) for p in h['route']];h['pins']=[sh(p) for p in h['pins']]
h['green']['center']=sh(h['green']['center'])
h['extra_trees']=[[a,round(b+EXT,2),*r] for a,b,*r in h['extra_trees']]
for s in h['scenery']:
    x0,y0,x1,y1=s['clear'];s['clear']=[x0,y0+EXT,x1,y1+EXT]
    for b in s.get('buildings',[]): b['poly']=[sh(p) for p in b['poly']]
    for p in s.get('patches',[]):
        if isinstance(p,dict) and 'poly' in p: p['poly']=[sh(q) for q in p['poly']]
# the black tee: straight back along the first leg until the card yardage
tee=h['tee'];a=h['route'][0];L=math.hypot(a[0]-tee[0],a[1]-tee[1]);back=WANT-h['yardage']
bt=[round(tee[0]-(a[0]-tee[0])/L*back,1),round(tee[1]-(a[1]-tee[1])/L*back,1)]
print('black tee',bt)
Y,X=np.mgrid[0:T.shape[0],0:cols];u=(X+.5)/2;v=(Y+.5)/2
dx,dy=(a[0]-tee[0])/L,(a[1]-tee[1])/L;al=(u-bt[0])*dx+(v-bt[1])*dy;ac=-(u-bt[0])*dy+(v-bt[1])*dx
box=(np.abs(al)<5)&(np.abs(ac)<6);T[box]=5
lvl=np.median(Z[box]);Z[box]=lvl
h['extra_trees']=[tr for tr in h['extra_trees'] if math.hypot(tr[0]-bt[0],tr[1]-bt[1])>9]
h['tee']=bt;h['tees']['back']=bt;h['yardage']=WANT;h['yardages']['back']=WANT
h['length']+=EXT;h['ext_back']=EXT
hi2=max(hi,float(Z.max()));h['height_range']=[lo,round(hi2,3)]
q=np.round((Z-lo)/(hi2-lo)*65535).astype(np.int64)
d=(np.diff(np.concatenate([np.zeros((q.shape[0],1),np.int64),q],1),axis=1)%65536).astype('<u2')
h['height_u16_z']=base64.b64encode(zlib.compress(d.tobytes(),9)).decode()
h['terrain_u8_z']=base64.b64encode(zlib.compress(T.tobytes(),9)).decode()
for s in h['scenery']: s['z']=s['z']   # base heights are absolute; unchanged
z2,t2=decode(h);print('check',np.abs(z2[EXT*2+8:]-z[8:]).max(),T.shape)
json.dump(c,open(C,'w'),separators=(',',':'))
