/**
 * 台股日行情抓取：每個交易日只打 2 次官方端點（證交所全上市 + 櫃買全上櫃），
 * 存成 market-data/tw/daily/YYYYMMDD.json。已有的日期不重抓，所以平日只多抓 1 天；
 * 第一次執行會自動回補 BACKFILL_DAYS 個交易日（視來源速度約 30–90 分鐘，只會發生一次）。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR, fetchJson, num, readJson, sleep, taipeiNow, writeJson } from './util'

const DAILY = join(DATA_DIR, 'tw', 'daily')
const HOLIDAYS = join(DATA_DIR, 'tw', 'holidays.json')
const TARGET_DAYS = Number(process.env.BACKFILL_DAYS ?? 450)
const DELAY_MS = Number(process.env.FETCH_DELAY_MS ?? 2500)

/** 只收普通股（4 碼數字）與 ETF（00 開頭），排除權證、牛熊證、特別股等 */
const CODE_RE = /^(\d{4}|00\d{2,4}[A-Z]?)$/

export type DailyRow = [code: string, name: string, market: 'T' | 'O', o: number, h: number, l: number, c: number, v: number]

interface Table { title?: string; fields?: string[]; data?: string[][] }

function pick(fields: string[], row: string[], name: string) {
  const i = fields.indexOf(name)
  return i >= 0 ? row[i] : undefined
}

async function fetchTwse(ymd: string): Promise<DailyRow[] | null> {
  const j = await fetchJson<{ stat?: string; tables?: Table[] }>(
    `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${ymd}&type=ALLBUT0999&response=json`,
  )
  const t = j.tables?.find((x) => x.fields?.includes('證券代號') && x.fields.includes('收盤價'))
  if (j.stat !== 'OK' || !t?.fields || !t.data?.length) {
    // 只有證交所明確回覆「沒有符合條件的資料」才當作休市；其他異常回應一律視為失敗，下次重試
    if (typeof j.stat === 'string' && j.stat.includes('沒有符合')) return null
    throw new Error(`證交所回應異常：${String(j.stat).slice(0, 40)}`)
  }
  const out: DailyRow[] = []
  for (const r of t.data) {
    const code = (pick(t.fields, r, '證券代號') ?? '').trim()
    if (!CODE_RE.test(code)) continue
    const o = num(pick(t.fields, r, '開盤價')), h = num(pick(t.fields, r, '最高價'))
    const l = num(pick(t.fields, r, '最低價')), c = num(pick(t.fields, r, '收盤價'))
    const v = num(pick(t.fields, r, '成交股數'))
    if (o == null || h == null || l == null || c == null || !v) continue // 當日無成交
    out.push([code, (pick(t.fields, r, '證券名稱') ?? '').trim(), 'T', o, h, l, c, v])
  }
  return out
}

async function fetchTpex(ymd: string): Promise<DailyRow[] | null> {
  const d = `${ymd.slice(0, 4)}/${ymd.slice(4, 6)}/${ymd.slice(6, 8)}`
  const j = await fetchJson<{ stat?: string; tables?: Table[] }>(
    `https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${d}&type=EW&response=json`,
  )
  const out: DailyRow[] = []
  for (const t of j.tables ?? []) {
    const fields = t.fields?.map((x) => x.trim()) // 櫃買的欄名前後帶空白
    if (!fields?.includes('代號') || !t.data) continue
    for (const r of t.data) {
      const code = (pick(fields, r, '代號') ?? '').trim()
      if (!CODE_RE.test(code)) continue
      const o = num(pick(fields, r, '開盤')), h = num(pick(fields, r, '最高'))
      const l = num(pick(fields, r, '最低')), c = num(pick(fields, r, '收盤'))
      const v = num(pick(fields, r, '成交股數'))
      if (o == null || h == null || l == null || c == null || !v) continue
      out.push([code, (pick(fields, r, '名稱') ?? '').trim(), 'O', o, h, l, c, v])
    }
  }
  return out.length ? out : null
}

function prevDay(ymd: string): string {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)))
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10).replace(/-/g, '')
}
const isWeekend = (ymd: string) => {
  const w = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8))).getUTCDay()
  return w === 0 || w === 6
}

async function main() {
  const have = new Set(existsSync(DAILY) ? readdirSync(DAILY).map((f) => f.slice(0, 8)) : [])
  const holidays = new Set(readJson<string[]>(HOLIDAYS, []))
  const { ymd: today, hour } = taipeiNow()
  let day = today
  let count = 0, fetched = 0, failed = 0
  // 由今天往回走，直到湊滿 TARGET_DAYS 個交易日
  for (let guard = 0; count < TARGET_DAYS && guard < TARGET_DAYS * 2 + 30; guard++, day = prevDay(day)) {
    if (isWeekend(day) || holidays.has(day)) continue
    if (have.has(day)) { count++; continue }
    if (day === today && hour < 15) continue // 今天的收盤資料還沒出來
    try {
      const [twse, tpex] = await Promise.all([fetchTwse(day), fetchTpex(day).catch(() => null)])
      if (!twse) {
        // 非交易日（國定假日、颱風假）；今天的話可能只是還沒公布，不記入假日
        if (day !== today) holidays.add(day)
      } else if (!tpex) {
        // 寧可這天先不存，也不要存一份缺上櫃的資料；下次執行會再補
        console.log(`${day} 櫃買資料抓不到（尚未公布或來源忙線），下次再補`)
        if (day !== today) failed++
      } else {
        writeJson(join(DAILY, `${day}.json`), { date: day, rows: [...twse, ...tpex] })
        count++; fetched++
        if (fetched % 20 === 0) console.log(`已抓 ${fetched} 天（目前到 ${day}）`)
      }
    } catch (e) {
      failed++
      console.warn(`${day} 抓取失敗：${String(e)}`)
      if (failed > 15) throw new Error('連續失敗過多，中止（可能被來源限流）')
    }
    await sleep(DELAY_MS)
  }
  writeJson(HOLIDAYS, [...holidays].sort())
  console.log(`台股：新抓 ${fetched} 天，資料庫共 ${count} 個交易日，失敗 ${failed}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
