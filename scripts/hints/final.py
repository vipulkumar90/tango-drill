import json
R=lambda f:json.load(open(f,encoding='utf-8'))
DROP=set('鋭悦閲税説脱尊猶然画舎告嘆且甚勘堪延確鶴')  # parts that are not really drawn that way
RENAME={'士':'samurai','亭':'pavilion'}
P0=R('parts.json'); P={k:[[g,RENAME.get(g,m)] for g,m in v] for k,v in P0.items() if k not in DROP}
rej={x['k'] for x in R('review.json')['reject']}|{'遅'}  # my own: "fake corpse"
hints={o['k']:o for o in R('all.json') if o['k'] in P and o['k'] not in rej and P[o['k']]==P0[o['k']]}
