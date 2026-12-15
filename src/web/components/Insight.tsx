import { useMemo, useState } from 'react'
import { analyze, DEF, entryCandidates, type Analysis, type Bar } from '../../engine'
import { fmt, ymd } from '../lib/data'
import { dailyJournal, TREND_LABEL, type TrendRule, type Tune, forwardStats, replay, scenarios, signalEvents, similar } from '../lib/forecast'
import { cost, type Position } from '../lib/paper'
import { useStored } from '../lib/store'

const pc = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)
const cls = (v: number | null) => (v == null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '')
const LV = { hold: '續抱', half: '減半', all: '全出' } as const

/** 單一持股的歷史分析與模擬預測（規則結果，不是投資建議） */
export function Insight({ p, bars, a, avg, qty }: { p: Position; bars: Bar[]; a: Analysis; avg: number; qty: number }) {
  const side = p.dir === 'long' ? 'bull' : 'bear'
  const [trendRule, setTrendRule] = useStored<TrendRule>('trend-rule2', 'ppp')
  const [tune, setTune] = useStored<Tune>('trend-tune', { buffer: true, tangle: true })
  const r = useMemo(() => {
    const ev = signalEvents(a, side, p.signals)
    const f0 = p.fills[0]
    const memo = new Map<number, ReturnType<typeof entryCandidates>>()
    const scores = new Map<number, Analysis['score']>()
    const scoreAt = (i: number) => { if (!scores.has(i)) scores.set(i, analyze(bars.slice(0, i + 1)).score); return scores.get(i)! }
    const canEnter = (i: number, sd: 'bull' | 'bear') => {   // 只用當天以前的資料判斷是否列入「今日進場標的」
      if (!memo.has(i)) memo.set(i, entryCandidates(analyze(bars.slice(0, i + 1))))
      const c = memo.get(i)!.find((x) => x.side === sd)
      if (c) return { ok: true, why: `${c.ids.map((id) => DEF[id]?.name ?? id).join('、')}；${sd === 'bull' ? '多方' : '空方'}分數 ${c.score}` }
      const sc = scoreAt(i)
      const mine = sd === 'bull' ? sc.bull : sc.bear, opp = sd === 'bull' ? sc.bear : sc.bull
      const why = mine >= 40 && opp < 30
        ? `分數夠（${sd === 'bull' ? '多方' : '空方'} ${mine}），但今天沒有老王的${sd === 'bull' ? '做多' : '做空'}「進場」訊號，只有出場或趨勢訊號`
        : `未達進場門檻：${sd === 'bull' ? '多方' : '空方'} ${mine}${mine < 40 ? '（需 ≥ 40）' : ''}、${sd === 'bull' ? '空方' : '多方'} ${opp}${opp >= 30 ? '（需 < 30）' : ''}`
      return { ok: false, why }
    }
    const jr = f0 ? dailyJournal(bars, a, p.dir, f0.t, f0.price, f0.qty, (k, amt) => cost(p.market, p.code, k, amt), canEnter, trendRule, tune) : []
    return { jr, ev, fwd: forwardStats(bars, ev.idx, side), rp: replay(bars, a, ev.idx, side), sc: scenarios(bars, p.dir, avg, qty), sim: similar(bars) }
  }, [a, bars, side, p.signals, p.dir, avg, qty, trendRule, tune])
  const kinds = p.signals.filter((id) => DEF[id]?.source === 'laowang').map((id) => DEF[id].name).join('、')
  return (
    <div className="insight">
      <Journal jr={r.jr} market={p.market} code={p.code} trendRule={trendRule} setTrendRule={setTrendRule} tune={tune} setTune={setTune} />
      <section>
        <h3>① 訊號後走勢 <small className="muted">{r.ev.sameKind ? `同類訊號：${kinds}` : `所有老王${p.dir === 'long' ? '做多' : '做空'}進場訊號`}・共 {r.ev.idx.length} 次・{bars.length} 天資料</small></h3>
        {!r.ev.idx.length ? <p className="muted">這段資料裡沒有出現過，無法統計。</p> : (
          <div className="ins-grid">{r.fwd.map((f) => (
            <div key={f.h} className="ins-tile"><label>{f.h} 日後</label><b className={cls(f.avg)}>{pc(f.avg)}</b>
              <small>勝率 {f.n ? Math.round(f.win * 100) : '—'}%・{f.n} 次</small><small className="muted">最差 {pc(f.min)}／最好 {pc(f.max)}</small></div>
          ))}</div>
        )}
      </section>
      <section>
        <h3>② 照出場規則回放 <small className="muted">收盤進場，跌破 5 日線減半、跌破 10 日線全出{p.dir === 'short' ? '（做空鏡像）' : ''}；按「復盤」從訊號前一天逐根推演</small></h3>
        {!r.rp.trades.length ? <p className="muted">沒有可回放的進場。</p> : (<>
          <p>已結束 {r.rp.trades.filter((t) => !t.open).length} 筆：勝率 <b>{Math.round(r.rp.win * 100)}%</b>・平均 <b className={cls(r.rp.avg)}>{pc(r.rp.avg)}</b>・最差一筆 <b className="down">{pc(r.rp.worst)}</b></p>
          <table className="tbl"><thead><tr><th>進場</th><th>出場</th><th className="num">天數</th><th className="num">報酬</th><th className="num">過程最深</th><th></th></tr></thead>
            <tbody>{r.rp.trades.slice(-8).reverse().map((t) => (
              <tr key={t.from}><td>{ymd(t.from)}</td><td>{t.open ? '持有中' : ymd(t.to)}</td><td className="num">{t.days}</td><td className={`num ${cls(t.ret)}`}>{pc(t.ret)}</td><td className="num down">{pc(t.worst)}</td><td><a className="lv lv-hold" href={`#/replay/${p.market}/${p.code}?at=${t.from}`}>復盤</a></td></tr>
            ))}</tbody></table>
        </>)}
      </section>
      <section>
        <h3>③ 明天情境試算 <small className="muted">收在不同漲跌幅時，含明天收盤的新均線會不會碰到出場線</small></h3>
        <table className="tbl"><thead><tr><th>明天</th><th className="num">價格</th><th>規則</th><th className="num">部位損益</th></tr></thead>
          <tbody>{r.sc.map((s) => (
            <tr key={s.pct} className={s.pct === 0 ? 'now' : ''}><td className={cls(s.pct)}>{s.pct > 0 ? '+' : ''}{s.pct}%</td><td className="num">{fmt(s.price)}</td>
              <td><span className={`lv lv-${s.level}`}>{LV[s.level]}</span></td><td className={`num ${cls(s.pnl)}`}>{Math.round(s.pnl).toLocaleString()}</td></tr>
          ))}</tbody></table>
      </section>
      <section>
        <h3>④ 歷史相似走勢 <small className="muted">最近 20 天的形狀，比對這檔過去最像的時段（差距越小越像）</small></h3>
        {!r.sim.length ? <p className="muted">資料太短（至少 60 天），無法比對。</p> : (<>
          <table className="tbl"><thead><tr><th>相似時段</th><th className="num">走勢差距</th><th className="num">之後 5 日</th><th className="num">之後 10 日</th></tr></thead>
            <tbody>{r.sim.map((m) => (
              <tr key={m.end}><td>{ymd(m.end)}</td><td className="num">{(m.dist * 100).toFixed(1)}%</td><td className={`num ${cls(m.next5)}`}>{pc(m.next5)}</td><td className={`num ${cls(m.next10)}`}>{pc(m.next10)}</td></tr>
            ))}</tbody></table>
        </>)}
      </section>
      <p className="muted hint">以上是規則與歷史資料的統計結果，樣本少時參考性低；過去表現不代表未來，不是投資建議。</p>
    </div>
  )
}

