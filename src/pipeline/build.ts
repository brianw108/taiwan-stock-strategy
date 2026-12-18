/**
 * 把原始行情轉成前端要讀的靜態檔：
 *   public/data/{tw,us}/scan.json      全市場摘要（首頁用，一次載入）
 *   public/data/{tw,us}/{code}.json    個股日 K（點進個股才載入，分析在瀏覽器即時重算）
 *   public/data/index/{KEY}.json       大盤指數
 *   public/data/meta.json
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { adjustTw, analyze, DEF, entryCandidates, TIER_RANK, toBars, type RawBar, type Side, type Tier } from '../engine'
import { DATA_DIR, OUT_DIR, readJson, round, writeJson } from './util'
import type { DailyRow } from './fetch-tw'
import { INDEXES, US_SYMBOLS } from './us-symbols'

const KEEP = Number(process.env.HISTORY_BARS ?? 450)
const RECENT = 3

export interface ScanRow {
  code: string; name: string; mkt: string
  c: number; chg: number; pct: number
  /** 20 日均量（台股：張；美股：股） */
  vol: number; vr: number | null
  a100: boolean | null; ppp: 'ppp' | 'reverse' | null; q: string | null
  bull: number; bear: number; strike: 'bull' | 'bear' | null
  /** 近 3 根內的訊號：[id, 幾天前] */
  sig: [string, number][]
  /** 近 40 日收盤（迷你走勢圖） */
  sp: number[]
}

export interface AlertItem {
  code: string; name: string; mkt: string; c: number; pct: number; vol: number
  side: Side; tier: Tier; ids: string[]; score: number
  /** 出場參考：5 日線（賣一半）、10 日線（全出） */
  ma5: number | null; ma10: number | null
}
const alerts: Record<'tw' | 'us', AlertItem[]> = { tw: [], us: [] }
/** 差一步就是全壘打：大方向（100 日線同側、60／100 日線同向走）和 PPP／逆PPP 都到位，只差老王的進場訊號。盤中 Worker 只檢查這份名單 */
export interface NearItem { code: string; name: string; side: Side; score: number; c: number }
const near: Record<'tw' | 'us', NearItem[]> = { tw: [], us: [] }
const NEAR_MAX = 15
/** 台股均量門檻（張）：太冷門的不通知 */
const ALERT_MIN_LOTS = Number(process.env.ALERT_MIN_LOTS ?? 500)

function summarize(code: string, name: string, mkt: string, raw: RawBar[], lot: number): ScanRow | null {
  if (raw.length < 10) return null // 新上市股票（例如 ANT）也列入；資料不足的均線先空白
  // 台股用還原價計算均線與訊號（最後一根價格不變）
  const bars = toBars(lot === 1000 ? adjustTw(raw).raw : raw)
  const a = analyze(bars)
  const L = bars.length - 1
  const vols = bars.slice(-20).map((b) => b.v)
  const vol = Math.round(vols.reduce((x, y) => x + y, 0) / vols.length / lot)
  const market = lot === 1000 ? 'tw' : 'us'
  // 槓桿型（代號尾 L、名稱含「正2」）與反向型（尾 R、名稱含「反1」）ETF 不列入進場標的
  const levInv = market === 'tw' && (/^00\d+[LR]$/.test(code) || /正2|反1|反向|槓桿/.test(name))
  if (!levInv && (market === 'us' || vol >= ALERT_MIN_LOTS)) {
    const cds = entryCandidates(a)
    const L2 = a.ma[5].length - 1
    for (const side of ['bull', 'bear'] as Side[]) {
      if (cds.some((c) => c.side === side)) continue
      const sg = side === 'bull' ? 1 : -1
      const up = (n: 60 | 100) => { const x = a.ma[n][L2], o = a.ma[n][L2 - 10]; return x != null && o != null && sg * (x - o) > 0 }
      const dirOk = side === 'bull' ? a.state.above100 === true : a.state.above100 === false
      const pppOk = side === 'bull' ? a.state.ppp === 'ppp' : a.state.ppp === 'reverse'
      const mine = side === 'bull' ? a.score.bull : a.score.bear, opp = side === 'bull' ? a.score.bear : a.score.bull
      if (dirOk && pppOk && up(60) && up(100) && opp < 30) near[market].push({ code, name, side, score: mine, c: a.state.close })
    }
    for (const cd of cds) {
      alerts[market].push({
        code, name, mkt, c: a.state.close, pct: round(a.state.chgPct), vol, ...cd,
        ma5: a.state.ma[5] == null ? null : round(a.state.ma[5]!), ma10: a.state.ma[10] == null ? null : round(a.state.ma[10]!),
      })
    }
  }
  return {
    code, name, mkt,
    c: a.state.close, chg: round(a.state.chg), pct: round(a.state.chgPct),
    vol: Math.round(vols.reduce((x, y) => x + y, 0) / vols.length / lot),
    vr: a.state.volRatio == null ? null : round(a.state.volRatio),
    a100: a.state.above100, ppp: a.state.ppp, q: a.state.quarter,
    bull: a.score.bull, bear: a.score.bear, strike: a.score.strike,
    sig: a.signals.filter((s) => L - s.i < RECENT && DEF[s.id]).map((s) => [s.id, L - s.i] as [string, number]),
    sp: bars.slice(-40).map((b) => b.c),
  }
}

