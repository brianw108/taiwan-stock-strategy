import type { Side, Source } from './types'

export interface SignalDef {
  id: string
  name: string
  source: Source
  side: Side
  /** entry＝進場觸發；exit＝出場／警示；trend＝趨勢狀態改變 */
  kind: 'entry' | 'exit' | 'trend'
  /** 計分權重 1–3 */
  w: number
  /** 程式實際判斷的條件 */
  rule: string
  /** 出處與可信度：A＝本人／官方說法；B＝多份筆記一致；C＝本工具自訂的近似 */
  basis: 'A' | 'B' | 'C'
  note?: string
}

const d = (
  id: string, name: string, source: Source, side: Side, kind: SignalDef['kind'], w: number,
  basis: SignalDef['basis'], rule: string, note?: string,
): SignalDef => ({ id, name, source, side, kind, w, basis, rule, note })

export const CATALOG: SignalDef[] = [
  // ── 相場師朗 ───────────────────────────────────────────────
  d('kahanshin', '下半身', 'aiba', 'bull', 'entry', 3, 'A',
    '5 日線走平或上揚；紅 K 由下往上穿過 5 日線，且實體一半以上在 5 日線之上。',
    '相場式最基本的買進訊號（半分の法則）。'),
  d('kahanshin_rev', '逆下半身', 'aiba', 'bear', 'entry', 3, 'A',
    '5 日線走平或下彎；黑 K 由上往下穿過 5 日線，且實體一半以上在 5 日線之下。'),
  d('kuchibashi', '鳥嘴', 'aiba', 'bull', 'entry', 2, 'A',
    '5 日線由下往上穿越 20 日線，而且兩條線都在上揚。', '比一般黃金交叉多了「兩線同向」的條件。'),
  d('kuchibashi_rev', '逆鳥嘴', 'aiba', 'bear', 'entry', 2, 'A',
    '5 日線由上往下穿越 20 日線，而且兩條線都在下彎。'),
  d('monowakare_up', '分歧（多）', 'aiba', 'bull', 'entry', 3, 'A',
    '20 日線上揚、5 日線在其上方；5 日線連跌後回靠 20 日線（距離 ≤ 門檻）沒有死亡交叉就再度上彎。',
    '「靠近」的門檻書中沒有數字，預設 2%，可在個股頁調整。'),
  d('monowakare_down', '分歧（空）', 'aiba', 'bear', 'entry', 3, 'A',
    '20 日線下彎、5 日線在其下方；5 日線反彈靠近 20 日線沒有黃金交叉就再度下彎。'),
  d('n_dai', 'N大', 'aiba', 'bull', 'entry', 3, 'A',
    '5 日線剛上穿 20 日線（30 根內）之後的第一次「分歧（多）」。', '起漲初段的回檔買點。'),
  d('n_dai_rev', '逆N大', 'aiba', 'bear', 'entry', 3, 'A',
    '5 日線剛下穿 20 日線（30 根內）之後的第一次「分歧（空）」。'),
  d('ppp_start', 'PPP 成立', 'aiba', 'bull', 'trend', 2, 'A',
    '均線排列首次成為 5 > 20 > 60 > 100 日線（前 5 根都不是）。', '書中強調 PPP 特別適合美股。'),
  d('ppp_rev_start', '逆PPP 成立', 'aiba', 'bear', 'trend', 2, 'A',
    '均線排列首次成為 5 < 20 < 60 < 100 日線。'),
  d('ma100_up', '站上 100 日線', 'aiba', 'bull', 'trend', 2, 'A',
    '收盤由下往上穿越 100 日線。', '100 日線是本書的多空分界：之上只做多、之下只做空。'),
  d('ma100_down', '跌破 100 日線', 'aiba', 'bear', 'trend', 2, 'A', '收盤由上往下穿越 100 日線。'),
  d('rule9_up', '9 的法則（漲多）', 'aiba', 'bear', 'exit', 1, 'C',
    '連續第 9 根（及第 17 根）收在 5 日線之上。',
    '原意是「連漲約 9 根容易休息」；這裡用「連續收在 5 日線上」近似計數，僅作提醒。'),
  d('rule9_down', '9 的法則（跌深）', 'aiba', 'bull', 'exit', 1, 'C',
    '連續第 9 根（及第 17 根）收在 5 日線之下。', '跌勢可能休息，空單留意回補；不是買進訊號。'),
  d('try_fail_high', '挑戰前高失敗', 'aiba', 'bear', 'exit', 2, 'C',
    '近 3 根的高點逼近前波高點（−2.5% ～ +0.2%）卻沒有越過，今天收黑且跌回 5 日線下。',
    'トライ届かず。容許誤差為本工具自訂。'),
  d('try_fail_low', '挑戰前低不破', 'aiba', 'bull', 'entry', 2, 'C',
    '近 3 根的低點逼近前波低點卻沒有跌破，今天收紅且站回 5 日線上。'),
  d('m_top', 'M 頭（5 日線）', 'aiba', 'bear', 'exit', 2, 'C',
    '5 日線走出兩個高度相近（≤3%）的峰，收盤跌破兩峰之間的 5 日線谷底。',
    '書中是看 5 日線本身的形狀；峰谷的數值條件為本工具自訂。'),
  d('w_bottom', 'W 底（5 日線）', 'aiba', 'bull', 'entry', 2, 'C',
    '5 日線走出兩個深度相近（≤3%）的谷，收盤突破兩谷之間的 5 日線峰頂。'),

  // ── 老王 ───────────────────────────────────────────────────
  d('tangle_up', '四線糾結長紅突破', 'laowang', 'bull', 'entry', 3, 'B',
    '前一日 5/10/20/60 日線價差 ≤ 3.5%，今天長紅（實體 ≥ 2.5%）一次站上四條均線。',
    '老王的買點：先買一半；回測 10 日線不破再買另一半。'),
  d('tangle_down', '四線糾結長黑跌破', 'laowang', 'bear', 'entry', 3, 'A',
    '前一日 5/10/20/60 日線價差 ≤ 3.5%，今天長黑一次跌破四條均線。', '老王說的最佳空點；要跌破季線才有放空空間。'),
  d('three_yang', '三陽開泰', 'laowang', 'bull', 'entry', 2, 'B',
    '紅 K 一次站上 5、10、20 日線（前一日至少在其中兩條之下）。'),
  d('ma60_up', '站上季線', 'laowang', 'bull', 'trend', 2, 'A', '收盤由下往上穿越 60 日線。',
    '季線定中長期多空：站上且季線上揚＝偏多。'),
  d('ma60_down', '跌破季線', 'laowang', 'bear', 'trend', 2, 'A', '收盤由上往下穿越 60 日線。'),
  d('break_ma5', '跌破 5 日線', 'laowang', 'bear', 'exit', 1, 'A',
    '連續 5 根以上收在 5 日線之上後，首次收盤跌破。',
    '老王的分批出場第一步：先賣一半（所以買雙數張）。不破 5 日線就續抱，中間出現黑 K 也不賣。'),
  d('break_ma20', '跌破月線', 'laowang', 'bear', 'exit', 2, 'A',
    '連續 10 根以上收在 20 日線之上後，首次收盤跌破。', '分批出場第二步：剩下一半全出。'),
  d('bigvol_high', '高檔爆大量', 'laowang', 'bear', 'exit', 2, 'B',
    '成交量 ≥ 20 日均量 2 倍，且股價位於近 120 日區間的上方 20%。', '「高檔爆大量，凶多吉少」。'),
  d('bigvol_low', '低檔爆大量', 'laowang', 'bull', 'entry', 2, 'B',
    '成交量 ≥ 20 日均量 2 倍，且股價位於近 120 日區間的下方 25%。', '「低檔爆大量，否極泰來」。'),
  d('bigvol_break_low', '跌破大量 K 低點', 'laowang', 'bear', 'exit', 3, 'B',
    '收盤跌破最近一根大量紅 K（60 根內）的最低價。', '「破前低跑為先」；大量 K 低點是支撐，跌破先出場。'),
  d('bigvol_break_high', '突破大量 K 高點', 'laowang', 'bull', 'entry', 2, 'B',
    '收盤突破最近一根大量 K（60 根內）的最高價。', '大量 K 高點是壓力，突破後壓力變支撐。'),
  d('gap_up', '向上跳空缺口', 'laowang', 'bull', 'entry', 1, 'C',
    '今天最低價高於昨天最高價，缺口 ≥ 0.5%。', '缺口沒被回補前視為支撐。'),
  d('gap_down', '向下跳空缺口', 'laowang', 'bear', 'exit', 2, 'B',
    '今天最高價低於昨天最低價，缺口 ≥ 0.5%。', '下跌途中的向下跳空是賣點，缺口處成為壓力。'),
  d('gap_fill_up', '向上缺口被回補', 'laowang', 'bear', 'exit', 2, 'B',
    '60 根內的向上缺口被完全回補（最低價觸及缺口下緣）。', '下方缺口被回補才算翻空。'),
  d('gap_fill_down', '向下缺口被回補', 'laowang', 'bull', 'entry', 2, 'B',
    '60 根內的向下缺口被完全回補（最高價觸及缺口上緣）。', '上方缺口回補了才算翻多。'),
  d('break_prev_low', '跌破前低', 'laowang', 'bear', 'exit', 2, 'B',
    '收盤跌破最近一個已確認的波段低點。', '停損看支撐不看虧損百分比：破前低第一時間出場，之後可以再買回。'),
  d('break_prev_high', '突破前高', 'laowang', 'bull', 'entry', 2, 'B',
    '收盤突破最近一個已確認的波段高點。', '前高突破後由壓力變支撐。'),
  d('rsi_div_bear', 'RSI 高檔背離', 'laowang', 'bear', 'exit', 2, 'A',
    '股價波段高點創高，但 RSI 沒有跟著創高（前一高點 RSI ≥ 70）。', '相對高點的賣出警訊。'),
  d('rsi_div_bull', 'RSI 低檔背離', 'laowang', 'bull', 'entry', 2, 'A',
    '股價波段低點破底，但 RSI 沒有跟著破底（前一低點 RSI ≤ 30）。', '短線轉強。停損前若有背離，可先等反彈再出。'),
  d('rsi_blunt_high', 'RSI 高檔鈍化', 'laowang', 'bull', 'trend', 1, 'A',
    'RSI 連續 3 天大於 80。', '鈍化代表強勢續漲，不要因為指標過熱就賣；改看 5 日線。'),
  d('rsi_blunt_high_end', '高檔鈍化後破 5 日線', 'laowang', 'bear', 'exit', 2, 'A',
    '高檔鈍化結束後 10 根內首次收盤跌破 5 日線。', '鈍化行情的賣點。'),
  d('rsi_blunt_low', 'RSI 低檔鈍化', 'laowang', 'bear', 'trend', 1, 'A',
    'RSI 連續 3 天小於 20。', '弱勢續跌，不搶反彈；沒站上 5 日線前都視為續弱。'),
  d('rsi_blunt_low_end', '低檔鈍化後站上 5 日線', 'laowang', 'bull', 'entry', 2, 'A',
    '低檔鈍化結束後 10 根內首次收盤站上 5 日線。'),
]

export const DEF: Record<string, SignalDef> = Object.fromEntries(CATALOG.map((x) => [x.id, x]))
export const SOURCE_NAME: Record<Source, string> = { aiba: '相場式', laowang: '老王' }
