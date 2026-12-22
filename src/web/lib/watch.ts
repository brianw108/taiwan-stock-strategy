/**
 * 自選分析：把建議規則套在一檔股票上，自動給出現狀、方向、進場觸發價、出場線與這檔的歷史成績。
 * 純函式；呈現的是規則結果，不是投資建議。
 *   大方向：做多要收在 100 日線之上，且 60、100 日線都比 10 天前高（做空反過來）；四線糾結表態只看 100 日線
 *   進場：當天列入「今日進場標的」（entryCandidates），以收盤價進場
 *   出場：收盤越過 10 日線超過 1%，或連兩天越過 10 日線，一次全出
 */
import { analyze, DEF, entryCandidates, type Analysis, type Bar, type Candidate, type Side } from '../../engine'
import { EXIT_BUFFER } from './paper'

export type WatchKind = 'enter' | 'wait' | 'none' | 'short_data'

export interface DirCheck { side: Side; above: boolean; up100: boolean; up60: boolean; ok: boolean }

export interface Trigger {
  side: Side
  /** 明天收在這個區間會出現進場訊號（含兩端） */
  lo: number
  hi: number
  loPct: number
  hiPct: number
  homerun: boolean
  names: string[]
}

export interface Assessment {
  kind: WatchKind
  /** 規則偏向的方向；none／short_data 時為 null */
  side: Side | null
  close: number
  date: string
  m10: number | null
  m60: number | null
  m100: number | null
  bull: number
  bear: number
  ppp: 'ppp' | 'reverse' | null
  dirs: Record<Side, DirCheck>
  /** 今天就符合的進場（kind = enter） */
  today: Candidate | null
  /** 進場後的出場線（10 日線 ∓1%） */
  exitLine: number | null
  /** 明天收在哪裡會出現進場訊號（兩個方向都找，最靠近今天收盤的一段） */
  triggers: Trigger[]
  /** 大方向轉弱的收盤價：做多跌破／做空站上就不再算該方向（明天的 100 日線） */
  cancel: number | null
}

const MIN_BARS = 111

function dirCheck(a: Analysis, side: Side): DirCheck {
  const L = a.ma[100].length - 1
  const sg = side === 'bull' ? 1 : -1
  const up = (p: 60 | 100) => { const n = a.ma[p][L], o = a.ma[p][L - 10]; return n != null && o != null && sg * (n - o) > 0 }
  const above = side === 'bull' ? a.state.above100 === true : a.state.above100 === false
  const up100 = up(100), up60 = up(60)
  return { side, above, up100, up60, ok: above && up100 && up60 }
}

/** 明天的 K 棒（試算用）：開盤＝今天收盤，成交量＝近 5 日平均，與個股頁「盤中試算」一致 */
function nextBar(bars: Bar[], close: number): Bar {
  const last = bars[bars.length - 1]
  const v = bars.slice(-5).reduce((s, b) => s + b.v, 0) / Math.min(5, bars.length)
  const d = new Date(`${last.t}T00:00:00Z`)
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  return { t: d.toISOString().slice(0, 10), o: last.c, h: Math.max(last.c, close), l: Math.min(last.c, close), c: close, v: Math.round(v) }
}

/** 把明天收盤從 -9.5% 掃到 +9.5%（每 0.5%），找出會列入「今日進場標的」的價格區間 */
export function findTriggers(bars: Bar[], step = 0.5, span = 9.5): Trigger[] {
  const c0 = bars[bars.length - 1].c
  const hits: Record<Side, { pct: number; price: number; cand: Candidate }[]> = { bull: [], bear: [] }
  for (let k = -Math.round(span / step); k <= Math.round(span / step); k++) {
    const pct = k * step
    const price = +(c0 * (1 + pct / 100)).toFixed(4)
    for (const cand of entryCandidates(analyze([...bars, nextBar(bars, price)]))) hits[cand.side].push({ pct, price, cand })
  }
  const out: Trigger[] = []
  for (const side of ['bull', 'bear'] as Side[]) {
    const h = hits[side]
    if (!h.length) continue
    // 連續的幾段裡，取最靠近今天收盤（0%）的一段
    const runs: (typeof h)[] = []
    for (const x of h) {
      const r = runs[runs.length - 1]
      if (r && Math.abs(x.pct - r[r.length - 1].pct - step) < 1e-9) r.push(x)
      else runs.push([x])
    }
    const dist = (r: typeof h) => Math.min(...r.map((x) => Math.abs(x.pct)))
    const best = runs.sort((p, q) => dist(p) - dist(q))[0]
    const near = best.reduce((p, q) => (Math.abs(q.pct) < Math.abs(p.pct) ? q : p))
    out.push({
      side, lo: best[0].price, hi: best[best.length - 1].price, loPct: best[0].pct, hiPct: best[best.length - 1].pct,
      homerun: best.some((x) => x.cand.tier === 'homerun'),
      names: [...new Set(near.cand.ids.map((id) => DEF[id]?.name ?? id))],
    })
  }
  return out
}

/** 明天不會出現訊號時，接下來幾天「先怎麼走、再收在哪裡」才會出現進場訊號（一種試算路徑，不是預測） */
export interface Plan {
  /** 先走幾個交易日 */
  days: number
  /** 這幾天往反方向走多少（%，0＝橫盤）；做多為回檔、做空為反彈 */
  backPct: number
  /** 走完時的收盤 */
  base: number
  /** 再隔一天，收盤要到這個價位 */
  trigger: number
  names: string[]
}

