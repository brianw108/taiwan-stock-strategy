/**
 * 模擬交易（前瞻式紙上交易）：純資料與計算，不碰畫面與儲存。
 * 一筆「部位」＝同一檔、同一方向從進場到全部出場；中間可加碼、分批出場。
 */
import { entryCandidates, type Analysis } from '../../engine'

export type Dir = 'long' | 'short'
export type FillKind = 'open' | 'add' | 'reduce' | 'close'
export interface Fill { t: string; kind: FillKind; price: number; qty: number; reason?: string }
export interface Position {
  id: string
  market: 'tw' | 'us'
  code: string
  name: string
  dir: Dir
  /** 進場當下觸發的訊號 */
  signals: string[]
  note?: string
  /** 進場當下的標的等級（全壘打／大方向同向），復盤分組用 */
  tier?: 'homerun' | 'aligned' | 'laowang'
  /** true＝我真的有買的部位（手動輸入）；否則是模擬 */
  real?: boolean
  fills: Fill[]
  /** 刪除用軟刪除，避免雲端合併時又被加回來 */
  deleted?: boolean
  /** 最後修改時間（雲端同步用，ISO） */
  updatedAt: string
}
/** 自選標的（雲端同步）：key＝「tw:2330」；移除用軟刪除，避免合併時又被別台裝置加回來 */
export interface WatchItem { key: string; at: string; deleted?: boolean }
export interface Book { positions: Position[]; updatedAt: string; watch?: WatchItem[] }

/** 自選清單合併：同一檔取時間較新的那筆（含刪除） */
export function mergeWatch(a?: WatchItem[], b?: WatchItem[]): WatchItem[] | undefined {
  if (!a && !b) return undefined
  const m = new Map<string, WatchItem>()
  for (const x of [...(a ?? []), ...(b ?? [])]) {
    if (!x || typeof x.key !== 'string' || typeof x.at !== 'string') continue
    const old = m.get(x.key)
    if (!old || old.at < x.at) m.set(x.key, x)
  }
  return [...m.values()]
}
/** 目前的自選（新加入的在前） */
export const watchKeys = (b: Book): string[] =>
  (b.watch ?? []).filter((x) => !x.deleted).sort((x, y) => y.at.localeCompare(x.at)).map((x) => x.key)
/** 加入或移除一檔自選 */
export function setWatched(b: Book, key: string, on: boolean, now = new Date().toISOString()): Book {
  const rest = (b.watch ?? []).filter((x) => x.key !== key)
  return { ...b, watch: [...rest, on ? { key, at: now } : { key, at: now, deleted: true }] }
}

export const emptyBook = (): Book => ({ positions: [], updatedAt: new Date(0).toISOString() })

/** 交易成本：台股手續費 0.1425%（雙邊）、證交稅賣出 0.3%（ETF 0.1%）；美股以零手續費計 */
export function cost(market: Position['market'], code: string, kind: 'buy' | 'sell', amount: number): number {
  if (market !== 'tw') return 0
  const fee = Math.max(20, amount * 0.001425)
  const tax = kind === 'sell' ? amount * (code.startsWith('00') ? 0.001 : 0.003) : 0
  return fee + tax
}

export interface PosStats {
  qty: number
  avg: number
  realized: number
  costs: number
  open: boolean
  openedAt: string
  closedAt: string | null
}

/** 依成交紀錄算剩餘數量、平均成本、已實現損益（已扣成本） */
export function stats(p: Position): PosStats {
  let qty = 0, avg = 0, realized = 0, costs = 0
  const sign = p.dir === 'long' ? 1 : -1
  for (const f of p.fills) {
    const amt = f.price * f.qty
    if (f.kind === 'open' || f.kind === 'add') {
      avg = (avg * qty + amt) / (qty + f.qty)
      qty += f.qty
      const c = cost(p.market, p.code, p.dir === 'long' ? 'buy' : 'sell', amt)
      costs += c; realized -= c
    } else {
      const q = Math.min(f.qty, qty)
      realized += sign * (f.price - avg) * q
      const c = cost(p.market, p.code, p.dir === 'long' ? 'sell' : 'buy', f.price * q)
      costs += c; realized -= c
      qty -= q
    }
  }
  const last = p.fills[p.fills.length - 1]
  return { qty, avg, realized, costs, open: qty > 0, openedAt: p.fills[0]?.t ?? '', closedAt: qty > 0 ? null : last?.t ?? null }
}

