import sys;sys.path.insert(0,'.')
from final import *
from plan import dec,H,res
def dup(c):
    s=[];u=set()
    for a,o,p in dec[c][0]:
        if (a,o) in u and p: continue
        u.add((a,o)); s+=res(a,o,None,H)
    return len(set(s))<len(s)
rep=[k for k in P if dup(k)]; pr={x['k'] for x in R('partsreview.json')['reject']}
print('repeated parts',len(rep),''.join(rep)); gone=set(rep)|pr
out={k:[v]+([hints[k]['m'],hints[k]['h']] if k in hints else []) for k,v in P.items() if k not in gone}
n=sum(len(v)==3 for v in out.values()); print('kanji',len(out),'with sentence',n)
from collections import Counter
f=Counter(c for w in json.load(open('D:/Project/Claude/tango-drill/src/data/dict.json',encoding='utf-8'))['w'] for c in set(w[0]) if '\u4e00'<=c<='\u9fff'); T=sum(f.values())
print('share of kanji uses: sentence %.0f%%, parts %.0f%%'%(100*sum(f[k] for k,v in out.items() if len(v)==3)/T,100*sum(f[k] for k in out)/T))
json.dump(out,open('D:/Project/Claude/tango-drill/src/data/hints.json','w',encoding='utf-8',newline=''),ensure_ascii=False,separators=(',',':'))
