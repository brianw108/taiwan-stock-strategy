/**
 * 持股的「歷史分析」與「模擬預測」：純函式，只用當時以前的資料判斷訊號，結果只用來統計事後走勢。
 * 呈現的是規則在這檔股票過去的表現，不是投資建議。
 */
import { DEF, LAOWANG_EXTRA_ENTRY, type Analysis, type Bar, type Side } from '../../engine'

export const HORIZONS = [5, 10, 20] as const

const isLaowangEntry = (id: string) => DEF[id]?.source === 'laowang' && (DEF[id].kind === 'entry' || LAOWANG_EXTRA_ENTRY.has(id))

/** 這檔過去觸發老王進場訊號的 K 棒位置（同一根只算一次）；給了 ids 就只看同類訊號，找不到再退回全部 */
export function signalEvents(a: Analysis, side: Side, ids: string[] = []): { idx: number[]; sameKind: boolean } {
  const pick = (f: (id: string) => boolean) => [...new Set(a.signals.filter((s) => s.side === side && isLaowangEntry(s.id) && f(s.id)).map((s) => s.i))].sort((x, y) => x - y)
  const want = ids.filter(isLaowangEntry)
  if (want.length) {
    const idx = pick((id) => want.includes(id))
    if (idx.length >= 3) return { idx, sameKind: true }
  }
  return { idx: pick(() => true), sameKind: false }
}

export interface HorizonStat { h: number; n: number; win: number; avg: number; median: number; min: number; max: number }

/** 訊號後 h 日的報酬（做空取反向），以訊號當天收盤進場 */
export function forwardStats(bars: Bar[], idx: number[], side: Side): HorizonStat[] {
  const sign = side === 'bull' ? 1 : -1
  return HORIZONS.map((h) => {
    const r = idx.filter((i) => i + h < bars.length).map((i) => sign * (bars[i + h].c / bars[i].c - 1))
    const s = [...r].sort((x, y) => x - y)
    return {
      h, n: r.length,
      win: r.length ? r.filter((x) => x > 0).length / r.length : 0,
      avg: r.length ? r.reduce((p, q) => p + q, 0) / r.length : 0,
      median: s.length ? s[Math.floor(s.length / 2)] : 0,
      min: s[0] ?? 0, max: s[s.length - 1] ?? 0,
    }
  })
}

export interface ReplayTrade { from: string; to: string; days: number; ret: number; worst: number; open: boolean }

/**
 * 出場規則回放：每次訊號收盤進場 1 單位；跌破 5 日線（收盤）先出一半，跌破 10 日線全出（做空鏡像）。
 * 上一筆出場前的新訊號不重複進場。資料結束還沒出場的以最後收盤計、標記 open。
 */
export function replay(bars: Bar[], a: Analysis, idx: number[], side: Side): { trades: ReplayTrade[]; win: number; avg: number; worst: number } {
  const long = side === 'bull'
  const m5 = a.ma[5], m10 = a.ma[10]
  const trades: ReplayTrade[] = []
  let busyUntil = -1
  for (const i of idx) {
    if (i <= busyUntil) continue
    const px = bars[i].c
    const r = (p: number) => (long ? p / px - 1 : 1 - p / px)
    let left = 1, got = 0, worst = 0, end = bars.length - 1, open = true
    for (let j = i + 1; j < bars.length; j++) {
      const c = bars[j].c
      worst = Math.min(worst, r(long ? bars[j].l : bars[j].h))
      const t10 = m10[j], t5 = m5[j]
      if (t10 != null && (long ? c < t10 : c > t10)) { got += left * r(c); left = 0; end = j; open = false; break }
      if (left === 1 && t5 != null && (long ? c < t5 : c > t5)) { got += 0.5 * r(c); left = 0.5 }
    }
    if (left > 0) got += left * r(bars[end].c)
    trades.push({ from: bars[i].t, to: bars[end].t, days: end - i, ret: got, worst, open })
    busyUntil = end
  }
  const done = trades.filter((t) => !t.open)
  return {
    trades,
    win: done.length ? done.filter((t) => t.ret > 0).length / done.length : 0,
    avg: done.length ? done.reduce((p, t) => p + t.ret, 0) / done.length : 0,
    worst: done.length ? Math.min(...done.map((t) => t.ret)) : 0,
  }
}

