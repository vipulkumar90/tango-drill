// node check.mjs N -> validates outN.json against inN.json
/* global console, process */
import { readFileSync } from 'node:fs'
const n=process.argv[2], rd=f=>JSON.parse(readFileSync(f,'utf8')), src=rd(`in${n}.json`), out=rd(`out${n}.json`), by=new Map(src.map(i=>[i.k,i])), err=[], seen={}
const e=(k,m)=>err.push(`${k}: ${m}`)
if(JSON.stringify(out.map(o=>o.k))!==JSON.stringify(src.map(i=>i.k))) e('ALL','kanji list or order differs from the input')
for(const o of out){const s=by.get(o.k); if(!s){e(o.k,'not in input');continue}
 if(Object.keys(o).sort().join()!=='h,k,m'){e(o.k,'keys must be k, m, h');continue}
 const {k,m,h}=o,tags=[...h.matchAll(/\{([^{}]*)\}/g)].map(x=>x[1]),marks=[...h.matchAll(/\*([^*]+)\*/g)],plain=h.replace(/[{}*]/g,'')
 if(!s.meanings.includes(m)) e(k,`m "${m}" is not one of the meanings`)
 if(JSON.stringify([...tags].sort())!==JSON.stringify([...s.parts].sort())) e(k,`parts in braces ${tags} must be exactly ${s.parts}, once each`)
 if(marks.length!==1) e(k,'exactly one *meaning* marker needed')
 if(plain.length>95) e(k,`${plain.length} characters, max 95`)
 if(/[^\x20-\x7e]/.test(h)) e(k,'plain ASCII English only')
 if(!/^[A-Z"{*]/.test(h)||!/[.!?]"?$/.test(h)) e(k,'must be a full sentence')
 if(/\b(ancient|originally|character|kanji|radical|symbol|pictograph|represents|etymolog\w*|kill\w*|suicide|sex\w*)\b/i.test(plain)) e(k,'banned word')
 const key=h.replace(/\{[^}]*\}|\*[^*]*\*/g,'_').toLowerCase(); if(seen[key]) e(k,`same sentence frame as ${seen[key]}`); seen[key]=k}
console.log(err.join('\n')||`OK ${out.length} hints`); process.exitCode=err.length?1:0
