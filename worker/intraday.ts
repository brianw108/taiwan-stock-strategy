/**
 * 盤中三時段 LINE 推播（台北時間，台股交易日）
 *   open  08:50 開盤前：今日重點標的 ＋ 持股關鍵價位（10 日線、出場線）
 *   noon  12:00 午盤：用即時報價接成今天這根 K 重算，持股是否跌破／站回 10 日線、標的是否仍符合
 *   close 13:15 收盤前：依當下價格列出該出場、可加碼、符合進場的提示
 * 規則與每日收盤版相同（src/engine 的 entryCandidates、台股還原價 adjustTw）；
 * 出場：10 日線，越過超過 1% 或連續 2 天越過才算，一次全出。
 */
import { adjustTw, analyze, entryCandidates, toBars, type Analysis, type RawBar } from '../src/engine'
import { stats, type Book, type Position } from '../src/web/lib/paper'

export type Slot = 'open' | 'noon' | 'close'
export const SLOT_NAME: Record<Slot, string> = { open: '開盤前 08:50', noon: '午盤 12:00', close: '收盤前 13:15' }
/** Cron（UTC）→ 時段 */
export const CRON_SLOT: Record<string, Slot> = { '50 0 * * 1-5': 'open', '0 4 * * 1-5': 'noon', '15 5 * * 1-5': 'close' }
/** 免費方案排程名額有限：只用一個「每 5 分鐘」排程，依 UTC 時分決定是哪個時段（其餘時間不做事） */
export const CRON_EVERY5 = '*/5 0-5 * * 1-5'
const UTC_SLOT: Record<string, Slot> = { '00:50': 'open', '04:00': 'noon', '05:15': 'close' }
export function slotAt(t: Date): Slot | undefined {
  return UTC_SLOT[`${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`]
}

export const BUFFER_PCT = 0.01
const TOP = 8

export interface IntradayEnv {
  BOOK: KVNamespace
  SITE_URL?: string
  LINE_CHANNEL_ACCESS_TOKEN?: string
  LINE_USER_ID?: string
}

interface Quote { code: string; d: string; c: number; o: number; h: number; l: number; v: number }
interface AlertItem { code: string; name: string; c: number; side: 'bull' | 'bear'; tier: string; ids: string[] }

const site = (env: IntradayEnv) => (env.SITE_URL ?? 'https://brianw108.github.io/taiwan-stock-strategy/').replace(/\/?$/, '/')

/** 台北時間的 YYYYMMDD */
export function taipeiDate(now = new Date()): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '')
}

const n = (s: string | undefined) => { const x = Number(s); return Number.isFinite(x) && x > 0 ? x : NaN }

/** 證交所盤中報價（上市、上櫃都問）。v 是張數，換成股數 */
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
      const c = n(m.z) || n(m.b?.split('_')[0]) || n(m.a?.split('_')[0]) || n(m.y)
      if (!Number.isFinite(c)) continue
      out.set(m.c, { code: m.c, d: m.d, c, o: n(m.o) || c, h: n(m.h) || c, l: n(m.l) || c, v: (Number(m.v) || 0) * 1000 })
    }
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
  if (!r.ok) return null
  const j = (await r.json()) as { name: string; bars: RawBar[] }
  return { name: j.name, raw: j.bars }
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

const f = (x: number) => (x >= 100 ? x.toFixed(1) : x.toFixed(2)).replace(/\.0+$/, '')
const pct = (a: number, b: number) => `${a >= b ? '+' : ''}${(((a - b) / b) * 100).toFixed(1)}%`

