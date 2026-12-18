import { useState } from 'react'
import { newId, useBook } from '../lib/book'
import type { Dir, Position } from '../lib/paper'
import { toast } from '../lib/toast'

/** 模擬進場：預設用收盤價、台股 1 張／美股 10 股，可改 */
export function EntryForm({ market, code, name, dir, price, date, signals, tier, onDone }: {
  market: 'tw' | 'us'; code: string; name: string; dir: Dir; price: number; date: string; signals: string[]; tier?: Position['tier']; onDone: () => void
}) {
  const { save } = useBook()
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
      <div className="entry-act">
        <button className="ghost" onClick={onDone}>取消</button>
        <button className={`act ${dir === 'long' ? 'up' : 'down'}`} disabled={!ok} onClick={() => {
          save({ id: newId(), market, code, name, dir, signals, tier, note: note || undefined, updatedAt: '', fills: [{ t: date, kind: 'open', price: Number(px), qty, reason: '模擬進場' }] })
          // 留在原頁面，只跳出提示，方便接著看下一檔
          try { localStorage.setItem('ssl:sim-mkt', JSON.stringify(market)) } catch { /* 忽略 */ }
          onDone()
          toast(`✓ 已加入模擬：${name} ${dir === 'long' ? '做多' : '放空'} ${lots} ${market === 'tw' ? '張' : '股'} @ ${px}`, ['查看', '#/sim'])
        }}>確認{dir === 'long' ? '做多' : '放空'}</button>
      </div>
    </div>
  )
}
