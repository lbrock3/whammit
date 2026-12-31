# Royal Portrush elevation: OSNI 2010 1 m lidar DTM where it exists, the OSNI 10 m DTM elsewhere
# (levelled to the lidar on their overlap and blended over 40 m), resampled to a 1 m UTM 29N grid.
import numpy as np, glob, tifffile
from scipy import ndimage
from scipy.interpolate import griddata
from pyproj import Transformer
# Irish Grid 1 m mosaic over E 284500-289500, N 437500-442500
E0,N0,W,H=284500,437500,5000,5000
lid=np.full((H,W),np.nan,np.float32)
for f in glob.glob('lidar/dtm/*.asc'):
    h={};fh=open(f)
    for _ in range(6):
        k,v=fh.readline().split();h[k.lower()]=float(v)
    a=np.loadtxt(fh).astype(np.float32);a[a<=-90]=np.nan
    x0=int(h['xllcorner'])-E0;y0=int(h['yllcorner'])-N0;nr,nc=a.shape
    # row 0 of the file is the north edge
    rows=slice(H-(y0+nr),H-y0);cols=slice(x0,x0+nc)
    if x0<0 or y0<0 or x0+nc>W or y0+nr>H: continue
    sub=lid[rows,cols];m=np.isfinite(a);sub[m]=a[m]
print('lidar cover %.0f%%'%(100*np.isfinite(lid).mean()))
# 10 m grid onto 1 m (bilinear on its regular lattice)
b=np.load('dtm10.npy');xs=np.unique(b[:,0]);ys=np.unique(b[:,1])
G=np.full((len(ys),len(xs)),np.nan,np.float32)
G[np.searchsorted(ys,b[:,1]),np.searchsorted(xs,b[:,0])]=b[:,2]
# fill sea holes in the 10 m grid with the nearest value (only matters offshore)
inv=~np.isfinite(G);SEA=inv.astype(np.float32).copy();_,(iy,ix)=ndimage.distance_transform_edt(inv,return_indices=True);G=G[iy,ix]
YY,XX=np.mgrid[0:H,0:W];ex=E0+XX+0.5;ny=N0+(H-1-YY)+0.5
ci=(ex-xs[0])/10;ri=(ny-ys[0])/10
coarse=ndimage.gaussian_filter(ndimage.map_coordinates(G,[ri,ci],order=3,mode="nearest").astype(np.float32),5)
have=np.isfinite(lid)
seam=ndimage.map_coordinates(SEA,[ri,ci],order=1,mode='nearest')>0.5
print('sea share %.0f%%'%(100*seam.mean()))
off=np.nanmedian(lid[have]-coarse[have]);print('10 m vs lidar offset %.2f m'%off)
coarse+=off
# blend: weight 1 deep inside the lidar, 0 beyond it, over 40 m
d=ndimage.distance_transform_edt(have).astype(np.float32)
w=np.clip(d/40,0,1)
dem=np.where(have,lid*w+coarse*(1-w),coarse)
# small lidar holes (sand traps under water, etc.) were filled by the blend; keep sea at 0 or below
dem=np.maximum(dem,-2)
dem[seam&~have]=-1.0   # no ground in either model: the sea
# to UTM 29N 1 m over the course box
t=Transformer.from_crs(4326,32629,always_xy=True)
x0,y0=t.transform(-6.650,55.188);x1,y1=t.transform(-6.598,55.214)
x0,y0,x1,y1=int(x0),int(y0),int(x1)+1,int(y1)+1
UY,UX=np.mgrid[0:y1-y0,0:x1-x0];ux=x0+UX+0.5;uy=y1-UY-0.5
ti=Transformer.from_crs(32629,29903,always_xy=True)
ie,iN=ti.transform(ux.ravel(),uy.ravel())
c=(np.array(ie)-E0-0.5);r=(H-1)-(np.array(iN)-N0-0.5)
out=ndimage.map_coordinates(dem,[r,c],order=1,mode='nearest').reshape(ux.shape).astype(np.float32)
tifffile.imwrite('portrush_dem_utm29.tif',out)
print('UTM bbox',x0,y0,x1,y1,'shape',out.shape,'z %.1f..%.1f'%(out.min(),out.max()))
open('dem_bbox.txt','w').write(f'{x0},{y0},{x1},{y1}')
# quick relief picture, lidar coverage outlined
import cv2
v=np.clip((out-out.min())/(np.percentile(out,99.5)-out.min())*255,0,255).astype(np.uint8)
gy,gx=np.gradient(out);sh=np.clip(128+60*(gx-gy),0,255).astype(np.uint8)
img=cv2.merge([sh,(v*0.6+sh*0.4).astype(np.uint8),v])
cv2.imwrite('relief.jpg',cv2.resize(img,None,fx=0.25,fy=0.25))
