/** 模擬交易帳本：存本機，設定了雲端（Cloudflare Worker）就自動雙向同步 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { emptyBook, merge, setWatched, watchKeys, type Book, type Position } from './paper'

export interface CloudCfg { url: string; key: string }

async function pull(cfg: CloudCfg): Promise<Book | null> {
  const r = await fetch(`${cfg.url.replace(/\/$/, '')}/book`, { headers: { Authorization: `Bearer ${cfg.key}` } })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(`雲端讀取失敗（HTTP ${r.status}）`)
  return (await r.json()) as Book
}
async function pushBook(cfg: CloudCfg, b: Book) {
  const r = await fetch(`${cfg.url.replace(/\/$/, '')}/book`, {
    method: 'PUT', headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  })
  if (!r.ok) throw new Error(`雲端寫入失敗（HTTP ${r.status}）`)
}

/** 雲端設定也是全 App 共用一份：在設定欄按「儲存並同步」，帳本那邊立刻拿到新設定 */
const CFG_KEY = 'ssl:cloud'
const DEFAULT_URL = 'https://stock-signal-worker.stock-signal-worker.workers.dev'
/** 舊的 Worker（在公司 HAPP 帳戶），已搬家：存過這個網址的裝置自動改用新網址 */
const OLD_URL = 'https://stock-signal-worker.brian3-wu.workers.dev'
/** 一鍵設定連結：#/setup/<密語>。密語在 # 後面不會送到伺服器；設定好後立刻從網址列拿掉 */
try {
  const m = location.hash.match(/^#\/setup\/([^/?#]+)/)
  if (m) {
    localStorage.setItem(CFG_KEY, JSON.stringify({ url: DEFAULT_URL, key: decodeURIComponent(m[1]).trim() }))
    history.replaceState(null, '', `${location.pathname}${location.search}#/paper`)
  }
} catch { /* 忽略 */ }
/** 部署時內建的密語（GitHub secret BOOK_KEY）：每台裝置打開就自動同步，不用設定 */
const BUILT_IN: CloudCfg = { url: DEFAULT_URL, key: (import.meta.env.VITE_BOOK_KEY as string | undefined) ?? '' }
let cfgNow: CloudCfg = (() => {
  try {
    const s = localStorage.getItem(CFG_KEY)
    const saved = s ? (JSON.parse(s) as CloudCfg) : null
    if (saved && saved.url.replace(/\/$/, '') === OLD_URL) { saved.url = DEFAULT_URL; localStorage.setItem(CFG_KEY, JSON.stringify(saved)) }
    return saved?.url && saved.key ? saved : BUILT_IN.key ? BUILT_IN : { url: '', key: '' }
  } catch { return BUILT_IN }
})()
const cfgSubs = new Set<() => void>()
function setCfgNow(v: CloudCfg | ((p: CloudCfg) => CloudCfg)) {
  cfgNow = typeof v === 'function' ? v(cfgNow) : v
  try { localStorage.setItem(CFG_KEY, JSON.stringify(cfgNow)) } catch { /* 忽略 */ }
  cfgSubs.forEach((f) => f())
}
export function useCloudCfg(): [CloudCfg, typeof setCfgNow] {
  const cfg = useSyncExternalStore((f) => { cfgSubs.add(f); return () => { cfgSubs.delete(f) } }, () => cfgNow)
  return [cfg, setCfgNow]
}

/** 全 App 共用一份帳本，寫入立即存進 localStorage（不等畫面更新，切頁也不會遺失） */
const KEY = 'ssl:paper'
let current: Book = (() => { try { const s = localStorage.getItem(KEY); return s ? (JSON.parse(s) as Book) : emptyBook() } catch { return emptyBook() } })()
/** 舊版自選存在這台裝置的 localStorage（ssl:watch）：第一次載入時搬進帳本，之後跟著雲端同步 */
try {
  if (!current.watch) {
    const old = JSON.parse(localStorage.getItem('ssl:watch') ?? '[]') as unknown
    const keys = Array.isArray(old) ? old.filter((k): k is string => typeof k === 'string') : []
    current = { ...current, watch: keys.map((key, i) => ({ key, at: new Date((keys.length - i) * 1000).toISOString() })) }
    localStorage.setItem(KEY, JSON.stringify(current))
  }
} catch { /* 忽略 */ }
const subs = new Set<() => void>()
function setBook(next: Book | ((b: Book) => Book)) {
  current = typeof next === 'function' ? next(current) : next
  try { localStorage.setItem(KEY, JSON.stringify(current)) } catch { /* 空間不足：只留記憶體 */ }
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }

export function useBook() {
  const book = useSyncExternalStore(subscribe, () => current)
  const [cfg] = useCloudCfg()
  const [sync, setSync] = useState<{ state: 'off' | 'syncing' | 'ok' | 'error'; msg?: string }>({ state: cfg.url ? 'syncing' : 'off' })

  const syncNow = useCallback(async () => {
    if (!cfg.url || !cfg.key) { setSync({ state: 'off' }); return }
    setSync({ state: 'syncing' })
    try {
      const remote = await pull(cfg)
      const merged = remote ? merge(current, remote) : current
      setBook(merged)
      await pushBook(cfg, merged)
      setSync({ state: 'ok', msg: new Date().toLocaleTimeString('zh-TW') })
    } catch (e) {
      setSync({ state: 'error', msg: String((e as Error).message ?? e) })
    }
  }, [cfg])

  useEffect(() => { void syncNow() }, [syncNow])
  // App 從背景切回前景（或電腦切回這個分頁）時自動同步，另一台改的資料馬上看得到
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') void syncNow() }
    document.addEventListener('visibilitychange', on)
    window.addEventListener('focus', on)
    return () => { document.removeEventListener('visibilitychange', on); window.removeEventListener('focus', on) }
  }, [syncNow])

  const save = useCallback((p: Position) => {
    const now = new Date().toISOString()
    const next = { ...p, updatedAt: now }
    setBook((b) => ({ ...b, positions: [next, ...b.positions.filter((x) => x.id !== p.id)], updatedAt: now }))
    setTimeout(() => void syncNow(), 50)
  }, [syncNow])

  return { book, save, sync, syncNow }
}

/** 自選清單（跟帳本一起同步到雲端，手機電腦共用） */
export function useWatch(): [string[], (key: string, on: boolean) => void] {
  const { book, syncNow } = useBook()
  const keys = watchKeys(book)
  const set = useCallback((key: string, on: boolean) => {
    setBook((b) => setWatched(b, key, on))
    setTimeout(() => void syncNow(), 50)
  }, [syncNow])
  return [keys, set]
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
