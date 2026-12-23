/**
 * 盤中三時段 LINE 推播（台北時間，台股交易日）
 *   open  08:50 開盤前：今日重點標的 ＋ 持股關鍵價位（10 日線、出場線）
 *   noon  12:00 午盤：用即時報價接成今天這根 K 重算，持股是否跌破／站回 10 日線、標的是否仍符合
 *   close 13:15 收盤前：依當下價格列出該出場、可加碼、符合進場的提示
 * 美股（美東時間，夏令時間自動換算；台北約晚上 21:15～23:30）
 *   us_open 09:15 開盤前：美股持股關鍵價位 ＋ 美股今日標的
 *   us_hour 10:30 開盤後 1 小時：用 Yahoo 即時報價重算，持股是否跌破 10 日線、標的是否仍符合
 * 規則與每日收盤版相同（src/engine 的 entryCandidates、台股還原價 adjustTw）；
 * 出場：10 日線，越過超過 1% 或連續 2 天越過才算，一次全出。
 */
import { adjustTw, analyze, DEF, entryCandidates, toBars, type Analysis, type Candidate, type RawBar } from '../src/engine'
import { stats, watchKeys, type Book, type Position } from '../src/web/lib/paper'

export type Slot = 'open' | 'noon' | 'close' | 'us_open' | 'us_hour' | 'tw_auto' | 'us_auto'
export const SLOTS: Slot[] = ['open', 'noon', 'close', 'us_open', 'us_hour', 'tw_auto', 'us_auto']
export const SLOT_NAME: Record<Slot, string> = {
  open: '台股開盤前 08:50', noon: '台股午盤 12:00', close: '台股收盤前 13:15',
  us_open: '美股開盤前（美東 09:15）', us_hour: '美股開盤後 1 小時（美東 10:30）',
  tw_auto: '台股收盤 13:40 模擬交易', us_auto: '美股收盤（美東 16:10）模擬交易',
}
/** 收盤後自動執行模擬交易的時段 */
const AUTO: Slot[] = ['tw_auto', 'us_auto']
const slotMarket = (s: Slot): 'tw' | 'us' => (s.startsWith('us') ? 'us' : 'tw')
/** 盤前時段（不抓即時報價，用昨收） */
const PRE: Slot[] = ['open', 'us_open']
/** 會提示「可加碼」的時段 */
const ADD_HINT: Slot[] = ['close', 'us_hour']
/** Cron（UTC）→ 時段 */
export const CRON_SLOT: Record<string, Slot> = { '50 0 * * MON-FRI': 'open', '0 4 * * MON-FRI': 'noon', '15 5 * * MON-FRI': 'close' }
/** 免費方案排程名額有限：只用一個「每 5 分鐘」排程，依 UTC 時分決定是哪個時段（其餘時間不做事） */
export const CRON_EVERY5 = '*/5 0-5 * * MON-FRI'
const UTC_SLOT: Record<string, Slot> = { '00:50': 'open', '04:00': 'noon', '05:15': 'close', '05:40': 'tw_auto' }
export function slotAt(t: Date): Slot | undefined {
  return UTC_SLOT[`${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`]
}
/** 美股排程：UTC 13–15 點每 5 分鐘（涵蓋夏令與冬令的美東 09:15、10:30），依美東時分決定時段 */
export const CRON_US = '*/5 13-15 * * MON-FRI'
/** 美股收盤後：UTC 20–21 點每 5 分鐘（美東 16:10，夏令／冬令） */
export const CRON_US_CLOSE = '*/5 20-21 * * MON-FRI'
const ET_SLOT: Record<string, Slot> = { '09:15': 'us_open', '10:30': 'us_hour', '16:10': 'us_auto' }
function etParts(t: Date): { date: string; hm: string; wd: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
  }).formatToParts(t).map((x) => [x.type, x.value]))
  return { date: `${p.year}${p.month}${p.day}`, hm: `${p.hour}:${p.minute}`, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) }
}
export function usSlotAt(t: Date): Slot | undefined { return ET_SLOT[etParts(t).hm] }

/** 紐約證交所休市日（2026–2027；每年底要補下一年） */
const US_HOLIDAYS = new Set([
  '20260101', '20260119', '20260216', '20260403', '20260525', '20260619', '20260703', '20260907', '20261126', '20261225',
  '20270101', '20270118', '20270215', '20270326', '20270531', '20270618', '20270705', '20270906', '20271125', '20271224',
])

export const BUFFER_PCT = 0.01
const TOP = 8

/** 只用到的 KV 方法（不依賴 Cloudflare 全域型別，網站那邊的 tsc 也能檢查這個檔案） */
export interface BookKV {
  get(key: string): Promise<string | null>
  get<T>(key: string, type: 'json'): Promise<T | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
}

export interface IntradayEnv {
  BOOK: BookKV
  SITE_URL?: string
  LINE_CHANNEL_ACCESS_TOKEN?: string
  LINE_USER_ID?: string
}

export interface Quote { code: string; d: string; c: number; o: number; h: number; l: number; v: number; prev?: number; time?: string }
interface AlertItem { code: string; name: string; c: number; side: 'bull' | 'bear'; tier: string; ids: string[] }

const site = (env: IntradayEnv) => (env.SITE_URL ?? 'https://brianw108.github.io/taiwan-stock-strategy/').replace(/\/?$/, '/')

/** 台北時間的 YYYYMMDD */
export function taipeiDate(now = new Date()): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '')
}

/** Yahoo 即時報價（美股）。d 為美東日期 */
export async function usQuotes(codes: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>()
  await Promise.all(codes.map(async (code) => {
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}?interval=1d&range=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
      if (!r.ok) return
      const j = (await r.json()) as { chart?: { result?: { meta: Record<string, number>; indicators?: { quote?: { open?: number[] }[] } }[] } }
      const res = j.chart?.result?.[0]
      const m = res?.meta
      if (!m || !(m.regularMarketPrice > 0)) return
      const c = m.regularMarketPrice
      out.set(code, {
        code, d: etParts(new Date(m.regularMarketTime * 1000)).date, c, prev: m.chartPreviousClose || m.previousClose, time: etParts(new Date(m.regularMarketTime * 1000)).hm,
        o: res.indicators?.quote?.[0]?.open?.[0] || c, h: m.regularMarketDayHigh || c, l: m.regularMarketDayLow || c, v: m.regularMarketVolume || 0,
      })
    } catch { /* 單檔失敗就略過 */ }
  }))
  return out
}

