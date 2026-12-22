import { fmt } from '../lib/data'
import { stats, type Position } from '../lib/paper'

/** 已經有同檔同方向的模擬部位：提示改成加碼，不再另開一筆 */
export function DupNotice({ p, price, qty }: { p: Position; price: number; qty: number }) {
  const s = stats(p)
  const unit = (n: number) => (p.market === 'tw' && n % 1000 === 0 ? `${n / 1000} 張` : `${n.toLocaleString('en-US')} 股`)
  const ok = price > 0 && qty > 0
  return (
    <div className="dup" role="status">
      <b>已經有這檔了：{p.name} {p.dir === 'long' ? '做多' : '放空'} {unit(s.qty)}，成本 {fmt(s.avg)}</b>
      <span>{ok ? `加碼後共 ${unit(s.qty + qty)}，平均成本 ${fmt((s.avg * s.qty + price * qty) / (s.qty + qty))}` : '填好價格和數量，就能加碼到原本那筆'}</span>
    </div>
  )
}
