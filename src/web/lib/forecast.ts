/**
 * 持股的「歷史分析」與「模擬預測」：純函式，只用當時以前的資料判斷訊號，結果只用來統計事後走勢。
 * 呈現的是規則在這檔股票過去的表現，不是投資建議。
 */
import { DEF, LAOWANG_EXTRA_ENTRY, type Analysis, type Bar, type Side } from '../../engine'

export const HORIZONS = [5, 10, 20] as const

const isLaowangEntry = (id: string) => DEF[id]?.source === 'laowang' && (DEF[id].kind === 'entry' || LAOWANG_EXTRA_ENTRY.has(id))

/** 這檔過去觸發老王進場訊號的 K 棒位置（同一根只算一次）；給了 ids 就只看同類訊號，找不到再退回全部 */
export function signalEvents(a: Analysis, side: Side, ids: string[] = []): { idx: number[]; sameKind: boolean } {
  const pick = (f: (id: string) => boolean) => [...new Set(a.signals.filter((s) => s.side === side && isLaowangEntry(s.id) && f(s.id)).map((s) => s.i))].sort((x, y) => x - y)
  const want = ids.filter(isLaowangEntry)
  if (want.length) {
    const idx = pick((id) => want.includes(id))
    if (idx.length >= 3) return { idx, sameKind: true }
  }
  return { idx: pick(() => true), sameKind: false }
}

export interface HorizonStat { h: number; n: number; win: number; avg: number; median: number; min: number; max: number }

/** 訊號後 h 日的報酬（做空取反向），以訊號當天收盤進場 */
export function forwardStats(bars: Bar[], idx: number[], side: Side): HorizonStat[] {
  const sign = side === 'bull' ? 1 : -1
  return HORIZONS.map((h) => {
    const r = idx.filter((i) => i + h < bars.length).map((i) => sign * (bars[i + h].c / bars[i].c - 1))
    const s = [...r].sort((x, y) => x - y)
    return {
      h, n: r.length,
      win: r.length ? r.filter((x) => x > 0).length / r.length : 0,
      avg: r.length ? r.reduce((p, q) => p + q, 0) / r.length : 0,
      median: s.length ? s[Math.floor(s.length / 2)] : 0,
      min: s[0] ?? 0, max: s[s.length - 1] ?? 0,
    }
  })
}

export interface ReplayTrade { from: string; to: string; days: number; ret: number; worst: number; open: boolean }

/**
 * 出場規則回放：每次訊號收盤進場 1 單位；跌破 5 日線（收盤）先出一半，跌破 10 日線全出（做空鏡像）。
 * 上一筆出場前的新訊號不重複進場。資料結束還沒出場的以最後收盤計、標記 open。
 */
export function replay(bars: Bar[], a: Analysis, idx: number[], side: Side): { trades: ReplayTrade[]; win: number; avg: number; worst: number } {
  const long = side === 'bull'
  const m5 = a.ma[5], m10 = a.ma[10]
  const trades: ReplayTrade[] = []
  let busyUntil = -1
  for (const i of idx) {
    if (i <= busyUntil) continue
    const px = bars[i].c
    const r = (p: number) => (long ? p / px - 1 : 1 - p / px)
    let left = 1, got = 0, worst = 0, end = bars.length - 1, open = true
    for (let j = i + 1; j < bars.length; j++) {
      const c = bars[j].c
      worst = Math.min(worst, r(long ? bars[j].l : bars[j].h))
      const t10 = m10[j], t5 = m5[j]
      if (t10 != null && (long ? c < t10 : c > t10)) { got += left * r(c); left = 0; end = j; open = false; break }
      if (left === 1 && t5 != null && (long ? c < t5 : c > t5)) { got += 0.5 * r(c); left = 0.5 }
    }
    if (left > 0) got += left * r(bars[end].c)
    trades.push({ from: bars[i].t, to: bars[end].t, days: end - i, ret: got, worst, open })
    busyUntil = end
  }
  const done = trades.filter((t) => !t.open)
  return {
    trades,
    win: done.length ? done.filter((t) => t.ret > 0).length / done.length : 0,
    avg: done.length ? done.reduce((p, t) => p + t.ret, 0) / done.length : 0,
    worst: done.length ? Math.min(...done.map((t) => t.ret)) : 0,
  }
}