const TUNE_LABEL: [keyof Tune, string, string][] = [
  ['buffer', '出場緩衝', '收盤越過 10 日線超過 1%，或連續兩天越過，才全出／全部回補'],
  ['tangle', '糾結表態放行', '「四線糾結長紅突破／長黑跌破」＋順 100 日線，不必等 PPP 排好'],
  ['spread', '盤整濾網', '5 日線與 20 日線順方向拉開 ≥ 1%、10 日線順方向彎，才進場'],
]

function Journal({ jr, market, code, trendRule, setTrendRule, tune, setTune }: { jr: ReturnType<typeof dailyJournal>; market: string; code: string; trendRule: TrendRule; setTrendRule: (t: TrendRule) => void; tune: Tune; setTune: (t: Tune) => void }) {
  const [all, setAll] = useState(false)
  if (!jr.length) return <section><h3>每日操作復盤</h3><p className="muted">資料沒有涵蓋進場日，無法復盤。</p></section>
  const last = jr[jr.length - 1]
  const diff = last.rulePnl - last.holdPnl
  const rows = [...jr].reverse()
  const money = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString()}`
  return (
    <section>
      <h3>每日操作復盤 <small className="muted">多空搭配：多單跌破 5 日線減半、跌破 10 日線全出；空單站上 5 日線回補一半、站上 10 日線全部回補；空手時當天列入「今日進場標的」就順勢做多（10 日線之上）或放空（10 日線之下）；已扣{market === 'tw' ? '手續費與證交稅' : '交易成本（美股以 0 計）'}</small></h3>
      <div className="seg small">{(Object.keys(TREND_LABEL) as TrendRule[]).map((t) => (
        <button key={t} className={trendRule === t ? 'on' : ''} onClick={() => setTrendRule(t)}>{TREND_LABEL[t]}</button>
      ))}</div>
      <div className="seg small">{TUNE_LABEL.map(([k, lab, tip]) => (
        <button key={k} title={tip} className={tune[k] ? 'on' : ''} onClick={() => setTune({ ...tune, [k]: !tune[k] })}>{tune[k] ? '✓ ' : ''}{lab}</button>
      ))}</div>
      <div className="ins-grid">
        <div className="ins-tile"><label>照規則操作</label><b className={cls(last.rulePnl)}>{money(last.rulePnl)}</b><small>{last.ruleQty > 0 ? `多單 ${last.ruleQty.toLocaleString()} 股` : last.ruleQty < 0 ? `空單 ${(-last.ruleQty).toLocaleString()} 股` : '目前空手'}</small></div>
        <div className="ins-tile"><label>一直抱著</label><b className={cls(last.holdPnl)}>{money(last.holdPnl)}</b><small>{jr.length} 個交易日</small></div>
        <div className="ins-tile"><label>差距</label><b className={cls(diff)}>{money(diff)}</b><small>{Math.round(diff) === 0 ? '兩者相同' : diff > 0 ? '規則較好' : '一直抱較好'}</small></div>
      </div>
      <div className="jr-wrap"><table className="tbl jr"><thead><tr><th>日期</th><th className="num">收盤</th><th className="num">5日／10日</th><th>大方向</th><th>規則動作</th><th className="num">規則損益</th><th className="num">一直抱</th></tr></thead>
        <tbody>{(all ? rows : rows.slice(0, 15)).map((d) => (
          <tr key={d.t} className={/續抱|觀望/.test(d.action) ? '' : 'jr-act'}>
            <td>{ymd(d.t).slice(5)}<a className="jr-rp" href={`#/replay/${market}/${code}?at=${d.t}`} title="從這天復盤">▶</a></td>
            <td className={`num ${cls(d.chg)}`}>{fmt(d.c)}<small>{pc(d.chg)}</small></td>
            <td className="num muted">{fmt(d.m5)}<small>{fmt(d.m10)}</small></td>
            <td><span className={d.trend === 'up' ? 'up' : d.trend === 'down' ? 'down' : 'muted'}>{d.trend === 'up' ? '100 日線上・做多趨勢' : d.trend === 'down' ? '100 日線下・做空趨勢' : '—'}</span><small className="muted">100日 {fmt(d.m100)}・{d.ppp === 'ppp' ? 'PPP' : d.ppp === 'reverse' ? '逆PPP' : '均線糾結'}</small></td>
            <td><b>{d.action}</b>{d.signals.length > 0 && <small className="muted">{d.signals.join('、')}</small>}</td>
            <td className={`num ${cls(d.rulePnl)}`}>{money(d.rulePnl)}<small className="muted">{d.ruleQty > 0 ? `多 ${d.ruleQty.toLocaleString()}` : d.ruleQty < 0 ? `空 ${(-d.ruleQty).toLocaleString()}` : '空手'}</small></td>
            <td className={`num ${cls(d.holdPnl)}`}>{money(d.holdPnl)}</td>
          </tr>
        ))}</tbody></table></div>
      {rows.length > 15 && <button className="ghost" onClick={() => setAll(!all)}>{all ? '只看最近 15 天' : `展開全部 ${rows.length} 天`}</button>}
    </section>
  )
}
