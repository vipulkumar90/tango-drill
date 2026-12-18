// Convert neighbours.bin into the score.mjs input format. Usage: node scripts/neighbours-to-score.mjs [bin] > out.json
import fs from 'node:fs'
const dict = JSON.parse(fs.readFileSync('src/data/dict.json', 'utf8')).w
const b = fs.readFileSync(process.argv[2] ?? 'src/data/neighbours.bin')
const out = {}
let p = 8
for (let i = 0; i < dict.length; i++) {
  const c = b[p++], l = []
  for (let k = 0; k < c; k++, p += 3) {
    const j = (b[p] << 8) | b[p + 1], m = b[p + 2]
    l.push({ w: dict[j][0] + '|' + dict[j][1], why: m & 1 ? 'looks' : m & 2 ? 'reads' : 'means', s: 100 - k, syn: !!(m & 8) })
  }
  out[dict[i][0] + '|' + dict[i][1]] = l
}
process.stdout.write(JSON.stringify(out))
