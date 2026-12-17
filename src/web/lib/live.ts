import { useEffect, useMemo, useState } from 'react'
import type { Market } from './data'

/** 盤中即時報價：開盤時間每 30 秒向 Worker /quote 抓一次；收盤後抓一次今天的收盤價 */
const WORKER = 'https://stock-signal-worker.stock-signal-worker.workers.dev'

export interface LiveQuote {
  c: number
  /** 今日漲跌幅（%），以昨收計算 */
  pct: number
  /** 報價日期 YYYYMMDD（交易所當地） */
  t: string
  /** 報價時間 HH:MM */
  time: string
  /** true＝盤中；false＝已收盤 */
  open: boolean
}

function parts(tz: string, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]))
  return { wd: p.weekday as string, date: `${p.year}${p.month}${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
}

/** 現在是否為該市場的盤中時間（不含休市日判斷；休市日抓到的報價日期不是今天，會顯示為收盤） */
export function marketOpen(market: Market, now = new Date()): boolean {
  const x = parts(market === 'tw' ? 'Asia/Taipei' : 'America/New_York', now)
  if (x.wd === 'Sat' || x.wd === 'Sun') return false
  return market === 'tw' ? x.min >= 9 * 60 && x.min <= 13 * 60 + 30 : x.min >= 9 * 60 + 30 && x.min < 16 * 60
}

export function marketToday(market: Market, now = new Date()): string {
  return parts(market === 'tw' ? 'Asia/Taipei' : 'America/New_York', now).date
}

/** 傳回 code → 即時報價。codes 上限 50 檔，超過只取前 50 */
export function useLive(market: Market, codes: string[]): Map<string, LiveQuote> {
  const key = useMemo(() => [...new Set(codes)].slice(0, 50).join(','), [codes])
  const [map, setMap] = useState<Map<string, LiveQuote>>(new Map())
  useEffect(() => {
    if (!key) return
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      const open = marketOpen(market)
      let ok = false
      try {
        const r = await fetch(`${WORKER}/quote?${market === 'us' ? 'market=us&' : ''}codes=${encodeURIComponent(key)}`)
        if (!r.ok) throw new Error(String(r.status))
        const j = (await r.json()) as { quotes?: { code: string; c: number; prev: number; t: string; time: string }[] }
        const today = marketToday(market)
        const m = new Map<string, LiveQuote>()
        for (const q of j.quotes ?? []) {
          // 只採用今天的報價；休市日或盤前抓到的是前一天，交給原本的收盤資料
          if (q.t !== today || !Number.isFinite(q.c) || !(q.prev > 0)) continue
          m.set(q.code, { c: q.c, pct: Math.round(((q.c - q.prev) / q.prev) * 10000) / 100, t: q.t, time: (q.time ?? '').slice(0, 5), open })
        }
        if (!stop) setMap(m)
        ok = true
      } catch { /* 抓不到就沿用原本的收盤資料 */ }
      // 失敗（證交所偶爾回錯誤）5 秒後重試；盤中成功則 30 秒後更新
      if (!stop && (open || !ok)) timer = setTimeout(tick, ok ? 30_000 : 5_000)
    }
    tick()
    return () => { stop = true; if (timer) clearTimeout(timer) }
  }, [market, key])
  return map
}

/** 「● 盤中 10:42」或「收盤 12/17」 */
export function liveLabel(q: LiveQuote | undefined): string {
  if (!q) return ''
  return q.open ? `● 盤中 ${q.time}` : `收盤 ${q.t.slice(4, 6)}/${q.t.slice(6)}`
}
