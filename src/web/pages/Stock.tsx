import { useMemo, useState } from 'react'
import { analyze, DEF, DEFAULT_PARAMS, SOURCE_NAME, toBars, type Analysis, type Bar, type MaPeriod, type Params, type Source } from '../../engine'
import { Chart, MA_COLOR } from '../components/Chart'
import { Loading, ScoreBar } from '../components/bits'
import { dirClass, fmt, loadStock, pct, type Market } from '../lib/data'
import { useAsync, useStored } from '../lib/store'

const ALL_MA: MaPeriod[] = [5, 10, 20, 60, 100, 300]
const SPANS: [number, string][] = [[60, '3月'], [120, '半年'], [250, '1年'], [9999, '全部']]

export function Stock({ market, code }: { market: Market | 'index'; code: string }) {
  const file = useAsync(() => loadStock(market, code), [market, code])
  const [mas, setMas] = useStored<MaPeriod[]>('mas', [5, 20, 60, 100])
  const [sources, setSources] = useStored<Source[]>('sources', ['aiba', 'laowang'])
  const [showLevels, setShowLevels] = useStored('levels', true)
  const [span, setSpan] = useStored('span', 120)
  const [params, setParams] = useStored<Params>('params', DEFAULT_PARAMS)
  const [watch, setWatch] = useStored<string[]>('watch', [])
  const [whatIf, setWhatIf] = useState('')
  const [focus, setFocus] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  const base = useMemo(() => (file.data ? toBars(file.data.bars) : []), [file.data])
  // 盤中試算：把輸入的現價當成「今天這根 K」接在最後，整套訊號即時重算
  const trial = Number(whatIf)
  const bars = useMemo<Bar[]>(() => {
    if (!base.length || !whatIf || !Number.isFinite(trial) || trial <= 0) return base
    const last = base[base.length - 1]
    const avgV = base.slice(-5).reduce((s, b) => s + b.v, 0) / Math.min(5, base.length)
    return [...base, { t: nextDay(last.t), o: last.c, h: Math.max(last.c, trial), l: Math.min(last.c, trial), c: trial, v: Math.round(avgV) }]
  }, [base, whatIf, trial])
  const a = useMemo(() => analyze(bars, params), [bars, params])

  if (file.loading || file.error || !file.data) return <div className="page"><a className="back" href="#/">← 返回</a><Loading error={file.error} /></div>
  const s = a.state
  const L = bars.length - 1
  const key = `${market}:${code}`
  const starred = watch.includes(key)
  const trialOn = bars !== base
  const todays = a.signals.filter((x) => x.i === L)
  const recent = a.signals.filter((x) => L - x.i < 60 && sources.includes(DEF[x.id].source)).reverse()
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v])

  return (
    <div className="page stock">
      <div className="stock-head">
        <a className="back" href="#/">←</a>
        <div className="grow">
          <h1>{file.data.name} <small>{code}・{file.data.mkt}</small></h1>
          <div className={`px ${dirClass(s.chg)}`}><b>{fmt(s.close)}</b> {s.chg > 0 ? '▲' : s.chg < 0 ? '▼' : ''}{fmt(Math.abs(s.chg))}（{pct(s.chgPct)}）{trialOn && <em className="trial">試算中</em>}</div>
        </div>
        {market !== 'index' && <a className="btn" href={`#/replay/${market}/${code}`}>練習回放</a>}
        {market !== 'index' && <button className={`star ${starred ? 'on' : ''}`} onClick={() => setWatch(toggle(watch, key))} title="加入自選">{starred ? '★' : '☆'}</button>}
      </div>

      <div className="verdicts">
        <Verdict title="相場式判讀" src="aiba" lines={aibaLines(a)} />
        <Verdict title="老王判讀" src="laowang" lines={laowangLines(a)} />
      </div>

      <section className="card">
        <div className="card-h">
          <h2>多空分數{a.score.strike && <span className={`badge strike ${a.score.strike}`}>正中直球・{a.score.strike === 'bull' ? '做多' : '做空'}</span>}</h2>
          <ScoreBar bull={a.score.bull} bear={a.score.bear} />
        </div>
        <div className="reasons">
          <ul><li className="up"><b>多方理由</b></li>{a.score.bullReasons.map((r) => <li key={r}>{r}</li>)}{!a.score.bullReasons.length && <li className="muted">目前沒有</li>}</ul>
          <ul><li className="down"><b>空方理由</b></li>{a.score.bearReasons.map((r) => <li key={r}>{r}</li>)}{!a.score.bearReasons.length && <li className="muted">目前沒有</li>}</ul>
        </div>
      </section>

      <section className="card">
        <div className="chart-ctl">
          <div className="chips tight">
            {ALL_MA.map((p) => <button key={p} className={mas.includes(p) ? 'on' : ''} style={mas.includes(p) ? { borderColor: MA_COLOR[p], color: MA_COLOR[p] } : undefined} onClick={() => setMas(toggle(mas, p).sort((x, y) => x - y))}>{p}日</button>)}
          </div>
          <div className="chips tight">
            {(['aiba', 'laowang'] as Source[]).map((x) => <button key={x} className={`${sources.includes(x) ? 'on' : ''} src-${x}`} onClick={() => { setSources(toggle(sources, x)); setFocus(null) }}>{SOURCE_NAME[x]}訊號</button>)}
            <button className={showLevels ? 'on' : ''} onClick={() => setShowLevels(!showLevels)}>支撐壓力</button>
          </div>
          <div className="seg small">{SPANS.map(([n, name]) => <button key={n} className={span === n ? 'on' : ''} onClick={() => setSpan(n)}>{name}</button>)}</div>
        </div>
        {focus && <p className="focus">圖上只顯示「{DEF[focus].name}」<button onClick={() => setFocus(null)}>顯示全部</button></p>}
        <Chart bars={bars} analysis={a} mas={mas} sources={sources} showLevels={showLevels} span={Math.min(span, bars.length)} focusId={focus} />
        <p className="muted hint">紅色▲＝偏多訊號、綠色▼＝偏空訊號（台股慣例：漲紅跌綠）。圖上只標權重較高的訊號，完整清單在下方時間軸。</p>
      </section>

      {market !== 'index' && (
        <section className="card">
          <h2>盤中試算</h2>
          <p className="muted">輸入現在的股價，假設今天就收在這裡，立刻看會觸發哪些訊號（盤中即時報價是第二階段功能）。</p>
          <div className="whatif">
            <input inputMode="decimal" value={whatIf} onChange={(e) => setWhatIf(e.target.value)} placeholder={`例如 ${fmt(base[base.length - 1].c)}`} />
            {[-3, -1, 1, 3].map((p) => <button key={p} onClick={() => setWhatIf(String(+(base[base.length - 1].c * (1 + p / 100)).toFixed(2)))}>{p > 0 ? '+' : ''}{p}%</button>)}
            {trialOn && <button className="ghost" onClick={() => setWhatIf('')}>清除</button>}
          </div>
          {trialOn && (
            <div className="row-tags">
              {todays.length ? todays.map((x) => <span key={x.id} className={`badge ${x.side} src-${DEF[x.id].source}`}>{DEF[x.id].name}</span>) : <span className="muted">收在 {fmt(trial)} 不會觸發任何訊號。</span>}
            </div>
          )}
        </section>
      )}

      <div className="two">
        <section className="card">
          <h2>防守與出場價位</h2>
          <table className="tbl">
            <tbody>
              <StopRow name="5 日線" v={s.stops.ma5} c={s.close} tip="老王：跌破先賣一半" />
              <StopRow name="10 日線" v={s.stops.ma10} c={s.close} tip="老王：波段看 10 日線" />
              <StopRow name="月線（20日）" v={s.stops.ma20} c={s.close} tip="老王：跌破全出" />
              <StopRow name="季線（60日）" v={s.stops.ma60} c={s.close} tip="中長期多空分界" />
              <StopRow name="100 日線" v={s.ma[100]} c={s.close} tip="相場：多空分界" />
              <StopRow name="前波低點" v={s.stops.swingLow} c={s.close} tip="老王：破前低跑為先" />
              <StopRow name="前波高點" v={s.stops.swingHigh} c={s.close} tip="突破後壓力變支撐" />
              <StopRow name="大量 K 低點" v={s.stops.bigVolLow} c={s.close} tip="大量 K 低點是支撐" />
              <StopRow name="大量 K 高點" v={s.stops.bigVolHigh} c={s.close} tip="大量 K 高點是壓力" />
            </tbody>
          </table>
          <p className="muted hint">相場式另有時間停損：進場後約 1 個月（30 個交易日）沒有表現，不論賺賠都出場。</p>
        </section>

        <section className="card">
          <h2>訊號時間軸 <small className="muted">近 60 根</small></h2>
          <div className="timeline">
            {recent.map((x, k) => {
              const d = DEF[x.id], id = `${x.id}${x.i}`
              return (
                <div key={k} className={`tl ${x.side}`}>
                  <div className="tl-h" onClick={() => setOpen(open === id ? null : id)}>
                    <span className="muted">{x.t.slice(5).replace('-', '/')}</span>
                    <span className={`badge ${x.side} src-${d.source}`}>{d.name}</span>
                    <span className="muted grow">{x.note}</span>
                    <span className="muted">{SOURCE_NAME[d.source]}</span>
                  </div>
                  {open === id && (
                    <div className="tl-b">
                      <p><b>判斷條件：</b>{d.rule}</p>
                      {d.note && <p><b>用法：</b>{d.note}</p>}
                      <button onClick={() => setFocus(x.id)}>在圖上只看這個訊號</button>
                    </div>
                  )}
                </div>
              )
            })}
            {!recent.length && <p className="muted">近 60 根沒有訊號。</p>}
          </div>
        </section>
      </div>

      <section className="card">
        <details>
          <summary><h2>歷史驗證</h2><span className="muted">這些訊號過去在這檔股票上準不準？（訊號後 10 根的漲跌）</span></summary>
          <Backtest bars={base} a={a} />
        </details>
      </section>

      <section className="card">
        <details>
          <summary><h2>參數微調</h2><span className="muted">書和影片沒有給數字的地方，可以自己調，結果即時重算</span></summary>
          <div className="params">
            <Slider label="分歧／N大：5 日線回靠 20 日線的距離上限" v={params.nearPct} min={0.005} max={0.05} step={0.005} pctFmt on={(v) => setParams({ ...params, nearPct: v })} />
            <Slider label="四線糾結：均線最大價差" v={params.tanglePct} min={0.015} max={0.08} step={0.005} pctFmt on={(v) => setParams({ ...params, tanglePct: v })} />
            <Slider label="長紅／長黑：實體幅度下限" v={params.longBodyPct} min={0.015} max={0.06} step={0.005} pctFmt on={(v) => setParams({ ...params, longBodyPct: v })} />
            <Slider label="大量 K：成交量為 20 日均量的幾倍" v={params.bigVolMult} min={1.5} max={4} step={0.25} on={(v) => setParams({ ...params, bigVolMult: v })} />
            <Slider label="RSI 天數" v={params.rsiPeriod} min={5} max={14} step={1} on={(v) => setParams({ ...params, rsiPeriod: v })} />
            <button className="ghost" onClick={() => setParams(DEFAULT_PARAMS)}>恢復預設</button>
          </div>
        </details>
      </section>
    </div>
  )
}

