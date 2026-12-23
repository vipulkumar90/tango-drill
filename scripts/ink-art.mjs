// Draws the brush frames, slashes, ink splash and paper fibres of the Paper & Glow style into src/ui/ink/*.svg.
// Plain paths instead of SVG filters: they look the same in every browser and cost a phone nothing. Same seed, same art.
import { writeFileSync } from 'node:fs'
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647)
const jit = (a) => (rnd() - 0.5) * 2 * a
const f = (n) => +n.toFixed(1)
/** Closed soft curve: the points pull the line, it passes through the middles between them. */
const poly = (pts) => {
  const mid = (i) => {
    const [a, b] = [pts[i], pts[(i + 1) % pts.length]]
    return `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`
  }
  return `M${mid(pts.length - 1)}${pts.map((p, i) => `Q${f(p[0])} ${f(p[1])} ${mid(i)}`).join('')}Z`
}
const save = (name, w, h, body, extra = '') =>
  writeFileSync(
    `src/ui/ink/${name}.svg`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"${extra}>${body}</svg>\n`,
  )

/** Points along a rounded rectangle `inset` from the edge, wobbling by `a`. */
function ring(w, h, inset, r, a, step) {
  const pts = []
  const line = (x1, y1, x2, y2) => {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / step))
    for (let i = 0; i < n; i++)
      pts.push([x1 + ((x2 - x1) * i) / n + jit(a), y1 + ((y2 - y1) * i) / n + jit(a)])
  }
  const arc = (cx, cy, from) => {
    for (let i = 0; i < 4; i++) {
      const t = from + (Math.PI / 2) * (i / 4)
      pts.push([cx + Math.cos(t) * r + jit(a / 2), cy + Math.sin(t) * r + jit(a / 2)])
    }
  }
  const [x0, y0, x1, y1] = [inset, inset, w - inset, h - inset]
  line(x0 + r, y0, x1 - r, y0)
  arc(x1 - r, y0 + r, -Math.PI / 2)
  line(x1, y0 + r, x1, y1 - r)
  arc(x1 - r, y1 - r, 0)
  line(x1 - r, y1, x0 + r, y1)
  arc(x0 + r, y1 - r, Math.PI / 2)
  line(x0, y1 - r, x0, y0 + r)
  arc(x0 + r, y0 + r, Math.PI)
  return pts
}
const band = (w, h, inset, thick, r, a, step = 9) =>
  poly(ring(w, h, inset, r, a, step)) +
  poly(ring(w, h, inset + thick, Math.max(1, r - thick), a, step))
/** A tapered brush stroke with a dry, split tail. */
function stroke(x1, y1, x2, y2, thick) {
  const [dx, dy] = [x2 - x1, y2 - y1]
  const len = Math.hypot(dx, dy)
  const [nx, ny] = [-dy / len, dx / len]
  const up = []
  const down = []
  for (let i = 0; i <= 14; i++) {
    const t = i / 14
    const half = (thick / 2) * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.06)) ** 0.7
    const [x, y] = [x1 + dx * t, y1 + dy * t]
    up.push([x + nx * (half + jit(half * 0.22)), y + ny * (half + jit(half * 0.22))])
    down.unshift([x - nx * (half + jit(half * 0.22)), y - ny * (half + jit(half * 0.22))])
  }
  return poly([...up, ...down])
}
const blob = (cx, cy, r) =>
  poly(
    Array.from({ length: 7 }, (_, i) => {
      const t = (i / 7) * Math.PI * 2
      return [cx + Math.cos(t) * r * (1 + jit(0.3)), cy + Math.sin(t) * r * (1 + jit(0.3))]
    }),
  )

const W = 360
const H = 240
const frame = (name, color, bands) =>
  save(
    name,
    W,
    H,
    `<path fill="${color}" fill-rule="evenodd" d="${bands.map((b) => band(W, H, ...b)).join('')}"/>`,
    ' preserveAspectRatio="none"',
  )
frame('frame-paper', '#14171a', [[1.5, 2.4, 7, 1.1, 16]])
frame('boss-paper', '#14171a', [
  [2.5, 5.5, 8, 2.1, 17],
  [13, 1.4, 5, 0.5, 20],
])
frame('boss-glow', '#ff5a2e', [
  [2.5, 4, 8, 1.8, 17],
  [11, 1.2, 5, 0.4, 20],
])
save(
  'slash',
  180,
  90,
  `<path fill="#e2401f" d="${stroke(4, 84, 172, 8, 8)}${stroke(30, 86, 176, 22, 3)}${stroke(8, 66, 90, 30, 2)}${blob(150, 34, 2.4)}${blob(162, 40, 1.4)}${blob(60, 76, 1.8)}"/>`,
)
let drops = ''
for (let i = 0; i < 46; i++) {
  const t = rnd() * Math.PI * 2
  const d = 62 + rnd() ** 1.6 * 72
  drops += blob(140 + Math.cos(t) * d, 140 + Math.sin(t) * d, 0.8 + rnd() ** 3 * 6.5)
}
save('splash', 280, 280, `<path fill="#e2401f" d="${drops}"/>`)
let fibres = ''
for (let i = 0; i < 34; i++) {
  const [x, y] = [rnd() * 340, rnd() * 340]
  fibres += `M${f(x)} ${f(y)}q${f(jit(26))} ${f(jit(26))} ${f(jit(60))} ${f(jit(60))}`
}
save(
  'washi',
  340,
  340,
  `<path fill="none" stroke="#33453d" stroke-opacity=".13" stroke-width=".7" d="${fibres}"/>`,
)
