import { useCallback, useEffect, useState } from 'react'

/** localStorage 狀態（自選股、練習紀錄、偏好設定都存在使用者自己的瀏覽器） */
export function useStored<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const k = `ssl:${key}`
  const [val, setVal] = useState<T>(() => {
    try {
      const s = localStorage.getItem(k)
      return s ? (JSON.parse(s) as T) : initial
    } catch {
      return initial
    }
  })
  const set = useCallback((v: T | ((p: T) => T)) => {
    setVal((prev) => {
      const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v
      try { localStorage.setItem(k, JSON.stringify(next)) } catch { /* 無痕模式或空間已滿：只留在記憶體 */ }
      return next
    })
  }, [k])
  return [val, set]
}

export function useHashRoute(): string[] {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const [parts, setParts] = useState(read)
  useEffect(() => {
    const on = () => { setParts(read()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return parts
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean } {
  const [st, setSt] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true })
  useEffect(() => {
    let live = true
    setSt({ data: null, error: null, loading: true })
    fn().then(
      (data) => live && setSt({ data, error: null, loading: false }),
      (e) => live && setSt({ data: null, error: String(e?.message ?? e), loading: false }),
    )
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return st
}

export interface ReplayTrade { t: string; act: '買進' | '賣出' | '放空' | '回補'; price: number }
export interface ReplaySession {
  id: number; market: string; code: string; name: string
  from: string; to: string; bars: number
  pnlPct: number; trades: ReplayTrade[]
}
