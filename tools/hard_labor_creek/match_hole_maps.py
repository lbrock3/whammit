import cv2,numpy as np,sys,math
M=cv2.imread('esri.png')
OX,OY=300,550
M=M[OY:1700,OX:1650]
def tex(img,win):
    g=cv2.cvtColor(img,cv2.COLOR_BGR2GRAY).astype(np.float32)
    m=cv2.blur(g,(win,win)); m2=cv2.blur(g*g,(win,win))
    return np.sqrt(np.maximum(m2-m*m,0))
def openmap(img,thr,win):
    t=tex(img,win); o=(t<thr).astype(np.float32)
    o=cv2.morphologyEx(o,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    return cv2.GaussianBlur(o,(0,0),2)
OM=openmap(M,7.5,7)
cv2.imwrite('/tmp/om.jpg',(OM*255).astype(np.uint8))
H={1:(392,[(120,322)]),2:(330,[(122,349)]),3:(136,[]),4:(521,[(189,353),(173,223)]),5:(175,[]),6:(397,[(163,283)]),
7:(459,[(79,356)]),8:(421,[(145,311)]),9:(563,[(256,394),(209,263)]),10:(451,[(123,318)]),11:(340,[(229,346)]),
12:(159,[]),13:(346,[(202,342)]),14:(188,[]),15:(444,[(137,317)]),16:(330,[(207,376)]),17:(527,[(131,356),(152,227)]),18:(433,[(202,334)])}
def run(h,step=3):
    yd,aims=H[h]
    pts=[(165,573)]+aims+[(165,184)]
    L=sum(math.dist(pts[i],pts[i+1]) for i in range(len(pts)-1))
    f=(yd*0.9144)/L
    S=cv2.resize(cv2.imread(f's{h:02d}.png'),(330,717),interpolation=cv2.INTER_AREA)
    # UI mask: near white / near black pixels
    gs=cv2.cvtColor(S,cv2.COLOR_BGR2GRAY); hsv=cv2.cvtColor(S,cv2.COLOR_BGR2HSV)
    ui=((gs>225)|(gs<30)).astype(np.uint8); ui=cv2.dilate(ui,np.ones((9,9),np.uint8))
    valid=np.zeros(gs.shape,np.uint8); valid[105:(335 if h==1 else 640),5:325]=1
    valid[100:200,270:330]=0; valid[540:700,270:330]=0
    valid[ui>0]=0
    S2=cv2.resize(S,None,fx=f,fy=f,interpolation=cv2.INTER_AREA)
    V=cv2.resize(valid.astype(np.float32),(S2.shape[1],S2.shape[0]))
    OS=openmap(S2,7.5,5)
    teeS=np.array([165*f,573*f]); grnS=np.array([165*f,184*f])
    res=[]
    for ang in np.arange(0,360,step):
        hS,wS=OS.shape
        R=cv2.getRotationMatrix2D((wS/2,hS/2),ang,1.0)
        cos,sin=abs(R[0,0]),abs(R[0,1]); nW=int(hS*sin+wS*cos); nH=int(hS*cos+wS*sin)
        R[0,2]+=nW/2-wS/2; R[1,2]+=nH/2-hS/2
        T=cv2.warpAffine(OS,R,(nW,nH)); Mk=cv2.warpAffine(V,R,(nW,nH))
        ys,xs=np.where(Mk>0.5); a,b,c,d=ys.min(),ys.max(),xs.min(),xs.max()
        T=T[a:b,c:d]; Mk=(Mk[a:b,c:d]>0.5).astype(np.float32)
        if T.shape[0]>=OM.shape[0] or T.shape[1]>=OM.shape[1]: continue
        r=cv2.matchTemplate(OM,T,cv2.TM_CCOEFF_NORMED,mask=Mk)
        r=np.nan_to_num(r,nan=-1,posinf=-1,neginf=-1)
        # top few local maxima
        for _ in range(3):
            _,mx,_,loc=cv2.minMaxLoc(r)
            mp=lambda p:(R@np.array([p[0],p[1],1]))-np.array([c,a])+np.array(loc)+np.array([OX,OY])
            res.append((mx,ang,mp(teeS),mp(grnS)))
            cv2.circle(r,loc,25,-1,-1)
    res.sort(key=lambda t:-t[0])
    out=[]
    for b in res:
        if any(math.dist(b[3],o[3])<30 and math.dist(b[2],o[2])<30 for o in out): continue
        out.append(b)
        if len(out)>=5: break
    for b in out: print(h,'%.3f'%b[0],b[1],'tee',tuple(int(v) for v in b[2]),'grn',tuple(int(v) for v in b[3]),flush=True)
for h in map(int,sys.argv[1:]): run(h)
