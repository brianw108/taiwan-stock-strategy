/**
 * 美股與大盤指數：Yahoo Finance chart API，一檔一次請求抓 2 年日線。
 * Yahoo 偶爾限流，單檔失敗就保留上次的檔案，不讓整個流程失敗。
 */
import { join } from 'node:path'
import { DATA_DIR, dropUnfinished, fetchJson, round, sleep, writeJson } from './util'
import { INDEXES, US_SYMBOLS } from './us-symbols'

interface YChart {
  chart: { result?: { timestamp?: number[]; meta: { exchangeTimezoneName?: string; currentTradingPeriod?: { regular?: { start: number; end: number } } }; indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] } }[] }
}

async function fetchYahoo(symbol: string) {
  const j = await fetchJson<YChart>(
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`, 2, 20000,
  )
  const r = j.chart.result?.[0]
  if (!r?.timestamp) throw new Error('no data')
  const q = r.indicators.quote[0]
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: r.meta.exchangeTimezoneName ?? 'America/New_York' })
  const bars: [string, number, number, number, number, number][] = []
  let lastTs: number | undefined
  r.timestamp.forEach((ts, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i]
    if (o == null || h == null || l == null || c == null) return
    bars.push([fmt.format(new Date(ts * 1000)).replace(/-/g, ''), round(o), round(h), round(l), round(c), q.volume[i] ?? 0])
    lastTs = ts
  })
  // 盤中執行（例如推上 main 觸發的建置）時，不把還沒收盤的當天 K 線當成收盤
  return dropUnfinished(bars, lastTs, r.meta.currentTradingPeriod?.regular)
}

async function main() {
  const jobs: { file: string; yahoo: string; code: string; name: string }[] = [
    ...INDEXES.map(([key, yahoo, name]) => ({ file: join(DATA_DIR, 'index', `${key}.json`), yahoo, code: key, name })),
    ...US_SYMBOLS.map(([s, name]) => ({ file: join(DATA_DIR, 'us', `${s}.json`), yahoo: s, code: s, name })),
  ]
  let ok = 0
  const bad: string[] = []
  for (const j of jobs) {
    try {
      const bars = await fetchYahoo(j.yahoo)
      if (bars.length < 10) throw new Error('too few bars')
      writeJson(j.file, { code: j.code, name: j.name, bars })
      ok++
    } catch {
      bad.push(j.code)
    }
    await sleep(350)
  }
  console.log(`Yahoo：成功 ${ok}／${jobs.length}${bad.length ? `，失敗（沿用舊檔）：${bad.join(', ')}` : ''}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
