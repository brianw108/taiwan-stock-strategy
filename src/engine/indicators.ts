import type { Num } from './types'

/** 簡單移動平均（收盤價）；資料不足回傳 null */
export function sma(v: number[], n: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null)
  let sum = 0
  for (let i = 0; i < v.length; i++) {
    sum += v[i]
    if (i >= n) sum -= v[i - n]
    if (i >= n - 1) out[i] = sum / n
  }
  return out
}

/** RSI（Wilder 平滑） */
export function rsi(c: number[], n: number): Num[] {
  const out: Num[] = new Array(c.length).fill(null)
  let up = 0, dn = 0
  for (let i = 1; i < c.length; i++) {
    const d = c[i] - c[i - 1]
    const u = Math.max(d, 0), w = Math.max(-d, 0)
    if (i <= n) {
      up += u / n; dn += w / n
      if (i === n) out[i] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn)
    } else {
      up = (up * (n - 1) + u) / n
      dn = (dn * (n - 1) + w) / n
      out[i] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn)
    }
  }
  return out
}

/** KD（預設 9,3,3；K、D 初值 50）。資料不足 n 根回傳 null */
export function kd(h: number[], l: number[], c: number[], n = 9): { k: Num[]; d: Num[] } {
  const k: Num[] = new Array(c.length).fill(null), d: Num[] = new Array(c.length).fill(null)
  let pk = 50, pd = 50
  for (let i = n - 1; i < c.length; i++) {
    let hi = -Infinity, lo = Infinity
    for (let j = i - n + 1; j <= i; j++) { if (h[j] > hi) hi = h[j]; if (l[j] < lo) lo = l[j] }
    const rsv = hi > lo ? ((c[i] - lo) / (hi - lo)) * 100 : 50
    pk = (2 / 3) * pk + rsv / 3
    pd = (2 / 3) * pd + pk / 3
    k[i] = pk; d[i] = pd
  }
  return { k, d }
}

export interface Pivot { i: number; price: number }

/**
 * 轉折高／低點：比左右各 w 根都高（低）。回傳的 pivot 要到 i + w 那天才「確認」，
 * 使用端必須用 confirmedAt = p.i + w 避免偷看未來。
 */
export function pivots(v: Num[], w: number, kind: 'high' | 'low'): Pivot[] {
  const out: Pivot[] = []
  for (let i = w; i < v.length - w; i++) {
    const x = v[i]
    if (x == null) continue
    let ok = true
    for (let k = 1; k <= w && ok; k++) {
      const a = v[i - k], b = v[i + k]
      if (a == null || b == null) ok = false
      else if (kind === 'high' ? a > x || b >= x : a < x || b <= x) ok = false
    }
    if (ok) out.push({ i, price: x })
  }
  return out
}

/** 台股常用的整數關卡間距（相場的「節目」）；美股沿用同一套級距 */
export function roundStep(price: number): number {
  if (price < 10) return 1
  if (price < 50) return 5
  if (price < 100) return 10
  if (price < 500) return 50
  if (price < 1000) return 100
  if (price < 5000) return 500
  return 1000
}
