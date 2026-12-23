import json,glob,sys,xml.etree.ElementTree as ET
from collections import Counter
K='{http://kanjivg.tagaini.net}'
root=ET.parse(glob.glob('raw/kanjivg-*.xml')[0]).getroot()
kd={c['literal']:c for c in json.load(open(glob.glob('raw/kanjidic2*.json')[0],encoding='utf-8'))['characters']}
krad=json.load(open(glob.glob('raw/kradfile*.json')[0],encoding='utf-8'))['kanji']
d=json.load(open('D:/Project/Claude/tango-drill/src/data/dict.json',encoding='utf-8'))
f=Counter(c for w in d['w'] for c in set(w[0]) if '\u4e00'<=c<='\u9fff')
def mean(c):
    g=(kd.get(c,{}).get('readingMeaning') or {}).get('groups',[])
    return [m['value'] for x in g for m in x['meanings'] if m['lang']=='en']
def kids(g):
    out=[]
    for c in g.findall('g'):
        e=c.get(K+'element')
        out+= [(e,c.get(K+'original'),c)] if e else kids(c)
    return out
dec={}
for k in root.findall('kanji'):
    g=k.find('g'); e=g.get(K+'element')
    if e and len(e)==1: dec[e]=([(a,o,c.get(K+'part')) for a,o,c in kids(g)], len(list(g.iter('path'))), g)
def direct(g): return len(g.findall('path'))
if __name__=='__main__':
    top=[c for c,_ in f.most_common(900)]
    ok=[c for c in top if len({a for a,_,_ in dec[c][0]})>=2]
    print('decomposable in top900',len(ok),'single',len([c for c in top[:500] if c not in ok]))
    pc=Counter(a for c in ok[:500] for a,_,_ in dec[c][0])
    print('distinct parts',len(pc)); print('no KANJIDIC meaning:',''.join(p for p in pc if not mean(p)))
    print('originals',{a:o for c in ok[:500] for a,o,_ in dec[c][0] if o})
    for c in '待持特休情議働駅最経験雰囲歌気時': print(c,[(a,o,p) for a,o,p in dec[c][0]] if c in dec else None,krad.get(c),mean(c)[:3])
    print('loose strokes at top level:',''.join(c for c in ok[:500] if direct(dec[c][2])))
