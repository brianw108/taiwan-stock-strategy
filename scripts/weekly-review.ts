/**
 * 每週復盤的數字（給 Claude 每週六寫復盤網頁＋LINE 摘要用）。
 *
 *   npx tsx scripts/weekly-review.ts            # 本週（以最新一根 K 線所在的週為準）
 *   npx tsx scripts/weekly-review.ts 20261218   # 指定週內任一天
 *
 * 讀線上帳本（密語：環境變數 BOOK_KEY，或 worker/.book-key）與網站 K 線，
 * 規則判斷沿用 Worker 的 exitCheck／entryCandidates，跟每天的推播講法一致。輸出 JSON。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adjustTw, analyze, entryCandidates, toBars, type RawBar } from '../src/engine'
import { review, reviewTrade, stats, type Book, type Position } from '../src/web/lib/paper'
import { exitCheck } from '../worker/intraday'

const WORKER = 'https://stock-signal-worker.stock-signal-worker.workers.dev'
const SITE = 'https://brianw108.github.io/taiwan-stock-strategy/'
const root = fileURLToPath(new URL('..', import.meta.url))

const r1 = (x: number) => Math.round(x * 10) / 10
const r2 = (x: number) => Math.round(x * 100) / 100
const pct = (x: number) => r1(x * 100)

/** 週一～週五（YYYYMMDD），d 為週內任一天 */
export function weekOf(d: string): { from: string; to: string } {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)))
  const mon = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400000)
  const ymd = (x: Date) => x.toISOString().slice(0, 10).replace(/-/g, '')
  return { from: ymd(mon), to: ymd(new Date(mon.getTime() + 4 * 86400000)) }
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  const r = await fetch(url, { cache: 'no-cache', ...init } as RequestInit)
  return r.ok ? ((await r.json()) as T) : null
}

async function loadBars(market: 'tw' | 'us', code: string): Promise<{ name: string; raw: RawBar[] } | null> {
  const j = (await getJson<{ name: string; bars: RawBar[] }>(`${SITE}data/${market}/${encodeURIComponent(code)}.json`))
    ?? (market === 'us' ? await getJson<{ name: string; bars: RawBar[] }>(`${WORKER}/stock/us?code=${encodeURIComponent(code)}`) : null)
  return j ? { name: j.name, raw: j.bars } : null
}

/** 照 10 日線出場規則，從進場日之後第一個該出場的日子（用還原價判斷，回報當天實際收盤） */
function ruleExit(market: 'tw' | 'us', raw: RawBar[], dir: 'long' | 'short', from: string) {
  const bars = toBars(market === 'tw' ? adjustTw(raw).raw : raw)
  const a = analyze(bars)
  const long = dir === 'long'
  for (let i = 1; i < bars.length; i++) {
    const t = raw[i][0]
    if (t <= from) continue
    const m = a.ma[10][i], mp = a.ma[10][i - 1]
    if (m == null || mp == null) continue
    const c = bars[i].c, pc = bars[i - 1].c
    const deep = long ? c < m * 0.99 : c > m * 1.01
    const two = long ? c < m && pc < mp : c > m && pc > mp
    if (deep || two) return { date: t, close: raw[i][4] }
  }
  return null
}