/** 每個訊號在這檔股票的歷史表現：訊號當天收盤 → 10 根後收盤 */
function Backtest({ bars, a }: { bars: Bar[]; a: Analysis }) {
  const H = 10
  const rows = useMemo(() => {
    const m = new Map<string, number[]>()
    for (const s of a.signals) {
      if (s.i + H >= bars.length) continue
      let arr = m.get(s.id)
      if (!arr) m.set(s.id, (arr = []))
      arr.push((bars[s.i + H].c / bars[s.i].c - 1) * 100)
    }
    return [...m].filter(([, r]) => r.length >= 3).map(([id, r]) => {
      const d = DEF[id]
      return { d, n: r.length, avg: r.reduce((x, y) => x + y, 0) / r.length, hit: (r.filter((x) => (d.side === 'bull' ? x > 0 : x < 0)).length / r.length) * 100 }
    }).sort((x, y) => y.hit - x.hit)
  }, [bars, a])
  const all = useMemo(() => {
    const r: number[] = []
    for (let i = 100; i + H < bars.length; i++) r.push((bars[i + H].c / bars[i].c - 1) * 100)
    return r.length ? { avg: r.reduce((x, y) => x + y, 0) / r.length, up: (r.filter((x) => x > 0).length / r.length) * 100 } : null
  }, [bars])
  if (!rows.length) return <p className="muted">歷史資料太短，樣本不足。</p>
  return (
    <>
      {all && <p className="muted hint">對照組：這段期間任意一天買進，10 根後平均 {all.avg.toFixed(2)}%，上漲機率 {all.up.toFixed(0)}%。訊號的「方向正確率」要明顯高於對照組才算有參考價值；次數少於 10 次的數字只能當參考。</p>}
      <table className="tbl">
        <thead><tr><th>訊號</th><th className="num">次數</th><th className="num">10 根後平均</th><th className="num">方向正確率</th></tr></thead>
        <tbody>
          {rows.map(({ d, n, avg, hit }) => (
            <tr key={d.id}>
              <td><span className={`badge ${d.side} src-${d.source}`}>{d.name}</span></td>
              <td className="num">{n}</td>
              <td className={`num ${avg > 0 ? 'up' : 'down'}`}>{avg > 0 ? '+' : ''}{avg.toFixed(2)}%</td>
              <td className="num">{hit.toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function nextDay(t: string) {
  const d = new Date(`${t}T00:00:00Z`)
  do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6)
  return d.toISOString().slice(0, 10)
}

type Line = { tone: 'up' | 'down' | 'flat'; text: string }

function Verdict({ title, src, lines }: { title: string; src: Source; lines: Line[] }) {
  return (
    <section className={`card verdict src-${src}`}>
      <h2>{title}</h2>
      <ul>{lines.map((l, i) => <li key={i} className={l.tone}><i />{l.text}</li>)}</ul>
    </section>
  )
}

export function aibaLines(a: Analysis): Line[] {
  const s = a.state, out: Line[] = [], L = a.ma[5].length - 1
  if (s.above100 == null) out.push({ tone: 'flat', text: '資料不足 100 根，無法用 100 日線判斷大方向。' })
  else out.push(s.above100
    ? { tone: 'up', text: `收盤在 100 日線（${fmt(s.ma[100])}）之上：大方向偏多，只找買點、不逆勢放空。` }
    : { tone: 'down', text: `收盤在 100 日線（${fmt(s.ma[100])}）之下：大方向偏空，只找賣點、不抄底。` })
  if (s.ppp === 'ppp') out.push({ tone: 'up', text: `PPP 多頭排列第 ${s.pppDays} 天（5>20>60>100${s.ma[300] != null && s.ma[100]! > s.ma[300]! ? '>300，完整版' : ''}）：最容易上漲的型態。` })
  else if (s.ppp === 'reverse') out.push({ tone: 'down', text: `逆PPP 空頭排列第 ${s.pppDays} 天：最容易下跌的型態。` })
  else out.push({ tone: 'flat', text: '均線沒有形成 PPP 或逆PPP 排列，趨勢不夠明確。' })
  if (s.ma[5] != null) out.push(s.close > s.ma[5]!
    ? { tone: 'up', text: `K 線在 5 日線之上，5 日線${s.maUp[5] ? '上揚' : '走平或下彎'}。` }
    : { tone: 'down', text: `K 線在 5 日線之下，5 日線${s.maUp[5] ? '仍上揚' : '下彎'}。` })
  if (s.run && s.run.count >= 7) out.push({ tone: 'flat', text: `已連續 ${s.run.count} 根收在 5 日線${s.run.dir === 'up' ? '上' : '下'}方（9 的法則：約 9 根容易休息或反轉）。` })
  const trig = a.signals.filter((x) => L - x.i < 3 && DEF[x.id].source === 'aiba' && DEF[x.id].kind !== 'trend' && !x.id.startsWith('rule9'))
  if (trig.length) out.push({ tone: trig[trig.length - 1].side === 'bull' ? 'up' : 'down', text: `近 3 根訊號：${trig.map((x) => DEF[x.id].name).join('、')}。` })
  else out.push({ tone: 'flat', text: '近 3 根沒有進出場訊號 —— 壞球不揮棒，等下半身、分歧或 N大 出現。' })
  return out
}

export function laowangLines(a: Analysis): Line[] {
  const s = a.state, out: Line[] = [], L = a.ma[5].length - 1
  if (s.quarter == null) out.push({ tone: 'flat', text: '資料不足 60 根，無法判斷季線。' })
  else out.push(s.quarter === 'bull' ? { tone: 'up', text: `站上季線（${fmt(s.ma[60])}）且季線上揚：中長期偏多。` }
    : s.quarter === 'bear' ? { tone: 'down', text: `在季線（${fmt(s.ma[60])}）之下且季線下彎：中長期偏空，反彈先當逃命。` }
    : { tone: 'flat', text: `股價與季線（${fmt(s.ma[60])}）方向不一致：多空拉鋸。` })
  for (const p of [20, 60] as const) {
    const d = s.deduct[p]
    if (d) out.push({ tone: d.rising ? 'up' : 'down', text: `${p === 20 ? '月線' : '季線'}扣抵值 ${fmt(d.value)}：收盤${d.rising ? '高於' : '低於'}扣抵值，${p === 20 ? '月線' : '季線'}明天傾向${d.rising ? '上揚' : '下彎'}。` })
  }
  if (s.ma[5] != null && s.ma[20] != null) {
    if (s.close >= s.ma[5]!) out.push({ tone: 'up', text: `收盤沒破 5 日線（${fmt(s.ma[5])}）：續抱，中間出現黑 K 也不賣。` })
    else if (s.close >= s.ma[20]!) out.push({ tone: 'down', text: `跌破 5 日線、守住月線（${fmt(s.ma[20])}）：先賣一半，剩下以月線為準。` })
    else out.push({ tone: 'down', text: `月線（${fmt(s.ma[20])}）也跌破：依紀律全出，頭部頸線是最後防線。` })
  }
  if (s.rsiBlunt) out.push({ tone: s.rsiBlunt === 'high' ? 'up' : 'down', text: s.rsiBlunt === 'high' ? `RSI ${s.rsi?.toFixed(0)} 高檔鈍化：強勢續漲，改看 5 日線，跌破才賣。` : `RSI ${s.rsi?.toFixed(0)} 低檔鈍化：弱勢續跌，沒站上 5 日線前不搶反彈。` })
  if (s.volRatio != null && s.volRatio >= 2) out.push({ tone: 'flat', text: `今天量比 ${s.volRatio.toFixed(1)} 倍：這根大量 K 的低點是支撐、高點是壓力。` })
  const trig = a.signals.filter((x) => L - x.i < 3 && DEF[x.id].source === 'laowang' && DEF[x.id].w >= 2)
  if (trig.length) out.push({ tone: trig[trig.length - 1].side === 'bull' ? 'up' : 'down', text: `近 3 根訊號：${trig.map((x) => DEF[x.id].name).join('、')}。` })
  return out
}

function StopRow({ name, v, c, tip }: { name: string; v: number | null; c: number; tip: string }) {
  if (v == null) return null
  const d = (v / c - 1) * 100
  return (
    <tr>
      <td>{name}<small className="muted">{tip}</small></td>
      <td className="num">{fmt(v)}</td>
      <td className={`num ${d > 0 ? 'down' : 'up'}`}>{d > 0 ? `壓力 +${d.toFixed(1)}%` : `支撐 ${d.toFixed(1)}%`}</td>
    </tr>
  )
}

function Slider({ label, v, min, max, step, on, pctFmt }: { label: string; v: number; min: number; max: number; step: number; on: (v: number) => void; pctFmt?: boolean }) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => on(Number(e.target.value))} />
      <b>{pctFmt ? `${(v * 100).toFixed(1)}%` : v}</b>
    </label>
  )
}