function buildTw() {
  const dir = join(DATA_DIR, 'tw', 'daily')
  if (!existsSync(dir)) return null
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().slice(-KEEP)
  if (!files.length) return null
  const series = new Map<string, RawBar[]>()
  const info = new Map<string, { name: string; mkt: string }>()
  for (const f of files) {
    const day = readJson<{ date: string; rows: DailyRow[] }>(join(dir, f), { date: '', rows: [] })
    for (const [code, name, mkt, o, h, l, c, v] of day.rows) {
      let s = series.get(code)
      if (!s) series.set(code, (s = []))
      s.push([day.date, o, h, l, c, v])
      info.set(code, { name, mkt })
    }
  }
  const lastDate = files[files.length - 1].slice(0, 8)
  const rows: ScanRow[] = []
  const out = join(OUT_DIR, 'tw')
  rmSync(out, { recursive: true, force: true })
  for (const [code, raw] of series) {
    // 最近 5 個交易日都沒成交的（下市、長期停牌）不收
    if (raw[raw.length - 1][0] < files[Math.max(0, files.length - 5)].slice(0, 8)) continue
    const { name, mkt } = info.get(code)!
    const row = summarize(code, name, mkt === 'T' ? '上市' : '上櫃', raw, 1000)
    if (!row) continue
    rows.push(row)
    writeJson(join(out, `${code}.json`), { code, name, mkt: row.mkt, bars: raw })
  }
  rows.sort((a, b) => a.code.localeCompare(b.code))
  writeJson(join(out, 'scan.json'), { market: 'tw', date: lastDate, rows })
  return { date: lastDate, count: rows.length, days: files.length }
}

function buildUs() {
  const out = join(OUT_DIR, 'us')
  rmSync(out, { recursive: true, force: true })
  const rows: ScanRow[] = []
  let date = ''
  for (const [sym, name] of US_SYMBOLS) {
    const d = readJson<{ bars: RawBar[] } | null>(join(DATA_DIR, 'us', `${sym}.json`), null)
    if (!d) continue
    const raw = d.bars.slice(-KEEP)
    const row = summarize(sym, name, 'US', raw, 1)
    if (!row) continue
    rows.push(row)
    if (raw[raw.length - 1][0] > date) date = raw[raw.length - 1][0]
    writeJson(join(out, `${sym}.json`), { code: sym, name, mkt: 'US', bars: raw })
  }
  if (!rows.length) return null
  writeJson(join(out, 'scan.json'), { market: 'us', date, rows })
  return { date, count: rows.length }
}

function buildIndex() {
  const res: Record<string, unknown> = {}
  for (const [key, , name, market] of INDEXES) {
    const d = readJson<{ bars: RawBar[] } | null>(join(DATA_DIR, 'index', `${key}.json`), null)
    if (!d) continue
    const raw = d.bars.slice(-KEEP)
    const a = analyze(toBars(raw))
    writeJson(join(OUT_DIR, 'index', `${key}.json`), { code: key, name, mkt: 'INDEX', bars: raw })
    res[key] = {
      name, market, date: raw[raw.length - 1][0], c: a.state.close, pct: round(a.state.chgPct),
      a100: a.state.above100, ppp: a.state.ppp, q: a.state.quarter, ma60: a.state.ma[60] && round(a.state.ma[60]!),
    }
  }
  return res
}

const tw = buildTw()
const us = buildUs()
const index = buildIndex()
const rank = (x: AlertItem[]) => x.sort((p, q) => TIER_RANK[q.tier] - TIER_RANK[p.tier] || q.score - p.score)
writeJson(join(OUT_DIR, 'alerts.json'), {
  tw: tw ? { date: tw.date, long: rank(alerts.tw.filter((x) => x.side === 'bull')), short: rank(alerts.tw.filter((x) => x.side === 'bear')) } : null,
  us: us ? { date: us.date, long: rank(alerts.us.filter((x) => x.side === 'bull')), short: rank(alerts.us.filter((x) => x.side === 'bear')) } : null,
})
// 差一步全壘打名單：分數高的優先，每個市場最多 NEAR_MAX 檔（Worker 每次執行能抓的檔案有限）
const topNear = (x: NearItem[]) => x.sort((p, q) => q.score - p.score).slice(0, NEAR_MAX)
writeJson(join(OUT_DIR, 'near.json'), { tw: topNear(near.tw), us: topNear(near.us) })
writeJson(join(OUT_DIR, 'meta.json'), { generatedAt: new Date().toISOString(), tw, us, index })
console.log('build 完成', JSON.stringify({ tw, us, index: Object.keys(index) }))
if (!tw && !us) { console.error('沒有任何行情資料，請先執行 npm run data:fetch'); process.exit(1) }
