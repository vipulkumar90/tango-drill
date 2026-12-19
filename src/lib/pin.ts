/** Client-side mirror of the server PIN policy, used for live hints only. The server is the authority. */
export const normalizePin = (s: string) =>
  s.replace(/[ \t\n\v\f\r-]/g, '').replace(/[a-z]/g, (c) => c.toUpperCase())

export interface PinChecks {
  length: boolean
  chars: boolean
  distinct: boolean
  notShortDigits: boolean
  noRun: boolean
  differs: boolean
}
export function pinChecks(newPin: string, currentPin: string): PinChecks {
  const n = normalizePin(newPin)
  return {
    length: n.length >= 10 && n.length <= 64,
    chars: /^[A-Z0-9]*$/.test(n),
    distinct: new Set(n).size >= 5,
    notShortDigits: !(/^[0-9]+$/.test(n) && n.length < 12),
    noRun: !hasRun(n),
    differs: n.length > 0 && n !== normalizePin(currentPin),
  }
}
export const pinOk = (c: PinChecks) => Object.values(c).every(Boolean)

/** 6+ consecutive characters going up or down by one (ABCDEF, 123456). Hint only. */
function hasRun(n: string): boolean {
  for (const d of [1, -1]) {
    let len = 1
    for (let i = 1; i < n.length; i++) {
      len = n.charCodeAt(i) - n.charCodeAt(i - 1) === d ? len + 1 : 1
      if (len >= 6) return true
    }
  }
  return false
}
