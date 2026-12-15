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
    p = fetch(`${import.meta.env.BASE_URL}data/${path}`).then((r) => {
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
  side: 'bull' | 'bear'; tier: 'homerun' | 'laowang'; ids: string[]; aiba: string[]; score: number; strike: boolean
  ma5: number | null; ma10: number | null
}
export type AlertSide = { date: string; long: AlertItem[]; short: AlertItem[] } | null
export const loadAlerts = () => get<{ tw: AlertSide; us: AlertSide }>('alerts.json')
export const loadMeta = () => get<Meta>('meta.json')
export const loadScan = (m: Market) => get<Scan>(`${m}/scan.json`)
export const loadStock = (m: Market | 'index', code: string) => get<StockFile>(`${m}/${encodeURIComponent(code)}.json`)

export const ymd = (d: string) => (d.length === 8 ? `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6, 8)}` : d)
export const fmt = (v: number | null | undefined, d = 2) =>
  v == null ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: v >= 1000 ? Math.min(d, 1) : d })
export const pct = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}%`
export const dirClass = (v: number) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat')
