# Reshapes the broad slopes of each green of a course to its 18Birdies green map (red high, blue
# low), keeping the finer contours already in the course, then re-cuts any hole that is no
# longer on a spot under 3%.  Works for any course with one green-map thumbnail per hole.
# usage: python3 tools/match_greens.py course.json out.json THUMB_DIR [holes, e.g. 2,5,11]
# THUMB_DIR holds t1.png..t18.png, the green-map thumbnails cropped from the 18Birdies hole
# screens (iPhone screenshot pixels 1124,445 to 1291,612).
import json, zlib, base64, numpy as np, sys
from PIL import Image
from scipy import ndimage
RES=2
def decode(h):
    rows, cols = int(round(h['length']*RES)), int(round(h['width']*RES))
    u = np.frombuffer(zlib.decompress(base64.b64decode(h['height_u16_z'])), dtype='<u2').astype(np.int64).reshape(-1)
    assert u.size==rows*cols, (u.size, rows, cols)
    u=u.reshape(rows,cols)
    if h.get('height_delta'): u=np.cumsum(u,axis=1)%65536
    lo,hi=h['height_range']; z=lo+u/65535*(hi-lo)
    t=np.frombuffer(zlib.decompress(base64.b64decode(h['terrain_u8_z'])),dtype=np.uint8).reshape(rows,cols)
    return z,t
def green_mask(h,t):
    lab,_=ndimage.label(t==2)
    cx,cy=h['green']['center']; r,c=int(cy*RES),int(cx*RES)
    l=lab[r,c]
    if l==0:
        # nearest green cell
        d=ndimage.distance_transform_edt(lab==0,return_indices=True)[1]; l=lab[d[0][r,c],d[1][r,c]]
    return lab==l
def thumb(path):
    im=np.asarray(Image.open(path).convert('RGB')).astype(float)/255
    import colorsys
    H=np.zeros(im.shape[:2]);S=np.zeros_like(H);V=np.zeros_like(H)
    mx=im.max(2);mn=im.min(2);V=mx;S=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-6),0)
    r,g,b=im[...,0],im[...,1],im[...,2];d=np.maximum(mx-mn,1e-6)
    h=np.where(mx==r,((g-b)/d)%6,np.where(mx==g,(b-r)/d+2,(r-g)/d+4))*60
    col=(S>0.45)&(V>0.45)
    val=np.clip((240-h)/240,0,1)
    # inside of green: fill holes (arrows)
    inside=ndimage.binary_fill_holes(ndimage.binary_closing(col,iterations=2))
    inside=ndimage.binary_opening(inside,iterations=2)
    lab,n=ndimage.label(inside); sz=ndimage.sum(inside,lab,range(1,n+1)); inside=lab==(1+int(np.argmax(sz)))
    # fill arrow pixels from nearest coloured pixel
    good=col&inside
    idx=ndimage.distance_transform_edt(~good,return_indices=True)[1]
    val=val[idx[0],idx[1]]
    return inside, ndimage.uniform_filter(val,5)
def place(mask_t, val_t, mask_g):
    """resample thumbnail values onto the green grid (display orientation: up = far side = high row)."""
    G=mask_g[::-1]  # flip so row 0 = far side
    gy,gx=np.nonzero(G); ty,tx=np.nonzero(mask_t)
    # scale by matching sqrt(area) — more robust than bbox
    k=np.sqrt(mask_t.sum()/G.sum())
    cgy,cgx=gy.mean(),gx.mean(); cty,ctx=ty.mean(),tx.mean()
    out=np.full(G.shape,np.nan)
    yy,xx=np.nonzero(G)
    py=np.clip(np.round(cty+(yy-cgy)*k).astype(int),0,mask_t.shape[0]-1)
    px=np.clip(np.round(ctx+(xx-cgx)*k).astype(int),0,mask_t.shape[1]-1)
    v=val_t[py,px]; ok=mask_t[py,px]
    out[yy[ok],xx[ok]]=v[ok]
    iou=ok.mean()
    return out[::-1], iou
from scipy import ndimage
def encode(h,z):
    lo=np.floor(z.min()*1000)/1000; hi=max(lo+0.01,np.ceil(z.max()*1000)/1000)
    q=np.round((z-lo)/(hi-lo)*65535).astype(np.int64)
    d=np.diff(np.c_[np.zeros((q.shape[0],1),np.int64),q],axis=1)&0xffff
    h['height_u16_z']=base64.b64encode(zlib.compress(d.astype('<u2').tobytes(),9)).decode()
    h['height_delta']=True; h['height_range']=[float(lo),float(hi)]