/** 組出某時段的訊息；沒有任何內容時回傳 null */
/** 組出某時段的訊息：第 1 則專門是真實持股，第 2 則是模擬部位與標的；都沒內容時回傳空陣列 */
export async function buildMessages(env: IntradayEnv, slot: Slot, date: string): Promise<string[]> {
  const book = await env.BOOK.get<Book>('book', 'json')
  const positions: Position[] = (book?.positions ?? []).filter((p) => !p.deleted && Array.isArray(p.fills) && stats(p).open)
  const tw = positions.filter((p) => p.market === 'tw')
  const us = positions.filter((p) => p.market === 'us')

  const ar = await fetch(`${site(env)}data/alerts.json`, { cf: { cacheTtl: 300 } } as RequestInit)
  const alerts = ar.ok ? ((await ar.json()) as { tw?: { date: string; long: AlertItem[]; short: AlertItem[] } }).tw : undefined
  const picks = alerts ? [...alerts.long, ...alerts.short].sort((x, y) => Number(y.tier === 'homerun') - Number(x.tier === 'homerun')).slice(0, TOP) : []

  const codes = [...new Set([...tw.map((p) => p.code), ...picks.map((x) => x.code)])]
  const quotes = slot === 'open' ? new Map<string, Quote>() : await twQuotes(codes)
  // 午盤、收盤前抓到的報價日期不是今天＝今天沒開盤
  if (slot !== 'open' && codes.length && ![...quotes.values()].some((q) => q.d === date)) return []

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
  for (const p of [...tw, ...us]) {
    if (p.market === 'us' && !p.real && slot !== 'open') continue
    const d = await get(p.market, p.code)
    if (!d) continue
    const q = p.market === 'tw' ? quotes.get(p.code) : undefined
    const { a, closes } = analyzeWithLive(p.market, d.raw, q && q.d === date ? q : undefined)
    const s = stats(p)
    const ex = exitCheck(a, closes, p.dir)
    const price = a.state.close
    const tag = `${p.real ? '' : '［模擬］'}${p.code} ${p.name || d.name}${p.dir === 'short' ? '（空）' : ''}`
    const pnl = p.dir === 'long' ? pct(price, s.avg) : pct(s.avg, price)
    let tail = ''
    if (slot === 'close' && !ex.out) {
      const again = entryCandidates(a).find((c) => c.side === (p.dir === 'long' ? 'bull' : 'bear'))
      if (again) tail = `\n   ➕ 又出現同向進場訊號${again.tier === 'homerun' ? '（全壘打）' : ''}：可考慮加碼`
    }
    const row = `・${tag} ${f(price)}（成本 ${f(s.avg)}，${pnl}）\n   ${ex.text}${tail}`
    if (p.real) {
      const amt = (p.dir === 'long' ? 1 : -1) * (price - s.avg) * s.qty
      realPnl[p.market] += amt
      real.push(`${row}\n   ${s.qty.toLocaleString('en-US')} 股，未實現 ${amt >= 0 ? '+' : ''}${Math.round(amt).toLocaleString('en-US')}${p.market === 'us' ? ' 美元（昨收）' : ' 元'}`)
    } else hold.push(row)
  }
  if (hold.length) lines.push('', slot === 'open' ? '【模擬部位關鍵價位】' : '【模擬部位】', ...hold)

  // 標的
  const tgt: string[] = []
  for (const x of picks) {
    const star = x.tier === 'homerun' ? '⚾ ' : ''
    const side = x.side === 'bull' ? '多' : '空'
    if (slot === 'open') {
      tgt.push(`・${star}${x.code} ${x.name}［${side}］昨收 ${f(x.c)}`)
      continue
    }
    const d = await get('tw', x.code)
    const q = quotes.get(x.code)
    if (!d || !q || q.d !== date) continue
    const { a } = analyzeWithLive('tw', d.raw, q)
    const still = entryCandidates(a).find((c) => c.side === x.side)
    const m10 = a.ma[10][a.ma[10].length - 1]
    const mark = still ? (still.tier === 'homerun' ? '✅⚾ 仍符合（全壘打）' : '✅ 仍符合') : '✕ 已不符合'
    tgt.push(`・${star}${x.code} ${x.name}［${side}］${f(q.c)}（${pct(q.c, x.c)}）${mark}${m10 != null ? `，10 日線 ${f(m10)}` : ''}`)
  }
  if (tgt.length) lines.push('', slot === 'close' ? '【符合進場（以目前價格）】' : '【今日重點標的】', ...tgt)

  const out: string[] = []
  if (real.length) {
    const sum = [realPnl.tw && `台股 ${realPnl.tw >= 0 ? '+' : ''}${Math.round(realPnl.tw).toLocaleString('en-US')} 元`, realPnl.us && `美股 ${realPnl.us >= 0 ? '+' : ''}${Math.round(realPnl.us).toLocaleString('en-US')} 美元`].filter(Boolean).join('、')
    out.push([`💼 我的真實持股｜${head}`, '', ...real, '', `未實現合計：${sum}`, '', '規則提示，非投資建議'].join('\n'))
  }
  if (hold.length || tgt.length) {
    lines.push('', `${site(env)}`, '規則提示，非投資建議')
    out.push(lines.join('\n'))
  }
  return out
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
  const date = taipeiDate(opts.now)
  const wd = new Date(opts.now ?? Date.now()).getUTCDay()
  if (!opts.dry && (wd === 0 || wd === 6)) return { status: '週末，跳過' }
  if (!opts.dry && (await isTwHoliday(date))) return { status: '休市日，跳過' }
  const key = `pushed:${date}:${slot}`
  if (!opts.dry && (await env.BOOK.get(key))) return { status: '今天這個時段已推過' }
  const messages = await buildMessages(env, slot, date)
  if (!messages.length) return { status: '沒有持股也沒有標的（或今天沒開盤），不推', messages }
  if (opts.dry) return { status: 'dry-run', messages }
  const r = await pushLine(env, messages)
  if (r === 'sent') await env.BOOK.put(key, '1', { expirationTtl: 3 * 86400 })
  return { status: r === 'sent' ? '已推播' : '尚未設定 LINE，跳過', messages }
}
