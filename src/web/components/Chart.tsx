import { useEffect, useMemo, useRef, useState } from 'react'
import { createChart, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesMarker, type Time } from 'lightweight-charts'
import { DEF, type Analysis, type Bar, type MaPeriod, type Source } from '../../engine'

export const MA_COLOR: Record<MaPeriod, string> = { 5: '#f0b400', 10: '#ff7a45', 20: '#1fb5a5', 60: '#4a8df0', 100: '#a66bf0', 300: '#8a8a8a' }
const UP = '#e5394b', DOWN = '#12a150'

interface Props {
  bars: Bar[]
  analysis: Analysis
  mas: MaPeriod[]
  /** 顯示哪些流派的訊號標記；空陣列＝不顯示 */
  sources: Source[]
  showLevels: boolean
  /** 一開始顯示最近幾根 */
  span: number
  /** 資料更新時自動捲到最新（回放用） */
  follow?: boolean
  height?: number
  /** 只標出這個訊號 id */
  focusId?: string | null
}

/** 圖上只標這些訊號（PPP＋老王的關鍵訊號），用短名稱 */
const CHART_SIG: Record<string, string> = {
  ppp_start: 'PPP', ppp_rev_start: '逆PPP',
  break_prev_high: '過前高', break_prev_low: '破前低',
  gap_up: '多方缺口', gap_down: '空方缺口', gap_fill_up: '多缺回補', gap_fill_down: '空缺回補',
  three_yang: '三陽開泰', si_hai: '四海遊龍', san_sheng: '三聲無奈', si_mian: '四面楚歌',
  tangle_up: '糾結突破', tangle_down: '糾結跌破', bigvol_break_high: '過大量高', bigvol_break_low: '破大量低',
}

const SIG_ORDER = Object.keys(CHART_SIG)

