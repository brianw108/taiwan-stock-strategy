import { describe, expect, it } from 'vitest'
import { merge, stats, unrealized, type Book, type Position } from '../src/web/lib/paper'

const pos = (over: Partial<Position> = {}): Position => ({
  id: 'a', market: 'us', code: 'AAPL', name: 'Apple', dir: 'long', signals: [], updatedAt: '2026-12-01T00:00:00Z',
  fills: [{ t: '20261201', kind: 'open', price: 100, qty: 10 }], ...over,
})

describe('模擬交易', () => {
  it('做多：加碼後平均成本、分批出場的已實現損益', () => {
    const p = pos({ fills: [
      { t: '1', kind: 'open', price: 100, qty: 10 }, { t: '2', kind: 'add', price: 110, qty: 10 },
      { t: '3', kind: 'reduce', price: 120, qty: 10 }, { t: '4', kind: 'close', price: 90, qty: 10 },
    ] })
    const s = stats(p)
    expect(s.qty).toBe(0)
    expect(s.realized).toBeCloseTo((120 - 105) * 10 + (90 - 105) * 10)
    expect(s.open).toBe(false)
  })
  it('做空：價格下跌為獲利', () => {
    const p = pos({ dir: 'short' })
    expect(unrealized(p, 90)).toBe(100)
  })
  it('台股扣手續費與證交稅', () => {
    const p = pos({ market: 'tw', code: '2330', fills: [{ t: '1', kind: 'open', price: 1000, qty: 1000 }, { t: '2', kind: 'close', price: 1000, qty: 1000 }] })
    expect(stats(p).realized).toBeCloseTo(-(1425 * 2 + 3000))
  })
  it('雲端合併：同 id 取較新的', () => {
    const a = { positions: [pos({ note: '舊', updatedAt: '2026-12-01' })], updatedAt: '2026-12-01' }
    const b = { positions: [pos({ note: '新', updatedAt: '2026-12-02' }), pos({ id: 'b' })], updatedAt: '2026-12-02' }
    const m = merge(a, b)
    expect(m.positions).toHaveLength(2)
    expect(m.positions.find((p) => p.id === 'a')!.note).toBe('新')
  })
  it('合併時略過格式不對的雲端資料', () => {
    const ok = { positions: [{ id: 'x', market: 'tw', code: '2330', name: '', dir: 'long', signals: [], fills: [], updatedAt: '2026-01-01' }], updatedAt: '2026-01-01' } as Book
    const bad = { positions: [{ id: 'y', code: '2317' }], updatedAt: '2026-01-02' } as unknown as Book
    expect(merge(ok, bad).positions.map((p) => p.id)).toEqual(['x'])
  })
})
