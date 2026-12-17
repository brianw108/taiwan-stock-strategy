import type { RawBar } from '../../engine'

export type Market = 'tw' | 'us'

export interface ScanRow {
  code: string; name: string; mkt: string
  c: number; chg: number; pct: number
  vol: number; vr: number | null
  a100: boolean | null; ppp: 'ppp' | 'reverse' | null; q: 'bull' | 'bear' | 'neutral' | null
  bull: number; bear: number; strike: 'bull' | 'bear' | null
  sig: [id: string, age: number][]
  sp: number[]
}
export interface Scan { market: Market; date: string; rows: ScanRow[] }
export interface StockFile { code: string; name: string; mkt: string; bars: RawBar[] }
export interface IndexInfo { name: string; market: Market; date: string; c: number; pct: number; a100: boolean | null; ppp: string | null; q: string | null; ma60: number | null }
export interface Meta {
  generatedAt: string
  tw: { date: string; count: number; days: number } | null
  us: { date: string; count: number } | null
  index: Record<string, IndexInfo>
}

const cache = new Map<string, Promise<unknown>>()
function get<T>(path: string): Promise<T> {
  let p = cache.get(path) as Promise<T> | undefined
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}data/${path}`, { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`讀不到 ${path}（HTTP ${r.status}）`)
      return r.json() as Promise<T>
    })
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return p
}

export interface AlertItem {
  code: string; name: string; mkt: string; c: number; pct: number; vol: number
  side: 'bull' | 'bear'; tier: 'homerun' | 'aligned' | 'laowang'; ids: string[]; score: number
  ma5: number | null; ma10: number | null
}
export type AlertSide = { date: string; long: AlertItem[]; short: AlertItem[] } | null
export const loadAlerts = () => get<{ tw: AlertSide; us: AlertSide }>('alerts.json')
export const loadMeta = () => get<Meta>('meta.json')
export const loadScan = (m: Market) => get<Scan>(`${m}/scan.json`)
const WORKER = 'https://stock-signal-worker.stock-signal-worker.workers.dev'
/** 美股清單沒有的代號（例如 RBLX、CRWV）：改向 Worker 當場抓資料 */
export const loadStock = (m: Market | 'index', code: string): Promise<StockFile> => {
  const p = get<StockFile>(`${m}/${encodeURIComponent(code)}.json`)
  if (m !== 'us') return p
  return p.catch(() => {
    const key = `live:${code}`
    let q = cache.get(key) as Promise<StockFile> | undefined
    if (!q) {
      q = fetch(`${WORKER}/stock/us?code=${encodeURIComponent(code)}`).then((r) => { if (!r.ok) throw new Error(`找不到 ${code}`); return r.json() as Promise<StockFile> })
      q.catch(() => cache.delete(key))
      cache.set(key, q)
    }
    return q
  })
}

export const ymd = (d: string) => (d.length === 8 ? `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6, 8)}` : d)
export const fmt = (v: number | null | undefined, d = 2) =>
  v == null ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: v >= 1000 ? Math.min(d, 1) : d })
export const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`
export const dirClass = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat')
