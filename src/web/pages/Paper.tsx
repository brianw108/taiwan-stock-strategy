import { useEffect, useMemo, useState } from 'react'
import { adjustTw, analyze, DEF, toBars } from '../../engine'
import { Loading } from '../components/bits'
import { DupNotice } from '../components/DupNotice'
import { Insight } from '../components/Insight'
import { dirClass, fmt, loadScan, loadStock, pct, ymd } from '../lib/data'
import { liveLabel, useLive, type LiveQuote } from '../lib/live'
import { newId, useBook, useCloudCfg } from '../lib/book'
import { useStored } from '../lib/store'
import { addToSim, exitHint, findOpenSim, review, stats, unrealized, type Book, type FillKind, type GroupStat, type Position } from '../lib/paper'
import { useAsync } from '../lib/store'

const money = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString('en-US')}`

export function Paper({ kind = 'real' }: { kind?: 'real' | 'sim' }) {
  const { book, save, sync, syncNow } = useBook()
  const tab = kind
  const [mkt, setMkt] = useStored<'tw' | 'us'>(tab === 'real' ? 'paper-mkt' : 'sim-mkt', 'tw')
  const live = book.positions.filter((p) => !p.deleted && !!p.real === (tab === 'real') && p.market === mkt)
  const cnt = (m: 'tw' | 'us') => book.positions.filter((p) => !p.deleted && !!p.real === (tab === 'real') && p.market === m && stats(p).open).length
  const open = live.filter((p) => stats(p).open)
  const closed = live.filter((p) => !stats(p).open)
  /** 已實現：只算已經出場的部位（持倉中的部位買進手續費不算進來，免得還沒賣就顯示虧損） */
  const realized = closed.reduce((s, p) => s + stats(p).realized, 0)
  /** 未實現：持倉中的部位用最新收盤價試算 */
  const scan = useAsync(() => loadScan(mkt), [mkt])
  const lq = useLive(mkt, open.map((p) => p.code))
  const anyLive = [...lq.values()].some((q) => q.open)
  /** 清單外的代號（例如 CRWV）不在 scan 裡：改用該檔日線的最後收盤價，否則收盤後合計會漏算 */
  const missing = scan.data || scan.error ? [...new Set(open.map((p) => p.code))].filter((c) => !scan.data?.rows.some((r) => r.code === c)).join(',') : ''
  const extra = useAsync(async () => new Map(await Promise.all((missing ? missing.split(',') : []).map(async (c) => [c, await loadStock(mkt, c).then((d) => d.bars[d.bars.length - 1]?.[4]).catch(() => undefined)] as const))), [mkt, missing])
  const priceOf = (code: string) => lq.get(code)?.c ?? scan.data?.rows.find((r) => r.code === code)?.c ?? extra.data?.get(code)
  const unreal = open.reduce((s, p) => { const c = priceOf(p.code); return c == null ? s : s + unrealized(p, c) }, 0)
  /** 美股損益換算台幣：用 open.er-api.com 的最新匯率（每天更新） */
  const fx = useAsync(() => (mkt === 'us' ? fetch('https://open.er-api.com/v6/latest/USD').then((r) => r.json()).then((d) => d.rates.TWD as number) : Promise.resolve(null)), [mkt])
  const twd = (v: number) => (mkt === 'us' && fx.data ? <small className={dirClass(v)}>≈ 台幣 {Math.round(v * fx.data).toLocaleString('zh-TW')}</small> : null)
  const wins = closed.filter((p) => stats(p).realized > 0).length
  return (
    <div className="page">
      <h1>{tab === 'real' ? '我的真實持股' : '模擬交易'}</h1>
      <div className="toolbar">
      <div className="seg">
        <button className={mkt === 'tw' ? 'on' : ''} onClick={() => setMkt('tw')}>台股 {cnt('tw') || ''}</button>
        <button className={mkt === 'us' ? 'on' : ''} onClick={() => setMkt('us')}>美股 {cnt('us') || ''}</button>
      </div></div>
      <CloudBox sync={sync} syncNow={syncNow} />
      <RealForm key={tab + mkt} market={mkt} book={book} save={save} sim={tab === 'sim'} />
      <div className="tiles">
        <div className="tile"><label>未實現損益</label><b className={dirClass(unreal)}>{money(unreal)}</b>{twd(unreal)}<small>持倉中 {open.length} 筆，{anyLive ? <span className="live-tag on">● 盤中即時價</span> : '以最新收盤價試算'}</small></div>
        <div className="tile"><label>已實現損益</label><b className={dirClass(realized)}>{money(realized)}</b>{twd(realized)}<small>已賣出 {closed.length} 筆；{mkt === 'tw' ? '新台幣，已扣手續費、證交稅' : '美元，以零手續費計'}</small></div>
        {mkt === 'us' && fx.data && <p className="muted hint" style={{ gridColumn: '1 / -1', margin: 0 }}>匯率 1 美元 ＝ {fx.data.toFixed(2)} 台幣（每日更新）</p>}
        <div className="tile"><label>勝率</label><b>{closed.length ? `${Math.round((wins / closed.length) * 100)}%` : '—'}</b><small>{wins} 勝 {closed.length - wins} 敗</small></div>
      </div>

      <section className="card">
        <h2>持倉 <small className="muted">操作提示依建議規則：越過 10 日線超過 1% 或連續兩天就一次全出、再出進場訊號可加碼（規則提示，非投資建議）</small></h2>
        {!open.length ? <p className="muted">{tab === 'real' ? '還沒有輸入持股，用上面的表單新增你實際買的股票。' : '還沒有持倉。用上面的表單加入你有興趣的標的，或到「標的」頁按「模擬做多／放空」。'}</p> : <div className="list">{open.map((p) => <OpenRow key={p.id} p={p} save={save} q={lq.get(p.code)} />)}</div>}
      </section>

      {tab === 'sim' && <ReviewBox closed={closed} market={mkt} />}

      <section className="card">
        <h2>交易紀錄</h2>
        {!closed.length ? <p className="muted">還沒有結束的交易。</p> : (
          <table className="tbl">
            <thead><tr><th>標的</th><th>方向</th><th>進場→出場</th><th className="num">損益</th></tr></thead>
            <tbody>{closed.map((p) => { const s = stats(p); return (
              <tr key={p.id}>
                <td><a href={`#/s/${p.market}/${p.code}`}><b>{p.name}</b> <small className="muted">{p.code}</small></a><small className="muted">{p.signals.map((id) => DEF[id]?.name ?? id).join('、')}</small></td>
                <td className={p.dir === 'long' ? 'up' : 'down'}>{p.dir === 'long' ? '多' : '空'}</td>
                <td><small>{ymd(s.openedAt)} → {s.closedAt ? ymd(s.closedAt) : ''}</small><small className="muted">{p.fills.map((f) => `${KIND[f.kind]} ${f.price}`).join('・')}</small></td>
                <td className={`num ${dirClass(s.realized)}`}>{money(s.realized)}</td>
              </tr>) })}</tbody>
          </table>
        )}
      </section>

    </div>
  )
}

