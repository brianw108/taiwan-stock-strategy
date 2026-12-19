import { describe, expect, it } from 'vitest'
import { merge, mergeWatch, review, setWatched, stats, unrealized, watchKeys, type Book, type Position, type WatchItem } from '../src/web/lib/paper'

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
  it('復盤統計：勝率、報酬率、持有天數、分組', () => {
    const mk = (id: string, buy: number, sell: number, extra: Partial<Position> = {}, reason = '自動：跌破 10 日線'): Position => ({
      id, market: 'us', code: id, name: id, dir: 'long', signals: ['tangle_up'], updatedAt: '', tier: 'homerun',
      fills: [{ t: '20261201', kind: 'open', price: buy, qty: 10 }, { t: '20261211', kind: 'close', price: sell, qty: 10, reason }], ...extra,
    })
    const r = review([mk('A', 100, 110), mk('B', 100, 95, { tier: 'aligned' }, '手動')])
    expect(r.all.n).toBe(2)
    expect(r.all.win).toBe(0.5)
    expect(r.all.avgRet).toBeCloseTo((0.1 - 0.05) / 2)
    expect(r.all.avgDays).toBe(10)
    expect(r.all.pf).toBeCloseTo(100 / 50)
    expect(r.exit.map((g) => g.label).sort()).toEqual(['手動出場', '自動出場'])
    expect(r.tier.find((g) => g.label === '⚾ 全壘打')?.win).toBe(1)
  })
})

describe('出場提示（建議規則：10 日線一次全出＋緩衝）', () => {
  const an = (close: number, m10: number[], m5 = close + 1): any => ({ ma: { 10: m10, 5: m10.map(() => m5) }, signals: [], state: { close, ma: {} }, score: { bull: 0, bear: 0 } })
  it('跌破 10 日線未超過 1% → 留意；超過 1% → 全出；連兩天 → 全出；跌破 5 日線不減碼', async () => {
    const { exitHint } = await import('../src/web/lib/paper')
    const p = pos()
    expect(exitHint(p, an(99.5, [100, 100]), [101, 99.5]).level).toBe('warn')
    expect(exitHint(p, an(98.9, [100, 100]), [101, 98.9]).level).toBe('all')
    expect(exitHint(p, an(99.5, [100, 100]), [99.8, 99.5]).level).toBe('all')
    expect(exitHint(p, an(101, [100, 100], 102), [101, 101]).level).toBe('hold')
  })
  it('做空鏡像', async () => {
    const { exitHint } = await import('../src/web/lib/paper')
    const p = pos({ dir: 'short' })
    expect(exitHint(p, an(100.5, [100, 100]), [99, 100.5]).level).toBe('warn')
    expect(exitHint(p, an(101.2, [100, 100]), [99, 101.2]).level).toBe('all')
  })
})

describe('自選清單雲端同步', () => {
  const base = (watch?: WatchItem[]): Book => ({ positions: [], updatedAt: '2026-01-01T00:00:00Z', ...(watch ? { watch } : {}) })
  it('兩台裝置各自加入的都會保留，新加入的排前面', () => {
    const a = setWatched(base([]), 'tw:2330', true, '2026-12-19T01:00:00Z')
    const b = setWatched(base([]), 'us:NVDA', true, '2026-12-19T02:00:00Z')
    expect(watchKeys(merge(a, b))).toEqual(['us:NVDA', 'tw:2330'])
  })
  it('一台移除後，另一台的舊紀錄不會把它加回來', () => {
    const phone = setWatched(base([]), 'tw:2330', true, '2026-12-19T01:00:00Z')
    const pc = setWatched(phone, 'tw:2330', false, '2026-12-19T03:00:00Z')
    expect(watchKeys(merge(phone, pc))).toEqual([])
    expect(watchKeys(merge(pc, phone))).toEqual([])
    // 之後再加回來：時間更新，就以加回來為準
    const again = setWatched(pc, 'tw:2330', true, '2026-12-19T05:00:00Z')
    expect(watchKeys(merge(again, pc))).toEqual(['tw:2330'])
  })
  it('舊帳本沒有自選欄位：合併後不會多出空欄位，也不會丟掉另一邊的自選', () => {
    expect(merge(base(), base()).watch).toBeUndefined()
    const w = setWatched(base(), 'tw:2454', true, '2026-12-19T01:00:00Z')
    expect(watchKeys(merge(base(), w))).toEqual(['tw:2454'])
    expect(mergeWatch(undefined, [{ key: 1 as unknown as string, at: 'x' }])).toEqual([])
  })
})