export interface Scenario { pct: number; price: number; pnl: number; level: 'hold' | 'half' | 'all'; m5: number; m10: number }

/** 明天收在不同漲跌幅時：用含明天收盤的新 5／10 日線判斷會不會碰到出場線，並算部位損益 */
export function scenarios(bars: Bar[], dir: 'long' | 'short', avg: number, qty: number, pcts = [-10, -5, -3, 0, 3, 5, 10]): Scenario[] {
  const n = bars.length
  const last = bars[n - 1].c
  const sumPrev = (k: number) => bars.slice(n - (k - 1)).reduce((p, b) => p + b.c, 0)
  const long = dir === 'long'
  return pcts.map((pct) => {
    const price = last * (1 + pct / 100)
    const m5 = (sumPrev(5) + price) / 5, m10 = (sumPrev(10) + price) / 10
    const level = (long ? price < m10 : price > m10) ? 'all' : (long ? price < m5 : price > m5) ? 'half' : 'hold'
    return { pct, price, pnl: (long ? 1 : -1) * (price - avg) * qty, level, m5, m10 }
  })
}

export interface Match { end: string; dist: number; next5: number | null; next10: number | null }

/**
 * 相似走勢：把最近 win 根的收盤（以最後一根為 1 正規化）拿去比對過去每段同長度走勢，取距離最近的 k 段，
 * 回報那些時段之後 5／10 日的漲跌。候選段之間至少間隔 win 根，避免同一段重複計算。
 */
export function similar(bars: Bar[], win = 20, k = 5): Match[] {
  const n = bars.length
  if (n < win * 3) return []
  const shape = (end: number) => { const base = bars[end].c; return Array.from({ length: win }, (_, x) => bars[end - win + 1 + x].c / base) }
  const now = shape(n - 1)
  const cands: { end: number; dist: number }[] = []
  for (let e = win - 1; e <= n - 1 - win; e++) {
    const s = shape(e)
    cands.push({ end: e, dist: Math.sqrt(s.reduce((p, v, x) => p + (v - now[x]) ** 2, 0) / win) })
  }
  cands.sort((x, y) => x.dist - y.dist)
  const out: Match[] = []
  for (const c of cands) {
    if (out.length >= k) break
    if (out.some((o) => Math.abs(bars.findIndex((b) => b.t === o.end) - c.end) < win)) continue
    const f = (h: number) => (c.end + h < n ? bars[c.end + h].c / bars[c.end].c - 1 : null)
    out.push({ end: bars[c.end].t, dist: c.dist, next5: f(5), next10: f(10) })
  }
  return out
}

export interface JournalDay {
  t: string; c: number; chg: number; m5: number | null; m10: number | null
  m20: number | null; m60: number | null; m100: number | null
  /** 相場大方向：收在 100 日線之上＝做多趨勢、之下＝做空趨勢 */
  trend: 'up' | 'down' | null
  /** 均線排列：PPP（5＞20＞60＞100）、逆PPP（5＜20＜60＜100）、其他＝糾結 */
  ppp: 'ppp' | 'reverse' | null
  /** 當天出現的老王訊號（名稱，含方向） */
  signals: string[]
  /** 規則動作：進場、續抱、減半、全出、做多／放空、回補、空手觀望（同一天可能先出場再反手） */
  action: string
  /** 照規則操作後手上的部位：多單為正、空單為負、0＝空手 */
  ruleQty: number
  /** 照規則操作的累計損益（已實現＋未實現，已扣成本） */
  rulePnl: number
  /** 一直抱著原部位不動的損益（已扣進場成本與假設今天出場的成本） */
  holdPnl: number
}