function RealForm({ market, book, save, sim = false }: { market: 'tw' | 'us'; book: Book; save: (p: Position) => void; sim?: boolean }) {
  const [code, setCode] = useState(''), [px, setPx] = useState(''), [lots, setLots] = useState(market === 'tw' ? '1' : '10')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [dir, setDir] = useState<'long' | 'short'>('long')
  const [err, setErr] = useState('')
  /** 代號／名稱的下拉建議：用選股頁的清單（台股約 2,300 檔、美股約 165 檔） */
  const [list, setList] = useState<{ code: string; name: string }[]>([])
  const [open, setOpen] = useState(false)
  useEffect(() => { let on = true; loadScan(market).then((x) => on && setList(x.rows.map((r) => ({ code: r.code, name: r.name })))).catch(() => {}); return () => { on = false } }, [market])
  const q = code.trim().toUpperCase()
  const sugg = !q ? [] : [...list.filter((x) => x.code.toUpperCase().startsWith(q)), ...list.filter((x) => !x.code.toUpperCase().startsWith(q) && x.name.toUpperCase().includes(q))].slice(0, 8)
  const picked = list.find((x) => x.code.toUpperCase() === q)
  /** 模擬：同檔同方向已有持倉就改成加碼，不另開一筆（真實持股照舊可分筆輸入） */
  const dup = sim ? findOpenSim(book, market, q, dir) : undefined
  const add = async () => {
    const c = code.trim().toUpperCase()
    if (!c || !(Number(px) > 0) || !(Number(lots) > 0)) { setErr('請填代號、成交價和張數'); return }
    if (dup) {
      const next = addToSim(dup, { t: date.replace(/-/g, ''), price: Number(px), qty: Math.round(Number(lots) * (market === 'tw' ? 1000 : 1)), reason: '加碼' })
      if (!next) { setErr('日期早於原本那筆的最後一次成交，請改日期'); return }
      save(next)
      setCode(''); setPx(''); setErr('')
      return
    }
    let name = c
    try { name = (await loadStock(market, c)).name } catch { setErr(`${market === 'tw' ? '台股' : '美股'}找不到 ${c}，請確認代號或切換市場`); return }
    const qty = Math.round(Number(lots) * (market === 'tw' ? 1000 : 1))
    save({ id: newId(), market, code: c, name, dir, real: !sim, signals: [], updatedAt: '', fills: [{ t: date.replace(/-/g, ''), kind: 'open', price: Number(px), qty, reason: sim ? '手動加入模擬' : '實際成交' }] })
    setCode(''); setPx(''); setErr('')
  }
  return (
    <section className="card entry">
      <h2>{sim ? '手動加入模擬標的' : `新增${market === 'tw' ? '台股' : '美股'}持股`}</h2>
      <div className="entry-grid">
        <label className="ac">代號{picked && <small className="muted"> {picked.name}</small>}
          <input value={code} placeholder={market === 'tw' ? '2330 或 台積電' : '任何美股代號，如 RBLX'} autoComplete="off"
            onChange={(e) => { setCode(e.target.value); setErr(''); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
          {open && sugg.length > 0 && !(sugg.length === 1 && picked) && (
            <ul className="ac-list">{sugg.map((x) => (
              <li key={x.code} onMouseDown={(e) => { e.preventDefault(); setCode(x.code); setOpen(false) }}><b>{x.code}</b><span>{x.name}</span></li>
            ))}</ul>
          )}
          {open && market === 'us' && q && !picked && !sugg.length && <ul className="ac-list"><li onMouseDown={(e) => { e.preventDefault(); setOpen(false) }}><b>{q}</b><span>清單沒有，按「加入」時即時抓取</span></li></ul>}
        </label>
        <label>{sim ? '模擬進場價' : '成交價'}<input inputMode="decimal" value={px} onChange={(e) => { setPx(e.target.value); setErr('') }} /></label>
        <label>{market === 'tw' ? '張數' : '股數'}<input inputMode="decimal" value={lots} onChange={(e) => setLots(e.target.value)} /></label>
        <label>{sim ? '進場日期' : '買進日期'}<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      {dup && <DupNotice p={dup} price={Number(px)} qty={Math.round(Number(lots) * (market === 'tw' ? 1000 : 1))} />}
      <div className="entry-act">
        <div className="seg"><button className={dir === 'long' ? 'on' : ''} onClick={() => setDir('long')}>買進</button><button className={dir === 'short' ? 'on' : ''} onClick={() => setDir('short')}>放空</button></div>
        <button className="btn primary" onClick={add}>{dup ? '加碼到原本那筆' : '加入'}</button>
      </div>
      {err && <p className="down hint">{err}</p>}
    </section>
  )
}

const KIND: Record<FillKind, string> = { open: '進場', add: '加碼', reduce: '減碼', close: '出場' }

function OpenRow({ p, save, q }: { p: Position; save: (p: Position) => void; q?: LiveQuote }) {
  const file = useAsync(() => loadStock(p.market, p.code), [p.market, p.code])
  /** 盤中：把今天的即時價當成最新一根 K 線，均線與操作建議跟著即時重算 */
  const a = useMemo(() => {
    if (!file.data) return null
    const bars = [...file.data.bars]
    if (q) {
      const last = bars[bars.length - 1]
      const bar = [q.t, last[0] === q.t ? last[1] : q.c, Math.max(q.c, last[0] === q.t ? last[2] : q.c), Math.min(q.c, last[0] === q.t ? last[3] : q.c), q.c, last[0] === q.t ? last[5] : 0] as typeof last
      if (last[0] === q.t) bars[bars.length - 1] = bar; else if (q.t > last[0]) bars.push(bar)
    }
    const ab = toBars(p.market === 'tw' ? adjustTw(bars).raw : bars)
    return analyze(ab)
  }, [file.data, q?.c, q?.t, p.market])
  const s = stats(p)
  const [act, setAct] = useState<FillKind | null>(null)
  const [px, setPx] = useState('')
  const [show, setShow] = useState(false)
  /** 分析面板用還原價（台股除權息／分割前的價格往前還原），均線與訊號才不會被斷層拉歪 */
  const adj = useMemo(() => {
    if (!file.data) return null
    const r = p.market === 'tw' ? adjustTw(file.data.bars) : { raw: file.data.bars, factor: file.data.bars.map(() => 1) }
    const ab = toBars(r.raw)
    return { bars: ab, a: analyze(ab), factor: r.factor }
  }, [file.data, p.market])
  if (!a || !file.data) return <div className="pos"><b>{p.name}</b><Loading error={file.error} /></div>
  const last = file.data.bars[file.data.bars.length - 1]
  const price = a.state.close
  const u = unrealized(p, price)
  // 前一天收盤要跟均線用同一組（還原後）價格比較
  const hint = exitHint(p, a, [...(p.market === 'tw' ? adjustTw(file.data.bars).raw : file.data.bars).map((b) => b[4]), ...(q && q.t > file.data.bars[file.data.bars.length - 1][0] ? [q.c] : [])])
  const doFill = (kind: FillKind) => {
    const qty = kind === 'close' ? s.qty : kind === 'reduce' ? Math.max(1, Math.round(s.qty / 2)) : p.fills[0].qty
    const fp = Number(px || price)
    save({ ...p, fills: [...p.fills, { t: last[0], kind, price: fp, qty, reason: kind === 'add' ? '加碼' : hint.text }] })
    setAct(null); setPx('')
  }
  return (
    <div className={`pos hint-${hint.level}`}>
      <div className="pos-h">
        <a href={`#/s/${p.market}/${p.code}`} className="row-id"><b>{p.name}</b><span className="muted">{p.code}・<span className={p.dir === 'long' ? 'up' : 'down'}>{p.dir === 'long' ? '做多' : '做空'}</span>・{ymd(s.openedAt)} 進場</span></a>
        <div className="row-px"><b className={dirClass(u)}>{money(u)}</b><span className="muted">現價 {fmt(price)}{q && <> <span className={dirClass(q.pct)}>{pct(q.pct)}</span></>}／成本 {fmt(s.avg)}・{s.qty.toLocaleString()} 股</span>{q && <small className={`live-tag ${q.open ? 'on' : ''}`}>{liveLabel(q)}</small>}</div>
      </div>
      <p className={`pos-hint ${hint.level}`}>{hint.level === 'all' ? '⚠ ' : hint.level === 'warn' ? '△ ' : hint.level === 'add' ? '＋ ' : ''}{hint.text}</p>
      {act ? (
        <div className="whatif">
          <input inputMode="decimal" placeholder={`${KIND[act]}價（預設現價 ${fmt(price)}）`} value={px} onChange={(e) => setPx(e.target.value)} />
          <button className="btn primary" onClick={() => doFill(act)}>確認{KIND[act]}</button>
          <button className="ghost" onClick={() => setAct(null)}>取消</button>
        </div>
      ) : (
        <div className="pos-act">
          <button onClick={() => setAct('add')}>加碼</button>
          <button onClick={() => setAct('reduce')}>{p.dir === 'long' ? '賣一半' : '回補一半'}</button>
          <button className={hint.level === 'all' ? 'btn primary' : ''} onClick={() => setAct('close')}>{p.dir === 'long' ? '全部出場' : '全部回補'}</button>
          <button className={show ? 'on' : ''} onClick={() => setShow(!show)}>{show ? '收起分析' : '分析'}</button>
          <button className="ghost" onClick={() => { if (confirm(`刪除 ${p.name} 這筆紀錄？`)) save({ ...p, deleted: true }) }}>刪除</button>
        </div>
      )}
      {show && adj && <Insight p={p} bars={adj.bars} a={adj.a} factor={adj.factor} avg={s.avg} qty={s.qty} />}
    </div>
  )
}

function CloudBox({ sync, syncNow }: { sync: ReturnType<typeof useBook>['sync']; syncNow: () => void }) {
  const [cfg, setCfg] = useCloudCfg()
  const [url, setUrl] = useState(cfg.url), [key, setKey] = useState(cfg.key)
  return (
    <section className="card">
      <details>
        <summary><h2>雲端同步</h2><span className="muted">{sync.state === 'off' ? '未設定（只存在這台裝置）' : sync.state === 'ok' ? `已同步 ${sync.msg}` : sync.state === 'error' ? sync.msg : '同步中…'}</span></summary>
        <p className="muted hint">填入你的 Cloudflare Worker 網址與密語，手機和電腦就會共用同一份紀錄。</p>
        <div className="whatif">
          <input type="text" placeholder="https://xxx.workers.dev" value={url} onChange={(e) => setUrl(e.target.value)} />
          <input type="text" placeholder="密語" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="btn primary" onClick={() => { const n = { url: url.trim(), key: key.trim() }; if (n.url === cfg.url && n.key === cfg.key) syncNow(); else setCfg(n) }}>儲存並同步</button>
        </div>
      </details>
    </section>
  )
}

const pctTxt = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

/** 復盤統計：已結束的模擬交易依等級、方向、加碼、出場方式、進場訊號分組 */
function ReviewBox({ closed, market }: { closed: Position[]; market: 'tw' | 'us' }) {
  const r = review(closed, (id) => DEF[id]?.name ?? id)
  const unit = market === 'tw' ? '元' : '美元'
  const Rows = ({ title, gs }: { title: string; gs: GroupStat[] }) => (
    <>
      <tr className="grp"><td colSpan={6}>{title}</td></tr>
      {gs.map((g) => (
        <tr key={title + g.label}>
          <td>{g.label}</td>
          <td className="num">{g.n}</td>
          <td className="num">{Math.round(g.win * 100)}%</td>
          <td className={`num ${dirClass(g.avgRet)}`}>{pctTxt(g.avgRet)}</td>
          <td className="num">{g.avgDays.toFixed(1)}</td>
          <td className={`num ${dirClass(g.pnl)}`}>{money(g.pnl)}</td>
        </tr>
      ))}
    </>
  )
  return (
    <section className="card review">
      <h2>復盤統計 <small className="muted">已結束的模擬交易；自動出場／加碼的每筆原因都記在交易紀錄裡</small></h2>
      {!r.rows.length ? <p className="muted">還沒有結束的模擬交易。部位出場後（自動或手動）就會開始累積統計。</p> : (
        <>
          <div className="tiles">
            <div className="tile"><label>交易筆數</label><b>{r.all.n}</b><small>勝 {Math.round(r.all.win * r.all.n)}・敗 {r.all.n - Math.round(r.all.win * r.all.n)}</small></div>
            <div className="tile"><label>勝率</label><b>{Math.round(r.all.win * 100)}%</b><small>獲利筆數 ÷ 總筆數</small></div>
            <div className="tile"><label>平均報酬</label><b className={dirClass(r.all.avgRet)}>{pctTxt(r.all.avgRet)}</b><small>每筆損益 ÷ 投入金額，再平均</small></div>
            <div className="tile"><label>獲利因子</label><b>{r.all.pf == null ? '—' : r.all.pf.toFixed(2)}</b><small>總獲利 ÷ 總虧損，大於 1 代表賺多賠少；平均持有 {r.all.avgDays.toFixed(1)} 天</small></div>
          </div>
          <table className="tbl">
            <thead><tr><th>分組</th><th className="num">筆數</th><th className="num">勝率</th><th className="num">平均報酬</th><th className="num">持有天數</th><th className="num">損益（{unit}）</th></tr></thead>
            <tbody>
              <Rows title="標的等級" gs={r.tier} />
              <Rows title="方向" gs={r.dir} />
              <Rows title="加碼" gs={r.adds} />
              <Rows title="出場方式" gs={r.exit} />
              <Rows title="進場訊號（一筆有多個訊號時各算一次）" gs={r.signal} />
            </tbody>
          </table>
          <p className="muted hint">筆數少時統計意義不大，建議累積 20 筆以上再判斷規則好壞。規則提示，非投資建議。</p>
        </>
      )}
    </section>
  )
}
