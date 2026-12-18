import { useState } from 'react'
import { ALERT_MAX_OPPOSITE, ALERT_MIN } from '../../engine'
import { Loading, SigBadge } from '../components/bits'
import { EntryForm } from '../components/EntryForm'
import { liveLabel, useLive, type LiveQuote } from '../lib/live'
import { dirClass, fmt, loadAlerts, pct, ymd, type AlertItem, type Market } from '../lib/data'
import { useAsync, useStored } from '../lib/store'
import { useBook } from '../lib/book'
import { stats } from '../lib/paper'

/** 今日進場標的：每日收盤後自動篩出、LINE 推播的同一份清單 */
export function Alerts() {
  const [market, setMarket] = useStored<Market>('alerts-market', 'tw')
  const [side, setSide] = useState<'long' | 'short'>('long')
  const [open, setOpen] = useState<string | null>(null)
  const data = useAsync(() => loadAlerts(), [])
  const lq = useLive(market, data.data?.[market]?.[side]?.map((x) => x.code) ?? [])
  if (!data.data) return <div className="page"><h1>今日進場標的</h1><Loading error={data.error} /></div>
  const m = data.data[market]
  const list = m ? m[side] : []
  return (
    <div className="page">
      <h1>今日進場標的 {m && <small>{ymd(m.date)} 收盤</small>}</h1>
      <div className="toolbar">
        <div className="seg">{(['tw', 'us'] as Market[]).map((x) => <button key={x} className={market === x ? 'on' : ''} onClick={() => setMarket(x)}>{x === 'tw' ? '台股' : '美股'}</button>)}</div>
        <div className="seg">
          <button className={side === 'long' ? 'on up' : ''} onClick={() => setSide('long')}>做多 {m?.long.length ?? 0}</button>
          <button className={side === 'short' ? 'on down' : ''} onClick={() => setSide('short')}>做空 {m?.short.length ?? 0}</button>
        </div>
      </div>
      <p className="muted hint">主要看老王：今天觸發老王的進場訊號，該方向分數 ≥ {ALERT_MIN}、反方向 &lt; {ALERT_MAX_OPPOSITE}{market === 'tw' ? '、20 日均量 ≥ 500 張' : ''}。相場式只看大方向：100 日線同側且 PPP／逆PPP 排列＝全壘打，排最前；只有 100 日線同側＝大方向同向。只是規則篩選，不是投資建議。</p>
      {list.some((x) => x.tier === 'homerun') && <p className="hr-count">⚾ 今天有 {list.filter((x) => x.tier === 'homerun').length} 支全壘打</p>}
      {!list.length ? <div className="empty muted">今天沒有符合條件的{side === 'long' ? '做多' : '做空'}標的。</div> : (
        <div className="list">
          {list.map((x) => <AlertRow key={x.code} x={x} market={market} date={m!.date} side={side} q={lq.get(x.code)} open={open === x.code} onToggle={() => setOpen(open === x.code ? null : x.code)} />)}
        </div>
      )}
    </div>
  )
}

function AlertRow({ x, market, date, side, q, open, onToggle }: { x: AlertItem; market: Market; date: string; side: 'long' | 'short'; q?: LiveQuote; open: boolean; onToggle: () => void }) {
  const { book } = useBook()
  /** 這檔已經有同方向、還在持倉的模擬部位 */
  const has = book.positions.some((p) => !p.real && !p.deleted && p.market === market && p.code === x.code && p.dir === side && stats(p).open)
  return (
    <div className={`alert-row ${has ? 'is-sim ' : ''}${x.tier === 'homerun' ? `homerun hr-${x.side}` : ''}`}>
      {x.tier === 'homerun' && <div className="hr-banner">⚾ 全壘打 <small>老王進場 ＋ 100 日線{x.side === 'bull' ? '之上' : '之下'} ＋ {x.side === 'bull' ? 'PPP' : '逆PPP'}</small></div>}
      {x.tier === 'aligned' && <div className="aligned-tag">◎ 大方向同向 <small>100 日線{x.side === 'bull' ? '之上' : '之下'}、60 與 100 日線{x.side === 'bull' ? '往上' : '往下'}，尚未排成 {x.side === 'bull' ? 'PPP' : '逆PPP'}</small></div>}
      <a className="alert-main" href={`#/s/${market}/${x.code}`}>
        <div className="row-id"><b>{x.name}</b><span className="muted">{x.code}・{x.mkt}・分數 {x.score}</span></div>
        <div className={`row-px ${dirClass(q?.pct ?? x.pct)}`}><b>{fmt(q?.c ?? x.c)}</b><span>{pct(q?.pct ?? x.pct)}</span>{q && <small className={`live-tag ${q.open ? 'on' : ''}`}>{liveLabel(q)}</small>}</div>
      </a>
      <div className="row-tags">{x.ids.map((id) => <SigBadge key={id} id={id} />)}</div>
      <div className="alert-foot">
        <span className="muted">出場參考：10 日線 {fmt(x.ma10)}，{side === 'long' ? '跌破' : '站上'}超過 1%（{fmt(x.ma10 == null ? null : +(x.ma10 * (side === 'long' ? 0.99 : 1.01)).toFixed(2))}）或連兩天就一次全出</span>
        {!open && (has ? <button className="act ghost done" onClick={onToggle}>✓ 已模擬・再加一筆</button> : <button className={`act ghost ${side === 'long' ? 'up' : 'down'}`} onClick={onToggle}>模擬{side === 'long' ? '做多' : '放空'}</button>)}
      </div>
      {open && <EntryForm market={market} code={x.code} name={x.name} dir={side} price={x.c} date={date} signals={x.ids} tier={x.tier} onDone={onToggle} />}
    </div>
  )
}
