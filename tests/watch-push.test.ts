import { describe, expect, it } from 'vitest'
import { watchCodes, watchSignalLines, type WatchRow } from '../worker/intraday'
import type { Book, Position } from '../src/web/lib/paper'

const pos = (code: string, dir: 'long' | 'short', market: 'tw' | 'us' = 'tw', extra: Partial<Position> = {}): Position =>
  ({ id: code + dir, market, code, name: code, dir, signals: [], updatedAt: '', fills: [{ t: '20261201', kind: 'open', price: 100, qty: 10 }], ...extra }) as Position
const book = (positions: Position[] = [], watch: Book['watch'] = []): Book => ({ positions, updatedAt: '', watch })
const row = (code: string, cands: WatchRow['cands'], m10: number | null = 1000): WatchRow => ({ code, name: `名${code}`, c: 1085, prev: 1062.7, m10, cands })
const bull = { side: 'bull' as const, tier: 'homerun' as const, ids: ['x_unknown'], score: 80 }
const bear = { side: 'bear' as const, tier: 'aligned' as const, ids: ['y_unknown'], score: 50 }

describe('自選進場訊號推播', () => {
  it('只取該市場、排除軟刪除、新加入的在前', () => {
    const b = book([], [
      { key: 'tw:2330', at: '2026-12-01' },
      { key: 'us:AAPL', at: '2026-12-02' },
      { key: 'tw:2317', at: '2026-12-03', deleted: true },
      { key: 'tw:2454', at: '2026-12-04' },
    ])
    expect(watchCodes(b, 'tw')).toEqual(['2454', '2330'])
    expect(watchCodes(b, 'us')).toEqual(['AAPL'])
    expect(watchCodes(null, 'tw')).toEqual([])
  })

  it('沒有候選訊號就不列；有才列，全壘打加 ⚾，含 10 日線與出場線', () => {
    const lines = watchSignalLines([row('2330', [bull]), row('2454', [])], book(), 'tw')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('・2330 名2330［做多］收盤 1,085（+22.3／+2.1%）⚾ 全壘打')
    expect(lines[0]).toContain('10 日線 1,000｜出場線 990')
    expect(watchSignalLines([row('2330', [bear])], book(), 'tw')[0]).toMatch(/［做空］.*出場線 1,010/s)
    expect(watchSignalLines([row('2330', [bear])], book(), 'tw')[0]).not.toContain('⚾')
  })

  it('已持有同向（真實或模擬）標可加碼；反向標反向部位；別的市場或已刪除不算', () => {
    expect(watchSignalLines([row('2330', [bull])], book([pos('2330', 'long', 'tw', { real: true })]), 'tw')[0]).toContain('（已持有，規則可加碼）')
    expect(watchSignalLines([row('2330', [bull])], book([pos('2330', 'long')]), 'tw')[0]).toContain('（已持有，規則可加碼）')
    expect(watchSignalLines([row('2330', [bull])], book([pos('2330', 'short')]), 'tw')[0]).toContain('（目前持有反向部位）')
    const none = watchSignalLines([row('2330', [bull])], book([pos('2330', 'long', 'us'), pos('2330', 'long', 'tw', { deleted: true })]), 'tw')[0]
    expect(none).not.toContain('已持有')
    expect(none).not.toContain('反向')
  })

  it('已平倉的部位不算持有', () => {
    const closed = pos('2330', 'long', 'tw', { fills: [{ t: '20261201', kind: 'open', price: 100, qty: 10 }, { t: '20261210', kind: 'close', price: 110, qty: 10 }] })
    expect(watchSignalLines([row('2330', [bull])], book([closed]), 'tw')[0]).not.toContain('已持有')
  })
})
