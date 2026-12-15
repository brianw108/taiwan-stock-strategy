export interface Bar {
  /** YYYY-MM-DD */
  t: string
  o: number
  h: number
  l: number
  c: number
  v: number
}

/** 儲存用的精簡格式：[YYYYMMDD, 開, 高, 低, 收, 量] */
export type RawBar = [string, number, number, number, number, number]

export type Side = 'bull' | 'bear'
export type Source = 'aiba' | 'laowang'
export type Num = number | null

export interface Signal {
  /** 發生在第幾根 K 線 */
  i: number
  t: string
  id: string
  side: Side
  /** 這次訊號的具體數字說明（例如跌破哪個價位） */
  note?: string
}

export interface Level {
  kind: 'bigvol' | 'gap' | 'swing' | 'round'
  price: number
  /** 缺口的另一端 */
  price2?: number
  label: string
  role: 'support' | 'resistance'
  source: Source
}

export const MA_PERIODS = [5, 10, 20, 60, 100, 300] as const
export type MaPeriod = (typeof MA_PERIODS)[number]

export interface State {
  close: number
  chg: number
  chgPct: number
  volRatio: Num
  ma: Record<MaPeriod, Num>
  maUp: Record<MaPeriod, boolean | null>
  /** 相場：收盤在 100 日線之上？ */
  above100: boolean | null
  /** 相場：均線排列 */
  ppp: 'ppp' | 'reverse' | null
  pppDays: number
  /** 老王：季線多空（站上且上揚＝多；跌破且下彎＝空） */
  quarter: 'bull' | 'bear' | 'neutral' | null
  /** 老王：扣抵值（明天要被扣掉的那天收盤）；收盤高於扣抵值，均線明天傾向上揚 */
  deduct: Record<20 | 60, { value: number; rising: boolean } | null>
  /** 相場 9 的法則：連續收在 5 日線同一側的根數 */
  run: { dir: 'up' | 'down'; count: number } | null
  rsi: Num
  rsiBlunt: 'high' | 'low' | null
  /** 老王出場階梯與相場的防守參考價 */
  stops: { ma5: Num; ma10: Num; ma20: Num; ma60: Num; swingLow: Num; swingHigh: Num; bigVolLow: Num; bigVolHigh: Num }
}

export interface Score {
  bull: number
  bear: number
  bullReasons: string[]
  bearReasons: string[]
  /** 「正中直球」：大方向、排列、觸發訊號三者同向 */
  strike: Side | null
}

export interface Analysis {
  ma: Record<MaPeriod, Num[]>
  rsi: Num[]
  signals: Signal[]
  levels: Level[]
  state: State
  score: Score
}

export interface Params {
  /** 分歧／N大：5 日線回靠 20 日線時，兩線距離上限（佔 20 日線比例） */
  nearPct: number
  /** 四線糾結：5/10/20/60 日線最大價差上限 */
  tanglePct: number
  /** 長紅／長黑的實體幅度下限 */
  longBodyPct: number
  /** 大量 K：除了創近 40 日新高量，還要達 20 日均量幾倍 */
  bigVolMult: number
  /** 缺口最小幅度 */
  gapMinPct: number
  rsiPeriod: number
  /** 計分時回看幾根 K 線內的觸發訊號 */
  recentBars: number
}

export const DEFAULT_PARAMS: Params = {
  nearPct: 0.02,
  tanglePct: 0.035,
  longBodyPct: 0.025,
  bigVolMult: 1.5,
  gapMinPct: 0.005,
  rsiPeriod: 6,
  recentBars: 3,
}

export const toBars = (raw: RawBar[]): Bar[] =>
  raw.map(([d, o, h, l, c, v]) => ({ t: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, o, h, l, c, v }))

/**
 * 台股還原價：台股單日漲跌幅上限 10%，收盤跳動超過 10.5% 一定是除權息、減資或分割。
 * 把那天之前的價格乘上「當天開盤／前一天收盤」往前還原，均線才不會被斷層拉歪。
 * 回傳還原後的原始格式與每根 K 線的還原倍數（最後一根為 1；實際成交價 × 倍數＝還原價）。
 */
export function adjustTw(raw: RawBar[]): { raw: RawBar[]; factor: number[] } {
  const out = raw.map((x) => [...x] as RawBar)
  const factor = raw.map(() => 1)
  let f = 1
  for (let i = raw.length - 1; i > 0; i--) {
    const prev = raw[i - 1][4], cur = raw[i][4]
    if (prev > 0 && Math.abs(cur / prev - 1) > 0.105 && raw[i][1] > 0) f *= raw[i][1] / prev
    factor[i - 1] = f
    if (f !== 1) for (const k of [1, 2, 3, 4] as const) out[i - 1][k] = +(raw[i - 1][k] * f).toFixed(4)
  }
  return { raw: out, factor }
}