export interface Scenario { pct: number; price: number; pnl: number; level: 'hold' | 'half' | 'all'; m5: number; m10: number }

/** 明天收在不同漲跌幅時：用含明天收盤的新 5／10 日線判斷會不會碰到出場線，並算部位損益 */
export function scenarios(bars: Bar[], dir: 'long' | 'short', avg: number, qty: number, pcts = [-10, -5, -3, 0, 3, 5, 10]): Scenario[] {
  const n = bars.length
  const last = bars[n - 1].c
  const sumPrev = (k: number) => bars.slice(n - (k - 1)).reduce((p, b) => p + b.c, 0)
  const long = dir === 'long'
  return pcts.map((pct) => {
    const price = last * (1 + pct / 100)
    const m5 = (sumPrev(5) + price) / 5, m10 = (sumPrev(10) + price) / 10
    const level = (long ? price < m10 : price > m10) ? 'all' : (long ? price < m5 : price > m5) ? 'half' : 'hold'
    return { pct, price, pnl: (long ? 1 : -1) * (price - avg) * qty, level, m5, m10 }
  })
}

export interface Match { end: string; dist: number; next5: number | null; next10: number | null }

/**
 * 相似走勢：把最近 win 根的收盤（以最後一根為 1 正規化）拿去比對過去每段同長度走勢，取距離最近的 k 段，
 * 回報那些時段之後 5／10 日的漲跌。候選段之間至少間隔 win 根，避免同一段重複計算。
 */
export function similar(bars: Bar[], win = 20, k = 5): Match[] {
  const n = bars.length
  if (n < win * 3) return []
  const shape = (end: number) => { const base = bars[end].c; return Array.from({ length: win }, (_, x) => bars[end - win + 1 + x].c / base) }
  const now = shape(n - 1)
  const cands: { end: number; dist: number }[] = []
  for (let e = win - 1; e <= n - 1 - win; e++) {
    const s = shape(e)
    cands.push({ end: e, dist: Math.sqrt(s.reduce((p, v, x) => p + (v - now[x]) ** 2, 0) / win) })
  }
  cands.sort((x, y) => x.dist - y.dist)
  const out: Match[] = []
  for (const c of cands) {
    if (out.length >= k) break
    if (out.some((o) => Math.abs(bars.findIndex((b) => b.t === o.end) - c.end) < win)) continue
    const f = (h: number) => (c.end + h < n ? bars[c.end + h].c / bars[c.end].c - 1 : null)
    out.push({ end: bars[c.end].t, dist: c.dist, next5: f(5), next10: f(10) })
  }
  return out
}

export interface JournalDay {
  t: string; c: number; chg: number; m5: number | null; m10: number | null
  /** 當天出現的老王訊號（名稱，含方向） */
  signals: string[]
  /** 規則動作：進場、續抱、減半、全出、做多／放空、回補、空手觀望（同一天可能先出場再反手） */
  action: string
  /** 照規則操作後手上的部位：多單為正、空單為負、0＝空手 */
  ruleQty: number
  /** 照規則操作的累計損益（已實現＋未實現，已扣成本） */
  rulePnl: number
  /** 一直抱著原部位不動的損益（已扣進場成本與假設今天出場的成本） */
  holdPnl: number
}

type CostFn = (kind: 'buy' | 'sell', amount: number) => number

