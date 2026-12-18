import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/** 原始行情儲存區（CI 上是 market-data 分支的 checkout；本機為被 gitignore 的資料夾） */
export const DATA_DIR = resolve(process.env.MARKET_DATA_DIR ?? 'market-data')
/** 前端讀取的靜態資料輸出位置 */
export const OUT_DIR = resolve(process.env.OUT_DIR ?? 'public/data')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function fetchJson<T = unknown>(url: string, tries = 3, timeoutMs = 30000): Promise<T> {
  let lastErr: unknown
  for (let k = 0; k < tries; k++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return (await res.json()) as T
    } catch (e) {
      lastErr = e
      await sleep(3000 * (k + 1))
    }
  }
  throw new Error(`fetch failed ${url}: ${String(lastErr)}`)
}

export function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

export function writeJson(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data))
}

/** "1,234.50" → 1234.5；"--"、空字串 → null */
export function num(s: unknown): number | null {
  if (typeof s === 'number') return Number.isFinite(s) ? s : null
  if (typeof s !== 'string') return null
  const v = Number(s.replace(/,/g, '').trim())
  return Number.isFinite(v) && s.trim() !== '' ? v : null
}

/** 台北時間的今天與現在幾點 */
export function taipeiNow(): { ymd: string; hour: number } {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false,
  }).formatToParts(new Date())
  const g = (t: string) => p.find((x) => x.type === t)!.value
  return { ymd: `${g('year')}${g('month')}${g('day')}`, hour: Number(g('hour')) % 24 }
}

export const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d

/**
 * Yahoo 日線在交易時段內會回傳「今天還沒收完」的盤中 K 線。
 * 最後一根若屬於目前這個交易時段、且收盤後還不到 10 分鐘，就丟掉，只用已收盤的 K 線算訊號。
 *   lastTs：最後一根 K 線的時間戳（秒）；regular：Yahoo meta.currentTradingPeriod.regular
 */
export function dropUnfinished<T>(bars: T[], lastTs: number | undefined, regular: { start: number; end: number } | undefined, now = Date.now() / 1000): T[] {
  if (!bars.length || lastTs == null || !regular) return bars
  return lastTs >= regular.start && now < regular.end + 600 ? bars.slice(0, -1) : bars
}
