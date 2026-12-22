import { describe, expect, it } from 'vitest'
import { addToSim, findOpenSim, stats, type Book, type Position } from '../src/web/lib/paper'

const pos = (x: Partial<Position> = {}): Position => ({ id: 'a', market: 'tw', code: '6609', name: '瀧澤科', dir: 'long', signals: [], updatedAt: '', fills: [{ t: '20261218', kind: 'open', price: 45, qty: 2000 }], ...x })
const find = (p: Position) => findOpenSim({ positions: [p], updatedAt: '' } as Book, 'tw', '6609', 'long')

describe('加入模擬時防重複', () => {
  it('同檔同方向的未平倉模擬才算重複', () => {
    expect(find(pos())?.id).toBe('a')
    for (const x of [{ real: true }, { deleted: true }, { dir: 'short' }, { market: 'us' }, { code: '2330' }] as Partial<Position>[]) expect(find(pos(x))).toBeUndefined()
    expect(find(pos({ fills: [...pos().fills, { t: '20261221', kind: 'close', price: 46, qty: 2000 }] }))).toBeUndefined()
  })
  it('加碼併成一筆、成本平均；日期倒退就不加', () => {
    const next = addToSim(pos(), { t: '20261222', price: 43, qty: 2000 })!
    expect(next.id).toBe('a')
    expect(stats(next)).toMatchObject({ qty: 4000, avg: 44 })
    expect(addToSim(pos(), { t: '20261217', price: 43, qty: 2000 })).toBeNull()
  })
})
