import { describe, expect, it } from 'vitest'
import type { Analysis, Bar } from '../src/engine'
import { forwardStats, replay, scenarios, similar } from '../src/web/lib/forecast'

const mk = (cs: number[]): Bar[] => cs.map((c, i) => ({ t: `d${String(i).padStart(3, '0')}`, o: c, h: c, l: c, c, v: 1000 }))
const ma = (b: Bar[], k: number) => b.map((_, i) => (i < k - 1 ? null : b.slice(i - k + 1, i + 1).reduce((p, x) => p + x.c, 0) / k))
const fakeA = (b: Bar[]) => ({ ma: { 5: ma(b, 5), 10: ma(b, 10) } } as unknown as Analysis)

describe('持股分析', () => {
  it('訊號後報酬：做多與做空方向相反，資料不夠的訊號不計', () => {
    const b = mk(Array.from({ length: 30 }, (_, i) => 100 + i))
    const up = forwardStats(b, [0, 25], 'bull')
    expect(up[0].n).toBe(1)
    expect(up[0].avg).toBeCloseTo(0.05)
    expect(forwardStats(b, [0], 'bear')[0].avg).toBeCloseTo(-0.05)
  })
  it('出場回放：先破 5 日線減半、再破 10 日線全出', () => {
    const cs = [...Array(12).fill(100), 110, 120, 130, 125, 118, 100, 90]
    const b = mk(cs)
    const r = replay(b, fakeA(b), [12], 'bull')
    expect(r.trades).toHaveLength(1)
    expect(r.trades[0].open).toBe(false)
    // 減半在 16（118 < 5 日線 120.6）：+18%×0.5；全出在 17（100 < 10 日線）：-9.09%×0.5
    expect(r.trades[0].ret).toBeCloseTo(0.5 * (118 / 110 - 1) + 0.5 * (100 / 110 - 1))
  })
  it('情境試算：大跌碰到 10 日線就是全出', () => {
    const b = mk(Array.from({ length: 15 }, (_, i) => 100 + i))
    const s = scenarios(b, 'long', 100, 1000, [-10, 0])
    expect(s[0].level).toBe('all')
    expect(s[1].level).toBe('hold')
    expect(s[1].pnl).toBeCloseTo(14000)
  })
  it('相似走勢：重複出現的型態會被找到', () => {
    const wave = Array.from({ length: 20 }, (_, i) => 100 + 10 * Math.sin(i / 3))
    const b = mk([...wave, ...wave.map((x) => x + 50), ...wave, ...wave])
    const m = similar(b, 20, 3)
    expect(m.length).toBeGreaterThan(0)
    expect(m[0].dist).toBeLessThan(0.001)
  })
})

describe('每日操作復盤', () => {
  it('跌破 10 日線全出後鎖住損益，一直抱的損益繼續變動', async () => {
    const { dailyJournal } = await import('../src/web/lib/forecast')
    const cs = [...Array(12).fill(100), 110, 120, 130, 125, 118, 100, 90, 80]
    const b = mk(cs)
    const a = { ...fakeA(b), signals: [] } as unknown as Analysis
    const j = dailyJournal(b, a, 'long', b[12].t, 110, 1000, () => 0)
    expect(j[0].action).toContain('進場')
    expect(j.find((d) => d.action.includes('賣一半'))?.t).toBe(b[16].t)
    const out = j.find((d) => d.action.includes('全出'))!
    expect(out.t).toBe(b[17].t)
    expect(j[j.length - 1].rulePnl).toBeCloseTo(out.rulePnl)
    expect(j[j.length - 1].holdPnl).toBeCloseTo((80 - 110) * 1000)
  })
})

describe('多空搭配', () => {
  it('多單跌破 10 日線全出，同一天符合做空門檻就反手放空，站上 10 日線回補', async () => {
    const { dailyJournal } = await import('../src/web/lib/forecast')
    const cs = [...Array(12).fill(100), 110, 120, 130, 125, 118, 100, 90, 80, 95, 130]
    const b = mk(cs)
    const a = { ...fakeA(b), signals: [] } as unknown as Analysis
    const j = dailyJournal(b, a, 'long', b[12].t, 110, 1000, () => 0, (i, sd) => sd === 'bear' && i === 17)
    const flip = j.find((d) => d.t === b[17].t)!
    expect(flip.action).toContain('多單全出')
    expect(flip.action).toContain('放空 100')
    expect(flip.ruleQty).toBe(-1000)
    const cover = j.find((d) => /回補/.test(d.action))!
    expect(cover.ruleQty).toBeLessThan(1000)
    // 空單 100 進場：跌到 80 時空方賺錢；最後收 130 站上 10 日線全部回補
    expect(j.find((d) => d.t === b[19].t)!.rulePnl).toBeGreaterThan(flip.rulePnl)
    expect(j[j.length - 1].action).toContain('全部回補')
    expect(j[j.length - 1].ruleQty).toBe(0)
  })
})

