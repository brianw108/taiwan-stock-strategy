/**
 * 線圖訊號室 Cloudflare Worker
 *   GET  /book            讀模擬交易帳本（KV）         需 Authorization: Bearer <密語>
 *   PUT  /book            寫模擬交易帳本（KV，上限 1MB）需 Authorization: Bearer <密語>
 *   GET  /quote?codes=2330,6829   台股盤中報價（代理 mis.twse.com.tw，該站沒有 CORS）
 *   GET  /run?slot=open|noon|close|us_open|us_hour|tw_auto|us_auto[&send=1]  手動跑盤中推播（需密語；預設只回傳訊息不推送）
 *   排程（Cron Triggers）：台北 08:50／12:00／13:15 推 LINE，見 intraday.ts
 * 環境：KV 命名空間綁定 BOOK；Secret BOOK_KEY（密語）；變數 ALLOW_ORIGIN（例如 https://brianw108.github.io）
 */
import { usQuotes } from './intraday'
import { CRON_SLOT, CRON_EVERY5, CRON_US, CRON_US_CLOSE, SLOTS, runSlot, slotAt, usSlotAt, type IntradayEnv, type Slot } from './intraday'

export interface Env extends IntradayEnv { BOOK: KVNamespace; BOOK_KEY: string; ALLOW_ORIGIN?: string }

const cors = (env: Env, req: Request) => {
  const origin = req.headers.get('Origin') ?? ''
  const allow = (env.ALLOW_ORIGIN ?? '*').split(',').map((s) => s.trim())
  const ok = allow.includes('*') || allow.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  return {
    'Access-Control-Allow-Origin': ok ? origin || '*' : allow[0],
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}
const json = (data: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(data), { status, headers: { ...h, 'Content-Type': 'application/json; charset=utf-8' } })

function authorized(req: Request, env: Env): boolean {
  const got = req.headers.get('Authorization') ?? ''
  const want = `Bearer ${env.BOOK_KEY}`
  if (!env.BOOK_KEY || got.length !== want.length) return false
  let diff = 0
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i)
  return diff === 0
}

export interface Quote { code: string; name: string; t: string; time: string; o: number; h: number; l: number; c: number; prev: number; v: number }

const num = (s: string | undefined) => { const n = Number(s); return Number.isFinite(n) && n > 0 ? n : NaN }

