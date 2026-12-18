/** Decoder for the packed top-8 word-neighbour table (src/data/NEIGHBOURS-FORMAT.md, "TDN1").
 *  Row i belongs to dict.json `w[i]`; entries are best first. */
export const TAG = { looks: 1, reads: 2, means: 4, syn: 8, homophone: 16, sameSurface: 32 } as const

export interface Neighbours {
  words: number
  /** neighbours of dict word `i`: [dictIndex, bits][] */
  row(i: number): [number, number][]
}

export function decodeNeighbours(b: Uint8Array): Neighbours {
  if (b.length < 8 || String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) !== 'TDN1')
    throw new Error('bad neighbours table')
  const words = (b[4]! | (b[5]! << 8) | (b[6]! << 16) | (b[7]! << 24)) >>> 0
  const off = new Uint32Array(words)
  let o = 8
  for (let i = 0; i < words; i++) {
    if (o >= b.length) throw new Error('truncated neighbours table')
    off[i] = o
    o += 1 + b[o]! * 3
  }
  if (o > b.length) throw new Error('truncated neighbours table')
  return {
    words,
    row(i) {
      if (i < 0 || i >= words) return []
      const s = off[i]!
      const out: [number, number][] = []
      for (let k = 0; k < b[s]!; k++) {
        const p = s + 1 + k * 3
        out.push([(b[p]! << 8) | b[p + 1]!, b[p + 2]!])
      }
      return out
    },
  }
}

/** Fetches the table (a hashed asset, cached by the service worker). */
export async function loadNeighbours(): Promise<Neighbours> {
  const url = (await import('../data/neighbours.bin?url')).default
  const res = await fetch(url)
  if (!res.ok) throw new Error('neighbours fetch ' + res.status)
  return decodeNeighbours(new Uint8Array(await res.arrayBuffer()))
}
