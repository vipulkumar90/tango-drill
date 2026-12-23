import json,glob
from collections import Counter
R=lambda f:json.load(open(f,encoding='utf-8'))
krad=json.load(open(glob.glob('raw/kradfile*.json')[0],encoding='utf-8'))['kanji']; P=R('parts.json'); rev={x['k']:x['why'] for x in R('review.json')['reject']}
# KRADFILE writes radical forms with stand-in kanji
V={'亻':'化','氵':'汁','⻌':'込','扌':'扎','刂':'刈','艹':'艾','⻖':'阡','⻏':'邦','忄':'忙','礻':'礼','衤':'初','灬':'杰','罒':'買','犭':'犯','⺨':'犯','⺌':'尚','耂':'老','攵':'攵','八':'ハ','卜':'卜','飠':'食','氺':'水','⺷':'羊','⺤':'爪','儿':'儿','宀':'宀','疒':'疔','厶':'厶','彡':'彡','廾':'廾','夂':'夂','丁':'丁','日':'日','癶':'癶','頁':'頁','凵':'凵','囗':'囗','冖':'冖','王':'王','聿':'聿','彳':'彳','气':'气','卩':'卩','尸':'尸','殳':'殳','隹':'隹','戈':'戈','匕':'匕','几':'几','廴':'廴','广':'广','厂':'厂','冫':'冫','禾':'禾','亠':'亠','勹':'勹','酉':'酉','辰':'辰','豕':'豕'}
def need(g):
    if g in V: return {V[g]}
    return set(krad.get(g,[g]))
bad={}
for k,ps in P.items():
    have=set(krad.get(k,[]))
    miss={g:need(g)-have for g,_ in ps if not (need(g)<=have or g in have)}
    if miss: bad[k]=miss
if __name__=='__main__':
    print('flagged',len(bad),'of',len(P)); print('reviewer PARTS also flagged:',{k:(k in bad) for k in rev if rev[k].startswith('PARTS')})
    c=Counter((g,''.join(sorted(m))) for v in bad.values() for g,m in v.items())
    for (g,m),n in c.most_common(70): print(g,'needs',m,n,''.join(k for k in bad if g in bad[k])[:14],end=' ; ')
