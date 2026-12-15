import { CATALOG, SOURCE_NAME, type Source } from '../../engine'

const BASIS = { A: '本人／官方說法', B: '多份筆記一致', C: '本工具自訂近似' } as const

export function Method() {
  return (
    <div className="page method">
      <h1>方法論</h1>
      <p className="muted">這個工具把兩套方法拆成可以用程式檢查的規則。每條規則都標了出處等級，讓你知道哪些是原典、哪些是我們為了能寫成程式而補上的數字。</p>

      <section className="card src-aiba verdict">
        <h2>相場師朗《日本股神的線圖獲利法》</h2>
        <ul>
          <li className="flat"><i /><b>三大判讀關鍵：</b>K 線、均線（5／20／60／100／300 日）、股價關卡（整數關卡與前高前低）。</li>
          <li className="flat"><i /><b>三個訊號：</b>PPP、下半身、分歧。</li>
          <li className="flat"><i /><b>五種技法：</b>波段操作、只打正中直球、PPP、分歧、M 頭與 W 底。</li>
          <li className="flat"><i /><b>大方向：</b>收盤在 100 日線之上只做多、之下只做空；再看 K 線與 5 日線的關係找進場點。</li>
          <li className="flat"><i /><b>出場：</b>波段目標 1–2 週，最長 1 個月；一個月沒表現就出場（時間停損）。</li>
          <li className="flat"><i /><b>部位：</b>用「空-多」記法分批建倉，可以用反向部位避險（練習回放頁可實際操作）。</li>
          <li className="flat"><i /><b>正中直球：</b>書中是「只在最容易漲跌的場面出手」的原則，沒有數值定義。本工具不再單獨標示，精神併入「全壘打」。</li>
        </ul>
      </section>

      <section className="card src-laowang verdict">
        <h2>老王（王倚隆）《老王愛說笑》</h2>
        <ul>
          <li className="flat"><i /><b>核心：</b>「大道至簡、籌碼無極」。老王三寶：均線、缺口、型態。</li>
          <li className="flat"><i /><b>均線：</b>5／10／20（月線）／60（季線）。短線看 5 日線、波段看 10 日線、季線定中長期多空；用扣抵值預判均線方向。</li>
          <li className="flat"><i /><b>一條線：</b>2026 影片的「一條線」就是 10 日線——站上買進續抱，跌破就出，站回再買。</li>
          <li className="flat"><i /><b>分批出場：</b>跌破 5 日線先賣一半；跌破 10 日線剩餘全出；跌破月線（三聲無奈）一定要走；跌破季線（四面楚歌）認賠不凹。</li>
          <li className="flat"><i /><b>四個狀態：</b>三陽開泰（站上 5、10、月線）→ 四海遊龍（再站上季線）；反之三聲無奈 → 四面楚歌。缺口與前低都以<b>收盤價</b>為準。</li>
          <li className="flat"><i /><b>KD：</b>20 以下黃金交叉、80 以上死亡交叉準確率高，只當輔助確認。</li>
          <li className="flat"><i /><b>買點／空點：</b>四線糾結後長紅一次突破先買一半；鏡像的長黑跌破是最佳空點，但要跌破季線才有放空空間。</li>
          <li className="flat"><i /><b>量：</b>「高檔爆大量凶多吉少、低檔爆大量否極泰來」；大量 K 高點是壓力、低點是支撐，「破前低跑為先」。</li>
          <li className="flat"><i /><b>大量 K：</b>依 2026 影片改為波段最大量：創近 40 日新高量，且至少是 20 日均量 1.5 倍。</li>
          <li className="flat"><i /><b>KD：</b>20 以下黃金交叉、80 以上死亡交叉。RSI 影片沒提，已移除。</li>
          <li className="flat"><i /><b>紀律：</b>停損要快、停利要慢；停損看支撐不看虧損百分比。</li>
        </ul>
      </section>

      <section className="card">
        <h2>進場標的與全壘打</h2>
        <ul className="plain">
          <li className="flat"><i /><b>主要看老王：</b>今天收盤觸發老王進場訊號；KD、缺口單獨出現不算，要搭配其他老王訊號。</li>
          <li className="flat"><i /><b>分數門檻：</b>該方向 ≥ 40、反方向 &lt; 30。分數＝大方向（100 日線 15、PPP 20、季線 15、5 日線 8）＋近 5 天老王訊號（越近越高）。</li>
          <li className="flat"><i /><b>過濾：</b>台股 20 日均量 ≥ 500 張；槓桿型與反向型 ETF 排除。</li>
          <li className="flat"><i /><b>⚾ 全壘打：</b>相場式大方向同向——100 日線之上且 PPP（做空：之下且逆PPP）。只有 100 日線同向標「◎ 大方向同向」。</li>
          <li className="flat"><i /><b>出場提示：</b>跌破 5 日線賣一半、跌破 10 日線全部出場（做空反之）。</li>
        </ul>
      </section>

      <section className="card">
        <h2>資料來源與限制</h2>
        <ul className="plain">
          <li>老王的規則整理自 <b>NotebookLM 對「老王不只三分鐘」2026/06/22–12/11 共 57 集的摘要</b>，再加上舊的媒體報導與觀眾筆記；兩者衝突時以 2026 影片為準。這是機器摘要、不是逐集人工對照；完整內容見 <code>docs/laowang-2026-notes.md</code>。</li>
          <li>相場式規則整理自出版社書介、相場師朗官方網站的用語解說與讀者心得，不是逐頁對照書本。</li>
          <li>籌碼面（外資、投信連續買賣超）、20／60 週均線、持股水位建議與盤中即時報價尚未納入；老王的影片沒有提到 MACD 與扣抵。</li>
          <li>台股價格為證交所與櫃買中心的原始收盤行情，<b>未做除權息還原</b>，除權息日會出現真實的跳空缺口。</li>
          <li>所有訊號只是把規則機械化，不代表原作者對個股的看法，也不是投資建議。</li>
        </ul>
      </section>

      {(['aiba', 'laowang'] as Source[]).map((src) => (
        <section key={src} className="card">
          <h2>{SOURCE_NAME[src]}訊號目錄 <small className="muted">{CATALOG.filter((c) => c.source === src).length} 個</small></h2>
          <div className="catalog">
            {CATALOG.filter((c) => c.source === src).map((c) => (
              <div key={c.id} className="cat">
                <div><span className={`badge ${c.side} src-${c.source}`}>{c.name}</span><span className={`basis b${c.basis}`}>{BASIS[c.basis]}</span><span className="muted">權重 {c.w}</span></div>
                <p>{c.rule}</p>
                {c.note && <p className="muted">{c.note}</p>}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
