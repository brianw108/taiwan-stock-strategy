import { describe, expect, it } from 'vitest'
import { applyChanges, noHoldingLine, realizedToday, settleTag, todayPnl } from '../worker/intraday'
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

  it('每檔都標方向：做多、做空', () => {
    expect(settleTag(pos('long', []))).toBe('AAA A［做多］')
    expect(settleTag(pos('short', []))).toBe('AAA A［做空］')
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

describe('今日漲跌點數', async () => {
  const { dayChange } = await import('../worker/intraday')
  it('點數小數位跟收盤價一致，帶正負號', () => {
    expect(dayChange(24.8, 23.65)).toBe('+1.15／+4.9%')
    expect(dayChange(23.65, 23.75)).toBe('-0.10／-0.4%')
    expect(dayChange(1537.67, 1539.2)).toBe('-1.5／-0.1%')
    expect(dayChange(45, 40.95)).toBe('+4.05／+9.9%')
    expect(dayChange(201, 201)).toBe('+0／+0.0%')
  })
})

describe('盤中持股列', async () => {
  const { holdRow } = await import('../worker/intraday')
  it('模擬做多：標［多］、今日點數／百分比、股數成本未實現', () => {
    const p = { ...pos('long', [{ t: '20261201', kind: 'open', price: 1540, qty: 10, reason: '' }]), code: 'MPWR' } as Position
    expect(holdRow(p, 'Monolithic Power', 1504.3, 1540, '🟢【續抱】守 10 日線出場線 1370.3')).toBe(
      '・［模擬］MPWR Monolithic Power［多］1504.3（今日 -35.7／-2.3%）\n   10 股，成本 1540｜未實現 -357（-2.3%）\n   🟢【續抱】守 10 日線出場線 1370.3')
  })
  it('真實做空：不標模擬、標［空］，未實現反向；盤前沒有昨收標（昨收）', () => {
    const p = { ...pos('short', [{ t: '20261201', kind: 'open', price: 50, qty: 100, reason: '' }], 'tw'), real: true } as Position
    const r = holdRow(p, 'A', 48, undefined, 'v', '⚠ 說明', '', true)
    expect(r.split('\n')[0]).toBe('・AAA A［空］48（昨收）')
    expect(r).toContain('100 股，成本 50｜未實現 +200（+4.2%）')
    expect(r).toContain('\n   ⚠ 說明')
  })
})

describe('推播排版', async () => {
  const { spaced } = await import('../worker/intraday')
  it('每檔之間空一行，頭尾不加', () => {
    expect(spaced(['・A\n   x', '・B', '・C']).join('\n')).toBe('・A\n   x\n\n・B\n\n・C')
    expect(spaced(['・A'])).toEqual(['・A'])
    expect(spaced([])).toEqual([])
  })
})
