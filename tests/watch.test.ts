import { describe, expect, it } from 'vitest'
import { analyze, entryCandidates, type Bar, type Candidate } from '../src/engine'
import { assess, findTriggers, ruleHistory, ruleStats } from '../src/web/lib/watch'

const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
const bar = (i: number, c: number, o = c): Bar => ({ t: day(i), o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: 1000 })
const series = (cs: number[]) => cs.map((c, i) => bar(i, c))
const bull: Candidate = { side: 'bull', tier: 'aligned', ids: ['tangle_up'], score: 50 }

describe('自選分析', () => {
  it('資料不足 111 天：算不出大方向', () => {
    const s = assess(series(Array.from({ length: 80 }, (_, i) => 100 + i)))
    expect(s.kind).toBe('short_data')
    expect(s.side).toBeNull()
  })

  it('穩定上漲：大方向偏多，出場線＝10 日線 −1%，取消價＝最近 99 天收盤平均', () => {
    const bars = series(Array.from({ length: 160 }, (_, i) => 100 + i * 0.5))
    const s = assess(bars)
    expect(['wait', 'enter']).toContain(s.kind)
    expect(s.side).toBe('bull')
    expect(s.dirs.bull.ok).toBe(true)
    expect(s.exitLine).toBeCloseTo(s.m10! * 0.99, 6)
    expect(s.cancel).toBeCloseTo(bars.slice(-99).reduce((x, b) => x + b.c, 0) / 99, 6)
  })

  it('穩定下跌：大方向偏空，出場線＝10 日線 +1%', () => {
    const s = assess(series(Array.from({ length: 160 }, (_, i) => 200 - i * 0.5)))
    expect(s.side).toBe('bear')
    expect(s.exitLine).toBeCloseTo(s.m10! * 1.01, 6)
  })

  it('觸發價：區間內每個價格試算明天都真的會列入進場標的', () => {
    let p = 100
    const bars = Array.from({ length: 210 }, (_, i) => { const o = p; p *= 1 + Math.sin(i / 9) * 0.02 + 0.002; return bar(i, p, o) })
    const ts = findTriggers(bars)
    expect(ts.length).toBeGreaterThan(0)
    for (const t of ts) {
      const last = bars[bars.length - 1]
      for (const price of [t.lo, t.hi]) {
        const next = { t: '2099-01-01', o: last.c, h: Math.max(last.c, price), l: Math.min(last.c, price), c: price, v: 1000 }
        expect(entryCandidates(analyze([...bars, next])).some((c) => c.side === t.side)).toBe(true)
      }
      expect(t.lo).toBeLessThanOrEqual(t.hi)
    }
  })

  it('規則回放：收盤跌破 10 日線超過 1% 當天全出；只跌破一點點要連兩天', () => {
    const up = Array.from({ length: 130 }, (_, i) => 100 + i * 0.2)
    // 第 120 天進場；130 天後一天大跌 5%（超過 1%）→ 當天出場
    const deep = series([...up, up[up.length - 1] * 0.95, 120])
    const t1 = ruleHistory(deep, (i) => (i === 120 ? [bull] : []))
    expect(t1[0]).toMatchObject({ side: 'bull', from: day(120), to: day(130), open: false })

    // 收在 10 日線下但不到 1%：第一天不出、第二天仍在線下才出
    const bars = series(up)
    const m10 = analyze(bars).ma[10][129]!
    const slight = series([...up, m10 * 0.997, m10 * 0.995, 200])
    const t2 = ruleHistory(slight, (i) => (i === 120 ? [bull] : []))
    expect(t2[0]).toMatchObject({ to: day(131), open: false })
  })

  it('規則回放：資料結束還沒出場的標記持有中；統計只算已結束的', () => {
    const bars = series(Array.from({ length: 140 }, (_, i) => 100 + i))
    const t = ruleHistory(bars, (i) => (i === 120 ? [bull] : []))
    expect(t).toHaveLength(1)
    expect(t[0].open).toBe(true)
    expect(ruleStats(t)).toBeNull()
    const st = ruleStats([
      { side: 'bull', from: '', to: '', days: 1, ret: 0.1, open: false },
      { side: 'bull', from: '', to: '', days: 1, ret: -0.05, open: false },
      { side: 'bear', from: '', to: '', days: 1, ret: 0.02, open: false },
      { side: 'bull', from: '', to: '', days: 1, ret: 0.5, open: true },
    ])!
    expect(st.n).toBe(3)
    expect(st.win).toBeCloseTo(2 / 3)
    expect(st.median).toBeCloseTo(0.02)
    expect(st.worst).toBeCloseTo(-0.05)
  })
})
