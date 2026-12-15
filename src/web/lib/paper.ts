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
  /** true＝我真的有買的部位（手動輸入）；否則是模擬 */
  real?: boolean
  fills: Fill[]
  /** 刪除用軟刪除，避免雲端合併時又被加回來 */
  deleted?: boolean
  /** 最後修改時間（雲端同步用，ISO） */
  updatedAt: string
}
export interface Book { positions: Position[]; updatedAt: string }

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

export function unrealized(p: Position, price: number): number {
  const s = stats(p)
  return (p.dir === 'long' ? 1 : -1) * (price - s.avg) * s.qty
}

export interface ExitHint { level: 'half' | 'all' | 'hold' | 'add'; text: string }

/**
 * 依老王的分批出場規則給提示（用最新收盤，或盤中試算接上的最後一根）：
 *   做多：收盤跌破 10 日線 → 全出；跌破 5 日線 → 賣一半（已減碼過就只提醒守 10 日線）
 *   做空：鏡像（站上 10 日線全回補、站上 5 日線回補一半）
 */
export function exitHint(p: Position, a: Analysis): ExitHint {
  const { close, ma } = a.state
  const m5 = ma[5], m10 = ma[10]
  const reduced = p.fills.some((f) => f.kind === 'reduce')
  if (m5 == null || m10 == null) return { level: 'hold', text: '資料不足，無法判斷出場線。' }
  const long = p.dir === 'long'
  const brk10 = long ? close < m10 : close > m10
  const brk5 = long ? close < m5 : close > m5
  if (brk10) return { level: 'all', text: `${long ? '跌破' : '站上'} 10 日線（${m10.toFixed(2)}）：依規則${long ? '全部出場' : '全部回補'}。` }
  if (brk5 && !reduced) return { level: 'half', text: `${long ? '跌破' : '站上'} 5 日線（${m5.toFixed(2)}）：依規則先${long ? '賣' : '回補'}一半。` }
  if (brk5) return { level: 'hold', text: `已減碼；剩餘部位守 10 日線（${m10.toFixed(2)}）。` }
  const again = entryCandidates(a).find((c) => c.side === (long ? 'bull' : 'bear'))
  if (again) return { level: 'add', text: `續抱，且今天又出現同方向進場訊號${again.tier === 'homerun' ? '（全壘打）' : ''}：依規則可考慮加碼，停損守 10 日線（${m10.toFixed(2)}）。` }
  return { level: 'hold', text: `續抱：${long ? '收在' : '壓在'} 5 日線（${m5.toFixed(2)}）${long ? '之上' : '之下'}。` }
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
  return { positions, updatedAt: a.updatedAt > b.updatedAt ? a.updatedAt : b.updatedAt }
}
