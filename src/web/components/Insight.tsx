import { useMemo } from 'react'
import { DEF, type Analysis, type Bar } from '../../engine'
import { fmt, ymd } from '../lib/data'
import { forwardStats, replay, scenarios, signalEvents, similar } from '../lib/forecast'
import type { Position } from '../lib/paper'

const pc = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)
const cls = (v: number | null) => (v == null ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '')
const LV = { hold: '續抱', half: '減半', all: '全出' } as const

/** 單一持股的歷史分析與模擬預測（規則結果，不是投資建議） */
export function Insight({ p, bars, a, avg, qty }: { p: Position; bars: Bar[]; a: Analysis; avg: number; qty: number }) {
  const side = p.dir === 'long' ? 'bull' : 'bear'
  const r = useMemo(() => {
    const ev = signalEvents(a, side, p.signals)
    return { ev, fwd: forwardStats(bars, ev.idx, side), rp: replay(bars, a, ev.idx, side), sc: scenarios(bars, p.dir, avg, qty), sim: similar(bars) }
  }, [a, bars, side, p.signals, p.dir, avg, qty])
  const kinds = p.signals.filter((id) => DEF[id]?.source === 'laowang').map((id) => DEF[id].name).join('、')
  return (
    <div className="insight">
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