def smooth_in(a,m,s):
    w=ndimage.gaussian_filter(m.astype(float),s); return ndimage.gaussian_filter(np.where(m,a,0),s)/np.maximum(w,1e-6)
def slope_at(z,x,y):
    r,cc=int(y*RES),int(x*RES); gy,gx=np.gradient(z,1/RES); return np.hypot(gx[r,cc],gy[r,cc])
def main():
    src,dst,TD=sys.argv[1],sys.argv[2],sys.argv[3]
    ONLY=set(int(x) for x in sys.argv[4].split(',')) if len(sys.argv)>4 else None   # optional: only these holes
    c=json.load(open(src))
    SIG=3*RES   # cells: broad shape vs fine detail split (~3 yds)
    for i,h in enumerate(c['holes']):
        if ONLY and i+1 not in ONLY: continue
        z,t=decode(h); g=green_mask(h,t)
        mt,vt=thumb(f'{TD}/t{i+1}.png'); v,_=place(mt,vt,g)
        m=g&~np.isnan(v)
        # map value -> height, same spread as the lidar green
        T=np.full(z.shape,np.nan)
        T[m]=z[m].mean()+(v[m]-v[m].mean())*z[m].std()/max(v[m].std(),1e-6)
        # fill unmapped green cells from nearest
        idx=ndimage.distance_transform_edt(~m,return_indices=True)[1]; T=T[idx[0],idx[1]]
        D=smooth_in(T,g,SIG)-smooth_in(z,g,SIG)          # broad-shape correction on the green
        # extend outward and fade over ~5 yds so fringe/collars follow without a step
        dist=ndimage.distance_transform_edt(~g)/RES
        Dx=D[idx[0],idx[1]] if True else D
        idg=ndimage.distance_transform_edt(~g,return_indices=True)[1]; Dx=D[idg[0],idg[1]]
        fade=np.clip(1-dist/5,0,1); fade=fade*fade*(3-2*fade)
        zn=z+Dx*fade
        before=[slope_at(z,*p) for p in h['pins']]; after=[slope_at(zn,*p) for p in h['pins']]
        gy,gx=np.gradient(zn,1/RES); s=np.hypot(gx,gy)
        gy0,gx0=np.gradient(z,1/RES); s0=np.hypot(gx0,gy0)
        corr=np.corrcoef(zn[m],v[m])[0,1]
        print(f"{i+1:2d} corr->{corr:+.2f} mean slope {s0[g].mean()*100:.1f}->{s[g].mean()*100:.1f}% p95 {np.percentile(s0[g],95)*100:.1f}->{np.percentile(s[g],95)*100:.1f}% pins {" ".join(f"{a*100:.1f}" for a in before)} -> {" ".join(f"{a*100:.1f}" for a in after)}")
        # holes cut only where a ball can stop (<=3% for about a yard round), >=3 yds from the edge
        flat=ndimage.uniform_filter((s<=0.03).astype(float),RES+1)>0.99
        inner=ndimage.uniform_filter(g.astype(float),6*RES+1)>0.97
        ok=lambda p: inner[int(p[1]*RES),int(p[0]*RES)] and flat[int(p[1]*RES),int(p[0]*RES)]
        n=len(h['pins']); keep=[p for p in h['pins'] if ok(p)]
        ys,xs=np.nonzero(inner&flat); rng=np.random.default_rng(200+i)
        for _ in range(2000):
            if len(keep)>=n or not len(xs): break
            k=rng.integers(len(xs)); p=[round((xs[k]+.5)/RES,1),round((ys[k]+.5)/RES,1)]
            if all(np.hypot(p[0]-q[0],p[1]-q[1])>7 for q in keep): keep.append(p)
        # first pin stays the first if it survived (tournament pins)
        moved=n-sum(1 for p in h['pins'] if ok(p))
        if moved: print(f'   moved {moved} pin(s); {len(keep)} pins')
        h['pins']=keep
        encode(h,zn)
    json.dump(c,open(dst,'w'),separators=(',',':'))

if __name__ == "__main__":
    main()