import { describe, expect, it } from 'vitest'
import { analyze, CATALOG, entryCandidates, type Bar } from '../src/engine'

const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
const bar = (i: number, o: number, c: number, h = Math.max(o, c) * 1.002, l = Math.min(o, c) * 0.998, v = 1000): Bar => ({ t: day(i), o, h, l, c, v })
const ids = (bars: Bar[], i = bars.length - 1) => analyze(bars).signals.filter((s) => s.i === i).map((s) => s.id)

/** 可重現的亂數走勢 */
function randomWalk(n: number, seed = 7): Bar[] {
  let s = seed, p = 100
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296)
  return Array.from({ length: n }, (_, i) => {
    const o = p * (1 + (rnd() - 0.5) * 0.02)
    const c = o * (1 + (rnd() - 0.48) * 0.05)
    p = c
    return bar(i, o, c, Math.max(o, c) * (1 + rnd() * 0.012), Math.min(o, c) * (1 - rnd() * 0.012), 800 + rnd() * 2500)
  })
}

describe('相場式', () => {
  it('下半身：紅 K 由下穿過走平的 5 日線且實體過半在線上', () => {
    const bars = Array.from({ length: 12 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(12, 99.5, 99.4), bar(13, 99.2, 102))
    expect(ids(bars)).toContain('kahanshin')
  })
  it('逆下半身：黑 K 由上跌破走平的 5 日線', () => {
    const bars = Array.from({ length: 12 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(12, 100.5, 100.6), bar(13, 100.8, 98))
    expect(ids(bars)).toContain('kahanshin_rev')
  })
  it('PPP：穩定上漲後均線呈 5>20>60>100 排列，且在 100 日線之上', () => {
    const bars = Array.from({ length: 160 }, (_, i) => bar(i, 100 + i * 0.5, 100.4 + i * 0.5))
    const a = analyze(bars)
    expect(a.state.ppp).toBe('ppp')
    expect(a.state.above100).toBe(true)
    expect(a.signals.filter((s) => s.id === 'ppp_start')).toHaveLength(1)
    expect(a.score.bull).toBeGreaterThan(a.score.bear)
  })
  it('鳥嘴：下跌、打底後上漲，5 日線上穿 20 日線且兩線上揚', () => {
    const bars: Bar[] = []
    for (let i = 0; i < 30; i++) bars.push(bar(i, 115 - i * 0.5, 114.6 - i * 0.5))
    for (let i = 30; i < 55; i++) bars.push(bar(i, 100, 99.9))
    for (let i = 55; i < 75; i++) bars.push(bar(i, 100 + (i - 55) * 1.2, 101 + (i - 55) * 1.2))
    expect(analyze(bars).signals.some((s) => s.id === 'kuchibashi')).toBe(true)
  })
})

describe('老王', () => {
  it('向上跳空缺口，之後被回補', () => {
    const bars = Array.from({ length: 25 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(25, 103, 104, 104.5, 102.5))
    expect(ids(bars)).toContain('gap_up')
    expect(analyze(bars).levels.some((l) => l.kind === 'gap')).toBe(true)
    bars.push(bar(26, 103, 100, 103.2, 99.8))
    expect(ids(bars)).toContain('gap_fill_up')
    expect(analyze(bars).levels.some((l) => l.kind === 'gap')).toBe(false)
  })
  it('四線糾結後長紅一次突破', () => {
    const bars = Array.from({ length: 70 }, (_, i) => bar(i, 100, 100 + (i % 2 ? 0.2 : -0.2)))
    bars.push(bar(70, 100, 104, 104.2, 99.8, 5000))
    expect(ids(bars)).toContain('tangle_up')
  })
  it('跌破 5 日線：連續站上之後首次收破', () => {
    const bars = Array.from({ length: 20 }, (_, i) => bar(i, 100 + i, 101 + i))
    bars.push(bar(20, 120, 114))
    expect(ids(bars)).toContain('break_ma5')
  })
  it('跌破 10 日線（一條線）：連續站上之後首次收破', () => {
    const bars = Array.from({ length: 20 }, (_, i) => bar(i, 100 + i, 101 + i))
    bars.push(bar(20, 120, 108))
    expect(ids(bars)).toContain('break_ma10')
  })
  it('缺口以收盤價為準：盤中跌破缺口下緣但收回，不算回補', () => {
    const bars = Array.from({ length: 25 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(25, 103, 104, 104.5, 102.5))
    bars.push(bar(26, 103, 103, 103.2, 99.5))
    expect(ids(bars)).not.toContain('gap_fill_up')
  })
  it('四海遊龍／四面楚歌：一次站上（跌破）四條均線的第一天', () => {
    const up = Array.from({ length: 70 }, (_, i) => bar(i, 100, 100))
    up.push(bar(70, 100, 104, 104.2, 99.8, 5000))
    expect(ids(up)).toContain('si_hai')
    const dn = Array.from({ length: 70 }, (_, i) => bar(i, 100, 100))
    dn.push(bar(70, 100, 101), bar(71, 101, 96, 101.2, 95.8, 5000))
    expect(ids(dn)).toContain('si_mian')
    expect(ids(dn)).toContain('san_sheng')
  })
  it('KD：低檔黃金交叉（下跌後止跌反彈）', () => {
    const bars: Bar[] = []
    for (let i = 0; i < 30; i++) bars.push(bar(i, 130 - i * 2, 129 - i * 2))
    for (let i = 30; i < 40; i++) bars.push(bar(i, 70 + (i - 30) * 1.5, 71.5 + (i - 30) * 1.5))
    expect(analyze(bars).signals.some((s) => s.id === 'kd_gold_low')).toBe(true)
  })
  it('扣抵值：收盤高於 20 天前收盤，月線傾向上揚', () => {
    const bars = Array.from({ length: 30 }, (_, i) => bar(i, 100 + i, 101 + i))
    const d = analyze(bars).state.deduct[20]!
    expect(d.value).toBe(bars[bars.length - 20].c)
    expect(d.rising).toBe(true)
  })
})

/** 假造「大方向向上」：收在 100 日線之上，且 60、100 日線都往上 */
const up = <T extends ReturnType<typeof analyze>>(a: T, above100: boolean | null = true, ppp: string | null = null): T => {
  const n = a.ma[5].length, rise = Array.from({ length: n }, (_, i) => 50 + i * 0.1)
  return { ...a, ma: { ...a.ma, 60: rise, 100: rise }, state: { ...a.state, above100, ppp } as T['state'] }
}

describe('進場標的', () => {
  it('只收今天新觸發的進場訊號，且反向分數低', () => {
    const bars = Array.from({ length: 70 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(70, 100, 104, 104.2, 99.8, 5000))
    expect(entryCandidates(analyze(bars))).toEqual([]) // 資料不足 100 日，沒有大方向就不列
    const bull = entryCandidates(up(analyze(bars))).find((x) => x.side === 'bull')!
    expect(bull.ids).toContain('tangle_up')
    expect(bull.ids.every((id) => !id.startsWith('kahanshin'))).toBe(true)
  })
  it('分級：大方向順向＋PPP＝全壘打；只有大方向＝大方向同向；逆勢不列', () => {
    const bars = Array.from({ length: 70 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(70, 100, 104, 104.2, 99.8, 5000))
    const a = analyze(bars)
    const tier = (above100: boolean | null, ppp: string | null) =>
      entryCandidates(up(a, above100, ppp)).find((x) => x.side === 'bull')?.tier
    expect(tier(true, 'ppp')).toBe('homerun')
    expect(tier(true, null)).toBe('aligned')
    expect(tier(false, 'ppp')).toBeUndefined()
    const flat = { ...a, state: { ...a.state, above100: true, ppp: 'ppp' } as typeof a.state }
    expect(entryCandidates(flat).find((x) => x.side === 'bull')).toBeUndefined() // 60、100 日線沒往上
  })
  it('KD、缺口單獨出現不列入', () => {
    const a = up(analyze(Array.from({ length: 70 }, (_, i) => bar(i, 100, 100))))
    const L = a.ma[5].length - 1
    const only = (ids: string[]) => entryCandidates({ ...a, score: { ...a.score, bull: 60, bear: 0 }, signals: ids.map((id) => ({ id, i: L, side: 'bull' })) as typeof a.signals })
    expect(only(['kd_gold_low', 'gap_up'])).toEqual([])
    expect(only(['kd_gold_low', 'tangle_up'])[0].ids).toEqual(['kd_gold_low', 'tangle_up'])
  })
  it('沒有訊號或資料不足時回傳空陣列', () => {
    expect(entryCandidates(analyze([]))).toEqual([])
    expect(entryCandidates(analyze(Array.from({ length: 40 }, (_, i) => bar(i, 100, 100))))).toEqual([])
  })
  it('不偷看未來：截到第 k 天的候選，與完整資料第 k 天時一致', () => {
    const bars = randomWalk(300, 3)
    for (const k of [120, 200, 299]) {
      const part = entryCandidates(analyze(bars.slice(0, k + 1)))
      const full = analyze(bars.slice(0, k + 1))
      expect(part).toEqual(entryCandidates(full))
    }
  })
})

describe('引擎性質', () => {
  it('不偷看未來：截到第 k 天的分析結果，等於完整分析中第 k 天以前的訊號', () => {
    const bars = randomWalk(420)
    const full = analyze(bars).signals
    for (const k of [150, 233, 301, 377, 419]) {
      const part = analyze(bars.slice(0, k + 1)).signals
      expect(part).toEqual(full.filter((s) => s.i <= k))
    }
  })
  it('所有發出的訊號都在目錄中，且亂數走勢能觸發多種訊號', () => {
    const known = new Set(CATALOG.map((c) => c.id))
    const seen = new Set<string>()
    for (const seed of [1, 2, 3, 4, 5, 6]) for (const s of analyze(randomWalk(450, seed)).signals) { expect(known.has(s.id)).toBe(true); seen.add(s.id) }
    expect(seen.size).toBeGreaterThan(25)
  })
  it('資料很少時不會出錯', () => {
    expect(() => analyze([])).not.toThrow()
    expect(() => analyze([bar(0, 10, 11)])).not.toThrow()
    expect(analyze(randomWalk(10)).state.ma[20]).toBeNull()
  })
})

describe('進場標的：糾結表態放行', () => {
  it('四線糾結長紅＋100 日線往上，60 日線沒往上也列入；100 日線沒往上就不列', () => {
    const bars = Array.from({ length: 70 }, (_, i) => bar(i, 100, 100))
    bars.push(bar(70, 100, 104, 104.2, 99.8, 5000))
    const a = analyze(bars)
    const n = a.ma[5].length, rise = Array.from({ length: n }, (_, i) => 50 + i * 0.1), flat = Array.from({ length: n }, () => 50)
    const mk = (m60: number[], m100: number[]) => ({ ...a, ma: { ...a.ma, 60: m60, 100: m100 }, state: { ...a.state, above100: true, ppp: null } as typeof a.state })
    expect(a.signals.some((s) => s.id === 'tangle_up' && s.i === n - 1)).toBe(true)
    expect(entryCandidates(mk(flat, rise)).find((x) => x.side === 'bull')?.tier).toBe('aligned')
    expect(entryCandidates(mk(rise, flat)).find((x) => x.side === 'bull')).toBeUndefined()
  })
})

describe('美股日線：盤中未收盤的 K 線不算', () => {
  it('交易時段內與收盤後 10 分鐘內丟掉最後一根；收盤後、或最後一根是前一天就保留', async () => {
    const { dropUnfinished } = await import('../src/pipeline/util')
    const reg = { start: 1000, end: 24400 }, b = ['d1', 'd2', 'today']
    expect(dropUnfinished(b, 1000, reg, 2000)).toEqual(['d1', 'd2'])      // 盤中
    expect(dropUnfinished(b, 1000, reg, 24500)).toEqual(['d1', 'd2'])     // 剛收盤，資料還沒定案
    expect(dropUnfinished(b, 1000, reg, 25100)).toEqual(b)               // 收盤 10 分鐘後
    expect(dropUnfinished(b, 500, reg, 2000)).toEqual(b)                 // 最後一根是上個交易日（例如開盤前）
    expect(dropUnfinished(b, 1000, undefined, 2000)).toEqual(b)
  })
})
