import { useMemo, useState } from 'react'
import { liveLabel, useLive, type LiveQuote } from '../lib/live'
import { CATALOG, DEF, SOURCE_NAME, type Side, type Source } from '../../engine'
import { ScoreBar, SigBadge, Spark, Loading } from '../components/bits'
import { dirClass, fmt, loadMeta, loadScan, pct, ymd, type IndexInfo, type Market, type ScanRow } from '../lib/data'
import { useWatch } from '../lib/book'
import { useAsync, useStored } from '../lib/store'

type View = 'strike' | 'signal' | 'trend' | 'watch' | 'all'
const VIEWS: [View, string, string][] = [
  ['strike', '正中直球', '大方向、均線排列、進場訊號三者同向'],
  ['signal', '今日訊號', '近 3 個交易日有觸發訊號'],
  ['trend', '強勢排列', 'PPP／逆PPP 均線排列中'],
  ['watch', '自選', '你加星號的股票'],
  ['all', '全部', ''],
]

export function Dashboard() {
  const [market, setMarket] = useStored<Market>('market', 'tw')
  const [view, setView] = useStored<View>('view', 'strike')
  const [side, setSide] = useStored<Side>('side', 'bull')
  const [src, setSrc] = useState<Source | 'all'>('all')
  const [sigId, setSigId] = useState<string | null>(null)
  const [todayOnly, setTodayOnly] = useState(false)
  const [minVol, setMinVol] = useStored<number>('minVol', 500)
  const [sort, setSort] = useState<'score' | 'pct' | 'vr'>('score')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(60)
  const [watch] = useWatch()
  const scan = useAsync(() => loadScan(market), [market])
  const meta = useAsync(loadMeta, [])

  const rows = scan.data?.rows ?? []
  /** 美股：清單沒有的代號也能直接打（例如 RBLX、CRWV），點了會即時抓資料 */
  const qq = q.trim().toUpperCase()
  const free = market === 'us' && /^[A-Z][A-Z0-9.\-]{0,9}$/.test(qq) && !rows.some((r) => r.code === qq) ? qq : null
  const liquid = useMemo(() => rows.filter((r) => market === 'us' || r.vol >= minVol), [rows, minVol, market])

  const stats = useMemo(() => {
    const known = liquid.filter((r) => r.a100 != null)
    return {
      n: liquid.length,
      above: known.length ? Math.round((known.filter((r) => r.a100).length / known.length) * 100) : null,
      ppp: liquid.filter((r) => r.ppp === 'ppp').length,
      rev: liquid.filter((r) => r.ppp === 'reverse').length,
      sb: liquid.filter((r) => r.strike === 'bull').length,
      ss: liquid.filter((r) => r.strike === 'bear').length,
    }
  }, [liquid])

  const matchSig = (r: ScanRow) =>
    r.sig.filter(([id, age]) => {
      const d = DEF[id]
      return d && d.side === side && (src === 'all' || d.source === src) && (!todayOnly || age === 0) && (!sigId || id === sigId)
    })

  const base = useMemo(() => {
    if (view === 'watch') return rows.filter((r) => watch.includes(`${market}:${r.code}`))
    let list = liquid
    if (view === 'strike') list = list.filter((r) => r.strike === side)
    if (view === 'trend') list = list.filter((r) => r.ppp === (side === 'bull' ? 'ppp' : 'reverse'))
    if (view === 'signal') list = list.filter((r) => matchSig(r).length > 0)
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, liquid, view, side, src, sigId, todayOnly, watch, market])

  // 訊號篩選籤：各訊號今天有幾檔
  const chips = useMemo(() => {
    const cnt = new Map<string, number>()
    for (const r of liquid) for (const [id, age] of r.sig) if (!todayOnly || age === 0) cnt.set(id, (cnt.get(id) ?? 0) + 1)
    return CATALOG.filter((d) => d.side === side && (src === 'all' || d.source === src) && cnt.has(d.id)).map((d) => ({ d, n: cnt.get(d.id)! }))
  }, [liquid, side, src, todayOnly])

  const list = useMemo(() => {
    const key = (r: ScanRow) => (sort === 'pct' ? r.pct * (side === 'bull' ? 1 : -1) : sort === 'vr' ? r.vr ?? 0 : side === 'bull' ? r.bull - r.bear : r.bear - r.bull)
    return [...base].sort((a, b) => key(b) - key(a))
  }, [base, sort, side])

  const lq = useLive(market, list.slice(0, Math.min(limit, 50)).map((r) => r.code))

  const hits = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? rows.filter((r) => r.code.toLowerCase().startsWith(s) || r.name.toLowerCase().includes(s)).slice(0, 8) : []
  }, [q, rows])

  const idx = Object.entries(meta.data?.index ?? {}).filter(([, v]) => v.market === market)

  return (
    <div className="page">
      <div className="toolbar">
        <div className="seg">
          {(['tw', 'us'] as Market[]).map((m) => (
            <button key={m} className={market === m ? 'on' : ''} onClick={() => { setMarket(m); setSigId(null); setLimit(60) }}>{m === 'tw' ? '台股' : '美股'}</button>
          ))}
        </div>
        <div className="search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={market === 'tw' ? '搜尋代號或名稱，例如 2330、台積電' : '輸入任何美股代號，例如 NVDA、RBLX'} />
          {(hits.length > 0 || free) && (
            <div className="search-pop">
              {hits.map((r) => <a key={r.code} href={`#/s/${market}/${r.code}`}><b>{r.code}</b> {r.name}<span className={dirClass(r.pct)}>{pct(r.pct)}</span></a>)}
              {free && <a href={`#/s/us/${free}`}><b>{free}</b> 清單沒有，直接查看<span className="muted">即時抓取</span></a>}
            </div>
          )}
        </div>
        <span className="muted date">{scan.data ? `資料日 ${ymd(scan.data.date)}` : ''}</span>
      </div>

      {idx.length > 0 && <div className="index-strip">{idx.map(([k, v]) => <IndexCard key={k} code={k} v={v} scanDate={scan.data?.date} />)}</div>}

      {scan.loading || scan.error ? <Loading error={scan.error} /> : (
        <>
          <div className="tiles">
            <div className="tile"><label>站上 100 日線</label><b>{stats.above == null ? '—' : `${stats.above}%`}</b><small>{stats.above == null ? '歷史資料不足 100 日' : stats.above >= 60 ? '多數個股偏多' : stats.above <= 40 ? '多數個股偏空' : '多空拉鋸'}</small></div>
            <div className="tile"><label>PPP／逆PPP</label><b><span className="up">{stats.ppp}</span> / <span className="down">{stats.rev}</span></b><small>多頭排列 vs 空頭排列檔數</small></div>
            <div className="tile"><label>正中直球</label><b><span className="up">{stats.sb}</span> / <span className="down">{stats.ss}</span></b><small>做多 vs 做空候選</small></div>
            <div className="tile"><label>掃描檔數</label><b>{stats.n}</b><small>{market === 'tw' ? `均量 ≥ ${minVol} 張` : '追蹤清單'}</small></div>
          </div>

          <div className="tabs">
            {VIEWS.map(([v, name, tip]) => <button key={v} title={tip} className={view === v ? 'on' : ''} onClick={() => { setView(v); setLimit(60) }}>{name}</button>)}
          </div>

          <div className="filters">
            <div className="seg small">
              <button className={side === 'bull' ? 'on up' : ''} onClick={() => { setSide('bull'); setSigId(null) }}>做多</button>
              <button className={side === 'bear' ? 'on down' : ''} onClick={() => { setSide('bear'); setSigId(null) }}>做空／出場</button>
            </div>
            {view === 'signal' && (
              <>
                <div className="seg small">
                  {(['all', 'aiba', 'laowang'] as const).map((s) => <button key={s} className={src === s ? 'on' : ''} onClick={() => { setSrc(s); setSigId(null) }}>{s === 'all' ? '兩派' : SOURCE_NAME[s]}</button>)}
                </div>
                <label className="check"><input type="checkbox" checked={todayOnly} onChange={(e) => setTodayOnly(e.target.checked)} />只看今天</label>
              </>
            )}
            {market === 'tw' && view !== 'watch' && (
              <select value={minVol} onChange={(e) => setMinVol(Number(e.target.value))}>
                {[0, 200, 500, 1000, 3000, 10000].map((v) => <option key={v} value={v}>{v ? `均量 ≥ ${v} 張` : '不限成交量'}</option>)}
              </select>
            )}
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="score">依分數</option><option value="pct">依漲跌幅</option><option value="vr">依量比</option>
            </select>
          </div>

          {view === 'signal' && (
            <div className="chips">
              <button className={!sigId ? 'on' : ''} onClick={() => setSigId(null)}>全部訊號</button>
              {chips.map(({ d, n }) => (
                <button key={d.id} className={`${sigId === d.id ? 'on' : ''} src-${d.source}`} title={d.rule} onClick={() => setSigId(sigId === d.id ? null : d.id)}>{d.name}<i>{n}</i></button>
              ))}
            </div>
          )}

          <p className="muted count">
            {VIEWS.find((v) => v[0] === view)![2] || '全部股票'}・共 {list.length} 檔
            {sigId && <>｜<b>{DEF[sigId].name}</b>：{DEF[sigId].rule}</>}
          </p>

          <div className="list">
            {list.slice(0, limit).map((r) => <Row key={r.code} r={r} market={market} side={side} q={lq.get(r.code)} />)}
            {list.length === 0 && (
              <div className="empty muted">
                {view === 'watch' ? '還沒有自選股。到個股頁按 ☆ 加入。' : view === 'strike' ? '今天沒有符合「正中直球」的標的 —— 相場的原則是壞球不揮棒，沒有就等。可改看「今日訊號」。' : '沒有符合條件的股票，試著放寬篩選。'}
              </div>
            )}
          </div>
          {list.length > limit && <button className="more" onClick={() => setLimit(limit + 60)}>再看 60 檔（還有 {list.length - limit} 檔）</button>}
        </>
      )}
    </div>
  )
}

