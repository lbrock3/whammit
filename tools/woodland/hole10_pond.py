# Woodland 10: the pond right of the fairway up to the green (and its bunker bank),
# read from the aerial photo. The course tracing had left it as rough and trees.
import sys,json,cv2,numpy as np,math,zlib,base64
sys.path.insert(0,'/home/claude/whammit/tools');import hole_frames as HF
from match_greens import decode
from pyproj import Transformer
from scipy import ndimage
frames=HF.hole_frames('/home/claude/woodland/osm.json')
C='/home/claude/whammit/courses/woodland.json';c=json.load(open(C))
img=cv2.imread('/tmp/bt/woodland_sat.png');tu=Transformer.from_crs(4326,32616,always_xy=True);E0,N0=573443.75,4424590
hn=10;h=c['holes'][hn-1];f=frames[hn];z,t=decode(h);t=t.copy();rows,cols=t.shape
Y,X=np.mgrid[0:rows,0:cols];u=(X+.5)/2;v=(Y+.5)/2
lx=f.ax+(u+f.xmin)*math.cos(f.th)+(v+f.ymin)*math.sin(f.th);ly=f.ay-(u+f.xmin)*math.sin(f.th)+(v+f.ymin)*math.cos(f.th)
E,N=tu.transform(*f.frame.to_lonlat(lx.ravel(),ly.ravel()))
cx=np.clip((np.array(E)-E0).astype(int),0,img.shape[1]-1);cy=np.clip((N0-np.array(N)).astype(int),0,img.shape[0]-1)
a=cv2.GaussianBlur(img[cy,cx].reshape(rows,cols,3),(0,0),1.5)
hsv=cv2.cvtColor(a,cv2.COLOR_BGR2HSV).astype(int);V=hsv[...,2];S=hsv[...,1]
B,G,R=[a[...,i].astype(int) for i in range(3)]
gx,gy=h['green']['center']
zone=(u>gx)&(u<gx+75)&(v>330)&(v<gy+20)
print('sample V', np.percentile(V[zone],[5,25,50,75]))
raw=img[cy,cx].reshape(rows,cols,3).astype(np.float32);gr=raw.mean(2)
sd=np.sqrt(np.maximum(cv2.blur(gr*gr,(7,7))-cv2.blur(gr,(7,7))**2,0))
pond=zone&(B>=G)&(G+2>=R)&(B-R<=14)&(V<128)&(sd<float(sys.argv[1]) if len(sys.argv)>1 else sd<6)
pond=cv2.morphologyEx(pond.astype(np.uint8),cv2.MORPH_OPEN,np.ones((5,5),np.uint8)).astype(bool)
lab,n=ndimage.label(pond)
if n:
    s=np.bincount(lab.ravel());s[0]=0;pond=lab==s.argmax()
pond=ndimage.binary_fill_holes(cv2.morphologyEx(pond.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((17,17),np.uint8))).astype(bool)
# the pond is close to convex: fill its outline (the photo shows shallows at its upper end)
hull=cv2.convexHull(np.argwhere(pond)[:,::-1].astype(np.int32));hm=np.zeros(pond.shape,np.uint8);cv2.fillPoly(hm,[hull],1);pond=hm.astype(bool)
pl=np.where(pond.any(1),np.argmax(pond,1),cols)   # pond's left edge per row
pb=np.argwhere(pond)[:,0].min()
left=(X<pl[:,None]+2)&(X>pl[:,None]-24)
left[:pb]=(X[:pb]>pl[pb]-30)&(X[:pb]<pl[pb]+14)
# the long bunker bank between the fairway and the pond: bright tan sand
sand=(u>gx-12)&(u<gx+40)&(v>300)&(v<gy+8)&(V>132)&(R+8>=B)&(sd<18)&~pond&~np.isin(t,[2,6])&left
sand=cv2.morphologyEx(sand.astype(np.uint8),cv2.MORPH_OPEN,np.ones((3,3),np.uint8)).astype(bool)
lab,n=ndimage.label(sand)
if n:
    s2=np.bincount(lab.ravel());s2[0]=0;sand=np.isin(lab,np.where(s2>=40)[0])
sand=ndimage.binary_fill_holes(cv2.morphologyEx(sand.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))).astype(bool)
pond&=~sand
band=(X>=pl[:,None]-9)&(X<pl[:,None])&~np.isin(t,[2,6])
rs=np.where(sand.any(1))[0];band[:max(pb,rs.min())]=False;band[rs.max()+1:]=False
sand|=band
sand=cv2.morphologyEx(sand.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((7,7),np.uint8)).astype(bool)&~pond&~np.isin(t,[2,6])
print('bunker sq yd',sand.sum()/4)
keep=np.isin(t,[1,2,3,5,6])
print('pond sq yd',pond.sum()/4,'y',v[pond].min(),v[pond].max(),'x',u[pond].min(),u[pond].max())
vis=a.copy();vis[pond&~keep]=(255,120,0);vis[t==3]=(0,255,255);vis[sand&~np.isin(t,[2,5])]=(0,200,255)
cv2.imwrite('/tmp/bt/fix10.png',cv2.resize(vis[::-1][rows-1200:] if rows>1200 else vis[::-1],None,fx=0.8,fy=0.8))
if '--write' in sys.argv:
    t[pond&~keep]=4
    t[sand&~np.isin(t,[2,5])&~pond]=3
    # flatten the water surface to its rim's low point and sink it a little
    raise SystemExit("height step is done separately (see git history): decode() returns yards, not raw u16")
    rim=ndimage.binary_dilation(pond,iterations=3)&~pond
    lvl=int(np.percentile(zz[rim],10))
    zz[pond]=np.minimum(zz[pond],lvl)
    h['height_u16_z']=base64.b64encode(zlib.compress(zz.astype(np.uint16).tobytes(),9)).decode()
    h['terrain_u8_z']=base64.b64encode(zlib.compress(t.astype(np.uint8).tobytes(),9)).decode()
    n0=len(h['extra_trees']);grow=ndimage.binary_dilation(pond|sand,iterations=2)
    h['extra_trees']=[tr for tr in h['extra_trees'] if not (0<=int(tr[1]*2)<rows and 0<=int(tr[0]*2)<cols and grow[int(tr[1]*2),int(tr[0]*2)])]
    print('trees removed',n0-len(h['extra_trees']))
    json.dump(c,open(C,'w'),separators=(',',':'))