async function main() {
  const key = process.env.BOOK_KEY ?? readFileSync(`${root}worker/.book-key`, 'utf8').trim()
  const book = await getJson<Book>(`${WORKER}/book`, { headers: { Authorization: `Bearer ${key}` } })
  if (!book) throw new Error('讀不到線上帳本（密語錯誤或 Worker 無回應）')
  const meta = await getJson<{ tw: { date: string }; us: { date: string }; index: Record<string, { name: string; date: string; c: number; ppp: string; q: string; ma60: number }> }>(`${SITE}data/meta.json`)
  const latest = [meta?.tw.date, meta?.us.date].filter(Boolean).sort().pop() as string
  const wk = weekOf(process.argv[2] ?? latest)
  const inWeek = (t: string) => t.slice(0, 8) >= wk.from && t.slice(0, 8) <= wk.to

  // 以週五收盤當下的帳本為準：週末之後才有的成交先不算（回頭看舊的週次時才不會把下週的出場算進來）
  const live = book.positions.filter((p) => !p.deleted)
    .map((p) => ({ ...p, fills: p.fills.filter((f) => f.t.slice(0, 8) <= wk.to) }))
    .filter((p) => p.fills.length)
  const cache = new Map<string, Awaited<ReturnType<typeof loadBars>>>()
  const bars = async (p: Position) => {
    const k = `${p.market}:${p.code}`
    if (!cache.has(k)) cache.set(k, await loadBars(p.market, p.code))
    return cache.get(k)!
  }

  // 重複部位（同市場、代號、方向、成交紀錄完全一樣）
  const sig = (p: Position) => `${p.market}:${p.code}:${p.dir}:${JSON.stringify(p.fills)}`
  const seen = new Map<string, number>()
  for (const p of live) seen.set(sig(p), (seen.get(sig(p)) ?? 0) + 1)
  const duplicates = [...seen.entries()].filter(([, n]) => n > 1).map(([s, n]) => ({ key: s.split(':').slice(0, 3).join(':'), count: n }))

  const rows: Record<string, unknown>[] = []
  for (const p of live) {
    const s = stats(p)
    const d = await bars(p)
    const raw = d?.raw ?? []
    const lastBar = raw[raw.length - 1]
    const weekStart = [...raw].reverse().find((b) => b[0] < wk.from)
    const weekEnd = [...raw].reverse().find((b) => b[0] <= wk.to)
    const sign = p.dir === 'long' ? 1 : -1
    const invested = p.fills.filter((f) => f.kind === 'open' || f.kind === 'add').reduce((a, f) => a + f.price * f.qty, 0)
    const row: Record<string, unknown> = {
      kind: p.real ? 'real' : 'sim', market: p.market, code: p.code, name: d?.name ?? p.name, dir: p.dir, tier: p.tier ?? null,
      signals: p.signals, openedAt: s.openedAt, closedAt: s.closedAt, open: s.open,
      avgCost: r2(s.avg), qty: s.qty, invested: Math.round(invested), realized: Math.round(s.realized),
      fillsThisWeek: p.fills.filter((f) => inWeek(f.t)).map((f) => ({ t: f.t.slice(0, 8), kind: f.kind, price: f.price, qty: f.qty, reason: f.reason ?? '' })),
      dataDate: lastBar?.[0] ?? null,
    }
    if (s.open && lastBar) {
      const price = weekEnd?.[4] ?? lastBar[4]
      row.price = price
      row.unrealized = Math.round(sign * (price - s.avg) * s.qty)
      row.unrealizedPct = pct(sign * (price - s.avg) / s.avg)
      if (weekStart) row.weekChangePct = pct((price - weekStart[4]) / weekStart[4])
      const cut = raw.filter((b) => b[0] <= wk.to)
      const bs = toBars(p.market === 'tw' ? adjustTw(cut).raw : cut)
      const a = analyze(bs)
      const ex = exitCheck(a, bs.map((b) => b.c), p.dir)
      const again = !ex.out && entryCandidates(a).some((c) => c.side === (p.dir === 'long' ? 'bull' : 'bear'))
      row.verdict = ex.out ? (p.dir === 'long' ? '🔴 出場' : '🔴 回補') : ex.breach ? '🟡 留意' : again ? '🔵 可加碼' : '🟢 續抱'
      row.rule = ex.text
      row.exitLine = ex.line == null ? null : r2(ex.line)
      // 照規則回頭看：進場後第一次該出場的日子
      const re = ruleExit(p.market, cut, p.dir, s.openedAt.slice(0, 8))
      if (re) {
        const rRet = sign * (re.close - s.avg) / s.avg
        row.ruleExit = { date: re.date, close: re.close, retPct: pct(rRet), pnlIfFollowed: Math.round(sign * (re.close - s.avg) * s.qty), diffVsNow: Math.round(sign * (re.close - price) * s.qty) }
      }
    } else if (!s.open) {
      const t = reviewTrade(p)
      row.retPct = pct(t.ret)
      row.days = t.days
      row.adds = t.adds
      row.autoExit = t.auto
      if (lastBar) {
        row.priceNow = lastBar[4]
        row.afterExitPct = pct(sign * (lastBar[4] - p.fills[p.fills.length - 1].price) / p.fills[p.fills.length - 1].price)
      }
      // 同一天進出（舊版會在進場當天自動出場，不代表規則成績）
      row.sameDay = s.openedAt.slice(0, 8) === (s.closedAt ?? '').slice(0, 8)
    }
    rows.push(row)
  }

  const closedThisWeek = rows.filter((r) => !r.open && inWeek(String(r.closedAt)))
  const sum = (xs: Record<string, unknown>[], k: string) => xs.reduce((a, x) => a + (Number(x[k]) || 0), 0)
  const bucket = (kind: 'real' | 'sim', market: 'tw' | 'us') => {
    const xs = rows.filter((r) => r.kind === kind && r.market === market)
    const cw = closedThisWeek.filter((r) => r.kind === kind && r.market === market)
    return {
      openCount: xs.filter((r) => r.open).length,
      unrealized: sum(xs.filter((r) => r.open), 'unrealized'),
      realizedThisWeek: sum(cw, 'realized'),
      closedThisWeek: cw.length, winsThisWeek: cw.filter((r) => Number(r.realized) > 0).length,
      realizedAllTime: sum(xs.filter((r) => !r.open), 'realized'),
    }
  }
  // 累計規則成績（模擬、排除同一天進出的舊問題）
  const simClosed = live.filter((p) => !p.real && !stats(p).open)
  const valid = simClosed.filter((p) => { const s = stats(p); return s.openedAt.slice(0, 8) !== (s.closedAt ?? '').slice(0, 8) })
  const rv = review(valid)
  const g = (x: { label: string; n: number; win: number; avgRet: number; avgDays: number; pnl: number; pf: number | null }) =>
    ({ label: x.label, n: x.n, winPct: pct(x.win), avgRetPct: pct(x.avgRet), avgDays: r1(x.avgDays), pf: x.pf == null ? null : r2(x.pf) })

  const index: Record<string, unknown> = {}
  for (const [k, ix] of Object.entries(meta?.index ?? {})) {
    const d = await getJson<{ bars: RawBar[] }>(`${SITE}data/index/${k}.json`).catch(() => null)
    const raw = d?.bars ?? []
    const end = [...raw].reverse().find((b) => b[0] <= wk.to)
    const start = [...raw].reverse().find((b) => b[0] < wk.from)
    index[k] = { name: ix.name, close: end?.[4] ?? ix.c, weekChangePct: end && start ? pct((end[4] - start[4]) / start[4]) : null, ppp: ix.ppp, trend: ix.q, ma60: ix.ma60 }
  }

  console.log(JSON.stringify({
    week: wk, dataDate: { tw: meta?.tw.date, us: meta?.us.date }, index,
    totals: { real: { tw: bucket('real', 'tw'), us: bucket('real', 'us') }, sim: { tw: bucket('sim', 'tw'), us: bucket('sim', 'us') } },
    simRecord: { note: '已結束的模擬交易，排除同一天進出', all: g(rv.all), tier: rv.tier.map(g), dir: rv.dir.map(g), exit: rv.exit.map(g) },
    duplicates, positions: rows,
  }, null, 2))
}

// 直接執行才跑（測試只 import weekOf）
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1) })