/** 同市場、同代號、同方向還在持倉的模擬部位（加入模擬前用來擋重複；真實持股不算） */
export function findOpenSim(b: Book, market: Position['market'], code: string, dir: Dir): Position | undefined {
  return b.positions.find((p) => !p.deleted && !p.real && p.market === market && p.code === code && p.dir === dir && stats(p).open)
}
/** 加碼到原本那筆（成本自動平均）；日期早於最後一次成交時回傳 null，免得成交順序錯亂 */
export function addToSim(p: Position, fill: { t: string; price: number; qty: number; reason?: string }): Position | null {
  if (fill.t < (p.fills[p.fills.length - 1]?.t ?? '')) return null
  return { ...p, fills: [...p.fills, { ...fill, kind: 'add' }] }
}

export function unrealized(p: Position, price: number): number {
  const s = stats(p)
  return (p.dir === 'long' ? 1 : -1) * (price - s.avg) * s.qty
}

export interface ExitHint { level: 'warn' | 'all' | 'hold' | 'add'; text: string }
/** 出場緩衝：越過 10 日線超過 1% 才算（或連續兩天越過） */
export const EXIT_BUFFER = 0.01

/**
 * 建議規則的出場提示（用最新收盤，或盤中試算接上的最後一根）：
 *   做多：收盤低於 10 日線超過 1%，或連續兩天收在 10 日線之下 → 一次全出（不分批）
 *   做空：鏡像（高於 10 日線超過 1%，或連兩天在 10 日線之上 → 全部回補）
 *   closes：與 a 同一組 K 線的收盤價，用來判斷前一天是否也越過
 */
export function exitHint(p: Position, a: Analysis, closes: number[] = []): ExitHint {
  const { close } = a.state
  const L = a.ma[10].length - 1
  const m10 = a.ma[10][L], mPrev = a.ma[10][L - 1]
  if (m10 == null) return { level: 'hold', text: '資料不足，無法判斷出場線。' }
  const long = p.dir === 'long'
  const line = long ? m10 * (1 - EXIT_BUFFER) : m10 * (1 + EXIT_BUFFER)
  const breach = long ? close < m10 : close > m10
  const deep = long ? close < line : close > line
  const prevC = closes.length > 1 ? closes[closes.length - 2] : null
  const prevBreach = mPrev != null && prevC != null && (long ? prevC < mPrev : prevC > mPrev)
  const act = long ? '全部出場' : '全部回補'
  if (deep) return { level: 'all', text: `${long ? '跌破' : '站上'} 10 日線（${m10.toFixed(2)}）超過 1%（出場線 ${line.toFixed(2)}）：依規則${act}。` }
  if (breach && prevBreach) return { level: 'all', text: `連續兩天${long ? '收在' : '收在'} 10 日線（${m10.toFixed(2)}）${long ? '之下' : '之上'}：依規則${act}。` }
  if (breach) return { level: 'warn', text: `${long ? '跌破' : '站上'} 10 日線（${m10.toFixed(2)}）但未超過 1%：先不動，明天收盤仍${long ? '在線下' : '在線上'}就${act}。` }
  const again = entryCandidates(a).find((c) => c.side === (long ? 'bull' : 'bear'))
  if (again) return { level: 'add', text: `續抱，且今天又出現同方向進場訊號${again.tier === 'homerun' ? '（全壘打）' : ''}：依規則可考慮加碼，出場線 ${line.toFixed(2)}。` }
  return { level: 'hold', text: `續抱：${long ? '收在' : '壓在'} 10 日線（${m10.toFixed(2)}）${long ? '之上' : '之下'}，出場線 ${line.toFixed(2)}。` }
}