/** 最多給兩條路徑：最快的回檔（反彈）再轉強、以及橫盤 3 天後表態 */
export function findPlans(bars: Bar[], side: Side): Plan[] {
  const sg = side === 'bull' ? 1 : -1
  const c0 = bars[bars.length - 1].c
  const attempt = (days: number, backPct: number): Plan | null => {
    let b = bars
    for (let i = 1; i <= days; i++) b = [...b, nextBar(b, +(c0 * (1 - (sg * backPct * i) / days / 100)).toFixed(4))]
    const base = b[b.length - 1].c
    for (let up = 1; up <= 6; up++) {
      const price = +(base * (1 + (sg * up) / 100)).toFixed(4)
      const hit = entryCandidates(analyze([...b, nextBar(b, price)])).find((x) => x.side === side)
      if (hit) return { days, backPct, base, trigger: price, names: hit.ids.map((id) => DEF[id]?.name ?? id) }
    }
    return null
  }
  const out: Plan[] = []
  search: for (const days of [1, 3]) for (const back of [2, 4, 6, 8]) {
    const p = attempt(days, back)
    if (p) { out.push(p); break search }
  }
  const flat = attempt(3, 0)
  if (flat) out.push(flat)
  return out
}

export function assess(bars: Bar[], a: Analysis = analyze(bars)): Assessment {
  const L = bars.length - 1
  const last = (p: 10 | 60 | 100) => (L >= 0 ? a.ma[p][L] ?? null : null)
  const dirs = { bull: dirCheck(a, 'bull'), bear: dirCheck(a, 'bear') }
  const base = {
    close: a.state?.close ?? bars[L]?.c ?? 0, date: bars[L]?.t ?? '', m10: last(10), m60: last(60), m100: last(100),
    bull: a.score.bull, bear: a.score.bear, ppp: (a.state?.ppp ?? null) as Assessment['ppp'], dirs,
  }
  if (bars.length < MIN_BARS || base.m100 == null) {
    return { ...base, kind: 'short_data', side: null, today: null, exitLine: null, triggers: [], cancel: null }
  }
  const exit = (s: Side) => (base.m10 == null ? null : base.m10 * (s === 'bull' ? 1 - EXIT_BUFFER : 1 + EXIT_BUFFER))
  // 明天的 100 日線＝(最近 99 天收盤＋明天收盤)/100；收盤跨過它的價格＝最近 99 天收盤平均
  const cancel = bars.slice(-99).reduce((s, b) => s + b.c, 0) / 99
  const today = entryCandidates(a)
  if (today.length) {
    const t = today.find((x) => x.tier === 'homerun') ?? today[0]
    return { ...base, kind: 'enter', side: t.side, today: t, exitLine: exit(t.side), triggers: [], cancel }
  }
  const triggers = findTriggers(bars)
  const okSide = dirs.bull.ok ? 'bull' : dirs.bear.ok ? 'bear' : null
  if (okSide) return { ...base, kind: 'wait', side: okSide, today: null, exitLine: exit(okSide), triggers: triggers.filter((x) => x.side === okSide), cancel }
  return { ...base, kind: 'none', side: null, today: null, exitLine: null, triggers, cancel }
}

export interface RuleTrade { side: Side; from: string; to: string; days: number; ret: number; open: boolean }
export interface RuleStats { n: number; win: number; median: number; avg: number; worst: number }

/**
 * 這檔套用建議規則的歷史：每天只用當天以前的資料判斷是否列入進場標的，收盤進場；
 * 隔天起收盤越過 10 日線超過 1% 或連兩天越過就收盤全出。同一時間只持有一筆。報酬未扣交易成本。
 */
export function ruleHistory(bars: Bar[], cands?: (i: number) => Candidate[]): RuleTrade[] {
  const get = cands ?? ((i: number) => entryCandidates(analyze(bars.slice(0, i + 1))))
  const m10 = analyze(bars).ma[10]
  const out: RuleTrade[] = []
  let pos: { side: Side; i: number; px: number } | null = null
  for (let i = MIN_BARS - 1; i < bars.length; i++) {
    const c = bars[i].c
    if (pos) {
      const sg = pos.side === 'bull' ? 1 : -1
      const m = m10[i], mp = m10[i - 1]
      const breach = m != null && sg * (c - m) < 0
      const deep = m != null && sg * (c - m * (1 - sg * EXIT_BUFFER)) < 0
      const prevBreach = i - 1 > pos.i && mp != null && sg * (bars[i - 1].c - mp) < 0
      if (deep || (breach && prevBreach)) {
        out.push({ side: pos.side, from: bars[pos.i].t, to: bars[i].t, days: i - pos.i, ret: sg * (c / pos.px - 1), open: false })
        pos = null
      }
      continue
    }
    const cand = get(i)
    if (cand.length) pos = { side: cand[0].side, i, px: c }
  }
  if (pos) {
    const sg = pos.side === 'bull' ? 1 : -1
    const L = bars.length - 1
    out.push({ side: pos.side, from: bars[pos.i].t, to: bars[L].t, days: L - pos.i, ret: sg * (bars[L].c / pos.px - 1), open: true })
  }
  return out
}

export function ruleStats(trades: RuleTrade[]): RuleStats | null {
  const done = trades.filter((t) => !t.open).map((t) => t.ret)
  if (!done.length) return null
  const s = [...done].sort((x, y) => x - y)
  const mid = s.length >> 1
  return {
    n: done.length, win: done.filter((r) => r > 0).length / done.length,
    median: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2,
    avg: done.reduce((x, y) => x + y, 0) / done.length, worst: s[0],
  }
}
