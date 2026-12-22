import { useEffect, useMemo, useState } from 'react'
import { adjustTw, toBars, type Side } from '../../engine'
import { Loading } from '../components/bits'
import { dirClass, fmt, loadScan, loadStock, pct, ymd, type Market } from '../lib/data'
import { useWatch } from '../lib/book'
import { useAsync } from '../lib/store'
import { assess, findPlans, ruleHistory, ruleStats, type Assessment, type Plan, type RuleTrade, type Trigger } from '../lib/watch'

const pc = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
const pp = (v: number) => `${v > 0 ? '+' : ''}${v}%`
const SIDE = { bull: '做多', bear: '做空' } as const
const VERDICT: Record<Assessment['kind'], string> = { enter: '🟢', wait: '🟡', none: '⚪', short_data: '⚪' }

/** 自選分析：選有興趣的標的，其他全部照建議規則自動算（規則結果，不是投資建議） */
export function Watch() {
  const [watch, setWatched] = useWatch()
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
  const add = (key: string) => { if (!watch.includes(key)) setWatched(key, true); setQ('') }
  const remove = (key: string) => setWatched(key, false)

  return (
    <div className="page watch">
      <h1>自選分析 <small className="muted">只要選標的，其他照建議規則自動算</small></h1>
      <div className="search">
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="加入標的：輸入代號或名稱，例如 2330、台積電、NVDA" />
        {(hits.length > 0 || free) && (
          <div className="search-pop">
            {hits.map(({ m, r }) => (
              <a key={m + r.code} href="#/watch" onClick={(e) => { e.preventDefault(); add(`${m}:${r.code}`) }}>
                <b>{r.code}</b> {r.name}<small className="muted">{m === 'tw' ? '台股' : '美股'}</small><span className={watch.includes(`${m}:${r.code}`) ? 'muted' : 'w-add'}>{watch.includes(`${m}:${r.code}`) ? '✓ 已加入' : '＋ 加入'}</span>
              </a>
            ))}
            {free && <a href="#/watch" onClick={(e) => { e.preventDefault(); add(`us:${free}`) }}><b>{free}</b> <small className="muted">美股（即時抓取）</small><span className="w-add">＋ 加入</span></a>}
          </div>
        )}
      </div>
      <p className="muted w-notify">🔔 每個交易日自動檢查，出現進場或退場時機就推 LINE：台股 13:15 與收盤後，美股開盤後 1 小時與收盤後。</p>
      {!watch.length
        ? <section className="card"><p className="muted">還沒有自選標的。在上面搜尋加入，或到個股頁按「☆ 加入自選」。</p></section>
        : watch.map((k) => { const [m, code] = k.split(':'); return <WatchCard key={k} market={m as Market} code={code} onRemove={() => remove(k)} /> })}
      <p className="muted t-note">
        規則：大方向要收在 100 日線同一側，且 60、100 日線同方向走（四線糾結表態只看 100 日線）；當天列入「今日進場標的」就以收盤價進場；
        收盤越過 10 日線超過 1% 或連兩天越過就一次全出。「明天收在多少」是把明天收盤從 −9.5% 到 +9.5% 逐一試算，開盤用今天收盤、量用近 5 日平均，只是估算；「等這兩種走法」同樣是試算路徑，不是預測。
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

  // 明天不會有訊號時，才試算接下來幾天怎麼走會出現進場點（較重，延後算）
  const [plans, setPlans] = useState<Plan[] | null>(null)
  useEffect(() => {
    setPlans(null)
    if (!s || s.kind !== 'wait' || !s.side || s.triggers.length) return
    const side = s.side
    const id = setTimeout(() => setPlans(findPlans(bars, side)), 10)
    return () => clearTimeout(id)
  }, [bars, s])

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
  return (
    <section className={`card w-card w-${s.kind}`}>
      {head}
      <p className="w-verdict">{verdict(s)}</p>
      {s.kind !== 'short_data' && (
        <div className="w-timing">
          <b className="w-timing-h">進場時機</b>
          {timing(s, plans)}
          {open && s.kind !== 'enter' && <span className="w-line muted">上一次{SIDE[open.side]}進場點是 {ymd(open.from.replace(/-/g, ''))}，到現在 <span className={dirClass(open.ret)}>{pc(open.ret)}</span>；規則不追價，等下一次訊號</span>}
        </div>
      )}
      <dl className="w-rows">
        {s.exitLine != null && s.side && (
          <><dt>進場後出場</dt><dd>收盤{s.side === 'bull' ? '跌破' : '站上'} <b>{fmt(s.exitLine)}</b>（目前 10 日線 {fmt(s.m10)} {s.side === 'bull' ? '−' : '＋'}1%，每天會變），或連兩天收在 10 日線{s.side === 'bull' ? '下' : '上'}，就一次全出</dd></>
        )}
        <dt>{s.side ? `為什麼${SIDE[s.side]}` : '現狀'}</dt><dd>{status(s)}</dd>
        <dt>這檔歷史</dt>
        <dd>{!hist ? <span className="muted">計算中…</span> : !st ? <span className="muted">資料期間內沒有完整進出場紀錄</span>
          : <>套用建議規則 {st.n} 次，賺錢 {Math.round(st.win * st.n)} 次（{Math.round(st.win * 100)}%），中位數 <b className={dirClass(st.median)}>{pc(st.median)}</b>、平均 <span className={dirClass(st.avg)}>{pc(st.avg)}</span>、最差 <span className="down">{pc(st.worst)}</span> <small className="muted">未扣交易成本</small></>}</dd>
      </dl>
    </section>
  )
}

function verdict(s: Assessment) {
  const v = VERDICT[s.kind]
  if (s.kind === 'short_data') return `${v} 資料不足，算不出 100 日線大方向，先不做`
  if (s.kind === 'enter') return <>{v} 規則方向：{SIDE[s.side!]}｜今天就是進場點{s.today!.tier === 'homerun' ? '（全壘打）' : ''}</>
  if (s.kind === 'wait') return <>{v} 規則方向：{SIDE[s.side!]}｜還沒到進場點，先等</>
  return `${v} 規則方向：還不明，做多做空都先不進場`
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

function plan(p: Plan, side: Side) {
  const back = side === 'bull' ? '回檔' : '反彈'
  const cross = side === 'bull' ? '站上' : '跌破'
  return p.backPct === 0
    ? <>在 {fmt(p.base)} 附近橫盤約 {p.days} 天，之後收盤{cross} <b>{fmt(p.trigger)}</b> → {SIDE[side]}進場</>
    : <>先{back}到約 <b>{fmt(p.base)}</b>（{side === 'bull' ? '−' : '+'}{p.backPct}%{p.days > 1 ? `，約 ${p.days} 天` : ''}），隔天收盤{cross} <b>{fmt(p.trigger)}</b> → {SIDE[side]}進場</>
}

function timing(s: Assessment, plans: Plan[] | null) {
  if (s.kind === 'enter') {
    const t = s.today!
    return <span className="w-line">今天收盤 <b>{fmt(s.close)}</b> 就是{SIDE[t.side]}進場點{t.tier === 'homerun' ? '（全壘打：大方向同向且均線排列完成）' : '（大方向同向，均線還沒排列完成）'}<small className="muted">：{t.ids.length} 個訊號，{SIDE[t.side]}分數 {t.score}</small></span>
  }
  const cancel = s.kind === 'wait' && s.cancel != null
    ? <span className="w-line muted">收盤{s.side === 'bull' ? '跌破' : '站上'} {fmt(s.cancel)}（明天的 100 日線）就取消，不再考慮{SIDE[s.side!]}</span> : null
  if (s.kind === 'wait') {
    const t = s.triggers[0]
    if (t) return <><span className="w-line">{trig(t)}</span>{cancel}</>
    return (
      <>
        <span className="w-line">明天不會有進場點（收在 −9.5%～+9.5% 都試過）。{plans?.length ? `接下來等這${plans.length > 1 ? '兩' : ''}種走法：` : ''}</span>
        {plans == null ? <span className="w-line muted">試算中…</span>
          : plans.length ? plans.map((p, i) => <span key={i} className="w-line">{'①②'[i]} {plan(p, s.side!)}</span>)
          : <span className="w-line">短期內試不出進場點，繼續等，出現時會通知你</span>}
        {cancel}
      </>
    )
  }
  return (
    <>
      {s.triggers.length ? s.triggers.map((t) => <span key={t.side} className="w-line">{trig(t)}</span>) : <span className="w-line">明天收在 −9.5%～+9.5% 都不會出現進場訊號</span>}
      <span className="w-line muted">{need(s, 'bull')}；{need(s, 'bear')}</span>
    </>
  )
}