const n = (s: string | undefined) => { const x = Number(s); return Number.isFinite(x) && x > 0 ? x : NaN }

/** 證交所盤中報價（上市、上櫃都問）。v 是張數，換成股數 */
/** 證交所 MIS 現價：z（最新成交）常是 "-"；改用第一個大於 0 的最佳買價／賣價（漲停時買一常是 0＝市價單），最後才用昨收 */
export interface TwQuote { code: string; name: string; t: string; time: string; o: number; h: number; l: number; c: number; prev: number; v: number }
/** 證交所連不上時的備援：Yahoo（代號.TW 上市／.TWO 上櫃），日期時間換成台北時間 */
export async function yahooTw(codes: string[], status: number): Promise<TwQuote[]> {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const one = async (sym: string) => {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=1d&range=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    const m = ((await r.json().catch(() => null)) as any)?.chart?.result?.[0]?.meta
    return m?.regularMarketPrice ? m : null
  }
  const out: TwQuote[] = []
  await Promise.all(codes.map(async (code) => {
    const m = (await one(`${code}.TW`)) ?? (await one(`${code}.TWO`))
    if (!m) return
    const p = Object.fromEntries(fmt.formatToParts(new Date(m.regularMarketTime * 1000)).map((x) => [x.type, x.value]))
    const c = m.regularMarketPrice as number
    out.push({ code, name: m.longName ?? m.shortName ?? code, t: `${p.year}${p.month}${p.day}`, time: `${p.hour}:${p.minute}:${p.second}`, o: c, h: m.regularMarketDayHigh ?? c, l: m.regularMarketDayLow ?? c, c, prev: m.chartPreviousClose ?? m.previousClose, v: Math.round((m.regularMarketVolume ?? 0) / 1000) })
  }))
  if (!out.length) throw new Error(`mis.twse HTTP ${status}`)
  return out
}

/** 證交所 MIS 現價：見下 */
export function misPrice(m: Record<string, string>): number {
  const z = Number(m.z)
  if (z > 0) return z
  const first = (s?: string) => (s ?? '').split('_').map(Number).find((v) => v > 0)
  return first(m.b) ?? first(m.a) ?? Number(m.y)
}

