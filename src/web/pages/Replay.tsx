import { useEffect, useMemo, useState } from 'react'
import { analyze, DEF, toBars, type Source } from '../../engine'
import { Chart } from '../components/Chart'
import { Loading } from '../components/bits'
import { fmt, loadScan, loadStock, type Market } from '../lib/data'
import { useAsync, useStored, type ReplaySession, type ReplayTrade } from '../lib/store'
import { aibaLines, laowangLines } from './Stock'

const MIN_START = 130

/**
 * 練習回放：把線圖遮到過去某一天，一根一根往後推，自己判斷買賣。
 * 部位用相場式「空-多」記法（例如 1-2＝空 1 單位、多 2 單位），可同時持有多空（避險）。
 */
export function Replay({ market, code }: { market?: Market; code?: string }) {
  const [mkt, setMkt] = useStored<Market>('market', 'tw')
  const m = market ?? mkt
  const scan = useAsync(() => loadScan(m), [m])
  const [input, setInput] = useState('')
  const [sessions, setSessions] = useStored<ReplaySession[]>('replay', [])

  const pickRandom = () => {
    const pool = (scan.data?.rows ?? []).filter((r) => (m === 'us' || r.vol >= 1000) && /^\d{4}$|^[A-Z-]+$/.test(r.code))
    if (pool.length) window.location.hash = `#/replay/${m}/${pool[Math.floor(Math.random() * pool.length)].code}?blind`
  }

  if (!code)
    return (
      <div className="page">
        <h1>練習回放</h1>
        <p className="muted">相場師朗強調「股票是技術，要靠練習」。這裡把線圖遮到過去某一天，你一根一根往後推、自己決定買賣，最後再打開提示對答案。紀錄只存在你的瀏覽器。</p>
        <div className="card">
          <div className="toolbar">
            <div className="seg">{(['tw', 'us'] as Market[]).map((x) => <button key={x} className={m === x ? 'on' : ''} onClick={() => setMkt(x)}>{x === 'tw' ? '台股' : '美股'}</button>)}</div>
            <button className="btn primary" onClick={pickRandom} disabled={!scan.data}>隨機出題（盲測）</button>
            <form className="search" onSubmit={(e) => { e.preventDefault(); if (input.trim()) window.location.hash = `#/replay/${m}/${input.trim().toUpperCase()}` }}>
              <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="或輸入代號，例如 2330" />
            </form>
          </div>
        </div>
        <h2>練習紀錄</h2>
        {sessions.length ? (
          <>
            <p className="muted">共 {sessions.length} 場，獲利 {sessions.filter((s) => s.pnlPct > 0).length} 場，平均每場 {(sessions.reduce((a, s) => a + s.pnlPct, 0) / sessions.length).toFixed(2)}%</p>
            <table className="tbl card">
              <thead><tr><th>股票</th><th>期間</th><th className="num">交易</th><th className="num">損益</th><th /></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td><a href={`#/s/${s.market}/${s.code}`}>{s.name} {s.code}</a></td>
                    <td className="muted">{s.from} ～ {s.to}（{s.bars} 根）</td>
                    <td className="num">{s.trades.length}</td>
                    <td className={`num ${s.pnlPct > 0 ? 'up' : s.pnlPct < 0 ? 'down' : ''}`}>{s.pnlPct > 0 ? '+' : ''}{s.pnlPct.toFixed(2)}%</td>
                    <td><button className="ghost" onClick={() => setSessions(sessions.filter((x) => x.id !== s.id))}>刪除</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : <p className="empty muted">還沒有紀錄，先來一題吧。</p>}
      </div>
    )
  const [bare, query = ''] = code.split('?')
  const at = /(?:^|&)at=([\d-]+)/.exec(query)?.[1]
  return <Game key={`${m}:${code}`} market={m} code={bare} blindInit={query.includes('blind')} at={at} onSave={(s) => setSessions([s, ...sessions].slice(0, 200))} />
}

function Game({ market, code, blindInit, at, onSave }: { market: Market; code: string; blindInit: boolean; at?: string; onSave: (s: ReplaySession) => void }) {
  const file = useAsync(() => loadStock(market, code), [market, code])
  const all = useMemo(() => (file.data ? toBars(file.data.bars) : []), [file.data])
  const [start, setStart] = useState(0)
  const [pos, setPos] = useState(0)
  const [hint, setHint] = useState(false)
  const [blind, setBlind] = useState(blindInit)
  const [done, setDone] = useState(false)
  const [trades, setTrades] = useState<ReplayTrade[]>([])
  const [long, setLong] = useState<number[]>([])   // 各多單的成本
  const [short, setShort] = useState<number[]>([]) // 各空單的成本
  const [realized, setRealized] = useState(0)      // 已實現損益（以進場價的 % 累加）

  useEffect(() => {
    if (!all.length) return
    // 從持股分析點「復盤」進來：停在訊號出現的前一天，讓你自己判斷要不要進場
    const k = at ? all.findIndex((b) => b.t >= at) : -1
    if (k > 0) { setStart(k - 1); setPos(k - 1); return }
    const max = all.length - 40
    const st = max > MIN_START ? MIN_START + Math.floor(Math.random() * (max - MIN_START)) : Math.max(0, all.length - 60)
    setStart(st); setPos(st)
  }, [all, at])

  const bars = useMemo(() => all.slice(0, pos + 1), [all, pos])
  const a = useMemo(() => analyze(bars), [bars])
  const cur = bars[bars.length - 1]
  const atEnd = pos >= all.length - 1

  const step = (n: number) => setPos((p) => Math.min(all.length - 1, p + n))
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'ArrowRight' && !done) { e.preventDefault(); step(1) } }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, done])

  if (file.loading || file.error || !cur) return <div className="page"><a className="back" href="#/replay">← 返回</a><Loading error={file.error ?? (file.loading ? null : '這檔股票的資料不足，換一檔試試')} /></div>

  const px = cur.c
  const log = (act: ReplayTrade['act']) => setTrades((t) => [...t, { t: cur.t, act, price: px }])
  const buy = () => { setLong([...long, px]); log('買進') }
  const sell = () => { if (!long.length) return; setRealized(realized + (px / long[0] - 1) * 100); setLong(long.slice(1)); log('賣出') }
  const shortSell = () => { setShort([...short, px]); log('放空') }
  const cover = () => { if (!short.length) return; setRealized(realized + (1 - px / short[0]) * 100); setShort(short.slice(1)); log('回補') }
  const unreal = long.reduce((s, c) => s + (px / c - 1) * 100, 0) + short.reduce((s, c) => s + (1 - px / c) * 100, 0)
  const total = realized + unreal

  const finish = () => {
    setDone(true); setHint(true); setBlind(false)
    onSave({ id: Date.now(), market, code, name: file.data!.name, from: all[start].t, to: cur.t, bars: pos - start, pnlPct: +total.toFixed(2), trades })
  }
  const sources: Source[] = hint ? ['aiba', 'laowang'] : []
  const lastSigs = a.signals.filter((s) => s.i === bars.length - 1)

  return (
    <div className="page stock">
      <div className="stock-head">
        <a className="back" href="#/replay">←</a>
        <div className="grow">
          <h1>{blind ? '盲測中 ？？？' : <>{file.data!.name} <small>{code}</small></>}</h1>
          <div className="muted">第 {pos - start} 根{blind ? '' : `・${cur.t.replace(/-/g, '/')}`}・收 {fmt(px)}</div>
        </div>
        <label className="check"><input type="checkbox" checked={hint} onChange={(e) => setHint(e.target.checked)} />顯示提示</label>
      </div>

      <section className="card">
        <Chart bars={bars} analysis={a} mas={[5, 20, 60, 100]} sources={sources} showLevels={hint} span={100} follow height={400} />
      </section>

      <section className="card replay-ctl">
        <div className="posbox">
          <label>部位（空-多）</label>
          <b>{short.length}-{long.length}</b>
        </div>
        <div className="posbox">
          <label>未實現</label>
          <b className={unreal > 0 ? 'up' : unreal < 0 ? 'down' : ''}>{unreal.toFixed(2)}%</b>
        </div>
        <div className="posbox">
          <label>累計損益</label>
          <b className={total > 0 ? 'up' : total < 0 ? 'down' : ''}>{total.toFixed(2)}%</b>
        </div>
        {!done ? (
          <div className="actions">
            <button className="act up" onClick={buy}>買進</button>
            <button className="act up ghost" onClick={sell} disabled={!long.length}>賣出</button>
            <button className="act down" onClick={shortSell}>放空</button>
            <button className="act down ghost" onClick={cover} disabled={!short.length}>回補</button>
            <button className="btn primary" onClick={() => step(1)} disabled={atEnd}>下一根 →</button>
            <button className="btn" onClick={() => step(5)} disabled={atEnd}>快轉 5 根</button>
            <button className="btn" onClick={finish}>結束並對答案</button>
          </div>
        ) : (
          <div className="actions">
            <span>這場練習已存檔：{file.data!.name} {code}，{all[start].t} ～ {cur.t}</span>
            <a className="btn primary" href="#/replay">再來一題</a>
            <a className="btn" href={`#/s/${market}/${code}`}>看完整分析</a>
          </div>
        )}
        {atEnd && !done && <p className="muted">已經推到最新一根了，按「結束並對答案」存檔。</p>}
      </section>

      {hint && (
        <div className="two">
          <section className="card verdict src-aiba"><h2>相場式判讀</h2><ul>{aibaLines(a).map((l, i) => <li key={i} className={l.tone}><i />{l.text}</li>)}</ul></section>
          <section className="card verdict src-laowang"><h2>老王判讀</h2><ul>{laowangLines(a).map((l, i) => <li key={i} className={l.tone}><i />{l.text}</li>)}</ul></section>
        </div>
      )}
      {hint && lastSigs.length > 0 && <p className="row-tags">這一根的訊號：{lastSigs.map((s) => <span key={s.id} className={`badge ${s.side} src-${DEF[s.id].source}`}>{DEF[s.id].name}</span>)}</p>}

      {trades.length > 0 && (
        <section className="card">
          <h2>交易紀錄</h2>
          <table className="tbl"><tbody>{trades.map((t, i) => <tr key={i}><td className="muted">{blind ? `#${i + 1}` : t.t}</td><td className={t.act === '買進' || t.act === '回補' ? 'up' : 'down'}>{t.act}</td><td className="num">{fmt(t.price)}</td></tr>)}</tbody></table>
        </section>
      )}
      <p className="muted hint">鍵盤 → 可前進一根。每次進出為 1 單位；損益以各筆進場價的百分比加總（不含手續費與交易稅）。先進先出。</p>
    </div>
  )
}
