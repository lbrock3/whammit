# Woodland: most of the conifers are small northern pines (white / red / Scots), not spruces.
# Spruces that stand in planted rows (their spruce neighbours lie along one line) stay spruces;
# the rest become NPINE (kind 8), a little shorter, as the club's pines are small.
import sys,json,numpy as np
C='/home/claude/whammit/courses/woodland.json';c=json.load(open(C))
R=float(sys.argv[1]) if len(sys.argv)>1 else 11;LIN=float(sys.argv[2]) if len(sys.argv)>2 else 8
tot=rows=0
for h in c['holes']:
    T=h['extra_trees'];idx=[i for i,t in enumerate(T) if t[4]==4]
    if not idx: continue
    P=np.array([[T[i][0],T[i][1]] for i in idx])
    for k,i in enumerate(idx):
        d=np.hypot(*(P-P[k]).T);nb=P[(d<R)]
        row=False
        if len(nb)>=4:
            ev=np.linalg.eigvalsh(np.cov((nb-nb.mean(0)).T));row=ev[1]>LIN*max(ev[0],0.05)
        tot+=1
        if row: rows+=1
        elif '--write' in sys.argv:
            T[i][4]=8;T[i][2]=round(T[i][2]*0.8,1);T[i][3]=round(min(T[i][3],T[i][2]*0.33),1)
print('spruces',tot,'kept in rows',rows,'to pines',tot-rows)
if '--write' in sys.argv: json.dump(c,open(C,'w'),separators=(',',':'))