async function quotes(codes: string[]): Promise<Quote[]> {
  // 不知道上市或上櫃，兩邊都問，有資料的那邊會回來
  const ex = codes.flatMap((c) => [`tse_${c}.tw`, `otc_${c}.tw`]).join('|')
  const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(ex)}&json=1&delay=0&_=${Date.now()}`
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://mis.twse.com.tw/stock/index.jsp' } })
  if (!r.ok) throw new Error(`mis.twse HTTP ${r.status}`)
  const d = (await r.json()) as { msgArray?: Record<string, string>[] }
  const out: Quote[] = []
  for (const m of d.msgArray ?? []) {
    // z＝最新成交價；剛撮合時可能是 "-"，改用最佳買價
    const c = num(m.z) || num(m.b?.split('_')[0]) || num(m.y)
    if (!Number.isFinite(c)) continue
    out.push({
      code: m.c, name: m.n, t: m.d, time: m.t,
      o: num(m.o) || c, h: num(m.h) || c, l: num(m.l) || c, c,
      prev: num(m.y), v: Number(m.v) || 0,
    })
  }
  return out
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const h = cors(env, req)
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h })
    const url = new URL(req.url)
    try {
      if (url.pathname === '/quote' && req.method === 'GET') {
        // market=us：美股（Yahoo），其餘為台股（證交所）。回傳格式相同，v 一律為股數，t 為交易所當地日期 YYYYMMDD
        if (url.searchParams.get('market') === 'us') {
          const codes = (url.searchParams.get('codes') ?? '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z][A-Z0-9.\-]{0,9}$/.test(s)).slice(0, 50)
          if (!codes.length) return json({ error: '請帶 codes，例如 ?market=us&codes=AAPL,NVDA' }, 400, h)
          const m = await usQuotes(codes)
          const list = [...m.values()].map((q) => ({ code: q.code, name: q.code, t: q.d, time: q.time ?? '', o: q.o, h: q.h, l: q.l, c: q.c, prev: q.prev ?? NaN, v: q.v }))
          return json({ quotes: list, at: new Date().toISOString() }, 200, { ...h, 'Cache-Control': 'max-age=10' })
        }
        const codes = (url.searchParams.get('codes') ?? '').split(',').map((s) => s.trim()).filter((s) => /^[0-9A-Z]{4,6}$/.test(s)).slice(0, 50)
        if (!codes.length) return json({ error: '請帶 codes，例如 ?codes=2330,2317' }, 400, h)
        const tw = (await quotes(codes)).map((q) => ({ ...q, v: q.v * 1000 }))
        return json({ quotes: tw, at: new Date().toISOString() }, 200, { ...h, 'Cache-Control': 'max-age=10' })
      }
      if (url.pathname === '/stock/us' && req.method === 'GET') {
        // 美股清單以外的代號：當場向 Yahoo 抓 2 年日線，格式同網站的 data/us/<代號>.json
        const code = (url.searchParams.get('code') ?? '').trim().toUpperCase()
        if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(code)) return json({ error: '代號格式不對' }, 400, h)
        const r = await fetch(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(code)}?range=2y&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } })
        const j = (await r.json().catch(() => null)) as any
        const x = j?.chart?.result?.[0]
        if (!x?.timestamp) return json({ error: `找不到 ${code}` }, 404, h)
        const q = x.indicators.quote[0]
        const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: x.meta.exchangeTimezoneName ?? 'America/New_York' })
        const rd = (v: number) => Math.round(v * 100) / 100
        const bars: [string, number, number, number, number, number][] = []
        x.timestamp.forEach((ts: number, i: number) => {
          const o = q.open[i], hi = q.high[i], l = q.low[i], c = q.close[i]
          if (o == null || hi == null || l == null || c == null) return
          bars.push([fmt.format(new Date(ts * 1000)).replace(/-/g, ''), rd(o), rd(hi), rd(l), rd(c), q.volume[i] ?? 0])
        })
        const name = x.meta.longName ?? x.meta.shortName ?? code
        return json({ code, name, mkt: x.meta.fullExchangeName ?? 'US', bars }, 200, { ...h, 'Cache-Control': 'max-age=1800' })
      }
      if (url.pathname === '/run') {
        if (!authorized(req, env)) return json({ error: '密語錯誤' }, 401, h)
        const slot = url.searchParams.get('slot') as Slot
        if (!SLOTS.includes(slot)) return json({ error: `slot 要是 ${SLOTS.join('、')}` }, 400, h)
        return json(await runSlot(env, slot, { dry: url.searchParams.get('send') !== '1' }), 200, h)
      }
      if (url.pathname === '/book') {
        if (!authorized(req, env)) return json({ error: '密語錯誤' }, 401, h)
        if (req.method === 'GET') {
          const v = await env.BOOK.get('book')
          return v ? new Response(v, { headers: { ...h, 'Content-Type': 'application/json' } }) : json({ error: '尚無資料' }, 404, h)
        }
        if (req.method === 'PUT') {
          const body = await req.text()
          if (body.length > 1_000_000) return json({ error: '帳本太大' }, 413, h)
          const parsed = JSON.parse(body) as { positions?: unknown }
          if (!Array.isArray(parsed.positions)) return json({ error: '格式錯誤' }, 400, h)
          await env.BOOK.put('book', body)
          return json({ ok: true }, 200, h)
        }
      }
      return json({ error: 'not found' }, 404, h)
    } catch (e) {
      return json({ error: String((e as Error).message ?? e) }, 502, h)
    }
  },
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const t = new Date(ev.scheduledTime)
    const slot = ev.cron === CRON_EVERY5 ? slotAt(t) : ev.cron === CRON_US || ev.cron === CRON_US_CLOSE ? usSlotAt(t) : CRON_SLOT[ev.cron]
    if (!slot) return
    ctx.waitUntil(runSlot(env, slot).then((r) => console.log(slot, r.status)))
  },
}
