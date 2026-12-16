import type { ReactNode } from 'react'
import { CATALOG, SOURCE_NAME, type Source } from '../../engine'

const BASIS = { A: '本人／官方說法', B: '多份筆記一致', C: '本工具自訂近似' } as const

/** 一條規則：標題一行、說明一行，手機上比較好讀 */
function Item({ t, children }: { t: string; children: ReactNode }) {
  return <li><b>{t}</b><span>{children}</span></li>
}

function Fold({ title, sub, cls = '', children }: { title: string; sub?: string; cls?: string; children: ReactNode }) {
  return (
    <details className={`card m-fold ${cls}`}>
      <summary><h2>{title}</h2>{sub && <small className="muted">{sub}</small>}</summary>
      {children}
    </details>
  )
}

export function Method() {
  return (
    <div className="page method">
      <h1>方法論</h1>
      <p className="muted m-lead">以老王的規則為主、相場式的大方向為輔，把兩套方法寫成程式可以檢查的規則。</p>

      <section className="card m-quick">
        <h2>一分鐘看懂</h2>
        <ol className="m-steps">
          <li><b>1. 先看大方向</b><span>做多要收在 100 日線之上，而且 60、100 日線都比 10 天前高；做空反過來。不符合就不列入。</span></li>
          <li><b>2. 再等老王的進場訊號</b><span>今天收盤剛觸發，且這個方向的分數 ≥ 40、反方向 &lt; 30。KD、缺口單獨出現不算。</span></li>
          <li><b>3. ⚾ 全壘打</b><span>上面兩項都符合，均線又排成 PPP（做空：逆PPP）。其餘標「大方向同向」。</span></li>
          <li><b>4. 出場看 10 日線</b><span>收盤跌破 10 日線超過 1%，或連續 2 天跌破，就一次全出；站回再買（做空反之）。</span></li>
        </ol>
        <p className="muted m-note">台股成交量 20 日均量 ≥ 500 張才列入，排除槓桿型與反向型 ETF；台股的均線用還原除權息後的價格計算。</p>
      </section>

      <Fold title="老王（王倚隆）" sub="《老王愛說笑》・主要規則" cls="src-laowang">
        <ul className="m-list">
          <Item t="核心">「大道至簡、籌碼無極」。老王三寶：均線、缺口、型態。</Item>
          <Item t="均線">5／10／20（月線）／60（季線）。短線看 5 日線、波段看 10 日線，季線定中長期多空。</Item>
          <Item t="一條線">就是 10 日線：站上買進續抱，跌破就出，站回再買。</Item>
          <Item t="四個狀態">三陽開泰（站上 5、10、月線）→ 四海遊龍（再站上季線）；反之是三聲無奈 → 四面楚歌。都以收盤價為準。</Item>
          <Item t="買點／空點">四線糾結後長紅一次突破是買點；長黑跌破是空點，但要跌破季線才有放空空間。</Item>
          <Item t="量">高檔爆大量凶多吉少、低檔爆大量否極泰來。大量 K（創近 40 日新高量、且 ≥ 20 日均量 1.5 倍）的高點是壓力、低點是支撐；破前低跑為先。</Item>
          <Item t="KD">20 以下黃金交叉、80 以上死亡交叉，只當輔助確認。</Item>
          <Item t="紀律">停損要快、停利要慢；停損看支撐，不看虧損百分比。</Item>
        </ul>
      </Fold>

      <Fold title="相場師朗" sub="《日本股神的線圖獲利法》・輔助看大方向" cls="src-aiba">
        <ul className="m-list">
          <Item t="三大判讀關鍵">K 線、均線（5／20／60／100／300 日）、股價關卡（整數關卡與前高前低）。</Item>
          <Item t="三個訊號">PPP、下半身、分歧。</Item>
          <Item t="大方向">收盤在 100 日線之上只做多、之下只做空，再看 K 線與 5 日線找進場點。</Item>
          <Item t="出場">波段目標 1–2 週，最長 1 個月；一個月沒表現就出場。</Item>
          <Item t="部位">用「空-多」記法分批建倉，可以用反向部位避險。</Item>
        </ul>
      </Fold>

      <Fold title="資料來源與限制">
        <ul className="m-list">
          <Item t="老王">整理自「老王不只三分鐘」2026/06/22–12/11 共 57 集的 NotebookLM 摘要，加上舊報導與觀眾筆記；衝突時以 2026 影片為準。</Item>
          <Item t="相場式">整理自出版社書介、官方網站用語解說與讀者心得，不是逐頁對照書本。</Item>
          <Item t="還沒納入">籌碼面（外資、投信買賣超）、週均線、持股水位建議、盤中即時報價。</Item>
          <Item t="提醒">訊號只是把規則機械化，不代表原作者對個股的看法，也不是投資建議。</Item>
        </ul>
      </Fold>

      {(['laowang', 'aiba'] as Source[]).map((src) => (
        <Fold key={src} title={`${SOURCE_NAME[src]}訊號目錄`} sub={`${CATALOG.filter((c) => c.source === src).length} 個`}>
          <div className="catalog">
            {CATALOG.filter((c) => c.source === src).map((c) => (
              <div key={c.id} className="cat">
                <div><span className={`badge ${c.side} src-${c.source}`}>{c.name}</span><span className={`basis b${c.basis}`}>{BASIS[c.basis]}</span><span className="muted">權重 {c.w}</span></div>
                <p>{c.rule}</p>
                {c.note && <p className="muted">{c.note}</p>}
              </div>
            ))}
          </div>
        </Fold>
      ))}
    </div>
  )
}