export function Chart({ bars, analysis, mas, sources, showLevels, span, follow, height = 440, focusId }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const api = useRef<{ chart: IChartApi; candle: ISeriesApi<'Candlestick'>; vol: ISeriesApi<'Histogram'>; ma: Map<MaPeriod, ISeriesApi<'Line'>>; lines: IPriceLine[]; segs: ISeriesApi<'Line'>[] } | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  /** 只在訊號「剛發生」時標一次：同一個訊號 40 根內不重複；同方向 8 根內只留一個；同一天只標最重要的一個 */
  const marks = useMemo(() => {
    const rank = (id: string) => SIG_ORDER.indexOf(id)
    const sigs = analysis.signals.filter((s) => CHART_SIG[s.id]).sort((x, y) => x.i - y.i || rank(x.id) - rank(y.id))
    const lastId = new Map<string, number>(), lastSide = { bull: -1e9, bear: -1e9 }
    const out: { i: number; id: string; name: string; bull: boolean }[] = []
    for (const s of sigs) {
      if (s.i - (lastId.get(s.id) ?? -1e9) < 40) { lastId.set(s.id, s.i); continue }
      lastId.set(s.id, s.i)
      if (s.i - lastSide[s.side] < 8) continue
      lastSide[s.side] = s.i
      out.push({ i: s.i, id: s.id, name: CHART_SIG[s.id], bull: s.side === 'bull' })
    }
    return out
  }, [analysis])
  /** 短線段：最近一個還沒回補的缺口（上下兩條）、最近的前高與前低；都只從發生那根畫到最新一根 */
  const segs = useMemo(() => {
    const out: { from: number; price: number; color: string; title: string; dash: boolean }[] = []
    const n = bars.length
    if (!n) return out
    for (let i = n - 1; i >= 1; i--) {
      const p = bars[i - 1], c = bars[i]
      const g = c.l > p.h ? { top: c.l, bot: p.h, up: true } : c.h < p.l ? { top: p.l, bot: c.h, up: false } : null
      if (!g) continue
      if (bars.slice(i + 1).some((b) => (g.up ? b.l <= g.bot : b.h >= g.top))) continue
      const color = g.up ? UP : DOWN
      out.push({ from: i - 1, price: g.top, color, title: g.up ? '多方缺口' : '空方缺口', dash: false }, { from: i - 1, price: g.bot, color, title: '', dash: false })
      break
    }
    const close = bars[n - 1].c, K = 5
    const pivot = (hi: boolean) => {
      for (let i = n - 1 - K; i >= K; i--) {
        const v = hi ? bars[i].h : bars[i].l
        let ok = true
        for (let j = i - K; j <= i + K && ok; j++) if (j !== i && (hi ? bars[j].h > v : bars[j].l < v)) ok = false
        if (ok && (hi ? v > close : v < close)) return { i, v }
      }
      return null
    }
    const ph = pivot(true), pl = pivot(false)
    if (ph) out.push({ from: ph.i, price: ph.v, color: '#7b5cf5', title: '前高', dash: true })
    if (pl) out.push({ from: pl.i, price: pl.v, color: '#7b5cf5', title: '前低', dash: true })
    return out
  }, [bars])
  const idx = useMemo(() => new Map(bars.map((b, i) => [b.t, i])), [bars])
  const idxRef = useRef(idx)
  idxRef.current = idx

  useEffect(() => {
    const chart = createChart(box.current!, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: '#7d77a8', fontSize: 11 },
      grid: { vertLines: { color: '#f4f2ff' }, horzLines: { color: '#eeebff' } },
      rightPriceScale: { borderColor: '#e3dfff', scaleMargins: { top: 0.06, bottom: 0.24 } },
      timeScale: { borderColor: '#e3dfff', rightOffset: 4 },
      crosshair: { mode: 0 },
      localization: { dateFormat: 'yyyy/MM/dd' },
    })
    const candle = chart.addCandlestickSeries({ upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, priceLineVisible: false })
    const vol = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', priceLineVisible: false, lastValueVisible: false })
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
    chart.subscribeCrosshairMove((p) => setHover(p.time ? idxRef.current.get(p.time as string) ?? null : null))
    api.current = { chart, candle, vol, ma: new Map(), lines: [], segs: [] }
    return () => { chart.remove(); api.current = null }
  }, [])

  // K 線、成交量
  const firstKey = bars[0]?.t
  useEffect(() => {
    const a = api.current
    if (!a) return
    a.candle.setData(bars.map((b) => ({ time: b.t as Time, open: b.o, high: b.h, low: b.l, close: b.c })))
    a.vol.setData(bars.map((b) => ({ time: b.t as Time, value: b.v, color: b.c >= b.o ? 'rgba(255,80,0,.4)' : 'rgba(0,200,5,.4)' })))
    if (follow) a.chart.timeScale().scrollToRealTime()
  }, [bars, follow])
  useEffect(() => {
    const a = api.current
    if (a && bars.length) a.chart.timeScale().setVisibleLogicalRange({ from: bars.length - span, to: bars.length + 3 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [span, firstKey])

  // 均線
  useEffect(() => {
    const a = api.current
    if (!a) return
    for (const [p, s] of a.ma) if (!mas.includes(p)) { a.chart.removeSeries(s); a.ma.delete(p) }
    for (const p of mas) {
      let s = a.ma.get(p)
      if (!s) {
        s = a.chart.addLineSeries({ color: MA_COLOR[p], lineWidth: p >= 100 ? 2 : 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false })
        a.ma.set(p, s)
      }
      const data: { time: Time; value: number }[] = []
      analysis.ma[p].forEach((v, i) => { if (v != null) data.push({ time: bars[i].t as Time, value: v }) })
      s.setData(data)
    }
  }, [bars, analysis, mas])

  // 訊號標記、支撐壓力線
  useEffect(() => {
    const a = api.current
    if (!a) return
    const markers: SeriesMarker<Time>[] = []
    if (focusId) {
      for (const s of analysis.signals) if (s.id === focusId) markers.push({ time: bars[s.i].t as Time, position: s.side === 'bull' ? 'belowBar' : 'aboveBar', color: s.side === 'bull' ? UP : DOWN, shape: s.side === 'bull' ? 'arrowUp' : 'arrowDown', text: DEF[s.id].name, size: 1 })
    } else {
      for (const m of marks) markers.push({ time: bars[m.i].t as Time, position: m.bull ? 'belowBar' : 'aboveBar', color: m.bull ? UP : DOWN, shape: m.bull ? 'arrowUp' : 'arrowDown', text: m.name, size: 1 })
    }
    a.candle.setMarkers(markers)
    a.lines.forEach((l) => a.candle.removePriceLine(l))
    a.lines = []
    a.segs.forEach((x) => a.chart.removeSeries(x))
    a.segs = []
    if (!focusId) for (const g of segs) {
      const l = a.chart.addLineSeries({ color: g.color, lineWidth: 2, lineStyle: g.dash ? 2 : 0, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: g.title })
      l.setData(bars.slice(g.from).map((b) => ({ time: b.t as Time, value: g.price })))
      a.segs.push(l)
    }
    if (showLevels) {
      // 只畫離現價最近的支撐、壓力各 3 條，避免滿版橫線
      const close = bars.length ? bars[bars.length - 1].c : 0
      const near = (role: string) => analysis.levels.filter((l) => l.role === role).sort((x, y) => Math.abs(x.price - close) - Math.abs(y.price - close)).slice(0, 3)
      for (const lv of [...near('support'), ...near('resistance')]) {
        const color = lv.role === 'support' ? 'rgba(229,57,75,.7)' : 'rgba(18,161,80,.7)'
        for (const price of lv.price2 != null ? [lv.price, lv.price2] : [lv.price])
          a.lines.push(a.candle.createPriceLine({ price, color, lineWidth: 1, lineStyle: lv.kind === 'round' ? 1 : 2, axisLabelVisible: false, title: lv.label }))
      }
    }
  }, [bars, analysis, sources, showLevels, focusId, marks, segs])

  const i = hover ?? bars.length - 1
  const b = bars[i]
  const prev = bars[i - 1]
  return (
    <div className="chart">
      {b && (
        <div className="chart-legend">
          <span className="muted">{b.t.replace(/-/g, '/')}</span>
          <span>開 {b.o}</span><span>高 {b.h}</span><span>低 {b.l}</span>
          <span className={prev ? (b.c > prev.c ? 'up' : b.c < prev.c ? 'down' : '') : ''}>收 {b.c}{prev ? `（${((b.c / prev.c - 1) * 100).toFixed(2)}%）` : ''}</span>
          {mas.map((p) => analysis.ma[p][i] != null && (
            <span key={p} style={{ color: MA_COLOR[p] }}>{p}日 {analysis.ma[p][i]!.toFixed(2)}</span>
          ))}
        </div>
      )}
      <div ref={box} style={{ height }} />
      {!focusId && marks.length > 0 && (
        <div className="recent-sig">
          <h4>最近訊號</h4>
          <ul>{marks.slice(-5).reverse().map((m) => (
            <li key={m.i + m.id}><span className="muted">{bars[m.i].t.slice(5).replace('-', '/')}</span><i className={m.bull ? 'dot up' : 'dot down'} /><b>{m.name}</b><span className="muted">{DEF[m.id].name}</span></li>
          ))}</ul>
        </div>
      )}
    </div>
  )
}
