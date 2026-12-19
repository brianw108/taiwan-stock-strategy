import { useEffect, useMemo, useState } from 'react'
import { adjustTw, toBars, type Side } from '../../engine'
import { Loading } from '../components/bits'
import { dirClass, fmt, loadScan, loadStock, pct, ymd, type Market } from '../lib/data'
import { useAsync, useStored } from '../lib/store'
import { assess, ruleHistory, ruleStats, type Assessment, type RuleTrade, type Trigger } from '../lib/watch'

const pc = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
const pp = (v: number) => `${v > 0 ? '+' : ''}${v}%`
const SIDE = { bull: '做多', bear: '做空' } as const
const VERDICT: Record<Assessment['kind'], string> = { enter: '🟢', wait: '🟡', none: '⚪', short_data: '⚪' }

/** 自選分析：選有興趣的標的，其他全部照建議規則自動算（規則結果，不是投資建議） */
export function Watch() {
  const [watch, setWatch] = useStored<string[]>('watch', [])
  const [q, setQ] = useState('')
  const tw = useAsync(() => loadScan('tw'), [])
  const us = useAsync(() => loadScan('us'), [])
  const qq = q.trim().toUpperCase()
  const hits = useMemo(() => {
    if (!qq) return []
    const all = [...(tw.data?.rows ?? []).map((r) => ({ m: 'tw' as Market, r })), ...(us.data?.rows ?? []).map((r) => ({ m: 'us' as Market, r }))]
    return all.filter(({ r }) => r.code.toUpperCase().startsWith(qq) || r.name.toUpperCase().includes(qq)).slice(0, 8)
  }, [qq, tw.data, us.data])
  const free = /^[A-Z][A-Z0-9.\-]{0,9}$/.test(qq) && !hits.some(({ m, r }) => m === 'us' && r.code === qq) ? qq : null
  const add = (key: string) => { if (!watch.includes(key)) setWatch([key, ...watch]); setQ('') }
  const remove = (key: string) => setWatch(watch.filter((k) => k !== key))

  return (
    <div className="page watch">
      <h1>自選分析 <small className="muted">只要選標的，其他照建議規則自動算</small></h1>
      <div className="search">
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="加入標的：輸入代號或名稱，例如 2330、台積電、NVDA" />
        {(hits.length > 0 || free) && (
          <div className="search-pop">
            {hits.map(({ m, r }) => (
              <a key={m + r.code} href="#/watch" onClick={(e) => { e.preventDefault(); add(`${m}:${r.code}`) }}>
                <b>{r.code}</b> {r.name}<span className="muted">{m === 'tw' ? '台股' : '美股'}{watch.includes(`${m}:${r.code}`) ? '・已加入' : '・加入'}</span>
              </a>
            ))}
            {free && <a href="#/watch" onClick={(e) => { e.preventDefault(); add(`us:${free}`) }}><b>{free}</b> 美股清單沒有，直接加入<span className="muted">即時抓取</span></a>}
          </div>
        )}
      </div>
      {!watch.length
        ? <section className="card"><p className="muted">還沒有自選標的。在上面搜尋加入，或到個股頁按 ☆。</p></section>
        : watch.map((k) => { const [m, code] = k.split(':'); return <WatchCard key={k} market={m as Market} code={code} onRemove={() => remove(k)} /> })}
      <p className="muted t-note">
        規則：大方向要收在 100 日線同一側，且 60、100 日線同方向走（四線糾結表態只看 100 日線）；當天列入「今日進場標的」就以收盤價進場；
        收盤越過 10 日線超過 1% 或連兩天越過就一次全出。「明天收在多少」是把明天收盤從 −9.5% 到 +9.5% 逐一試算，開盤用今天收盤、量用近 5 日平均，只是估算。
        以上都是把規則套在歷史資料上的計算結果，不是投資建議。
      </p>
    </div>
  )
}