/**
 * 每日操作復盤（多空搭配）：從你的實際進場日開始，逐日照老王規則操作——
 *   持有多單：收盤跌破 5 日線賣一半、跌破 10 日線全出。
 *   持有空單：收盤站上 5 日線回補一半、站上 10 日線全部回補。
 *   空手時（含當天剛出場）：當天列入「今日進場標的」做多且收在 10 日線之上 → 做多；
 *                         列入做空且收在 10 日線之下 → 放空。數量都用原部位的股數、以收盤成交。
 * canEnter 由呼叫端用「當天以前」的資料判斷；成本依台股手續費、證交稅（放空賣出也課稅）。
 */
export function dailyJournal(bars: Bar[], a: Analysis, dir: 'long' | 'short', entryDate: string, entryPrice: number, qty: number, cost: CostFn,
  canEnter: (i: number, side: Side) => boolean = () => false): JournalDay[] {
  const t0 = entryDate.length === 8 ? `${entryDate.slice(0, 4)}-${entryDate.slice(4, 6)}-${entryDate.slice(6)}` : entryDate
  const k = bars.findIndex((b) => b.t >= t0)
  if (k < 0) return []
  const origSign = dir === 'long' ? 1 : -1
  const origOpen = cost(dir === 'long' ? 'buy' : 'sell', entryPrice * qty)
  /** 部位方向：1 多、-1 空、0 空手 */
  let pos = origSign, held = qty, avg = entryPrice, realized = -origOpen, halved = false
  const out: JournalDay[] = []
  for (let i = k; i < bars.length; i++) {
    const b = bars[i], m5 = a.ma[5][i], m10 = a.ma[10][i]
    const names = a.signals.filter((s) => s.i === i && DEF[s.id]?.source === 'laowang').map((s) => `${s.side === 'bull' ? '多' : '空'}・${DEF[s.id].name}`)
    const acts: string[] = []
    const exit = (q: number) => { realized += pos * (b.c - avg) * q - cost(pos > 0 ? 'sell' : 'buy', b.c * q); held -= q; if (!held) pos = 0 }
    if (i === k) acts.push(`${dir === 'long' ? '買進' : '放空'} ${entryPrice}（你的進場）`)
    else if (pos !== 0 && m10 != null && (pos > 0 ? b.c < m10 : b.c > m10)) { acts.push(pos > 0 ? '跌破 10 日線 → 多單全出' : '站上 10 日線 → 空單全部回補'); exit(held) }
    else if (pos !== 0 && !halved && m5 != null && (pos > 0 ? b.c < m5 : b.c > m5)) { acts.push(pos > 0 ? '跌破 5 日線 → 多單賣一半' : '站上 5 日線 → 空單回補一半'); exit(Math.max(1, Math.floor(held / 2))); halved = true }
    if (i > k && pos === 0 && m10 != null) {
      const open = (sgn: number) => { pos = sgn; held = qty; avg = b.c; halved = false; realized -= cost(sgn > 0 ? 'buy' : 'sell', b.c * qty) }
      if (b.c > m10 && canEnter(i, 'bull')) { open(1); acts.push(`做多 ${b.c}`) }
      else if (b.c < m10 && canEnter(i, 'bear')) { open(-1); acts.push(`放空 ${b.c}`) }
    }
    if (!acts.length) acts.push(pos > 0 ? '多單續抱' : pos < 0 ? '空單續抱' : '空手觀望')
    const unreal = held > 0 ? pos * (b.c - avg) * held - cost(pos > 0 ? 'sell' : 'buy', b.c * held) : 0
    const holdPnl = origSign * (b.c - entryPrice) * qty - origOpen - cost(dir === 'long' ? 'sell' : 'buy', b.c * qty)
    out.push({ t: b.t, c: b.c, chg: i > 0 ? b.c / bars[i - 1].c - 1 : 0, m5, m10, signals: names, action: acts.join('；'), ruleQty: pos * held, rulePnl: realized + unreal, holdPnl })
  }
  return out
}