/** 雲端與本機合併：同 id 取 updatedAt 較新的那筆 */
export function merge(a: Book, b: Book): Book {
  const m = new Map<string, Position>()
  const valid = (p: Position) => !!p && typeof p.id === 'string' && Array.isArray(p.fills) && typeof p.updatedAt === 'string'
  for (const p of [...(a.positions ?? []), ...(b.positions ?? [])].filter(valid)) {
    const old = m.get(p.id)
    if (!old || old.updatedAt < p.updatedAt) m.set(p.id, p)
  }
  const positions = [...m.values()].sort((x, y) => (y.fills[0]?.t ?? '').localeCompare(x.fills[0]?.t ?? ''))
  const watch = mergeWatch(a.watch, b.watch)
  return { positions, updatedAt: a.updatedAt > b.updatedAt ? a.updatedAt : b.updatedAt, ...(watch ? { watch } : {}) }
}

/* ───────── 復盤統計 ───────── */

const toDate = (t: string) => new Date(t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : t)

export interface TradeReview {
  p: Position
  /** 已實現損益（已扣成本） */
  pnl: number
  /** 報酬率：損益 ÷ 投入金額（所有進場與加碼的成本） */
  ret: number
  /** 持有日曆天數 */
  days: number
  adds: number
  auto: boolean
}

export interface GroupStat { label: string; n: number; win: number; avgRet: number; avgDays: number; pnl: number; pf: number | null }

export function reviewTrade(p: Position): TradeReview {
  const s = stats(p)
  const invested = p.fills.filter((f) => f.kind === 'open' || f.kind === 'add').reduce((a, f) => a + f.price * f.qty, 0)
  const last = [...p.fills].reverse().find((f) => f.kind === 'close' || f.kind === 'reduce')
  return {
    p,
    pnl: s.realized,
    ret: invested ? s.realized / invested : 0,
    days: s.closedAt && s.openedAt ? Math.max(0, Math.round((toDate(s.closedAt).getTime() - toDate(s.openedAt).getTime()) / 86400000)) : 0,
    adds: p.fills.filter((f) => f.kind === 'add').length,
    auto: !!last?.reason?.startsWith('自動'),
  }
}

export function groupStat(label: string, rows: TradeReview[]): GroupStat {
  const n = rows.length
  const gain = rows.filter((r) => r.pnl > 0).reduce((a, r) => a + r.pnl, 0)
  const loss = -rows.filter((r) => r.pnl < 0).reduce((a, r) => a + r.pnl, 0)
  return {
    label, n,
    win: n ? rows.filter((r) => r.pnl > 0).length / n : 0,
    avgRet: n ? rows.reduce((a, r) => a + r.ret, 0) / n : 0,
    avgDays: n ? rows.reduce((a, r) => a + r.days, 0) / n : 0,
    pnl: rows.reduce((a, r) => a + r.pnl, 0),
    pf: loss ? gain / loss : null,
  }
}

const TIER_NAME = { homerun: '⚾ 全壘打', aligned: '大方向同向', laowang: '僅老王' } as const

/** 已結束的部位依各種條件分組，回傳每組的勝率、平均報酬、平均持有天數、獲利因子 */
export function review(closed: Position[], signalName: (id: string) => string = (id) => id) {
  const rows = closed.filter((p) => !stats(p).open && p.fills.length).map(reviewTrade)
  const by = (f: (r: TradeReview) => string | string[]) => {
    const m = new Map<string, TradeReview[]>()
    for (const r of rows) for (const k of ([] as string[]).concat(f(r))) m.set(k, [...(m.get(k) ?? []), r])
    return [...m.entries()].map(([k, v]) => groupStat(k, v)).sort((a, b) => b.n - a.n)
  }
  return {
    rows,
    all: groupStat('全部', rows),
    tier: by((r) => (r.p.tier ? TIER_NAME[r.p.tier] : '未記錄')),
    dir: by((r) => (r.p.dir === 'long' ? '做多' : '做空')),
    adds: by((r) => (r.adds ? `有加碼（${Math.min(r.adds, 3)} 次）` : '沒加碼')),
    exit: by((r) => (r.auto ? '自動出場' : '手動出場')),
    signal: by((r) => (r.p.signals.length ? r.p.signals.map(signalName) : ['（無）'])),
  }
}
