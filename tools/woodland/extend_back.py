# Extends a Woodland hole's grid EXT yds backward (behind its tee), with heights from the 3DEP
# tile and rough, and shifts everything on the hole up by EXT, so a tee further back fits.
# The hole's ext_back records how far its grid now starts before its OpenStreetMap hole frame.
# usage: python3 tools/woodland/extend_back.py HOLE EXT
import sys,json,math,zlib,base64,numpy as np
sys.path.insert(0,'/home/claude/whammit/tools');import hole_frames as HF
from match_greens import decode
from import_course import DEM
hn,EXT=int(sys.argv[1]),int(sys.argv[2])
C='/home/claude/whammit/courses/woodland.json';c=json.load(open(C));h=c['holes'][hn-1]
prev=h.get('ext_back',0)
f=HF.hole_frames('/home/claude/woodland/osm.json')[hn]
z,t=decode(h);rows,cols=t.shape;lo,hi=h['height_range']
dem=DEM('/home/claude/woodland/dem.tif',16)
def demz(v0,v1):   # v in the hole's current coordinates
    Y,X=np.mgrid[0:int((v1-v0)*2),0:cols];u=(X+.5)/2;v=v0+(Y+.5)/2-prev
    lx=f.ax+(u+f.xmin)*math.cos(f.th)+(v+f.ymin)*math.sin(f.th);ly=f.ay-(u+f.xmin)*math.sin(f.th)+(v+f.ymin)*math.cos(f.th)
    lon,lat=f.frame.to_lonlat(lx,ly);return dem.sample(lon,lat)
off=np.median(z[:60]-demz(0,30))
new=np.maximum(demz(-EXT,0)+off,lo)
Z=np.concatenate([new,z],0)
for k in range(8):
    r=EXT*2-4+k;Z[r]=(Z[r-1]+Z[r+1])/2
T=np.concatenate([np.zeros((EXT*2,cols),np.uint8),t],0)
sh=lambda p:[p[0],round(p[1]+EXT,2)]
h['tee']=sh(h['tee'])
if 'tees' in h: h['tees']={k:sh(v) for k,v in h['tees'].items()}
h['route']=[sh(p) for p in h['route']];h['pins']=[sh(p) for p in h['pins']]
h['green']['center']=sh(h['green']['center'])
h['extra_trees']=[[a,round(b+EXT,2),*r] for a,b,*r in h['extra_trees']]
for s in h.get('scenery',[]):
    x0,y0,x1,y1=s['clear'];s['clear']=[x0,y0+EXT,x1,y1+EXT]
    for b in s.get('buildings',[]): b['poly']=[sh(p) for p in b['poly']]
    for p in s.get('patches',[]):
        if isinstance(p,dict) and 'poly' in p: p['poly']=[sh(q) for q in p['poly']]
    for p in s.get('props',[]): p['at']=sh(p['at'])
h['length']+=EXT;h['ext_back']=prev+EXT
hi2=max(hi,float(Z.max()));h['height_range']=[lo,round(hi2,3)]
q=np.round((Z-lo)/(hi2-lo)*65535).astype(np.int64)
d=(np.diff(np.concatenate([np.zeros((q.shape[0],1),np.int64),q],1),axis=1)%65536).astype('<u2')
h['height_u16_z']=base64.b64encode(zlib.compress(d.tobytes(),9)).decode()
h['terrain_u8_z']=base64.b64encode(zlib.compress(T.tobytes(),9)).decode()
z2,_=decode(h);print('hole',hn,'extended',EXT,'yds; dem offset',round(off,2),'check',round(float(np.abs(z2[EXT*2+8:]-z[8:]).max()),4))
json.dump(c,open(C,'w'),separators=(',',':'))
