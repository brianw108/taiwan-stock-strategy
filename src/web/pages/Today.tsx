import { useMemo } from 'react'
import { adjustTw, analyze, toBars } from '../../engine'
import { Loading } from '../components/bits'
import { useBook } from '../lib/book'
import { dirClass, fmt, loadAlerts, loadStock, ymd, type AlertItem } from '../lib/data'
import { exitHint, stats, unrealized, type Position } from '../lib/paper'
import { useAsync } from '../lib/store'

const money = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString('zh-TW')}`
const LEVEL: Record<string, string> = { all: '🔴 出場', warn: '🟡 留意', add: '🟢 可加碼', hold: '⚪ 續抱' }

/** 今日重點：每天一張操作重點卡（規則計算結果，非投資建議）；模擬交易紀錄在「模擬」分頁 */
export function Today() {
  const alerts = useAsync(() => loadAlerts(), [])
  const { book } = useBook()
  const live = book.positions.filter((p) => !p.deleted)
  const holding = live.filter((p) => stats(p).open).sort((a, b) => Number(!!b.real) - Number(!!a.real))
  const date = alerts.data?.tw?.date ?? alerts.data?.us?.date
  return (
    <div className="page today">
      <h1>今日重點 {date && <small>{ymd(date)} 收盤後</small>}</h1>

      <section className="card t-card">
        <h2>⚾ 今日全壘打</h2>
        {!alerts.data ? <Loading error={alerts.error} /> : (['tw', 'us'] as const).map((m) => {
          const a = alerts.data![m]
          const hr = a ? [...a.long, ...a.short].filter((x) => x.tier === 'homerun') : []
          return (
            <div key={m} className="t-group">
              <h3>{m === 'tw' ? '台股' : '美股'} <small className="muted">全壘打 {hr.length} 檔・進場標的 {a ? a.long.length + a.short.length : 0} 檔</small></h3>
              {!hr.length ? <p className="muted">今天沒有全壘打，大方向不夠順就先觀望。</p>
                : <ul className="t-list">{hr.slice(0, 8).map((x) => <Hr key={x.code + x.side} x={x} m={m} />)}</ul>}
            </div>
          )
        })}
        <a className="t-more" href="#/">看全部進場標的 →</a>
      </section>

      <section className="card t-card">
        <h2>📋 持股操作提示</h2>
        {!holding.length ? <p className="muted">目前沒有持倉。到「部位」頁新增真實持股，或在「標的」頁模擬進場。</p>
          : <ul className="t-list">{holding.map((p) => <Hint key={p.id} p={p} />)}</ul>}
        <p className="muted t-note">出場規則：收盤跌破 10 日線超過 1%，或連續 2 天跌破，就一次全出（做空反之）。</p>
      </section>

      <p className="muted t-note">以上都是把規則套在收盤資料上的計算結果，不是投資建議。</p>
    </div>
  )
}

function Hr({ x, m }: { x: AlertItem; m: 'tw' | 'us' }) {
  return <li><a href={`#/s/${m}/${x.code}`}><b>{x.name}</b> <span className="muted">{x.code}</span></a><span className={x.side === 'bull' ? 'up' : 'down'}>{x.side === 'bull' ? '做多' : '做空'} {fmt(x.c)}</span></li>
}

function Hint({ p }: { p: Position }) {
  const file = useAsync(() => loadStock(p.market, p.code), [p.market, p.code])
  const a = useMemo(() => {
    if (!file.data) return null
    return analyze(toBars(p.market === 'tw' ? adjustTw(file.data.bars).raw : file.data.bars))
  }, [file.data, p.market])
  if (!a) return <li><b>{p.name}</b><span className="muted">{file.error ? '讀取失敗' : '計算中…'}</span></li>
  const h = exitHint(p, a, (p.market === 'tw' ? adjustTw(file.data!.bars).raw : file.data!.bars).map((b) => b[4])), u = unrealized(p, a.state.close), m10 = a.state.ma[10]
  return (
    <li className="t-hint">
      <div><a href={`#/s/${p.market}/${p.code}`}><b>{p.name}</b></a> <small className="muted">{p.real ? '真實' : '模擬'}・{p.dir === 'long' ? '做多' : '做空'}・收 {fmt(a.state.close)}・10 日線 {fmt(m10)}</small></div>
      <div className="t-row"><span className={`t-lv lv-${h.level}`}>{LEVEL[h.level]}</span><b className={dirClass(u)}>{money(u)}{p.market === 'us' ? ' 美元' : ''}</b></div>
      <small>{h.text}</small>
    </li>
  )
}
