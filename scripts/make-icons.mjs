/* global Buffer, URL */
// Writes public/icon-192.png, icon-512.png, apple-touch-icon.png (same mark as public/icon.svg). Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const BG = [0x0f, 0x13, 0x18]
const FG = [0x8f, 0xb5, 0xee]
// [x, y, w, h] on a 100-unit grid; keep in sync with icon.svg
const RECTS = [
  [33, 20, 6, 8],
  [61, 20, 6, 8],
  [47, 34, 6, 54],
  [30, 36, 40, 6],
  [30, 62, 40, 6],
  [30, 36, 6, 32],
  [64, 36, 6, 32],
  [30, 50, 40, 6],
  [24, 74, 52, 6],
]

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = (b) => {
  let c = 0xffffffff
  for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const t = Buffer.from(type)
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const sum = Buffer.alloc(4)
  sum.writeUInt32BE(crc(Buffer.concat([t, data])))
  return Buffer.concat([len, t, data, sum])
}

function png(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const gx = (x + 0.5) * (100 / size)
      const gy = (y + 0.5) * (100 / size)
      const on = RECTS.some(([rx, ry, w, h]) => gx >= rx && gx < rx + w && gy >= ry && gy < ry + h)
      raw.set(on ? FG : BG, y * (size * 3 + 1) + 1 + x * 3)
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
])
  writeFileSync(new URL(`../public/${name}`, import.meta.url), png(size))
