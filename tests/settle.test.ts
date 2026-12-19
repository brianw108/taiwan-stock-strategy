import { describe, expect, it } from 'vitest'
import { applyChanges, noHoldingLine, realizedToday, todayPnl } from '../worker/intraday'
import { stats, type Position } from '../src/web/lib/paper'

const pos = (dir: 'long' | 'short', fills: Position['fills'], market: 'tw' | 'us' = 'us'): Position =>
  ({ id: 'x', market, code: 'AAA', name: 'A', dir, signals: [], updatedAt: '', fills }) as Position

describe('收盤結算', () => {
  it('今日損益：昨天就持有的用昨收，今天加碼的用成交價', () => {
    const p = pos('long', [
      { t: '20261210', kind: 'open', price: 100, qty: 10, reason: '' },
      { t: '20261218', kind: 'add', price: 104, qty: 5, reason: '' },
    ])
    // 10 股 ×（106−102）＋ 5 股 ×（106−104）＝ 50
    expect(todayPnl(p, '20261218', 106, 102)).toBe(50)
  })

  it('今日損益：今天才進場只算（收盤 − 進場價）；做空反向', () => {
    const p = pos('short', [{ t: '20261218', kind: 'open', price: 50, qty: 100, reason: '' }])
    expect(todayPnl(p, '20261218', 48, 51)).toBe(200)
  })

  it('今日已實現：只算今天的出場，等於全部已實現減掉今天以前的', () => {
    const p = pos('long', [
      { t: '20261210', kind: 'open', price: 100, qty: 10, reason: '' },
      { t: '20261218', kind: 'close', price: 110, qty: 10, reason: '' },
    ])
    expect(realizedToday(p, '20261218')).toBeCloseTo(stats(p).realized - stats({ ...p, fills: [p.fills[0]] }).realized)
    expect(realizedToday(p, '20261218')).toBeCloseTo(100) // 美股零手續費
    expect(realizedToday(p, '20261219')).toBe(0)
  })

  it('台股已實現扣手續費與證交稅', () => {
    const p = pos('long', [
      { t: '20261210', kind: 'open', price: 100, qty: 1000, reason: '' },
      { t: '20261218', kind: 'close', price: 110, qty: 1000, reason: '' },
    ], 'tw')
    const r = realizedToday(p, '20261218')
    expect(r).toBeLessThan(10000)
    expect(r).toBeGreaterThan(9000)
  })

  it('沒有持股時仍顯示累計已實現（美元／元、正負號與千分位）', () => {
    expect(noHoldingLine('💼 真實持股', 621.76, 'us')).toBe('💼 真實持股：目前無持股｜累計已實現 +622（美元）')
    expect(noHoldingLine('🧪 模擬部位', -41167.4, 'tw')).toBe('🧪 模擬部位：目前無持股｜累計已實現 -41,167（元）')
  })

  it('自動交易寫回帳本時保留其他欄位（例如自選清單 watch）', () => {
    const a = pos('long', [{ t: '20261210', kind: 'open', price: 100, qty: 10, reason: '' }])
    const b = { ...a, id: 'y' }
    const book = { positions: [a, b], updatedAt: 'old', watch: [{ key: 'tw:2330', at: '2026-12-19T00:00:00Z' }] }
    const closed = { ...a, fills: [...a.fills, { t: '20261218', kind: 'close' as const, price: 110, qty: 10, reason: '自動' }] }
    const next = applyChanges(book, new Map([['x', closed]]), 'now') as typeof book
    expect(next.watch).toEqual(book.watch)
    expect(next.updatedAt).toBe('now')
    expect(next.positions[0]).toBe(closed)
    expect(next.positions[1]).toBe(b)
  })
})
