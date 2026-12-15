import { useMemo, useState } from 'react'
import { analyze, DEF, toBars } from '../../engine'
import { Loading } from '../components/bits'
import { dirClass, fmt, loadStock, ymd } from '../lib/data'
import { useBook, useCloudCfg } from '../lib/book'
import { exitHint, stats, unrealized, type FillKind, type Position } from '../lib/paper'
import { useAsync } from '../lib/store'

const money = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v).toLocaleString('en-US')}`

export function Paper() {
  const { book, save, sync, syncNow } = useBook()
  const live = book.positions.filter((p) => !p.deleted)
  const open = live.filter((p) => stats(p).open)
  const closed = live.filter((p) => !stats(p).open)
  const realized = live.reduce((s, p) => s + stats(p).realized, 0)
  const wins = closed.filter((p) => stats(p).realized > 0).length
  return (
    <div className="page">
      <h1>模擬交易</h1>
      <div className="tiles">
        <div className="tile"><label>持倉中</label><b>{open.length}</b><small>筆</small></div>
        <div className="tile"><label>已實現損益</label><b className={dirClass(realized)}>{money(realized)}</b><small>已扣台股手續費、證交稅</small></div>
        <div className="tile"><label>已結束</label><b>{closed.length}</b><small>筆</small></div>
        <div className="tile"><label>勝率</label><b>{closed.length ? `${Math.round((wins / closed.length) * 100)}%` : '—'}</b><small>{wins} 勝 {closed.length - wins} 敗</small></div>
      </div>

      <section className="card">
        <h2>持倉 <small className="muted">出場提示依老王規則：跌破 5 日線減半、跌破 10 日線全出</small></h2>
        {!open.length ? <p className="muted">還沒有持倉。到「標的」頁挑一檔按「模擬做多／放空」。</p> : <div className="list">{open.map((p) => <OpenRow key={p.id} p={p} save={save} />)}</div>}
      </section>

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

      <CloudBox sync={sync} syncNow={syncNow} />
    </div>
  )
}

const KIND: Record<FillKind, string> = { open: '進場', add: '加碼', reduce: '減碼', close: '出場' }

function OpenRow({ p, save }: { p: Position; save: (p: Position) => void }) {
  const file = useAsync(() => loadStock(p.market, p.code), [p.market, p.code])
  const a = useMemo(() => (file.data ? analyze(toBars(file.data.bars)) : null), [file.data])
  const s = stats(p)
  const [act, setAct] = useState<FillKind | null>(null)
  const [px, setPx] = useState('')
  if (!a || !file.data) return <div className="pos"><b>{p.name}</b><Loading error={file.error} /></div>
  const last = file.data.bars[file.data.bars.length - 1]
  const price = a.state.close
  const u = unrealized(p, price)
  const hint = exitHint(p, a)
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
        <div className="row-px"><b className={dirClass(u)}>{money(u)}</b><span className="muted">現價 {fmt(price)}／成本 {fmt(s.avg)}・{s.qty.toLocaleString()} 股</span></div>
      </div>
      <p className={`pos-hint ${hint.level}`}>{hint.level === 'all' ? '⚠ ' : hint.level === 'half' ? '△ ' : ''}{hint.text}</p>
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
          <button className="ghost" onClick={() => { if (confirm(`刪除 ${p.name} 這筆模擬交易？`)) save({ ...p, deleted: true }) }}>刪除</button>
        </div>
      )}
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
          <button className="btn primary" onClick={() => { setCfg({ url: url.trim(), key: key.trim() }); setTimeout(syncNow, 50) }}>儲存並同步</button>
        </div>
      </details>
    </section>
  )
}