function WatchCard({ market, code, onRemove }: { market: Market; code: string; onRemove: () => void }) {
  const file = useAsync(() => loadStock(market, code), [market, code])
  const bars = useMemo(() => (file.data ? toBars(market === 'tw' ? adjustTw(file.data.bars).raw : file.data.bars) : []), [file.data, market])
  const s = useMemo(() => (bars.length ? assess(bars) : null), [bars])
  // 歷史回測較重（逐日重算），等卡片畫出來再算
  const [hist, setHist] = useState<RuleTrade[] | null>(null)
  useEffect(() => {
    setHist(null)
    if (!bars.length) return
    const id = setTimeout(() => setHist(ruleHistory(bars)), 30)
    return () => clearTimeout(id)
  }, [bars])

  const name = file.data?.name ?? ''
  const head = (
    <div className="w-head">
      <a href={`#/s/${market}/${code}`}><b>{name || code}</b> <span className="muted">{code}・{market === 'tw' ? '台股' : '美股'}</span></a>
      {s && <span className="w-px">收盤 <b>{fmt(s.close)}</b> <small className="muted">{ymd(s.date.replace(/-/g, ''))}</small></span>}
      <button className="ghost" onClick={onRemove} title="移除">✕</button>
    </div>
  )
  if (!s) return <section className="card w-card">{head}<Loading error={file.error} /></section>
  const open = hist?.length && hist[hist.length - 1].open ? hist[hist.length - 1] : null
  const st = hist ? ruleStats(hist) : null
  // 規則上已經持有：結論改成守出場線（今天又出現同向訊號＝規則會加碼）
  const exitSide = open?.side ?? s.side
  const exitLine = exitSide && s.m10 != null ? s.m10 * (exitSide === 'bull' ? 0.99 : 1.01) : null
  const again = open && s.kind === 'enter' && s.side === open.side
  return (
    <section className={`card w-card w-${open ? 'hold' : s.kind}`}>
      {head}
      <p className="w-verdict">{open
        ? <>🔵 規則上{SIDE[open.side]}持有中（{ymd(open.from.replace(/-/g, ''))} 進場 <span className={dirClass(open.ret)}>{pc(open.ret)}</span>），{again ? '今天又出現同向訊號，規則會加碼' : '守出場線'}</>
        : <>{VERDICT[s.kind]} {verdict(s)}</>}</p>
      <dl className="w-rows">
        <dt>現狀</dt><dd>{status(s)}</dd>
        {s.kind !== 'short_data' && <><dt>進場時機</dt><dd>{timing(s)}</dd></>}
        {exitLine != null && exitSide && (
          <><dt>出場線</dt><dd>{open ? '' : '進場後'}收盤{exitSide === 'bull' ? '跌破' : '站上'} <b>{fmt(exitLine)}</b>（目前 10 日線 {fmt(s.m10)} {exitSide === 'bull' ? '−' : '＋'}1%），或連兩天{exitSide === 'bull' ? '收在 10 日線下' : '收在 10 日線上'}，就一次全出</dd></>
        )}
        <dt>規則部位</dt>
        <dd>{!hist ? <span className="muted">計算中…</span> : open
          ? <>規則上 {ymd(open.from.replace(/-/g, ''))} 已{SIDE[open.side]}進場，持有中 <b className={dirClass(open.ret)}>{pc(open.ret)}</b>（{open.days} 天）</>
          : <span className="muted">目前空手</span>}</dd>
        <dt>這檔歷史</dt>
        <dd>{!hist ? <span className="muted">計算中…</span> : !st ? <span className="muted">資料期間內沒有完整進出場紀錄</span>
          : <>套用建議規則 {st.n} 次，賺錢 {Math.round(st.win * st.n)} 次（{Math.round(st.win * 100)}%），中位數 <b className={dirClass(st.median)}>{pc(st.median)}</b>、平均 <span className={dirClass(st.avg)}>{pc(st.avg)}</span>、最差 <span className="down">{pc(st.worst)}</span> <small className="muted">未扣交易成本</small></>}</dd>
      </dl>
    </section>
  )
}