type CostFn = (kind: 'buy' | 'sell', amount: number) => number
/** 能否進場與理由（例如「三聲無奈、四面楚歌；空方 75／多方 0」或「空方 58 未達 40」） */
export type EnterCheck = (i: number, side: Side) => boolean | { ok: boolean; why: string }

/** 老王重點訊號的意義（寫進規則動作說明） */
const LW_NOTE: Record<string, string> = {
  san_sheng: '三聲無奈＝三陽開泰的反面，搶反彈要結束、沒賣的要出場',
  si_mian: '四面楚歌＝季線失守、長線翻空，要認賠不能凹',
  si_hai: '四海遊龍＝第一次站上 5、10、20、60 日線，長線順勢買點',
  three_yang: '三陽開泰＝一次站上 5、10、20 日線，短線轉強',
  break_ma10: '一條線失守＝波段漲勢結束',
  ma60_down: '跌破季線（生命線）',
  ma60_up: '站上季線（生命線）',
  tangle_down: '四線糾結長黑跌破＝盤整後往下表態',
  tangle_up: '四線糾結長紅突破＝盤整後往上表態',
}

/**
 * 每日操作復盤（多空搭配）：從你的實際進場日開始，逐日照老王規則操作——
 *   持有多單：收盤跌破 5 日線賣一半、跌破 10 日線全出。
 *   持有空單：收盤站上 5 日線回補一半、站上 10 日線全部回補。
 *   空手時（含當天剛出場）：當天列入「今日進場標的」做多且收在 10 日線之上 → 做多；
 *                         列入做空且收在 10 日線之下 → 放空。數量都用原部位的股數、以收盤成交。
 * canEnter 由呼叫端用「當天以前」的資料判斷；成本依台股手續費、證交稅（放空賣出也課稅）。
 */
/**
 * 大方向過濾（相場式）：
 *   none  ＝不看大方向
 *   ma100 ＝做多只在收盤於 100 日線之上、放空只在之下
 *   ppp   ＝做多要 100 日線之上且 PPP；放空要 100 日線之下且逆PPP
 */
export type TrendRule = 'none' | 'ma100' | 'ppp'
export const TREND_LABEL: Record<TrendRule, string> = { none: '不看大方向', ma100: '順 100 日線', ppp: '順 100 日線＋PPP' }

/**
 * 調整選項（2026-12 金寶復盤後加入）：
 *   spread ＝盤整濾網：進場時 5 日線與 20 日線要順方向拉開 ≥ 1%，且 10 日線順方向彎（不在均線貼在一起的窄幅盤整進場）
 *   buffer ＝10 日線出場緩衝：收盤越過 10 日線超過 1%，或連續兩天越過，才全出／全部回補
 *   tangle ＝糾結表態放行：「四線糾結長紅突破／長黑跌破」＋順 100 日線、且 100 日線順方向走，不必等 PPP 排好
 */
