/** 模擬交易帳本：存本機，設定了雲端（Cloudflare Worker）就自動雙向同步 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { emptyBook, merge, type Book, type Position } from './paper'
import { useStored } from './store'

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

export function useCloudCfg() {
  return useStored<CloudCfg>('cloud', { url: '', key: '' })
}

/** 全 App 共用一份帳本，寫入立即存進 localStorage（不等畫面更新，切頁也不會遺失） */
const KEY = 'ssl:paper'
let current: Book = (() => { try { const s = localStorage.getItem(KEY); return s ? (JSON.parse(s) as Book) : emptyBook() } catch { return emptyBook() } })()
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

  const save = useCallback((p: Position) => {
    const now = new Date().toISOString()
    const next = { ...p, updatedAt: now }
    setBook((b) => ({ positions: [next, ...b.positions.filter((x) => x.id !== p.id)], updatedAt: now }))
    setTimeout(() => void syncNow(), 50)
  }, [syncNow])

  return { book, save, sync, syncNow }
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