function verdict(s: Assessment): string {
  if (s.kind === 'short_data') return '資料不足，算不出 100 日線大方向，先不做'
  if (s.kind === 'enter') return `今天符合${SIDE[s.side!]}進場${s.today!.tier === 'homerun' ? '（全壘打）' : ''}`
  if (s.kind === 'wait') return `大方向偏${s.side === 'bull' ? '多' : '空'}，等進場訊號再${SIDE[s.side!]}`
  return '大方向不明，先不做'
}

function slope(s: Assessment, p: 'up60' | 'up100') {
  return s.dirs.bull[p] ? '往上' : s.dirs.bear[p] ? '往下' : '持平'
}

function status(s: Assessment) {
  if (s.m100 == null) return <>收盤 {fmt(s.close)}；上市或資料不滿 111 天</>
  const gap = (s.close / s.m100 - 1) * 100
  return (
    <>
      收在 100 日線 {fmt(s.m100)} {gap >= 0 ? '之上' : '之下'} <span className={dirClass(gap)}>{pct(gap)}</span>；
      60 日線{slope(s, 'up60')}、100 日線{slope(s, 'up100')}；
      {s.ppp === 'ppp' ? '均線排成 PPP' : s.ppp === 'reverse' ? '均線排成逆PPP' : '均線未排列'}；
      多方分數 {s.bull}／空方 {s.bear}
    </>
  )
}

function range(t: Trigger, span = 9.5) {
  if (t.loPct <= -span && t.hiPct >= span) return <>不論漲跌（−9.5%～+9.5%）</>
  if (t.loPct <= -span) return <>≤ <b>{fmt(t.hi)}</b>（{pp(t.hiPct)} 以下）</>
  if (t.hiPct >= span) return <>≥ <b>{fmt(t.lo)}</b>（{pp(t.loPct)} 以上）</>
  if (t.lo === t.hi) return <>約 <b>{fmt(t.lo)}</b>（{pp(t.loPct)}）</>
  return <><b>{fmt(t.lo)}～{fmt(t.hi)}</b>（{pp(t.loPct)}～{pp(t.hiPct)}）</>
}

function trig(t: Trigger) {
  return <>明天收盤 {range(t)} 會出現{SIDE[t.side]}進場訊號{t.homerun ? '（全壘打）' : ''}<small className="muted">：{t.names.join('、')}</small></>
}

function need(s: Assessment, side: Side) {
  const d = s.dirs[side]
  const miss = [
    !d.above && `收在 100 日線 ${fmt(s.m100)} ${side === 'bull' ? '之上' : '之下'}`,
    !d.up100 && `100 日線${side === 'bull' ? '往上' : '往下'}`,
    !d.up60 && `60 日線${side === 'bull' ? '往上' : '往下'}`,
  ].filter(Boolean)
  return `${SIDE[side]}還差：${miss.join('、')}`
}

function timing(s: Assessment) {
  if (s.kind === 'enter') {
    const t = s.today!
    return <>今天收盤 <b>{fmt(s.close)}</b> 進場{t.tier === 'homerun' ? '（全壘打：大方向同向且排成 PPP）' : '（大方向同向，尚未排成 PPP）'}<small className="muted">：{t.ids.length} 個訊號，{SIDE[t.side]}分數 {t.score}</small></>
  }
  const cancel = s.cancel != null && s.side
    ? <><br />收盤{s.side === 'bull' ? '跌破' : '站上'} {fmt(s.cancel)}（明天的 100 日線）大方向就不成立</> : null
  if (s.kind === 'wait') {
    const t = s.triggers[0]
    return <>{t ? trig(t) : '明天收在 −9.5%～+9.5% 都還不會出現進場訊號，繼續等'}{cancel}</>
  }
  return (
    <>
      {s.triggers.length ? s.triggers.map((t) => <span key={t.side} className="w-line">{trig(t)}</span>) : <span className="w-line">明天收在 −9.5%～+9.5% 都不會出現進場訊號</span>}
      <span className="w-line muted">{need(s, 'bull')}；{need(s, 'bear')}</span>
    </>
  )
}