function IndexCard({ code, v, scanDate }: { code: string; v: IndexInfo; scanDate?: string }) {
  return (
    <a className="index-card" href={`#/s/index/${code}`}>
      <span>{v.name}</span>
      <b>{fmt(v.c, 0)}</b>
      <span className={dirClass(v.pct)}>{pct(v.pct)}</span>
      <em className={v.q === 'bull' ? 'up' : v.q === 'bear' ? 'down' : ''} title="老王：季線定多空">季線{v.q === 'bull' ? '偏多' : v.q === 'bear' ? '偏空' : '拉鋸'}</em>
      <em className={v.a100 ? 'up' : 'down'} title="相場：100 日線定方向">100日線{v.a100 ? '之上' : '之下'}</em>
      {scanDate && v.date !== scanDate && <small className="muted">{ymd(v.date).slice(5)}</small>}
    </a>
  )
}

function Row({ r, market, side, q }: { r: ScanRow; market: Market; side: Side; q?: LiveQuote }) {
  const c = q?.c ?? r.c, p = q?.pct ?? r.pct
  const sigs = [...r.sig].sort((a, b) => Number(DEF[b[0]]?.side === side) - Number(DEF[a[0]]?.side === side) || a[1] - b[1])
  return (
    <a className={`row ${r.strike ? `strike-${r.strike}` : ''}`} href={`#/s/${market}/${r.code}`}>
      <div className="row-id">
        <b>{r.name}</b>
        <span className="muted">{r.code}・{r.mkt}{r.vr != null && r.vr >= 1.5 ? `・量比 ${r.vr}` : ''}</span>
      </div>
      <Spark data={r.sp} />
      <div className={`row-px ${dirClass(p)}`}><b>{fmt(c)}</b><span>{pct(p)}</span>{q && <small className={`live-tag ${q.open ? 'on' : ''}`}>{liveLabel(q)}</small>}</div>
      <div className="row-tags">
        {r.strike && <span className={`badge strike ${r.strike}`}>正中直球</span>}
        {r.ppp && <span className={`badge ${r.ppp === 'ppp' ? 'bull' : 'bear'} ghost`}>{r.ppp === 'ppp' ? 'PPP' : '逆PPP'}</span>}
        {sigs.slice(0, 5).map(([id, age], k) => <SigBadge key={`${id}-${age}-${k}`} id={id} age={age} />)}
        {sigs.length > 5 && <span className="muted">+{sigs.length - 5}</span>}
      </div>
      <ScoreBar bull={r.bull} bear={r.bear} />
    </a>
  )
}