export interface Tune {
  spread?: boolean; buffer?: boolean
  /** 糾結表態放行；要 100 日線也順方向走（今天比 10 天前高／低），否則元晶 6/5、6/16 這種剛跌破的假表態會被軋 */
  tangle?: boolean
  /** PPP 放寬方式（只在 trendRule='ppp' 時有用），見 RELAX_LABEL */
  relax?: Relax
  /** 站回再買／跌回再空：老王一條線「跌破就出、站回再買」。多單出場後、大方向仍允許做多時，收盤重新站回 10 日線就買回（空單鏡像），不必等新的進場訊號 */
  reentry?: boolean
  /** 全出用哪條線（依股性）：5（短線股，跌破 5 日線全出、不分批）、10（預設，老王一條線，賣一半看 5 日線）、20（月線全出，賣一半看 10 日線） */
  exitMa?: 5 | 10 | 20
  /** 不分批：跌破出場線才一次全出，不先賣一半 */
  single?: boolean
  /** 出清後冷卻幾個交易日不進新單（0＝不冷卻），用來降低進出頻率 */
  cooldown?: number
  /** 訊號出場：持多時出現跌破前低／跌破大量 K 低點／向下跳空缺口就全出（空單鏡像：突破前高／突破大量 K 高點／向上跳空缺口） */
  sigExit?: boolean
}
export type Relax = 'strict' | 'three' | 'partial' | 'mid' | 'slope' | 'recent' | 'combo'
export const RELAX_LABEL: Record<Relax, string> = {
  strict: '四線全排好（5>20>60>100）',
  three: '三線排好（5>20>60，100 日線只看價位）',
  partial: '三組相鄰均線至少兩組排好',
  mid: '20>60 且 60 日線往同方向走',
  slope: '60、100 日線都往同方向走（不看排列）',
  recent: '最近 10 天內曾經排成 PPP',
  combo: '四線全排好，或 60、100 日線順向且 20>60',
}
export const SIG_EXIT_LONG = new Set(['break_prev_low', 'bigvol_break_low', 'gap_down'])
export const SIG_EXIT_SHORT = new Set(['break_prev_high', 'bigvol_break_high', 'gap_up'])
export const SPREAD_MIN = 0.01, BUFFER_PCT = 0.01

