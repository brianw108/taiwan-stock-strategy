import { afterEach, describe, expect, it, vi } from 'vitest'
import { analyze, entryCandidates, type Bar, type RawBar } from '../src/engine'
import { analyzeWithLive, nextWatchState, watchClose, watchExit, watchExitLines, type IntradayEnv, type WatchRow, type WatchState } from '../worker/intraday'
import { assess, findPlans } from '../src/web/lib/watch'

const ymd = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10).replace(/-/g, '')
const raw = (cs: number[]): RawBar[] => cs.map((c, i) => [ymd(i), c, c * 1.002, c * 0.998, c, 1000])
const up = Array.from({ length: 130 }, (_, i) => 100 + i * 0.2)
const row = (extra: Partial<WatchRow>): WatchRow => ({ code: 'RBLX', name: 'Roblox', c: 95, prev: 100, m10: 98, cands: [], ...extra })
const cand = { side: 'bull' as const, tier: 'aligned' as const, ids: ['x'], score: 60 }
afterEach(() => vi.unstubAllGlobals())

describe('自選退場通知', () => {
  const st = { side: 'bull' as const, date: ymd(120), price: 100 }
  const check = (cs: number[], s = st) => { const { a, closes } = analyzeWithLive('us', raw(cs)); return watchExit(a, closes, s, ymd(cs.length - 2)) }

  it('還在 10 日線上不通知；跌破超過 1% 通知', () => {
    expect(check(up)).toBeNull()
    expect(check([...up, up[129] * 0.95])).toContain('全部出場')
  })
  it('小幅跌破要連兩天；進場當天的越線不算第一天', () => {
    const m = analyzeWithLive('us', raw(up)).a.ma[10][129]!
    expect(check([...up, m * 0.997])).toBeNull()
    const two = [...up, m * 0.997, m * 0.995]
    expect(check(two)).toContain('連 2 天')
    expect(check(two, { ...st, date: ymd(130) })).toBeNull()
  })
  it('退場列：寫出通知進場價與報酬，做空方向相反', () => {
    const l = watchExitLines([row({ exit: { side: 'bull', from: '20261217', price: 100, text: '⛔' } }), row({ exit: { side: 'bear', from: '20261217', price: 100, text: '⛔' } }), row({})])
    expect(l).toHaveLength(2)
    expect(l[0]).toMatch(/［做多］[\s\S]*12\/17 通知進場 100 → 現在 -5\.0%/)
    expect(l[1]).toMatch(/［做空］[\s\S]*現在 \+5\.0%/)
  })
  it('狀態：進場記下、已記的不覆蓋、退場移除、移出自選就清掉、不動另一個市場', () => {
    const s0: WatchState = { 'us:OLD': { ...st }, 'tw:2330': { ...st } }
    const s1 = nextWatchState(s0, [row({ cands: [cand] })], 'us', ['RBLX'], '20261222')
    expect(s1).toEqual({ 'tw:2330': st, 'us:RBLX': { side: 'bull', date: '20261222', price: 95 } })
    expect(nextWatchState(s1, [row({ c: 99, cands: [cand] })], 'us', ['RBLX'], '20261223')).toEqual(s1)
    expect(nextWatchState(s1, [row({ exit: { side: 'bull', from: '20261222', price: 95, text: '' } })], 'us', ['RBLX'], '20261223')).toEqual({ 'tw:2330': st })
  })
})

describe('美股清單以外的自選（網站沒有每日檔）', () => {
  const cs = [...up, up[129] * 0.95]
  const date = ymd(130)
  const run = (daily: boolean) => {
    const ts = cs.map((_, i) => Date.UTC(2026, 0, 1 + i, 20) / 1000)
    const res = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status })
    vi.stubGlobal('fetch', async (u: string) => {
      if (u.includes('github.io')) return res('x', 404)
      if (u.includes('range=2y')) return daily ? res({ chart: { result: [{ timestamp: ts, meta: { longName: 'Roblox' }, indicators: { quote: [{ open: cs, high: cs, low: cs, close: cs, volume: cs.map(() => 1000) }] } }] } }) : res({}, 500)
      const c = cs[130]
      return res({ chart: { result: [{ meta: { regularMarketPrice: c, regularMarketTime: ts[130], chartPreviousClose: cs[129] } }] } })
    })
    const kv: Record<string, unknown> = {
      book: { positions: [], updatedAt: '', watch: [{ key: 'us:RBLX', at: '1' }] },
      watchsig: { 'us:RBLX': { side: 'bull', date: ymd(120), price: 100 } },
    }
    return watchClose({ BOOK: { get: async (k: string) => kv[k] ?? null, put: async () => {} } } as unknown as IntradayEnv, 'us_auto', date)
  }
  it('改抓 Yahoo 日線，照樣通知退場', async () => {
    const r = await run(true)
    expect(r!.text).toContain('🔴【該退場】')
    expect(r!.text).toContain('RBLX Roblox')
    expect(r!.state).toEqual({})
  })
  it('真的抓不到時明講沒檢查，且保留狀態', async () => {
    const r = await run(false)
    expect(r!.text).toContain('讀不到資料、這次沒檢查：RBLX')
    expect(r!.state).toHaveProperty('us:RBLX')
  })
})

describe('接下來怎麼走才有進場點', () => {
  it('每條路徑照著走，最後一天真的會出現同方向訊號', () => {
    let p = 100
    const bars: Bar[] = Array.from({ length: 210 }, (_, i) => { const o = p; p *= 1 + Math.sin(i / 9) * 0.02 + 0.002; const t = ymd(i); return { t: `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}`, o, h: Math.max(o, p), l: Math.min(o, p), c: p, v: 1000 } })
    let n = 0
    for (let end = 150; end <= 210; end += 6) {
      const b0 = bars.slice(0, end)
      const s = assess(b0)
      if (!s.side) continue
      const sg = s.side === 'bull' ? 1 : -1
      for (const pl of findPlans(b0, s.side)) {
        let b = b0
        const step = (c: number) => { const l = b[b.length - 1]; b = [...b, { t: `2099-01-${String(b.length - end + 1).padStart(2, '0')}`, o: l.c, h: Math.max(l.c, c), l: Math.min(l.c, c), c, v: b.slice(-5).reduce((x, y) => x + y.v, 0) / 5 }] }
        for (let i = 1; i <= pl.days; i++) step(b0[end - 1].c * (1 - (sg * pl.backPct * i) / pl.days / 100))
        step(pl.trigger)
        expect(entryCandidates(analyze(b)).some((x) => x.side === s.side)).toBe(true)
        n++
      }
    }
    expect(n).toBeGreaterThan(0)
  })
})