export async function twQuotes(codes: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>()
  for (let i = 0; i < codes.length; i += 40) {
    const ex = codes.slice(i, i + 40).flatMap((c) => [`tse_${c}.tw`, `otc_${c}.tw`]).join('|')
    const r = await fetch(`https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${Date.now()}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://mis.twse.com.tw/stock/index.jsp' },
    })
    if (!r.ok) continue
    const d = (await r.json()) as { msgArray?: Record<string, string>[] }
    for (const m of d.msgArray ?? []) {
      const c = misPrice(m)
      if (!Number.isFinite(c)) continue
      out.set(m.c, { code: m.c, d: m.d, c, o: n(m.o) || c, h: n(m.h) || c, l: n(m.l) || c, v: (Number(m.v) || 0) * 1000, prev: n(m.y) || undefined, time: m.t })
    }
  }
  // 證交所沒回來的代號改用 Yahoo（張→股）
  const miss = codes.filter((c) => !out.has(c))
  if (miss.length) {
    const ys = await yahooTw(miss, 0).catch(() => [] as TwQuote[])
    for (const y of ys) out.set(y.code, { code: y.code, d: y.t, c: y.c, o: y.o, h: y.h, l: y.l, v: y.v * 1000, prev: y.prev, time: y.time })
  }
  return out
}

/** 台股休市日（證交所 OpenAPI，民國年日期）。抓不到就當作有開盤 */
export async function isTwHoliday(date: string): Promise<boolean> {
  try {
    const r = await fetch('https://openapi.twse.com.tw/v1/holidaySchedule/holidaySchedule')
    if (!r.ok) return false
    const list = (await r.json()) as { Date?: string; Name?: string }[]
    const roc = `${Number(date.slice(0, 4)) - 1911}${date.slice(4)}`
    // 「開始交易日」「最後交易日」之類只是公告，不是休市
    return list.some((x) => x.Date === roc && !/交易日/.test(x.Name ?? ''))
  } catch { return false }
}

async function loadRaw(env: IntradayEnv, market: 'tw' | 'us', code: string): Promise<{ name: string; raw: RawBar[] } | null> {
  const r = await fetch(`${site(env)}data/${market}/${encodeURIComponent(code)}.json`, { cf: { cacheTtl: 600 } } as RequestInit)
  // 美股清單以外的代號（例如 RBLX）網站沒有每日檔，改向 Yahoo 當場抓，跟網站自選頁看到的一樣
  if (!r.ok) return market === 'us' ? yahooUsDaily(code).then((x) => x && { name: x.name, raw: x.bars }).catch(() => null) : null
  const j = (await r.json()) as { name: string; bars: RawBar[] }
  return { name: j.name, raw: j.bars }
}

/** 向 Yahoo 抓美股 2 年日線，格式同網站的 data/us/<代號>.json */
export async function yahooUsDaily(code: string): Promise<{ code: string; name: string; mkt: string; bars: RawBar[] } | null> {
  const r = await fetch(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}?range=2y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  const j = (await r.json().catch(() => null)) as any
  const x = j?.chart?.result?.[0]
  if (!x?.timestamp) return null
  const q = x.indicators.quote[0]
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: x.meta.exchangeTimezoneName ?? 'America/New_York' })
  const rd = (v: number) => Math.round(v * 100) / 100
  const bars: RawBar[] = []
  x.timestamp.forEach((ts: number, i: number) => {
    const o = q.open[i], hi = q.high[i], l = q.low[i], c = q.close[i]
    if (o == null || hi == null || l == null || c == null) return
    bars.push([fmt.format(new Date(ts * 1000)).replace(/-/g, ''), rd(o), rd(hi), rd(l), rd(c), q.volume[i] ?? 0])
  })
  return { code, name: x.meta.longName ?? x.meta.shortName ?? code, mkt: x.meta.fullExchangeName ?? 'US', bars }
}

/** 把盤中報價接成今天這根 K（同一天就覆蓋），台股做還原價後分析 */
export function analyzeWithLive(market: 'tw' | 'us', raw: RawBar[], q?: Quote): { a: Analysis; closes: number[]; live: boolean } {
  let rows = raw
  let live = false
  if (q && q.d) {
    const bar: RawBar = [q.d, q.o, q.h, q.l, q.c, q.v]
    const last = raw[raw.length - 1]
    if (last && last[0] === q.d) rows = [...raw.slice(0, -1), bar]
    else if (!last || last[0] < q.d) rows = [...raw, bar]
    live = true
  }
  const bars = toBars(market === 'tw' ? adjustTw(rows).raw : rows)
  return { a: analyze(bars), closes: bars.map((b) => b.c), live }
}

export interface ExitCheck { line: number | null; out: boolean; breach: boolean; text: string }

/**
 * 10 日線出場（一次全出）：做多收盤低於 10 日線超過 1%，或連 2 天低於 10 日線；做空鏡像。
 * 回傳出場線（10 日線 × 0.99／1.01）與目前狀態。
 */
export function exitCheck(a: Analysis, closes: number[], dir: 'long' | 'short'): ExitCheck {
  const L = a.ma[10].length - 1
  const m = a.ma[10][L], mPrev = a.ma[10][L - 1]
  const c = a.state.close
  if (m == null) return { line: null, out: false, breach: false, text: '資料不足' }
  const long = dir === 'long'
  const line = long ? m * (1 - BUFFER_PCT) : m * (1 + BUFFER_PCT)
  const breach = long ? c < m : c > m
  const deep = long ? c < line : c > line
  const prevC = closes.length > 1 ? closes[closes.length - 2] : null
  const prevBreach = mPrev != null && prevC != null && (long ? prevC < mPrev : prevC > mPrev)
  const out = deep || (breach && prevBreach)
  const word = long ? (breach ? '跌破' : '站在') : (breach ? '站上' : '壓在')
  const text = out
    ? `⛔ ${word} 10 日線 ${f(m)}${deep ? `（越過 1% 出場線 ${f(line)}）` : '（連 2 天）'}：依規則${long ? '全部出場' : '全部回補'}`
    : breach
      ? `⚠ ${word} 10 日線 ${f(m)}，未達出場（出場線 ${f(line)}，或明天仍${long ? '在下' : '在上'}）`
      : `✓ ${word} 10 日線 ${f(m)} ${long ? '之上' : '之下'}，出場線 ${f(line)}`
  return { line, out, breach, text }
}

/** 某市場的有效自選代號（排除軟刪除，新加入的在前） */
export function watchCodes(book: Book | null | undefined, mkt: 'tw' | 'us'): string[] {
  if (!book) return []
  return watchKeys(book).filter((k) => k.startsWith(`${mkt}:`)).map((k) => k.slice(mkt.length + 1)).filter(Boolean)
}

/** 自選一檔分析後的結果（不碰網路，方便測試） */
export interface WatchRow { code: string; name: string; c: number; prev?: number; m10: number | null; cands: Candidate[]; exit?: { side: 'bull' | 'bear'; from: string; price: number; text: string } }

/**
 * 自選命中進場訊號的列：有候選才列，每個方向一列；
 * 帳本裡同市場同代號同方向有未平倉（真實或模擬）→ 標「已持有，規則可加碼」，反方向 →「目前持有反向部位」。
 */
export function watchSignalLines(rows: WatchRow[], book: Book | null | undefined, mkt: 'tw' | 'us', priceWord = '收盤'): string[] {
  const open = (book?.positions ?? []).filter((p) => !p.deleted && p.market === mkt && Array.isArray(p.fills) && p.fills.length && stats(p).open)
  const out: string[] = []
  for (const r of rows) {
    for (const c of r.cands) {
      const dir = c.side === 'bull' ? 'long' : 'short'
      const mine = open.filter((p) => p.code === r.code)
      const hold = mine.some((p) => p.dir === dir) ? '（已持有，規則可加碼）' : mine.length ? '（目前持有反向部位）' : ''
      const names = c.ids.map((id) => DEF[id]?.name ?? id).join('、')
      const exit = r.m10 != null ? (c.side === 'bull' ? r.m10 * (1 - BUFFER_PCT) : r.m10 * (1 + BUFFER_PCT)) : null
      out.push([
        `・${r.code} ${r.name}［${c.side === 'bull' ? '做多' : '做空'}］${priceWord} ${fc(r.c)}${r.prev ? `（${dayChange(r.c, r.prev)}）` : ''}${c.tier === 'homerun' ? '⚾ 全壘打' : ''}${hold}`,
        `   ${names}${r.m10 != null ? `｜10 日線 ${fc(r.m10)}｜出場線 ${fc(exit!)}` : ''}`,
      ].join('\n'))
    }
  }
  return out
}

/** 已通知過進場、還沒退場的自選（KV 鍵 watchsig），用來判斷何時該通知退場 */
export type WatchState = Record<string, { side: 'bull' | 'bear'; date: string; price: number }>
const WATCH_STATE = 'watchsig'

/** 自選退場：規則同持股（越過 10 日線 1% 或連兩天越過）；進場當天的越線不算第一天，與網站的規則回放一致 */
export function watchExit(a: Analysis, closes: number[], st: WatchState[string], prevDate: string | undefined): string | null {
  const dir = st.side === 'bull' ? 'long' : 'short'
  const ex = exitCheck(a, closes, dir)
  if (!ex.out || ex.line == null) return null
  const deep = dir === 'long' ? a.state.close < ex.line : a.state.close > ex.line
  return deep || prevDate !== st.date ? ex.text : null
}

/** 自選退場的列 */
export function watchExitLines(rows: WatchRow[], priceWord = '收盤'): string[] {
  return rows.flatMap((r) => {
    const e = r.exit
    if (!e) return []
    const ret = e.side === 'bull' ? pct(r.c, e.price) : pct(2 * e.price - r.c, e.price)
    return [[
      `・${r.code} ${r.name}［${e.side === 'bull' ? '做多' : '做空'}］${priceWord} ${fc(r.c)}${r.prev ? `（${dayChange(r.c, r.prev)}）` : ''}`,
      `   ${e.text}`,
      `   ${e.from.slice(4, 6)}/${e.from.slice(6)} 通知進場 ${fc(e.price)} → 現在 ${ret}`,
    ].join('\n')]
  })
}

/** 收盤後更新狀態：退場的移除、沒持有又出現訊號的記下來、已不在自選的清掉 */
export function nextWatchState(st: WatchState, rows: WatchRow[], mkt: 'tw' | 'us', all: string[], date: string): WatchState {
  const out: WatchState = {}
  for (const [k, v] of Object.entries(st)) if (!k.startsWith(`${mkt}:`) || all.includes(k.slice(mkt.length + 1))) out[k] = v
  for (const r of rows) {
    const k = `${mkt}:${r.code}`
    if (r.exit) delete out[k]
    else if (!out[k] && r.cands.length) out[k] = { side: r.cands[0].side, date, price: r.c }
  }
  return out
}

/** 抓自選的報價與日線並算出命中列（進場或退場）；讀不到資料的代號放進 failed，不默默略過 */
async function scanWatch(mkt: 'tw' | 'us', codes: string[], date: string, qs: Map<string, Quote>, get: (m: 'tw' | 'us', c: string) => Promise<{ name: string; raw: RawBar[] } | null>, st: WatchState): Promise<{ rows: WatchRow[]; failed: string[] }> {
  const rows: WatchRow[] = []
  const failed: string[] = []
  for (const code of codes) {
    const q = qs.get(code)
    if (!q) { failed.push(code); continue }
    if (q.d !== date) continue
    const d = await get(mkt, code)
    if (!d) { failed.push(code); continue }
    const { a, closes } = analyzeWithLive(mkt, d.raw, q)
    const cands = entryCandidates(a)
    const held = st[`${mkt}:${code}`]
    const text = held && held.date !== date ? watchExit(a, closes, held, d.raw.filter((b) => b[0] < date).pop()?.[0]) : null
    const exit = held && text ? { side: held.side, from: held.date, price: held.price, text } : undefined
    if (!cands.length && !exit) continue
    rows.push({ code, name: d.name, c: q.c, prev: q.prev, m10: a.ma[10][a.ma[10].length - 1] ?? null, cands, exit })
  }
  return { rows, failed }
}

/** 每檔之間插一個空行，LINE 上比較好讀（標題與第一檔之間、最後一檔之後不加） */
export const spaced = (rows: string[]): string[] => rows.flatMap((r, i) => (i ? ['', r] : [r]))

/** 自選截斷時的附註 */
const skippedNote = (k: number) => (k > 0 ? [`（另有 ${k} 檔自選未檢查：單次請求額度不足）`] : [])
const failedNote = (codes: string[]) => (codes.length ? [`（讀不到資料、這次沒檢查：${codes.join('、')}）`] : [])

/**
 * 收盤後自選進場／退場通知（tw_auto／us_auto，接在結算之後）：都沒命中就回傳 null。
 * 額度：先扣掉結算已用的請求（模擬部位＋持股各要報價與日線），剩下的才給自選。
 */
export async function watchClose(env: IntradayEnv, slot: Slot, date: string, after?: Book | null): Promise<{ text: string | null; state: WatchState } | null> {
  const mkt = slotMarket(slot)
  // 用自動交易之後的帳本判斷「已持有」（dry-run 時帳本沒寫回，不能重讀 KV）
  const book = after ?? (await env.BOOK.get<Book>('book', 'json'))
  const all = watchCodes(book, mkt)
  if (!all.length) return null
  const ps = (book?.positions ?? []).filter((p) => !p.deleted && p.market === mkt && Array.isArray(p.fills) && p.fills.length)
  const sims = ps.filter((p) => !p.real && stats(p).open).length
  const held = new Set(ps.filter((p) => stats(p).open || p.fills.some((x) => x.t === date)).map((p) => p.code)).size
  // 台股報價一批一次、日線一檔一次；美股報價與日線各一檔一次。另留假日查詢、LINE 與證交所失敗改 Yahoo 的餘裕
  // 美股清單以外的代號要多問一次 Yahoo，所以美股自選每檔以 3 次計
  const per = mkt === 'us' ? 3 : 1
  const used = mkt === 'us' ? 2 * (sims + held) : 2 + sims + held
  const room = Math.max(0, Math.floor((40 - used - 6) / per))
  const codes = all.slice(0, room)
  const quotes = !codes.length ? new Map<string, Quote>() : mkt === 'tw' ? await twQuotes(codes) : await usQuotes(codes)
  const before = (await env.BOOK.get<WatchState>(WATCH_STATE, 'json')) ?? {}
  const { rows, failed } = await scanWatch(mkt, codes, date, quotes, (m, c) => loadRaw(env, m, c), before)
  const state = nextWatchState(before, rows, mkt, all, date)
  const outs = watchExitLines(rows)
  const hits = watchSignalLines(rows, book, mkt, '收盤')
  const skipped = all.length - codes.length
  if (!hits.length && !outs.length && !skipped && !failed.length) return { text: null, state }
  const text = [`⭐ 好球帶｜${mkt === 'tw' ? '台股' : '美股'}自選通知（${date.slice(4, 6)}/${date.slice(6)}）`,
    ...(hits.length ? ['', '🟢【可以進場】', ...spaced(hits)] : []), ...(outs.length ? ['', '🔴【該退場】', ...spaced(outs)] : []),
    ...(hits.length || outs.length ? [] : ['', '（已檢查的自選今天沒有進場或退場訊號）']), ...skippedNote(skipped), ...failedNote(failed),
    '', '規則上以收盤價進出場；規則提示，非投資建議'].join('\n')
  return { text, state }
}

const fc = (x: number) => (x >= 100 ? x.toLocaleString('en-US', { maximumFractionDigits: 1 }) : x.toFixed(2).replace(/\.?0+$/, ''))

/**
 * 盤中推播的持股列（真實與模擬共用）：
 * ・［模擬］MPWR Monolithic Power［多］1504.3（今日 -35.7／-2.3%）
 *    10 股，成本 1540｜未實現 -357（-2.3%）
 *    🟢【續抱】守 10 日線出場線 1370.3
 * prev＝昨收（盤前時段沒有即時報價就不列今日）；detail＝越過 10 日線時的說明
 */
export function holdRow(p: Position, name: string, price: number, prev: number | undefined, verdict: string, detail = '', tail = '', pre = false): string {
  const s = stats(p)
  const long = p.dir === 'long'
  const amt = (long ? 1 : -1) * (price - s.avg) * s.qty
  const today = prev != null && Number.isFinite(prev) && prev > 0 ? `（今日 ${dayChange(price, prev)}）` : pre ? '（昨收）' : ''
  return [
    `・${p.real ? '' : '［模擬］'}${p.code} ${name}［${long ? '多' : '空'}］${f(price)}${today}`,
    `   ${s.qty.toLocaleString('en-US')} 股，成本 ${f(s.avg)}｜未實現 ${money(amt)}（${long ? pct(price, s.avg) : pct(s.avg, price)}）`,
    `   ${verdict}`,
    ...(detail ? [`   ${detail}`] : []),
  ].join('\n') + tail
}

/** 今日漲跌：點數（小數位跟收盤價／昨收顯示一致）＋百分比，例如「+1.15／+4.9%」 */
export function dayChange(c: number, prev: number): string {
  // 收盤剛好整數時（例如 45）小數會被省略，改看昨收的小數位
  const places = (x: number) => (f(x).split('.')[1] ?? '').length
  const dec = Math.max(places(c), places(prev))
  const d = Number((c - prev).toFixed(dec))
  return `${d > 0 ? '+' : d < 0 ? '-' : '+'}${Math.abs(d).toFixed(dec)}／${pct(c, prev)}`
}

const f = (x: number) => (x >= 100 ? x.toFixed(1) : x.toFixed(2)).replace(/\.0+$/, '')
const pct = (a: number, b: number) => `${a >= b ? '+' : ''}${(((a - b) / b) * 100).toFixed(1)}%`

/** 組出某時段的訊息：第 1 則專門是真實持股，第 2 則是模擬部位與標的；都沒內容時回傳空陣列 */
export async function buildMessages(env: IntradayEnv, slot: Slot, date: string): Promise<string[]> {
  const book = await env.BOOK.get<Book>('book', 'json')
  const positions: Position[] = (book?.positions ?? []).filter((p) => !p.deleted && Array.isArray(p.fills) && stats(p).open)
  const mkt = slotMarket(slot)
  const pre = PRE.includes(slot)
  const mine = positions.filter((p) => p.market === mkt)

  const ar = await fetch(`${site(env)}data/alerts.json`, { cf: { cacheTtl: 300 } } as RequestInit)
  type Side = { date: string; long: AlertItem[]; short: AlertItem[] } | null
  const alerts = ar.ok ? ((await ar.json()) as { tw?: Side; us?: Side })[mkt] : undefined
  const picks = alerts ? [...alerts.long, ...alerts.short].sort((x, y) => Number(y.tier === 'homerun') - Number(x.tier === 'homerun')).slice(0, TOP) : []

  // 盤中新全壘打：只在盤中時段檢查前一晚算好的「差一步全壘打」名單
  type Near = { code: string; name: string; side: 'bull' | 'bear'; score: number; c: number }
  let nearList: Near[] = []
  const watchAll = ADD_HINT.includes(slot) ? watchCodes(book, mkt) : []
  let watchList: string[] = []
  let watchSkipped = 0
  if (!pre) {
    const nr = await fetch(`${site(env)}data/near.json`, { cf: { cacheTtl: 300 } } as RequestInit).catch(() => null)
    const all = nr?.ok ? ((await nr.json().catch(() => null)) as { tw?: Near[]; us?: Near[] } | null)?.[mkt] ?? [] : []
    const picked = new Set(picks.map((x) => x.code))
    // 免費方案每次執行最多 50 個外部請求：持股＋標的每檔要抓報價（美股一檔一次）與日線，剩下的額度才給候選名單
    const base = new Set([...mine.map((p) => p.code), ...picks.map((x) => x.code)]).size
    const per = mkt === 'us' ? 2 : 1
    let room = Math.max(0, Math.floor((40 - base * per - 6) / per))
    // 自選（台股收盤前、美股開盤後 1 小時）優先於候選名單
    if (ADD_HINT.includes(slot)) {
      const have = new Set([...mine.map((p) => p.code), ...picks.map((x) => x.code)])
      const extra = watchAll.filter((c) => !have.has(c))
      // 美股自選每檔以 3 次請求計（清單外的代號要多問一次 Yahoo），其他以 per 計
      const cost = mkt === 'us' ? 1.5 : 1
      const take = Math.min(extra.length, Math.floor(room / cost))
      watchList = [...watchAll.filter((c) => have.has(c)), ...extra.slice(0, take)]
      watchSkipped = extra.length - take
      room = Math.max(0, Math.floor(room - take * cost))
    }
    nearList = all.filter((x) => !picked.has(x.code) && !watchList.includes(x.code)).slice(0, Math.min(15, room))
  }
  const codes = [...new Set([...mine.map((p) => p.code), ...picks.map((x) => x.code), ...watchList, ...nearList.map((x) => x.code)])]
  const quotes = pre ? new Map<string, Quote>() : mkt === 'tw' ? await twQuotes(codes) : await usQuotes(codes)
  // 盤中抓到的報價日期不是今天＝今天沒開盤
  if (!pre && codes.length && ![...quotes.values()].some((q) => q.d === date)) return []

  const cache = new Map<string, { name: string; raw: RawBar[] } | null>()
  const get = async (m: 'tw' | 'us', c: string) => {
    const k = `${m}:${c}`
    if (!cache.has(k)) cache.set(k, await loadRaw(env, m, c))
    return cache.get(k)!
  }

  const head = `${SLOT_NAME[slot]}（${date.slice(4, 6)}/${date.slice(6)}）`
  const lines: string[] = [`📈 好球帶｜${head}`]

  // 持股：真實持股（台股＋美股，每個時段都列）另成一則；模擬部位放第二則
  const hold: string[] = []
  const real: string[] = []
  const realPnl: Record<'tw' | 'us', number> = { tw: 0, us: 0 }
  for (const p of mine) {
    const d = await get(p.market, p.code)
    if (!d) continue
    const q = quotes.get(p.code)
    const { a, closes } = analyzeWithLive(p.market, d.raw, q && q.d === date ? q : undefined)
    const s = stats(p)
    const ex = exitCheck(a, closes, p.dir)
    const price = a.state.close
    let tail = ''
    if (ADD_HINT.includes(slot) && !ex.out) {
      const again = entryCandidates(a).find((c) => c.side === (p.dir === 'long' ? 'bull' : 'bear'))
      if (again) tail = `\n   ➕ 又出現同向進場訊號${again.tier === 'homerun' ? '（全壘打）' : ''}：可考慮加碼`
    }
    // 明確的操作結論（建議規則：一次全出、不減碼）：🔴 出場 🟡 留意 🔵 加碼 🟢 續抱（LINE 純文字不能加粗，用圓點＋【動作】）
    const verdict = ex.out ? `🔴【${p.dir === 'long' ? '出場' : '回補'}】破 10 日線出場線`
      : ex.breach ? `🟡【留意】越過 10 日線但未達出場線，明天收盤仍${p.dir === 'long' ? '在 10 日線下' : '在 10 日線上'}就全出`
      : tail ? '🔵【可加碼】又出現同向進場訊號'
      : `🟢【續抱】守 10 日線出場線 ${ex.line != null ? f(ex.line) : '—'}`
    const live = q && q.d === date ? q : undefined
    const row = holdRow(p, p.name || d.name, price, live?.prev, verdict, ex.out || ex.breach ? ex.text : '', tail, pre)
    if (p.real) {
      realPnl[p.market] += (p.dir === 'long' ? 1 : -1) * (price - s.avg) * s.qty
      real.push(row)
    } else hold.push(row)
  }
  if (hold.length) lines.push('', pre ? '【模擬部位關鍵價位】' : '【模擬部位】', ...spaced(hold))

  // 標的
  const tgt: string[] = []
  for (const x of picks) {
    const star = x.tier === 'homerun' ? '⚾ ' : ''
    const side = x.side === 'bull' ? '多' : '空'
    if (pre) {
      tgt.push(`・${star}${x.code} ${x.name}［${side}］昨收 ${f(x.c)}`)
      continue
    }
    const d = await get(mkt, x.code)
    const q = quotes.get(x.code)
    if (!d || !q || q.d !== date) continue
    const { a } = analyzeWithLive(mkt, d.raw, q)
    const still = entryCandidates(a).find((c) => c.side === x.side)
    const m10 = a.ma[10][a.ma[10].length - 1]
    const mark = still ? (still.tier === 'homerun' ? '✅⚾ 仍符合（全壘打）' : '✅ 仍符合') : '✕ 已不符合'
    tgt.push(`・${star}${x.code} ${x.name}［${side}］${f(q.c)}（${pct(q.c, q.prev ?? x.c)}）${mark}${m10 != null ? `，10 日線 ${f(m10)}` : ''}`)
  }
  if (tgt.length) lines.push('', ADD_HINT.includes(slot) ? '【符合進場（以目前價格）】' : '【今日重點標的】', ...spaced(tgt))

  // ⚡ 盤中新全壘打：昨晚只差老王進場訊號的標的，以目前價格重算後出現訊號且仍是全壘打
  const fresh: string[] = []
  for (const x of nearList) {
    const q = quotes.get(x.code)
    if (!q || q.d !== date) continue
    const d = await get(mkt, x.code)
    if (!d) continue
    const { a } = analyzeWithLive(mkt, d.raw, q)
    const hit = entryCandidates(a).find((c) => c.side === x.side && c.tier === 'homerun')
    if (!hit) continue
    const m10 = a.ma[10][a.ma[10].length - 1]
    const names = hit.ids.map((id) => DEF[id]?.name ?? id).join('、')
    fresh.push(`・⚾ ${x.code} ${x.name}［${x.side === 'bull' ? '多' : '空'}］${f(q.c)}（${pct(q.c, q.prev ?? x.c)}）\n   ${names}${m10 != null ? `，10 日線 ${f(m10)}` : ''}`)
  }
  if (fresh.length) lines.push('', '⚡【盤中新全壘打】（昨天還不是，以目前價格算出；收盤前可能變化）', ...spaced(fresh))

  // ⭐ 自選：以目前價格會出現進场訊號
  const wst = watchList.length ? (await env.BOOK.get<WatchState>(WATCH_STATE, 'json')) ?? {} : {}
  const { rows: wrows, failed } = watchList.length ? await scanWatch(mkt, watchList, date, quotes, get, wst) : { rows: [], failed: [] }
  const star = watchSignalLines(wrows, book, mkt, '目前')
  const leave = watchExitLines(wrows, '目前')
  if (star.length) lines.push('', '⭐🟢【自選：現在符合進場】（以目前價格算，收盤前可能變化）', ...spaced(star))
  if (leave.length) lines.push('', '⭐🔴【自選：現在符合退場】（以目前價格算，收盤前可能變化）', ...spaced(leave))
  const notes = [...skippedNote(watchSkipped), ...failedNote(failed)]
  if (notes.length) lines.push('', ...notes)

  const out: string[] = []
  if (real.length) {
    const v = realPnl[mkt]
    const sum = `${v >= 0 ? '+' : ''}${Math.round(v).toLocaleString('en-US')} ${mkt === 'us' ? '美元' : '元'}`
    out.push([`💼 我的${mkt === 'us' ? '美股' : '台股'}真實持股｜${head}`, '', ...spaced(real), '', `未實現合計：${sum}`, '', '規則提示，非投資建議'].join('\n'))
  }
  if (hold.length || tgt.length || fresh.length || star.length || leave.length) {
    lines.push('', `${site(env)}`, '規則提示，非投資建議')
    out.push(lines.join('\n'))
  }
  return out
}

/** 模擬交易每個部位最多加碼幾次 */
export const MAX_ADDS = 3

/**
 * 收盤後自動執行模擬交易（只動模擬部位，真實持股不碰）：
 *   出場：10 日線越過超過 1% 或連 2 天越過 → 以收盤價全部出場
 *   加碼：沒出場、今天又出現同方向進場訊號 → 以收盤價加碼一單位（＝最初進場股數），一天最多一次、每筆最多 3 次
 * 會把結果寫回雲端帳本（updatedAt 更新，各裝置同步時會拿到），並回傳通知訊息。
 */
export interface AutoResult { book: Book | null; notes: Map<string, string> }
export async function autoTrade(env: IntradayEnv, slot: Slot, date: string, dry: boolean): Promise<AutoResult> {
  const mkt = slotMarket(slot)
  const book = await env.BOOK.get<Book>('book', 'json')
  const empty = { book, notes: new Map<string, string>() }
  if (!book) return empty
  const sims = book.positions.filter((p) => !p.deleted && !p.real && p.market === mkt && Array.isArray(p.fills) && stats(p).open)
  if (!sims.length) return empty
  const quotes = mkt === 'tw' ? await twQuotes(sims.map((p) => p.code)) : await usQuotes(sims.map((p) => p.code))
  if (![...quotes.values()].some((q) => q.d === date)) return empty
  const now = new Date().toISOString()
  const notes = new Map<string, string>()
  const changed = new Map<string, Position>()
  for (const p of sims) {
    const q = quotes.get(p.code)
    const d = await loadRaw(env, mkt, p.code)
    if (!q || q.d !== date || !d) continue
    const { a, closes } = analyzeWithLive(mkt, d.raw, q)
    const s = stats(p)
    const long = p.dir === 'long'
    const ex = exitCheck(a, closes, p.dir)
    // 進場當天不自動出場：從隔天收盤才開始檢查（手動加入時已在出場線另一側，也給它一天）
    if (ex.out && p.fills[0]?.t !== date) {
      const pnl = (long ? 1 : -1) * (q.c - s.avg) * s.qty
      changed.set(p.id, { ...p, updatedAt: now, fills: [...p.fills, { t: date, kind: 'close', price: q.c, qty: s.qty, reason: `自動：${ex.text.replace(/^⛔ /, '')}` }] })
      notes.set(p.id, `🤖 自動${long ? '出場' : '回補'}：以 ${f(q.c)} ${long ? '全部出場' : '全部回補'} ${s.qty.toLocaleString('en-US')} 股（成本 ${f(s.avg)}，約 ${pnl >= 0 ? '+' : ''}${Math.round(pnl).toLocaleString('en-US')}${mkt === 'us' ? ' 美元' : ' 元'}，未扣成本）`)
      continue
    }
    const adds = p.fills.filter((x) => x.kind === 'add')
    if (adds.length >= MAX_ADDS || p.fills.some((x) => x.t === date && x.kind !== 'close')) continue
    const again = entryCandidates(a).find((c) => c.side === (long ? 'bull' : 'bear'))
    if (!again) continue
    const unit = p.fills.find((x) => x.kind === 'open')?.qty ?? s.qty
    changed.set(p.id, { ...p, updatedAt: now, fills: [...p.fills, { t: date, kind: 'add', price: q.c, qty: unit, reason: `自動加碼：又出現同向進場訊號${again.tier === 'homerun' ? '（全壘打）' : ''}` }] })
    notes.set(p.id, `🤖 自動加碼：以 ${f(q.c)} 加碼 ${unit.toLocaleString('en-US')} 股（第 ${adds.length + 1} 次，${again.tier === 'homerun' ? '全壘打' : '進場訊號'}），停損守 10 日線出場線 ${ex.line != null ? f(ex.line) : '—'}`)
  }
  if (!changed.size) return { book, notes }
  const next = applyChanges(book, changed, now)
  if (!dry) await env.BOOK.put('book', JSON.stringify(next))
  return { book: next, notes }
}

/** 把自動交易改過的部位寫回帳本；帳本的其他欄位（例如自選清單 watch）原樣保留 */
export function applyChanges(book: Book, changed: Map<string, Position>, now: string): Book {
  return { ...book, positions: book.positions.map((p) => changed.get(p.id) ?? p), updatedAt: now }
}

/** 某段（真實／模擬）目前沒有持股、今天也沒平倉時的合計列 */
export function noHoldingLine(label: string, cum: number, mkt: 'tw' | 'us'): string {
  return `${label}：目前無持股｜累計已實現 ${money(cum, mkt)}（${mkt === 'us' ? '美元' : '元'}）`
}

/** 某部位今天實現的損益（已扣手續費與稅）：全部成交的已實現 − 今天以前成交的已實現 */
export function realizedToday(p: Position, date: string): number {
  return stats(p).realized - stats({ ...p, fills: p.fills.filter((x) => x.t < date) }).realized
}

/** 今日損益：今天以前就持有的股數用（收盤 − 昨收），今天進場／加碼的用（收盤 − 成交價）；做空反向 */
export function todayPnl(p: Position, date: string, close: number, prev: number | undefined): number {
  const sg = p.dir === 'long' ? 1 : -1
  const before = stats({ ...p, fills: p.fills.filter((x) => x.t < date) }).qty
  const held = Math.min(before, stats(p).qty)
  let v = prev != null && Number.isFinite(prev) ? sg * (close - prev) * held : 0
  for (const x of p.fills) if (x.t === date && (x.kind === 'open' || x.kind === 'add')) v += sg * (close - x.price) * x.qty
  return v
}

const money = (v: number, _mkt?: 'tw' | 'us') => `${v >= 0 ? '+' : '-'}${Math.abs(Math.round(v)).toLocaleString('en-US')}`

/** 收盤結算每檔開頭：代號、名稱、方向（做多／做空都標） */
export const settleTag = (p: Position): string => `${p.code} ${p.name}［${p.dir === 'long' ? '做多' : '做空'}］`

/**
 * 收盤結算（tw_auto 13:40、us_auto 美東 16:10）：先跑模擬自動出場／加碼，再一定發一則結算，
 * 列真實持股與模擬部位的收盤價、今日損益、未實現、今日已實現、累計已實現；自動交易結果併在該部位底下。
 */
export async function settle(env: IntradayEnv, slot: Slot, date: string, dry: boolean): Promise<string[] & { book?: Book | null }> {
  const mkt = slotMarket(slot)
  const unit = mkt === 'us' ? '美元' : '元'
  const { book, notes } = await autoTrade(env, slot, date, dry)
  const ret = (m: string[]) => Object.assign(m, { book })
  if (!book) return ret([])
  const all = book.positions.filter((p) => !p.deleted && p.market === mkt && Array.isArray(p.fills) && p.fills.length)
  const show = all.filter((p) => stats(p).open || p.fills.some((x) => x.t === date && (x.kind === 'close' || x.kind === 'reduce')))
  const cumOf = (real: boolean) => all.filter((x) => !!x.real === real).reduce((t, x) => t + stats(x).realized, 0)
  // 沒有持股也沒有今天平倉，但有累計已實現時，仍發一則只有合計列的結算
  if (!show.length && Math.round(cumOf(true)) === 0 && Math.round(cumOf(false)) === 0) return ret([])
  const codes = [...new Set(show.map((p) => p.code))]
  const quotes = !codes.length ? new Map<string, Quote>() : mkt === 'tw' ? await twQuotes(codes) : await usQuotes(codes)
  if (codes.length && ![...quotes.values()].some((q) => q.d === date)) return ret([])
  const early = [...quotes.values()].filter((q) => q.d === date && q.time && q.time.slice(0, 5) < (mkt === 'tw' ? '13:30' : '16:00')).map((q) => q.time!.slice(0, 5)).sort()[0]

  const section = async (real: boolean) => {
    const rows: string[] = []
    let day = 0, un = 0, rToday = 0
    for (const p of show.filter((x) => !!x.real === real)) {
      const s = stats(p)
      const q = quotes.get(p.code)
      const tag = settleTag(p)
      const rt = realizedToday(p, date)
      rToday += rt
      if (!s.open) {
        rows.push(`・${tag}今天已${p.dir === 'long' ? '出場' : '回補'}，已實現 ${money(rt, mkt)} ${unit}${notes.get(p.id) ? `\n   ${notes.get(p.id)}` : ''}`)
        continue
      }
      if (!q || q.d !== date) { rows.push(`・${tag}抓不到今天收盤價`); continue }
      const d = await loadRaw(env, mkt, p.code)
      const td = todayPnl(p, date, q.c, q.prev)
      const u = (p.dir === 'long' ? 1 : -1) * (q.c - s.avg) * s.qty
      day += td; un += u
      const dayPct = q.prev ? ` ${dayChange(q.c, q.prev)}` : ''
      const uPct = p.dir === 'long' ? pct(q.c, s.avg) : pct(s.avg, q.c)
      let verdict = ''
      if (d) {
        const { a, closes } = analyzeWithLive(mkt, d.raw, q)
        const ex = exitCheck(a, closes, p.dir)
        const again = !ex.out && entryCandidates(a).some((c) => c.side === (p.dir === 'long' ? 'bull' : 'bear'))
        verdict = ex.out ? `🔴【${p.dir === 'long' ? '出場' : '回補'}】破 10 日線出場線`
          : ex.breach ? `🟡【留意】越過 10 日線但未達出場線，明天收盤仍${p.dir === 'long' ? '在 10 日線下' : '在 10 日線上'}就全出`
          : again ? '🔵【可加碼】又出現同向進場訊號'
          : `🟢【續抱】守 10 日線出場線 ${ex.line != null ? f(ex.line) : '—'}`
      }
      rows.push([
        `・${tag}收盤 ${f(q.c)}（今日${dayPct || ' —'}）`,
        `   ${s.qty.toLocaleString('en-US')} 股，成本 ${f(s.avg)}`,
        `   今日 ${money(td, mkt)}｜未實現 ${money(u, mkt)}（${uPct}）`,
        ...(verdict ? [`   ${verdict}`] : []),
        ...(notes.get(p.id) ? [`   ${notes.get(p.id)}`] : []),
      ].join('\n'))
    }
    const cum = cumOf(real)
    return { rows, cum, sum: `今日 ${money(day, mkt)}｜未實現 ${money(un, mkt)}｜今日已實現 ${money(rToday, mkt)}｜累計已實現 ${money(cum, mkt)}（${unit}）` }
  }

  const R = await section(true)
  const S = await section(false)
  const lines = [`📊 好球帶｜${mkt === 'tw' ? '台股' : '美股'}收盤結算（${date.slice(4, 6)}/${date.slice(6)}）`]
  if (early) lines.push(`（部分報價時間 ${early}，可能不是最終收盤價）`)
  if (R.rows.length) lines.push('', '💼 真實持股', ...spaced(R.rows), '', `真實持股合計：${R.sum}`)
  else if (Math.round(R.cum) !== 0) lines.push('', noHoldingLine('💼 真實持股', R.cum, mkt))
  if (S.rows.length) lines.push('', '🧪 模擬部位', ...spaced(S.rows), '', `模擬合計：${S.sum}`)
  else if (Math.round(S.cum) !== 0) lines.push('', noHoldingLine('🧪 模擬部位', S.cum, mkt))
  lines.push('', '已實現已扣手續費與稅', '規則提示，非投資建議')
  return ret([lines.join('\n')])
}

/** /notify 的內容檢查：1～5 則非空字串、每則最多 4900 字（LINE 單則上限 5000） */
export function notifyTexts(body: string): string[] | null {
  try {
    const j = JSON.parse(body) as { texts?: unknown }
    const t = j.texts
    if (!Array.isArray(t) || t.length < 1 || t.length > 5) return null
    if (!t.every((x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 4900)) return null
    return t as string[]
  } catch { return null }
}

export async function pushLine(env: IntradayEnv, texts: string[]): Promise<'sent' | 'skipped'> {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN || !env.LINE_USER_ID) return 'skipped'
  const r = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: env.LINE_USER_ID, messages: texts.slice(0, 5).map((t) => ({ type: 'text', text: t.slice(0, 4900) })) }),
  })
  if (!r.ok) throw new Error(`LINE 推播失敗 HTTP ${r.status}：${await r.text()}`)
  return 'sent'
}

/** 排程進入點：休市跳過、同一天同一時段只推一次 */
export async function runSlot(env: IntradayEnv, slot: Slot, opts: { now?: Date; dry?: boolean } = {}): Promise<{ status: string; messages?: string[] }> {
  const now = opts.now ?? new Date()
  const us = slotMarket(slot) === 'us'
  const et = etParts(now)
  const date = us ? et.date : taipeiDate(now)
  const wd = us ? et.wd : now.getUTCDay()
  if (!opts.dry && (wd === 0 || wd === 6)) return { status: '週末，跳過' }
  if (!opts.dry && (us ? US_HOLIDAYS.has(date) : await isTwHoliday(date))) return { status: '休市日，跳過' }
  const key = `pushed:${date}:${slot}`
  if (!opts.dry && (await env.BOOK.get(key))) return { status: '今天這個時段已推過' }
  if (AUTO.includes(slot)) {
    const messages = await settle(env, slot, date, !!opts.dry)
    const w = await watchClose(env, slot, date, messages.book).catch(() => null)
    if (w?.text) messages.push(w.text)
    // 自選的進退場狀態在推播成功後才寫回；試跑不寫
    const saveWatch = async () => { if (w && !opts.dry) await env.BOOK.put(WATCH_STATE, JSON.stringify(w.state)) }
    if (!messages.length) { await saveWatch(); return { status: '沒有持股、今天沒有平倉、自選也沒有進退場訊號（或今天沒開盤），不推', messages } }
    if (opts.dry) return { status: 'dry-run（帳本未修改）', messages }
    const r = await pushLine(env, messages)
    await saveWatch()
    await env.BOOK.put(key, '1', { expirationTtl: 3 * 86400 })
    return { status: r === 'sent' ? '已執行並推播' : '已執行（尚未設定 LINE）', messages }
  }
  const messages = await buildMessages(env, slot, date)
  if (!messages.length) return { status: '沒有持股也沒有標的（或今天沒開盤），不推', messages }
  if (opts.dry) return { status: 'dry-run', messages }
  const r = await pushLine(env, messages)
  if (r === 'sent') await env.BOOK.put(key, '1', { expirationTtl: 3 * 86400 })
  return { status: r === 'sent' ? '已推播' : '尚未設定 LINE，跳過', messages }
}