export function dailyJournal(bars: Bar[], a: Analysis, dir: 'long' | 'short', entryDate: string, entryPrice: number, qty: number, cost: CostFn,
  canEnter: EnterCheck = () => false, trendRule: TrendRule = 'none', tune: Tune = {}): JournalDay[] {
  const t0 = entryDate.length === 8 ? `${entryDate.slice(0, 4)}-${entryDate.slice(4, 6)}-${entryDate.slice(6)}` : entryDate
  const k = bars.findIndex((b) => b.t >= t0)
  if (k < 0) return []
  const origSign = dir === 'long' ? 1 : -1
  const origOpen = cost(dir === 'long' ? 'buy' : 'sell', entryPrice * qty)
  /** 部位方向：1 多、-1 空、0 空手 */
  let pos = origSign, held = qty, avg = entryPrice, realized = -origOpen, halved = false
  /** 最近一次出清的方向（站回再買用） */
  let lastSide = 0, lastExitI = -1e9
  const out: JournalDay[] = []
  for (let i = k; i < bars.length; i++) {
    const b = bars[i], m5 = a.ma[5][i], m10 = a.ma[10][i]
    const fullP = tune.exitMa ?? 10, halfP = tune.single ? null : fullP === 20 ? 10 : fullP === 10 ? 5 : null, mF = a.ma[fullP]?.[i] ?? null, mH = halfP ? a.ma[halfP]?.[i] ?? null : null
    const m20 = a.ma[20]?.[i] ?? null, m60 = a.ma[60]?.[i] ?? null, m100 = a.ma[100]?.[i] ?? null
    const ppp = m5 != null && m20 != null && m60 != null && m100 != null
      ? (m5 > m20 && m20 > m60 && m60 > m100 ? 'ppp' : m5 < m20 && m20 < m60 && m60 < m100 ? 'reverse' : null) : null
    const trend = m100 == null ? null : b.c > m100 ? 'up' : 'down'
    /** 依 relax 判斷某天的均線排列是否算「順方向」；sg=1 多、-1 空 */
    const aligned = (j: number, sg: number, mode: Relax): boolean => {
      const v = (p: 5 | 10 | 20 | 60 | 100, d = 0) => a.ma[p]?.[j - d] ?? null
      const x5 = v(5), x20 = v(20), x60 = v(60), x100 = v(100)
      if (x5 == null || x20 == null || x60 == null || x100 == null) return false
      const gt = (p: number, q: number) => sg * (p - q) > 0
      const up = (p: 60 | 100) => { const o = v(p, 10); return o != null && gt(v(p)!, o) }
      switch (mode) {
        case 'three': return gt(x5, x20) && gt(x20, x60)
        case 'partial': return [gt(x5, x20), gt(x20, x60), gt(x60, x100)].filter(Boolean).length >= 2
        case 'mid': return gt(x20, x60) && up(60)
        case 'slope': return up(60) && up(100)
        case 'combo': return aligned(j, sg, 'strict') || (gt(x20, x60) && up(60) && up(100))
        case 'recent': for (let d = 0; d < 10 && j - d >= 0; d++) if (aligned(j - d, sg, 'strict')) return true; return false
        default: return gt(x5, x20) && gt(x20, x60) && gt(x60, x100)
      }
    }
    /** 大方向擋下的理由（空字串＝放行） */
    const trendBlock = (sd: Side): string => {
      if (trendRule === 'none') return ''
      if (m100 == null) return '100 日線還沒有資料（上市或資料不滿 100 天），判斷不了大方向，先不進場'
      const want = sd === 'bull' ? 'up' : 'down'
      if (trend !== want) return `收在 100 日線 ${m100 != null ? m100.toFixed(2) : '—'} ${trend === 'up' ? '之上（做多趨勢）' : '之下（做空趨勢）'}，不做逆勢${sd === 'bull' ? '多單' : '空單'}`
      const m100p = a.ma[100]?.[i - 10] ?? null
      const slope100 = m100 != null && m100p != null && (sd === 'bull' ? m100 > m100p : m100 < m100p)
      const tangleOk = tune.tangle && lw.some((x) => x.id === (sd === 'bull' ? 'tangle_up' : 'tangle_down')) && slope100
      const relax = tune.relax ?? 'strict'
      if (trendRule === 'ppp' && !tangleOk && !aligned(i, sd === 'bull' ? 1 : -1, relax)) {
        if (relax === 'strict') return `${sd === 'bull' ? '還沒排成 PPP' : '還沒排成逆PPP'}（目前${ppp === 'ppp' ? 'PPP' : ppp === 'reverse' ? '逆PPP' : '均線糾結'}）`
        if (relax === 'slope') {
          const s60 = a.ma[60]?.[i - 10], s100 = a.ma[100]?.[i - 10], n60 = a.ma[60]?.[i]
          const dir = (n: number | null | undefined, o: number | null | undefined) => (n == null || o == null ? '—' : n > o ? '往上' : n < o ? '往下' : '持平')
          return `大方向還不夠強：60 日線${dir(n60, s60)}、100 日線${dir(m100, s100)}，要兩條都${sd === 'bull' ? '往上' : '往下'}才${sd === 'bull' ? '做多' : '放空'}`
        }
        return `大方向不符合「${RELAX_LABEL[relax]}」（目前${ppp === 'ppp' ? 'PPP' : ppp === 'reverse' ? '逆PPP' : '均線糾結'}）`
      }
      if (tune.spread && m5 != null && m20 != null && m10 != null) {
        const sp = (m5 / m20 - 1) * (sd === 'bull' ? 1 : -1)
        const m10p = a.ma[10][i - 1]
        const slopeOk = m10p != null && (sd === 'bull' ? m10 > m10p : m10 < m10p)
        if (sp < SPREAD_MIN || !slopeOk) return `均線太貼近、像盤整（5 日線與 20 日線差 ${(sp * 100).toFixed(1)}%，需 ≥ ${SPREAD_MIN * 100}%${slopeOk ? '' : `；10 日線沒有往${sd === 'bull' ? '上' : '下'}彎`}）`
      }
      return ''
    }
    const lw = a.signals.filter((s) => s.i === i && DEF[s.id]?.source === 'laowang')
    /** 進場說明裡的大方向依據 */
    const gateOk = (sd: Side) => {
      const r = tune.relax ?? 'strict', bull = sd === 'bull'
      if (r === 'strict') return bull ? '且 PPP' : '且逆PPP'
      if (r === 'slope') return bull ? '且 60、100 日線都往上' : '且 60、100 日線都往下'
      return `且符合「${RELAX_LABEL[r]}」`
    }
    const names = lw.map((s) => `${s.side === 'bull' ? '多' : '空'}・${DEF[s.id].name}`)
    const said = new Set<string>()
    const notes = (sd: Side) => lw.filter((s) => s.side === sd && LW_NOTE[s.id] && !said.has(s.id)).map((s) => { said.add(s.id); return LW_NOTE[s.id] })
    const check = (sd: Side) => { const r = canEnter(i, sd); return typeof r === 'boolean' ? { ok: r, why: '' } : r }
    const p2 = (v: number) => v.toFixed(2)
    const acts: string[] = []
    const exit = (q: number) => { realized += pos * (b.c - avg) * q - cost(pos > 0 ? 'sell' : 'buy', b.c * q); held -= q; if (!held) { lastSide = pos; pos = 0; lastExitI = i } }
    if (i === k) acts.push(`${dir === 'long' ? '買進' : '放空'} ${entryPrice}（你的進場）`)
    else if (pos !== 0 && tune.sigExit && lw.some((x) => (pos > 0 ? SIG_EXIT_LONG : SIG_EXIT_SHORT).has(x.id))) {
      const hit = lw.filter((x) => (pos > 0 ? SIG_EXIT_LONG : SIG_EXIT_SHORT).has(x.id)).map((x) => DEF[x.id].name).join('、')
      acts.push(pos > 0 ? `多單全出：出現「${hit}」（訊號出場）` : `空單全部回補：出現「${hit}」（訊號出場）`)
      exit(held)
    } else if (pos !== 0 && mF != null && (pos > 0 ? b.c < mF : b.c > mF) && (!tune.buffer || (pos > 0 ? b.c < mF * (1 - BUFFER_PCT) : b.c > mF * (1 + BUFFER_PCT)) || (() => {
      const pc = bars[i - 1]?.c, pm = a.ma[fullP][i - 1]
      return pc != null && pm != null && (pos > 0 ? pc < pm : pc > pm)
    })())) {
      const extra = notes(pos > 0 ? 'bear' : 'bull')
      const why = fullP === 10 ? (pos > 0 ? '（老王「一條線」：跌破就出、站回再買）' : '（一條線站回，空方波段結束）') : fullP === 20 ? '（月線出場：強勢時讓獲利多跑一段）' : '（這檔股性看 5 日線，跌破就出）'
      acts.push(pos > 0
        ? `多單全出：收盤 ${b.c} 跌破 ${fullP} 日線 ${p2(mF)}${why}${extra.length ? `；同時 ${extra.join('；')}` : ''}`
        : `空單全部回補：收盤 ${b.c} 站上 ${fullP} 日線 ${p2(mF)}${why}${extra.length ? `；同時 ${extra.join('；')}` : ''}`)
      exit(held)
    } else if (pos !== 0 && !halved && mH != null && (pos > 0 ? b.c < mH : b.c > mH)) {
      acts.push(pos > 0
        ? `多單賣一半：收盤 ${b.c} 跌破 ${halfP} 日線 ${p2(mH)}（分批出場第一步，剩下守 ${fullP} 日線 ${mF != null ? p2(mF) : '—'}）`
        : `空單回補一半：收盤 ${b.c} 站上 ${halfP} 日線 ${p2(mH)}（分批回補第一步，剩下守 ${fullP} 日線 ${mF != null ? p2(mF) : '—'}）`)
      exit(Math.max(1, Math.floor(held / 2))); halved = true
    }
    const cooling = !!tune.cooldown && i - lastExitI <= tune.cooldown
    if (cooling && pos === 0 && i > k && i !== lastExitI) acts.push(`空手觀望：出清後冷卻中（第 ${i - lastExitI} 天，共 ${tune.cooldown} 天），不進新單`)
    if (i > k && pos === 0 && m10 != null && !cooling) {
      const open = (sgn: number) => { pos = sgn; held = qty; avg = b.c; halved = false; realized -= cost(sgn > 0 ? 'buy' : 'sell', b.c * qty) }
      const pc = bars[i - 1]?.c, pm = a.ma[10][i - 1]
      const crossed = lastSide !== 0 && pc != null && pm != null && (lastSide > 0 ? pc <= pm && b.c > m10 : pc >= pm && b.c < m10)
      const reBlock = tune.reentry && crossed ? trendBlock(lastSide > 0 ? 'bull' : 'bear') : 'x'
      if (tune.reentry && crossed && !reBlock && !acts.some((x) => /全出|全部回補/.test(x))) {
        open(lastSide)
        acts.push(lastSide > 0
          ? `站回再買 ${b.c}：收盤站回 10 日線 ${p2(m10)}（老王一條線：跌破就出、站回再買），大方向仍可做多`
          : `跌回再空 ${b.c}：收盤跌回 10 日線 ${p2(m10)} 之下（一條線：站回就補、跌回再空），大方向仍可做空`)
      }
      const up = pos === 0 && b.c > m10 ? check('bull') : null, dn = pos === 0 && b.c < m10 ? check('bear') : null
      const blockUp = up?.ok ? trendBlock('bull') : '', blockDn = dn?.ok ? trendBlock('bear') : ''
      if (blockUp) acts.push(`空手觀望：列入今日做多標的（${up!.why}），但${blockUp}`)
      else if (blockDn) acts.push(`空手觀望：列入今日做空標的（${dn!.why}），但${blockDn}`)
      else if (up?.ok) { open(1); acts.push(`做多 ${b.c}：列入今日做多標的（${up.why}），收在 10 日線 ${p2(m10)} 之上${trendRule !== 'none' ? `、100 日線之上${trendRule === 'ppp' ? gateOk('bull') : ''}` : ''}${notes('bull').length ? `；${notes('bull').join('；')}` : ''}`) }
      else if (dn?.ok) { open(-1); acts.push(`放空 ${b.c}：列入今日做空標的（${dn.why}），收在 10 日線 ${p2(m10)} 之下${trendRule !== 'none' ? `、100 日線之下${trendRule === 'ppp' ? gateOk('bear') : ''}` : ''}${notes('bear').length ? `；${notes('bear').join('；')}` : ''}`) }
      else if (!acts.length && lw.length) {
        const bullSig = lw.some((s) => s.side === 'bull'), bearSig = lw.some((s) => s.side === 'bear')
        if (bearSig && !bullSig && b.c > m10) acts.push(`空手觀望：有空方訊號，但收在 10 日線 ${p2(m10)} 之上，不放空`)
        else if (bullSig && !bearSig && b.c < m10) acts.push(`空手觀望：有多方訊號，但收在 10 日線 ${p2(m10)} 之下，不做多`)
        else acts.push(`空手觀望：${(up ?? dn)?.why || (b.c === m10 ? `收盤 ${b.c} 剛好落在 10 日線 ${p2(m10)}，方向不明，不進場` : '沒有列入今日進場標的')}`)
      }
    }
    if (!acts.length) acts.push(
      pos > 0 ? `多單續抱：收在 5 日線 ${m5 != null ? p2(m5) : '—'}${halved ? `；已減碼，守 10 日線 ${m10 != null ? p2(m10) : '—'}` : ' 之上'}`
      : pos < 0 ? `空單續抱：壓在 5 日線 ${m5 != null ? p2(m5) : '—'}${halved ? `；已回補一半，守 10 日線 ${m10 != null ? p2(m10) : '—'}` : ' 之下'}`
      : '空手觀望：沒有列入今日進場標的')
    const unreal = held > 0 ? pos * (b.c - avg) * held - cost(pos > 0 ? 'sell' : 'buy', b.c * held) : 0
    const holdPnl = origSign * (b.c - entryPrice) * qty - origOpen - cost(dir === 'long' ? 'sell' : 'buy', b.c * qty)
    out.push({ t: b.t, c: b.c, chg: i > 0 ? b.c / bars[i - 1].c - 1 : 0, m5, m10, m20, m60, m100, trend, ppp, signals: names, action: acts.join('；'), ruleQty: pos * held, rulePnl: realized + unreal, holdPnl })
  }
  return out
}
