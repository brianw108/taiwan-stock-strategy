import { DEF } from './catalog'
import { kd as calcKd, pivots, roundStep, rsi as calcRsi, sma } from './indicators'
import {
  DEFAULT_PARAMS, MA_PERIODS,
  type Analysis, type Bar, type Level, type MaPeriod, type Num, type Params, type Score, type Side, type Signal, type State,
} from './types'

const f = (v: number) => (v >= 100 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, '')

/**
 * 核心：輸入日 K，輸出所有歷史訊號、目前狀態、支撐壓力與多空分數。
 * 純函式、沒有 I/O —— 每日排程與瀏覽器（調參數、盤中試算、回放）用的是同一份。
 * 每個訊號只用到當天以前的資料，回放時不會偷看未來。
 */
export function analyze(bars: Bar[], params: Partial<Params> = {}): Analysis {
  const P = { ...DEFAULT_PARAMS, ...params }
  const n = bars.length
  const c = bars.map((b) => b.c), o = bars.map((b) => b.o), h = bars.map((b) => b.h), l = bars.map((b) => b.l), v = bars.map((b) => b.v)
  const ma = Object.fromEntries(MA_PERIODS.map((p) => [p, sma(c, p)])) as Record<MaPeriod, Num[]>
  const m5 = ma[5], m10 = ma[10], m20 = ma[20], m60 = ma[60], m100 = ma[100]
  const rsi = calcRsi(c, P.rsiPeriod)
  const vAvg = sma(v, 20)
  const { k: kK, d: kD } = calcKd(h, l, c, 9)
  const signals: Signal[] = []
  const add = (i: number, id: string, note?: string) => signals.push({ i, t: bars[i].t, id, side: DEF[id].side, note })

  // 預先算好的轉折點（確認日 = p.i + w）
  const W = 4
  const swingHi = pivots(h, W, 'high'), swingLo = pivots(l, W, 'low')
  const m5Hi = pivots(m5, 3, 'high'), m5Lo = pivots(m5, 3, 'low')
  let shK = -1, slK = -1, mhK = -1, mlK = -1 // 各 pivot 陣列「已確認到第幾個」

  // 逐日狀態
  let above5 = 0, below5 = 0, above20 = 0, above10 = 0, allAbove = false, allBelow = false
  let lastGolden = -999, lastDead = -999, nDaiUsed = true, nDaiRevUsed = true
  let pppRun = 0, revRun = 0, lastPpp = -999, lastRev = -999
  const bigVols: { i: number; hi: number; lo: number; red: boolean; brokeLo: boolean; brokeHi: boolean }[] = []
  const gaps: { i: number; lo: number; hi: number; dir: Side; filled: boolean }[] = []
  let bluntHi = 0, bluntLo = 0, bluntHiEnd = -999, bluntLoEnd = -999
  let firedTryHi = -1, firedTryLo = -1, firedM = -1, firedW = -1, firedLow = -1, firedHigh = -1
  let pppState: State['ppp'] = null

  for (let i = 1; i < n; i++) {
    while (shK + 1 < swingHi.length && swingHi[shK + 1].i + W <= i) shK++
    while (slK + 1 < swingLo.length && swingLo[slK + 1].i + W <= i) slK++
    while (mhK + 1 < m5Hi.length && m5Hi[mhK + 1].i + 3 <= i) mhK++
    while (mlK + 1 < m5Lo.length && m5Lo[mlK + 1].i + 3 <= i) mlK++
    const a5 = m5[i], p5 = m5[i - 1], a20 = m20[i], p20 = m20[i - 1]
    const red = c[i] > o[i], black = c[i] < o[i]
    const mid = (o[i] + c[i]) / 2
    const prevAbove5 = above5, prevAbove20 = above20

    // ── 相場：下半身／逆下半身 ──
    if (a5 != null && p5 != null) {
      if (red && a5 >= p5 * 0.9995 && mid > a5 && (o[i] < a5 || c[i - 1] < p5)) add(i, 'kahanshin')
      if (black && a5 <= p5 * 1.0005 && mid < a5 && (o[i] > a5 || c[i - 1] > p5)) add(i, 'kahanshin_rev')
      above5 = c[i] > a5 ? above5 + 1 : 0
      below5 = c[i] < a5 ? below5 + 1 : 0
      // 9 的法則（近似計數）
      if (above5 === 9 || above5 === 17) add(i, 'rule9_up', `連續 ${above5} 根收在 5 日線上`)
      if (below5 === 9 || below5 === 17) add(i, 'rule9_down', `連續 ${below5} 根收在 5 日線下`)
      // 老王：跌破 5 日線（先賣一半）
      if (c[i] < a5 && prevAbove5 >= 5) add(i, 'break_ma5', `5 日線 ${f(a5)}`)
    }
    // 老王（2026 影片）：一條線＝10 日線；跌破全出
    const t10 = m10[i]
    if (t10 != null) {
      const prevAbove10 = above10
      above10 = c[i] > t10 ? above10 + 1 : 0
      if (c[i] < t10 && prevAbove10 >= 5) add(i, 'break_ma10', `10 日線 ${f(t10)}`)
    }

    // ── 相場：鳥嘴、分歧、N大 ──
    if (a5 != null && p5 != null && a20 != null && p20 != null) {
      if (p5 <= p20 && a5 > a20) {
        lastGolden = i; nDaiUsed = false
        if (a5 > p5 && a20 >= p20 * 0.9995) add(i, 'kuchibashi')
      }
      if (p5 >= p20 && a5 < a20) {
        lastDead = i; nDaiRevUsed = false
        if (a5 < p5 && a20 <= p20 * 1.0005) add(i, 'kuchibashi_rev')
      }
      const pp5 = m5[i - 2], ppp5 = m5[i - 3]
      if (pp5 != null && ppp5 != null) {
        const gap = (p5 - p20) / p20
        // 5 日線在 i-1 形成谷底後上彎
        if (a5 > p5 && p5 < pp5 && pp5 < ppp5 && a5 > a20 && a20 > p20 && gap > 0 && gap <= P.nearPct && i - lastGolden >= 4) {
          if (!nDaiUsed && i - lastGolden <= 30) { add(i, 'n_dai'); nDaiUsed = true }
          else add(i, 'monowakare_up', `回靠時距 20 日線 ${(gap * 100).toFixed(1)}%`)
        }
        if (a5 < p5 && p5 > pp5 && pp5 > ppp5 && a5 < a20 && a20 < p20 && gap < 0 && -gap <= P.nearPct && i - lastDead >= 4) {
          if (!nDaiRevUsed && i - lastDead <= 30) { add(i, 'n_dai_rev'); nDaiRevUsed = true }
          else add(i, 'monowakare_down', `反彈時距 20 日線 ${(-gap * 100).toFixed(1)}%`)
        }
      }
      // 老王：跌破月線（全出）
      above20 = c[i] > a20 ? above20 + 1 : 0
      if (c[i] < a20 && prevAbove20 >= 10) add(i, 'break_ma20', `月線 ${f(a20)}`)
    }

    // ── 相場：PPP ──
    const a60 = m60[i], a100 = m100[i]
    if (a5 != null && a20 != null && a60 != null && a100 != null) {
      const isP = a5 > a20 && a20 > a60 && a60 > a100
      const isR = a5 < a20 && a20 < a60 && a60 < a100
      if (isP && pppRun === 0 && i - lastPpp > 5) add(i, 'ppp_start')
      if (isR && revRun === 0 && i - lastRev > 5) add(i, 'ppp_rev_start')
      pppRun = isP ? pppRun + 1 : 0
      revRun = isR ? revRun + 1 : 0
      if (isP) lastPpp = i
      if (isR) lastRev = i
      pppState = isP ? 'ppp' : isR ? 'reverse' : null
    }

    // ── 100 日線、季線穿越 ──
    const cross = (m: Num[], upId: string, dnId: string) => {
      const a = m[i], p = m[i - 1]
      if (a == null || p == null) return
      if (c[i - 1] <= p && c[i] > a) add(i, upId, f(a))
      if (c[i - 1] >= p && c[i] < a) add(i, dnId, f(a))
    }
    cross(m100, 'ma100_up', 'ma100_down')
    cross(m60, 'ma60_up', 'ma60_down')

    // ── 老王：四線糾結突破、三陽開泰 ──
    const a10 = m10[i]
    if (a5 != null && a10 != null && a20 != null && a60 != null && m5[i - 1] != null && m10[i - 1] != null && p20 != null && m60[i - 1] != null) {
      const prev = [m5[i - 1]!, m10[i - 1]!, p20, m60[i - 1]!]
      const hiP = Math.max(...prev), loP = Math.min(...prev)
      const tangled = (hiP - loP) / loP <= P.tanglePct
      const body = (c[i] - o[i]) / o[i], chg = c[i] / c[i - 1] - 1
      const hiT = Math.max(a5, a10, a20, a60), loT = Math.min(a5, a10, a20, a60)
      let fired = false
      if (tangled && (body >= P.longBodyPct || (red && chg >= P.longBodyPct + 0.005)) && c[i] > hiT && c[i - 1] <= hiP * 1.015) {
        add(i, 'tangle_up', `四線價差 ${(((hiP - loP) / loP) * 100).toFixed(1)}%`); fired = true
      }
      if (tangled && (-body >= P.longBodyPct || (black && -chg >= P.longBodyPct + 0.005)) && c[i] < loT && c[i - 1] >= loP * 0.985) {
        add(i, 'tangle_down', `四線價差 ${(((hiP - loP) / loP) * 100).toFixed(1)}%`); fired = true
      }
      if (!fired && red && c[i] > Math.max(a5, a10, a20)) {
        const belowCnt = [m5[i - 1]!, m10[i - 1]!, p20].filter((x) => c[i - 1] < x).length
        if (belowCnt >= 2) add(i, 'three_yang')
      }
      // 三聲無奈：收盤一次跌破 5、10、20 日線（前一日至少兩條在其上）
      if (c[i] < Math.min(a5, a10, a20)) {
        const aboveCnt = [m5[i - 1]!, m10[i - 1]!, p20].filter((x) => c[i - 1] > x).length
        if (aboveCnt >= 2) add(i, 'san_sheng')
      }
      // 四海遊龍／四面楚歌：收盤同時站上（跌破）5、10、20、60 日線的第一天
      const nowAll = c[i] > hiT, nowBelow = c[i] < loT
      if (nowAll && !allAbove) add(i, 'si_hai')
      if (nowBelow && !allBelow) add(i, 'si_mian')
      allAbove = nowAll; allBelow = nowBelow
    }

    // ── 老王：大量 K ──
    const va = vAvg[i - 1]
    if (va != null && va > 0) {
      for (const b of bigVols) {
        if (i - b.i > 60) continue
        if (b.red && !b.brokeLo && c[i] < b.lo) { b.brokeLo = true; if (b === lastRed(bigVols)) add(i, 'bigvol_break_low', `大量 K（${bars[b.i].t.slice(5)}）低點 ${f(b.lo)}`) }
        if (!b.brokeHi && c[i] > b.hi) { b.brokeHi = true; if (b === bigVols[bigVols.length - 1]) add(i, 'bigvol_break_high', `大量 K（${bars[b.i].t.slice(5)}）高點 ${f(b.hi)}`) }
      }
      if (v[i] >= va * P.bigVolMult) {
        const s = Math.max(0, i - 119)
        let hi = -Infinity, lo = Infinity
        for (let k = s; k <= i; k++) { if (h[k] > hi) hi = h[k]; if (l[k] < lo) lo = l[k] }
        const pos = hi > lo ? (c[i] - lo) / (hi - lo) : 0.5
        const ratio = `量比 ${(v[i] / va).toFixed(1)} 倍`
        if (i >= 60 && pos >= 0.8) add(i, 'bigvol_high', ratio)
        else if (i >= 60 && pos <= 0.25) add(i, 'bigvol_low', ratio)
        bigVols.push({ i, hi: h[i], lo: l[i], red: c[i] >= o[i], brokeLo: false, brokeHi: false })
      }
    }

    // ── 老王：缺口 ──
    for (const g of gaps) {
      if (g.filled) continue
      if (g.dir === 'bull' && c[i] < g.lo) { g.filled = true; if (i - g.i <= 60) add(i, 'gap_fill_up', `${bars[g.i].t.slice(5)} 缺口 ${f(g.lo)}–${f(g.hi)}`) }
      if (g.dir === 'bear' && c[i] > g.hi) { g.filled = true; if (i - g.i <= 60) add(i, 'gap_fill_down', `${bars[g.i].t.slice(5)} 缺口 ${f(g.lo)}–${f(g.hi)}`) }
    }
    if (l[i] > h[i - 1] && (l[i] - h[i - 1]) / h[i - 1] >= P.gapMinPct) {
      gaps.push({ i, lo: h[i - 1], hi: l[i], dir: 'bull', filled: false }); add(i, 'gap_up', `${f(h[i - 1])}–${f(l[i])}`)
    }
    if (h[i] < l[i - 1] && (l[i - 1] - h[i]) / l[i - 1] >= P.gapMinPct) {
      gaps.push({ i, lo: h[i], hi: l[i - 1], dir: 'bear', filled: false }); add(i, 'gap_down', `${f(h[i])}–${f(l[i - 1])}`)
    }

    // ── 老王：破前低／過前高；相場：挑戰前高失敗 ──
    const sl = slK >= 0 ? swingLo[slK] : null, sh = shK >= 0 ? swingHi[shK] : null
    if (sl && i - sl.i <= 60 && firedLow !== sl.i && c[i] < sl.price && c[i - 1] >= sl.price) { firedLow = sl.i; add(i, 'break_prev_low', `前低 ${f(sl.price)}`) }
    if (sh && i - sh.i <= 60 && firedHigh !== sh.i && c[i] > sh.price && c[i - 1] <= sh.price) { firedHigh = sh.i; add(i, 'break_prev_high', `前高 ${f(sh.price)}`) }
    if (a5 != null && i >= 12) {
      // 找「近 3 根之前」的前波極值，中間必須有像樣的拉回
      const hiNear = Math.max(h[i - 1], h[i - 2], h[i - 3]), loNear = Math.min(l[i - 1], l[i - 2], l[i - 3])
      const refH = sh && sh.i <= i - 8 && i - sh.i <= 80 ? sh : shK > 0 && swingHi[shK - 1].i <= i - 8 && i - swingHi[shK - 1].i <= 80 ? swingHi[shK - 1] : null
      if (refH && firedTryHi !== refH.i && black && c[i] < a5 && hiNear >= refH.price * 0.975 && hiNear <= refH.price * 1.002) {
        let dip = Infinity, top = -Infinity
        for (let k = refH.i + 1; k < i - 3; k++) { if (l[k] < dip) dip = l[k]; if (h[k] > top) top = h[k] }
        if (dip <= refH.price * 0.95 && top <= refH.price * 1.002) { firedTryHi = refH.i; add(i, 'try_fail_high', `前高 ${f(refH.price)}`) }
      }
      const refL = sl && sl.i <= i - 8 && i - sl.i <= 80 ? sl : slK > 0 && swingLo[slK - 1].i <= i - 8 && i - swingLo[slK - 1].i <= 80 ? swingLo[slK - 1] : null
      if (refL && firedTryLo !== refL.i && red && c[i] > a5 && loNear <= refL.price * 1.025 && loNear >= refL.price * 0.998) {
        let peak = -Infinity, bot = Infinity
        for (let k = refL.i + 1; k < i - 3; k++) { if (h[k] > peak) peak = h[k]; if (l[k] < bot) bot = l[k] }
        if (peak >= refL.price * 1.05 && bot >= refL.price * 0.998) { firedTryLo = refL.i; add(i, 'try_fail_low', `前低 ${f(refL.price)}`) }
      }
    }

    // ── 相場：M 頭／W 底（看 5 日線的形狀） ──
    if (mhK >= 1) {
      const B = m5Hi[mhK], A = m5Hi[mhK - 1]
      if (firedM !== B.i && B.i - A.i >= 6 && B.i - A.i <= 50 && i - B.i <= 20 && Math.abs(A.price - B.price) / A.price <= 0.03) {
        let neck = Infinity
        for (let k = A.i; k <= B.i; k++) if (m5[k] != null && m5[k]! < neck) neck = m5[k]!
        if ((Math.min(A.price, B.price) - neck) / neck >= 0.025 && c[i] < neck && c[i - 1] >= neck) { firedM = B.i; add(i, 'm_top', `頸線 ${f(neck)}`) }
      }
    }
    if (mlK >= 1) {
      const B = m5Lo[mlK], A = m5Lo[mlK - 1]
      if (firedW !== B.i && B.i - A.i >= 6 && B.i - A.i <= 50 && i - B.i <= 20 && Math.abs(A.price - B.price) / A.price <= 0.03) {
        let neck = -Infinity
        for (let k = A.i; k <= B.i; k++) if (m5[k] != null && m5[k]! > neck) neck = m5[k]!
        if ((neck - Math.max(A.price, B.price)) / neck >= 0.025 && c[i] > neck && c[i - 1] <= neck) { firedW = B.i; add(i, 'w_bottom', `頸線 ${f(neck)}`) }
      }
    }

    // ── 老王：KD（20 以下黃金交叉、80 以上死亡交叉，輔助確認） ──
    if (kK[i] != null && kD[i] != null && kK[i - 1] != null && kD[i - 1] != null) {
      if (kK[i - 1]! <= kD[i - 1]! && kK[i]! > kD[i]! && kD[i - 1]! <= 20) add(i, 'kd_gold_low', `K ${kK[i]!.toFixed(0)} D ${kD[i]!.toFixed(0)}`)
      if (kK[i - 1]! >= kD[i - 1]! && kK[i]! < kD[i]! && kD[i - 1]! >= 80) add(i, 'kd_dead_high', `K ${kK[i]!.toFixed(0)} D ${kD[i]!.toFixed(0)}`)
    }

    // ── 老王：RSI 鈍化與背離 ──
    const r = rsi[i]
    if (r != null) {
      bluntHi = r > 80 ? bluntHi + 1 : 0
      bluntLo = r < 20 ? bluntLo + 1 : 0
      if (bluntHi === 3) add(i, 'rsi_blunt_high', `RSI ${r.toFixed(0)}`)
      if (bluntLo === 3) add(i, 'rsi_blunt_low', `RSI ${r.toFixed(0)}`)
      if (bluntHi >= 3) bluntHiEnd = i
      if (bluntLo >= 3) bluntLoEnd = i
      if (a5 != null) {
        if (bluntHiEnd > 0 && i - bluntHiEnd <= 10 && c[i] < a5) { bluntHiEnd = -999; add(i, 'rsi_blunt_high_end') }
        if (bluntLoEnd > 0 && i - bluntLoEnd <= 10 && c[i] > a5) { bluntLoEnd = -999; add(i, 'rsi_blunt_low_end') }
      }
    }
    if (shK >= 1 && swingHi[shK].i + W === i) {
      const B = swingHi[shK], A = swingHi[shK - 1], ra = rsi[A.i], rb = rsi[B.i]
      if (B.i - A.i <= 40 && ra != null && rb != null && B.price > A.price && rb < ra - 2 && ra >= 70) add(i, 'rsi_div_bear', `${bars[B.i].t.slice(5)} 創高，RSI ${ra.toFixed(0)}→${rb.toFixed(0)}`)
    }
    if (slK >= 1 && swingLo[slK].i + W === i) {
      const B = swingLo[slK], A = swingLo[slK - 1], ra = rsi[A.i], rb = rsi[B.i]
      if (B.i - A.i <= 40 && ra != null && rb != null && B.price < A.price && rb > ra + 2 && ra <= 30) add(i, 'rsi_div_bull', `${bars[B.i].t.slice(5)} 破底，RSI ${ra.toFixed(0)}→${rb.toFixed(0)}`)
    }
  }

  // ── 目前狀態 ──
  const L = n - 1
  const last = (a: Num[]) => (L >= 0 ? a[L] : null)
  const maNow = Object.fromEntries(MA_PERIODS.map((p) => [p, last(ma[p])])) as Record<MaPeriod, Num>
  const maUp = Object.fromEntries(MA_PERIODS.map((p) => [p, L >= 1 && ma[p][L] != null && ma[p][L - 1] != null ? ma[p][L]! > ma[p][L - 1]! : null])) as Record<MaPeriod, boolean | null>
  const close = n ? c[L] : 0
  const prevC = n > 1 ? c[L - 1] : close
  const deduct = (p: 20 | 60) => (n >= p ? { value: c[L - p + 1], rising: close > c[L - p + 1] } : null)
  const q60 = maNow[60]
  const lastBig = bigVols.length ? bigVols[bigVols.length - 1] : null
  const state: State = {
    close, chg: close - prevC, chgPct: prevC ? (close / prevC - 1) * 100 : 0,
    volRatio: L >= 1 && vAvg[L - 1] ? v[L] / vAvg[L - 1]! : null,
    ma: maNow, maUp,
    above100: maNow[100] == null ? null : close > maNow[100]!,
    ppp: pppState, pppDays: Math.max(pppRun, revRun),
    quarter: q60 == null || maUp[60] == null ? null : close > q60 && maUp[60] ? 'bull' : close < q60 && !maUp[60] ? 'bear' : 'neutral',
    deduct: { 20: deduct(20), 60: deduct(60) },
    run: above5 > 0 ? { dir: 'up', count: above5 } : below5 > 0 ? { dir: 'down', count: below5 } : null,
    rsi: last(rsi), rsiBlunt: bluntHi >= 3 ? 'high' : bluntLo >= 3 ? 'low' : null,
    stops: {
      ma5: maNow[5], ma10: maNow[10], ma20: maNow[20], ma60: maNow[60],
      swingLow: slK >= 0 ? swingLo[slK].price : null, swingHigh: shK >= 0 ? swingHi[shK].price : null,
      bigVolLow: lastBig && L - lastBig.i <= 60 ? lastBig.lo : null, bigVolHigh: lastBig && L - lastBig.i <= 60 ? lastBig.hi : null,
    },
  }

  // ── 支撐壓力 ──
  const levels: Level[] = []
  const role = (p: number): Level['role'] => (p > close ? 'resistance' : 'support')
  for (const b of bigVols.filter((b) => L - b.i <= 120).slice(-2)) {
    levels.push({ kind: 'bigvol', price: b.hi, label: `大量K高 ${bars[b.i].t.slice(5)}`, role: role(b.hi), source: 'laowang' })
    levels.push({ kind: 'bigvol', price: b.lo, label: `大量K低 ${bars[b.i].t.slice(5)}`, role: role(b.lo), source: 'laowang' })
  }
  for (const g of gaps.filter((g) => !g.filled && L - g.i <= 120).slice(-3))
    levels.push({ kind: 'gap', price: g.lo, price2: g.hi, label: `${g.dir === 'bull' ? '向上' : '向下'}缺口 ${bars[g.i].t.slice(5)}`, role: g.dir === 'bull' ? 'support' : 'resistance', source: 'laowang' })
  for (const p of swingHi.slice(0, shK + 1).filter((p) => L - p.i <= 120).slice(-2)) levels.push({ kind: 'swing', price: p.price, label: `前高 ${bars[p.i].t.slice(5)}`, role: role(p.price), source: 'laowang' })
  for (const p of swingLo.slice(0, slK + 1).filter((p) => L - p.i <= 120).slice(-2)) levels.push({ kind: 'swing', price: p.price, label: `前低 ${bars[p.i].t.slice(5)}`, role: role(p.price), source: 'laowang' })
  if (close > 0) {
    const step = roundStep(close)
    const below = Math.floor(close / step) * step, above = below + step
    if (below > 0 && below !== close) levels.push({ kind: 'round', price: below, label: `整數關卡 ${below}`, role: 'support', source: 'aiba' })
    levels.push({ kind: 'round', price: above, label: `整數關卡 ${above}`, role: 'resistance', source: 'aiba' })
  }

  return { ma, rsi, signals, levels, state, score: score(signals, state, L, P.recentBars) }
}

