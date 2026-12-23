from parts import *
def common(c):
    m=kd.get(c,{}).get('misc',{}); return bool(m.get('grade') and m['grade']<=8)
def res(a,o,g,H,depth=0):
    """part -> list of (glyph, meaning) using the hand table, then common kanji, else its own parts"""
    for key in ((a,o),(a,None)):
        if key in H: return [(a,H[key])] if H[key] else None
    if common(a) and not o and mean(a): return [(a,mean(a)[0])]
    if a in dec and depth<3:
        ks,_,gg=dec[a]
        if len({x for x,_,_ in ks})>=2 and not direct(gg):
            out=[]
            for x,y,_ in ks:
                r=res(x,y,None,H,depth+1)
                if not r: return None
                out+=r
            return out
    return None
def allparts(c,H):
    ks,_,g=dec[c]
    if direct(g): return None
    seen=[];used=set()
    for a,o,p in ks:
        if (a,o) in used and p: continue
        used.add((a,o)); r=res(a,o,None,H)
        if not r: return None
        seen+=r
    return list(dict.fromkeys(seen))
if __name__=='__main__':
    top=[c for c,_ in f.most_common(1100)]; ok=[c for c in top if len({a for a,_,_ in dec[c][0]})>=2]
    good=[];bad=Counter();pm=Counter()
    for c in ok[:620]:
        for a,o,_ in dec[c][0]:
            r=res(a,o,None,{})
            if r:
                for x in r: pm[x]+=1
            else: bad[(a,o)]+=1
    print('UNRESOLVED',' '.join(f"{a}{'<'+o if o else ''}:{n}" for (a,o),n in bad.most_common()))
    print('RESOLVED',' '.join(f"{a}={m}" for (a,m),n in pm.most_common()))
