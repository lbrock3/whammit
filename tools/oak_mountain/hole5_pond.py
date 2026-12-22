# Oak Mountain 5: the pond right of the hole and the open grass along it, read from the aerial photo
# (the tracing had left it all as woods). Run after the rebuild and course_life.py.
import sys,json,cv2,numpy as np,math,zlib,base64
sys.path.insert(0,'/home/claude/whammit/tools');import hole_frames as HF
from match_greens import decode
from pyproj import Transformer
HF.overpass_to_features=lambda j:j['features']
fr=HF.hole_frames('/home/claude/oakmtn/build2/oak.geojson')
C='/home/claude/whammit/courses/oak_mountain.json';c=json.load(open(C))
img=cv2.imread('/home/claude/oakmtn/sat_rgb.png');tu=Transformer.from_crs(4326,32616,always_xy=True);E0,N0=681800,3717660
hn=5;h=c['holes'][hn-1];f=fr[hn];z,t=decode(h);t=t.copy();rows,cols=t.shape
Y,X=np.mgrid[0:rows,0:cols];u=(X+.5)/2;v=(Y+.5)/2
lx=f.ax+(u+f.xmin)*math.cos(f.th)+(v+f.ymin)*math.sin(f.th);ly=f.ay-(u+f.xmin)*math.sin(f.th)+(v+f.ymin)*math.cos(f.th)
E,N=tu.transform(*f.frame.to_lonlat(lx.ravel(),ly.ravel()))
cx=np.clip((np.array(E)-E0).astype(int),0,img.shape[1]-1);cy=np.clip((N0-np.array(N)).astype(int),0,img.shape[0]-1)
a=img[cy,cx].reshape(rows,cols,3)
a=cv2.GaussianBlur(a,(0,0),1.5)
hsv=cv2.cvtColor(a,cv2.COLOR_BGR2HSV).astype(int)
V=hsv[...,2];S=hsv[...,1];B=a[...,0].astype(int);G=a[...,1].astype(int);R=a[...,2].astype(int)
gx,gy=h['green']['center']
near=((u-gx)**2/40**2+((v-115)/80)**2)<1     # the corridor tee-to-green
# grass: bright, light olive/tan
grass=near&(V>120)&(S<110)
# pond: dark, bluish-green, low texture, between tee and green
pond=near&(V<75)&(G>=R)&(v>60)&(v<175)
for m in (grass,pond):
    m[:]=cv2.morphologyEx(m.astype(np.uint8),cv2.MORPH_OPEN,np.ones((5,5),np.uint8)).astype(bool)
lab,n=__import__('scipy.ndimage',fromlist=['x']).label(pond)
if n:
    sizes=np.bincount(lab.ravel());sizes[0]=0;pond=lab==sizes.argmax()
pond=cv2.morphologyEx(pond.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((9,9),np.uint8)).astype(bool)
keep=np.isin(t,[1,2,3,5,6])
print('pond sq yd',pond.sum()/4,'grass',grass.sum()/4)
t[pond&~keep]=4
t[grass&~keep&~pond&(t==7)]=0
h['terrain_u8_z']=base64.b64encode(zlib.compress(t.astype(np.uint8).tobytes(),9)).decode()
open_=grass|pond
n0=len(h['extra_trees'])
h['extra_trees']=[tr for tr in h['extra_trees'] if not (0<=int(tr[1]*2)<rows and 0<=int(tr[0]*2)<cols and open_[int(tr[1]*2),int(tr[0]*2)])]
print('trees removed',n0-len(h['extra_trees']))
json.dump(c,open(C,'w'),separators=(',',':'))
vis=a.copy();vis[pond]=(255,120,0);vis[grass&~pond]=(0,255,255)
cv2.imwrite('/tmp/bt/fix5.png',cv2.resize(vis[::-1],None,fx=1.5,fy=1.5))