describe('dailyJournal 出場緩衝', () => {
  it('只小幅越過 10 日線一天不出場，連續兩天才出', async () => {
    const { dailyJournal } = await import('../src/web/lib/forecast')
    const cs = [...Array(15).fill(100), 99.7, 99.6, 99.5]
    const b = cs.map((c, i) => ({ t: `2026-01-${String(i + 1).padStart(2, '0')}`, o: c, h: c, l: c, c, v: 1 }))
    const flat = b.map(() => 100)
    const a: any = { ma: { 5: flat, 10: flat }, signals: [] }
    const free = () => 0
    const plain = dailyJournal(b as any, a, 'long', '20260115', 100, 10, free)
    const buf = dailyJournal(b as any, a, 'long', '20260115', 100, 10, free, () => false, 'none', { buffer: true })
    expect(plain[1].ruleQty).toBe(0)
    expect(buf[1].ruleQty).toBeGreaterThan(0)
    expect(buf[2].ruleQty).toBe(0)
  })
})

describe('dailyJournal 收盤等於 10 日線', () => {
  it('空手且有訊號、收盤剛好等於 10 日線時不會當掉', async () => {
    const { dailyJournal } = await import('../src/web/lib/forecast')
    const b = Array.from({ length: 4 }, (_, i) => ({ t: `2026-01-0${i + 1}`, o: 100, h: 100, l: 100, c: i === 1 ? 90 : 100, v: 1 }))
    const m = b.map(() => 100)
    const a: any = { ma: { 5: m, 10: m }, signals: [{ i: 2, t: b[2].t, id: 'si_mian', side: 'bear' }, { i: 2, t: b[2].t, id: 'si_hai', side: 'bull' }] }
    const j = dailyJournal(b as any, a, 'long', '20260101', 100, 10, () => 0)
    expect(j[2].action).toContain('剛好落在 10 日線')
  })
})

describe('dailyJournal 站回再買', () => {
  it('多單跌破 10 日線出場後，收盤重新站回就買回', async () => {
    const { dailyJournal } = await import('../src/web/lib/forecast')
    const cs = [100, 100, 95, 96, 104, 105]
    const b = cs.map((c, i) => ({ t: `2026-01-0${i + 1}`, o: c, h: c, l: c, c, v: 1 }))
    const m = b.map(() => 100)
    const a: any = { ma: { 5: m, 10: m }, signals: [] }
    const off = dailyJournal(b as any, a, 'long', '20260101', 100, 10, () => 0)
    const on = dailyJournal(b as any, a, 'long', '20260101', 100, 10, () => 0, () => false, 'none', { reentry: true })
    expect(off[4].ruleQty).toBe(0)
    expect(on[2].ruleQty).toBe(0)
    expect(on[4].action).toContain('站回再買')
    expect(on[4].ruleQty).toBe(10)
    expect(on[5].rulePnl).toBeGreaterThan(off[5].rulePnl)
  })
})

describe('adjustTw 台股還原價', () => {
  it('跳動超過 10.5% 視為除權息／分割，之前的價格往前還原，之後不變', async () => {
    const { adjustTw } = await import('../src/engine')
    const raw: any = [['20260101', 100, 100, 100, 100, 1], ['20260102', 100, 100, 100, 100, 1], ['20260105', 80, 82, 79, 80, 1], ['20260106', 81, 81, 81, 81, 1]]
    const { raw: out, factor } = adjustTw(raw)
    expect(out[1][4]).toBeCloseTo(80)
    expect(out[0][4]).toBeCloseTo(80)
    expect(out[2][4]).toBe(80)
    expect(factor).toEqual([0.8, 0.8, 1, 1])
  })
  it('一般漲跌（含 10% 漲停）不還原', async () => {
    const { adjustTw } = await import('../src/engine')
    const raw: any = [['20260101', 100, 100, 100, 100, 1], ['20260102', 110, 110, 110, 110, 1]]
    expect(adjustTw(raw).factor).toEqual([1, 1])
  })
})

describe('dailyJournal 不分批', () => {
  it('single：跌破 5 日線不先賣一半，跌破 10 日線才一次全出', async () => {
    const { dailyJournal } = await import('../src/web/lib/forecast')
    const cs = [100, 100, 99, 97]
    const b = cs.map((c, i) => ({ t: `2026-01-0${i + 1}`, o: c, h: c, l: c, c, v: 1 }))
    const a: any = { ma: { 5: b.map(() => 99.5), 10: b.map(() => 98) }, signals: [] }
    const j = dailyJournal(b as any, a, 'long', '20260101', 100, 10, () => 0, () => false, 'none', { single: true, exitMa: 10 })
    expect(j[2].ruleQty).toBe(10)
    expect(j[3].ruleQty).toBe(0)
  })
})
