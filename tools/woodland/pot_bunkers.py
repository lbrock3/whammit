# Woodland 6 and 8: the bunkers left of the green as Links-style pot bunkers (Pete Dye's): sunk about
# 4 ft with a near-vertical stacked-sod face on the green side and a gentler grass slope out the back.
import sys,json,math,zlib,base64,numpy as np
sys.path.insert(0,'/home/claude/whammit/tools');from match_greens import decode
from scipy import ndimage
C='/home/claude/whammit/courses/woodland.json';c=json.load(open(C))
DEPTH=1.35   # yds
for hn,picks in ((6,[(44.6,458.5),(40.9,425.4),(53.1,427.8)]),(8,[(49.1,206.7),(45.2,218.0),(32.3,237.4)])):
    h=c['holes'][hn-1];z,t=decode(h);z=z.astype(np.float64);t=t.copy();rows,cols=t.shape
    lab,n=ndimage.label(t==3);g=h['green']['center']
    Y,X=np.mgrid[0:rows,0:cols];u=(X+.5)/2;v=(Y+.5)/2
    for px,py in picks:
        k=lab[int(py*2),int(px*2)]
        if k==0:
            d,(iy,ix)=ndimage.distance_transform_edt(lab==0,return_indices=True);k=lab[iy[int(py*2),int(px*2)],ix[int(py*2),int(px*2)]]
        b=lab==k
        ring=ndimage.binary_dilation(b,iterations=5)&~b
        rim=np.percentile(z[ring],50)
        inside=ndimage.distance_transform_edt(b)/2            # yds in from the edge
        # which edge faces the green: the face is steep there
        cy,cx=np.argwhere(b).mean(0)/2;gx,gy=g[0]-cx,g[1]-cy;L=math.hypot(gx,gy);gx,gy=gx/L,gy/L
        toward=((u-cx)*gx+(v-cy)*gy);span=max(1e-3,np.abs(toward[b]).max())
        f=np.clip(toward/span,-1,1)                          # +1 green side, -1 back
        ramp=np.where(f>0.15,0.45,1.6)                       # yds to reach full depth
        floor=rim-DEPTH
        z[b]=np.minimum(z[b],(rim-DEPTH*np.clip(inside/ramp,0,1))[b])
        # the face: one cell of grass wall standing up on the green side, a raised lip behind it
        edge=b&(inside<=0.5)&(f>0.15)
        t[edge]=0
        lip=ring&ndimage.binary_dilation(edge,iterations=2)&~np.isin(t,[2,6])
        z[lip]=np.maximum(z[lip],rim+0.25)
        # a gentle back slope of rough into the bunker
        back=ndimage.binary_dilation(b,iterations=4)&~b&(f<0)&~np.isin(t,[1,2,5,6])
        dd=ndimage.distance_transform_edt(~b)[back]/2
        z[back]=np.minimum(z[back],rim-DEPTH*0.25*(1-dd/2).clip(0,1))
        h['extra_trees']=[tr for tr in h['extra_trees'] if not (0<=int(tr[1]*2)<rows and 0<=int(tr[0]*2)<cols and ndimage.binary_dilation(b,iterations=4)[int(tr[1]*2),int(tr[0]*2)])]
        print(hn,'bunker at',round(cx,1),round(cy,1),'area',b.sum()/4,'rim',round(rim,2),'floor now',round(z[b].min(),2))
    lo,hi=h['height_range'];lo2=min(lo,float(z.min()));hi2=max(hi,float(z.max()))
    if lo2<lo: print('  range low moves',lo,'->',lo2)
    h['height_range']=[round(lo2,3),round(hi2,3)]
    q=np.round((z-lo2)/(h['height_range'][1]-lo2)*65535).astype(np.int64)
    d=(np.diff(np.concatenate([np.zeros((rows,1),np.int64),q],1),axis=1)%65536).astype('<u2') if h['height_delta'] else q.astype('<u2')
    h['height_u16_z']=base64.b64encode(zlib.compress(d.tobytes(),9)).decode()
    h['terrain_u8_z']=base64.b64encode(zlib.compress(t.astype(np.uint8).tobytes(),9)).decode()
    z2,_=decode(h);print('  roundtrip err',np.abs(z2-z).max())
json.dump(c,open(C,'w'),separators=(',',':'))
