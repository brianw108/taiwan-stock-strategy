import { useState } from 'react'
import { newId, useBook } from '../lib/book'
import { addToSim, findOpenSim, type Dir, type Position } from '../lib/paper'
import { toast } from '../lib/toast'
import { DupNotice } from './DupNotice'

/** 模擬進場：預設用收盤價、台股 1 張／美股 10 股，可改 */
export function EntryForm({ market, code, name, dir, price, date, signals, tier, onDone }: {
  market: 'tw' | 'us'; code: string; name: string; dir: Dir; price: number; date: string; signals: string[]; tier?: Position['tier']; onDone: () => void
}) {
  const { book, save } = useBook()
  const dup = findOpenSim(book, market, code, dir)
  const unit = market === 'tw' ? 1000 : 1
  const [px, setPx] = useState(String(price))
  const [lots, setLots] = useState(market === 'tw' ? '2' : '10')
  const [note, setNote] = useState('')
  const qty = Math.round(Number(lots) * unit)
  const ok = Number(px) > 0 && qty > 0
  return (
    <div className="entry" onClick={(e) => e.preventDefault()}>
      <div className="entry-grid">
        <label>價格<input inputMode="decimal" value={px} onChange={(e) => setPx(e.target.value)} /></label>
        <label>{market === 'tw' ? '張數' : '股數'}<input inputMode="decimal" value={lots} onChange={(e) => setLots(e.target.value)} /></label>
      </div>
      <input type="text" placeholder="備註（選填），例如：為什麼進場" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="muted hint">出場：{dir === 'long' ? '跌破' : '站上'} 10 日線超過 1% 或連兩天就一次全出。金額約 {(Number(px) * qty).toLocaleString('en-US', { maximumFractionDigits: 0 })}</p>
      {dup && <DupNotice p={dup} price={Number(px)} qty={qty} />}
      <div className="entry-act">
        <button className="ghost" onClick={onDone}>取消</button>
        <button className={`act ${dir === 'long' ? 'up' : 'down'}`} disabled={!ok} onClick={() => {
          if (dup) {
            const next = addToSim(dup, { t: date, price: Number(px), qty, reason: note ? `加碼：${note}` : '加碼' })
            if (!next) { toast('這個日期早於原本那筆的最後一次成交，沒有加碼'); return }
            save(next)
          } else save({ id: newId(), market, code, name, dir, signals, tier, note: note || undefined, updatedAt: '', fills: [{ t: date, kind: 'open', price: Number(px), qty, reason: '模擬進場' }] })
          // 留在原頁面，只跳出提示，方便接著看下一檔
          try { localStorage.setItem('ssl:sim-mkt', JSON.stringify(market)) } catch { /* 忽略 */ }
          onDone()
          toast(`✓ ${dup ? '已加碼到原本那筆' : '已加入模擬'}：${name} ${dir === 'long' ? '做多' : '放空'} ${lots} ${market === 'tw' ? '張' : '股'} @ ${px}`, ['查看', '#/sim'])
        }}>{dup ? '加碼到原本那筆' : `確認${dir === 'long' ? '做多' : '放空'}`}</button>
      </div>
    </div>
  )
}
