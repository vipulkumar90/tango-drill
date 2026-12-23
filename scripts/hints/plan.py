from resolve import *; from table import H
import random
def loose(g):  # strokes not inside any named part
    return len(g.findall('path'))+sum(loose(c) for c in g.findall('g') if not c.get(K+'element'))
def npath(g): return len(list(g.iter('path')))
modes={}
for k in root.findall('kanji'):
    for g in k.iter('g'):
        e=g.get(K+'element')
        if e and not g.get(K+'part'): modes.setdefault((e,g.get(K+'original')),Counter())[npath(g)]+=1
def full(a):  # each part drawn with all of its own strokes (党 is not 尚+兄: they would share strokes)
    tot=Counter();cnt=Counter()
    for x,o,g in kids(dec[a][2]):
        tot[x,o,g.get(K+'number')]+=npath(g)
        cnt[x,o,g.get(K+'number')]+=(1 if g.get(K+'part') in (None,'1') else 0)
    for (x,o,_),n in tot.items():
        c=max(1,cnt[x,o,_])
        want=set(kd[x]['misc']['strokeCounts']) if x in kd and not o else set()
        if (x,o) in modes: want.add(modes[x,o].most_common(1)[0][0])
        if want and n not in {w*c for w in want}: return False
        if x in kd and not o and n!=kd[x]['misc']['strokeCounts'][0]*c: return False
    return True
def sound(a,depth=0):  # every stroke of a, and of each part we split further, belongs to a named part
    if depth>3: return False
    ks,n,g=dec[a]
    if loose(g) or not full(a): return False
    if n not in kd.get(a,{}).get('misc',{}).get('strokeCounts',[n]): return False
    for x,o,_ in ks:
        if (x,o) in H or (x,None) in H and (x,o) not in H: 
            continue
        if common(x) and not o and mean(x): continue
        if x not in dec or not sound(x,depth+1): return False
    return True
cards=json.load(open('D:/Project/Claude/tango-drill/src/data/kanji-cards.json',encoding='utf-8'))
P={};drop=Counter()
for c in cards:
    if c not in dec or len({a for a,_,_ in dec[c][0]})<2: drop['one shape']+=1; continue
    if not sound(c): drop['strokes not covered']+=1; continue
    r=allparts(c,H)
    if not r: drop['part without a safe name']+=1; continue
    if not 2<=len(r)<=3 or len({m for _,m in r})<len(r) or any(g==c for g,_ in r): drop['too many or repeated parts']+=1; continue
    if {m for _,m in r}&{w for x in mean(c) for w in x.lower().split()}: drop['part name = meaning']+=1; continue
    P[c]=r
order=[c for c,_ in f.most_common() if c in P]
if __name__=='__main__':
    old=json.load(open('out0.json',encoding='utf-8')); print(len(P),dict(drop)); print('pilot dropped',''.join(o['k'] for o in old if o['k'] not in P))
    print('kept 党主?',[c in P for c in '党主'])
    ex={}
    for w,r,g in d['w']:
        for c in set(w):
            if c in P and len(ex.setdefault(c,[]))<3 and len(w)<=3: ex[c].append(f'{w} {g[:40]}')
    items=[{'k':c,'parts':[m for _,m in P[c]],'meanings':[m for m in mean(c) if '(' not in m][:5],'words':ex.get(c,[])} for c in order[:500] if c not in {o['k'] for o in old}]
    assert all(i['meanings'] for i in items)
    n=-(-len(items)//3); print('to write',len(items))
    for b in range(3): json.dump(items[b*n:(b+1)*n],open(f'in{b+1}.json','w',encoding='utf-8'),ensure_ascii=False,indent=0)
    json.dump({c:P[c] for c in P},open('parts.json','w',encoding='utf-8'),ensure_ascii=False)
    random.seed(21); print(' | '.join(c+' '+'+'.join(g+m for g,m in P[c]) for c in random.sample(order[:500],60)))
