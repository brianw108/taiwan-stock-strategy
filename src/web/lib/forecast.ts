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
  /** 規則動作：進場、減半、全出、再進場、續抱、空手觀望 */
  action: string
  /** 照規則操作後手上的股數 */
  ruleQty: number
  /** 照規則操作的累計損益（已實現＋未實現，已扣成本） */
  rulePnl: number
  /** 一直抱著不動的損益（已扣買進成本與假設今天賣出的成本） */
  holdPnl: number
}

type CostFn = (kind: 'buy' | 'sell', amount: number) => number

/**
 * 每日操作復盤：從進場日起逐日照老王規則操作——跌破 5 日線減半、跌破 10 日線全出；
 * 空手後若當天符合「今日進場標的」門檻（同方向老王進場訊號、分數 ≥ 40、反方向 < 30）且收在 10 日線正確一側，就用原數量以收盤再進場。對照「一直抱著」的損益。
 * 訊號只用當天以前的資料算出（analyze 為因果計算），成本依台股手續費、證交稅。
 */
export function dailyJournal(bars: Bar[], a: Analysis, dir: 'long' | 'short', entryDate: string, entryPrice: number, qty: number, cost: CostFn,
  /** 第 i 根能否再進場（預設：與「今日進場標的」同門檻，需呼叫端用當天以前的資料判斷） */ canReenter: (i: number) => boolean = () => false): JournalDay[] {
  const t0 = entryDate.length === 8 ? `${entryDate.slice(0, 4)}-${entryDate.slice(4, 6)}-${entryDate.slice(6)}` : entryDate
  const k = bars.findIndex((b) => b.t >= t0)
  if (k < 0) return []
  const long = dir === 'long', sign = long ? 1 : -1, side: Side = long ? 'bull' : 'bear'
  const openCost = cost(long ? 'buy' : 'sell', entryPrice * qty)
  let held = qty, avg = entryPrice, realized = -openCost, halved = false
  const out: JournalDay[] = []
  for (let i = k; i < bars.length; i++) {
    const b = bars[i], m5 = a.ma[5][i], m10 = a.ma[10][i]
    const todays = a.signals.filter((s) => s.i === i && DEF[s.id]?.source === 'laowang')
    const names = todays.map((s) => `${s.side === 'bull' ? '多' : '空'}・${DEF[s.id].name}`)
    const close = (q: number) => { realized += sign * (b.c - avg) * q - cost(long ? 'sell' : 'buy', b.c * q); held -= q }
    let action: string
    if (i === k) action = `進場 ${entryPrice}`
    else if (held > 0 && m10 != null && (long ? b.c < m10 : b.c > m10)) { close(held); action = `${long ? '跌破' : '站上'} 10 日線 → 全出`; halved = false }
    else if (held > 0 && !halved && m5 != null && (long ? b.c < m5 : b.c > m5)) { close(Math.max(1, Math.floor(held / 2))); halved = true; action = `${long ? '跌破' : '站上'} 5 日線 → 減半` }
    else if (held === 0 && m10 != null && (long ? b.c > m10 : b.c < m10) && todays.some((s) => s.side === side && isLaowangEntry(s.id)) && canReenter(i)) {
      held = qty; avg = b.c; halved = false; realized -= cost(long ? 'buy' : 'sell', b.c * qty); action = `再進場 ${b.c}`
    } else action = held > 0 ? '續抱' : '空手觀望'
    const unreal = held > 0 ? sign * (b.c - avg) * held - cost(long ? 'sell' : 'buy', b.c * held) : 0
    const holdPnl = sign * (b.c - entryPrice) * qty - openCost - cost(long ? 'sell' : 'buy', b.c * qty)
    out.push({ t: b.t, c: b.c, chg: i > 0 ? b.c / bars[i - 1].c - 1 : 0, m5, m10, signals: names, action, ruleQty: held, rulePnl: realized + unreal, holdPnl })
  }
  return out
}