function lastRed<T extends { red: boolean }>(a: T[]): T | undefined {
  for (let k = a.length - 1; k >= 0; k--) if (a[k].red) return a[k]
  return undefined
}

/** 多空分數（0–100）：大方向 + 均線排列 + 近期觸發訊號，並把每一分的理由列出來 */
function score(signals: Signal[], s: State, L: number, recent: number): Score {
  const res = { bull: 0, bear: 0, bullReasons: [] as string[], bearReasons: [] as string[] }
  const put = (side: Side, pts: number, why: string) => {
    res[side] += pts
    ;(side === 'bull' ? res.bullReasons : res.bearReasons).push(`${why} +${Math.round(pts)}`)
  }
  if (s.above100 === true) put('bull', 15, '收盤在 100 日線之上')
  if (s.above100 === false) put('bear', 15, '收盤在 100 日線之下')
  if (s.ppp === 'ppp') put('bull', 20, `PPP 多頭排列第 ${s.pppDays} 天`)
  if (s.ppp === 'reverse') put('bear', 20, `逆PPP 空頭排列第 ${s.pppDays} 天`)
  if (s.quarter === 'bull') put('bull', 15, '站上季線且季線上揚')
  if (s.quarter === 'bear') put('bear', 15, '季線之下且季線下彎')
  if (s.ma[5] != null) {
    if (s.close > s.ma[5]! && s.maUp[5]) put('bull', 8, '站在上揚的 5 日線上')
    if (s.close < s.ma[5]! && s.maUp[5] === false) put('bear', 8, '壓在下彎的 5 日線下')
  }
  const decay = [1, 0.7, 0.45, 0.3, 0.2]
  const aibaEntry: Record<Side, boolean> = { bull: false, bear: false }
  for (const sig of signals) {
    const age = L - sig.i
    if (age < 0 || age >= recent) continue
    const def = DEF[sig.id]
    put(sig.side, def.w * 9 * (decay[age] ?? 0.2), `${def.name}${age ? `（${age} 天前）` : '（今天）'}`)
    if (def.source === 'aiba' && def.kind === 'entry' && age <= 1) aibaEntry[sig.side] = true
  }
  const bull = Math.min(100, Math.round(res.bull)), bear = Math.min(100, Math.round(res.bear))
  let strike: Side | null = null
  if (s.above100 === true && (s.ppp === 'ppp' || s.quarter === 'bull') && aibaEntry.bull && bull >= 60 && bear < 25) strike = 'bull'
  if (s.above100 === false && (s.ppp === 'reverse' || s.quarter === 'bear') && aibaEntry.bear && bear >= 60 && bull < 25) strike = 'bear'
  return { bull, bear, bullReasons: res.bullReasons, bearReasons: res.bearReasons, strike }
}
