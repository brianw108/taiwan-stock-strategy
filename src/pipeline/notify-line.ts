/**
 * 每日進場標的 → LINE 推播（LINE Messaging API）。
 * 需要 GitHub Secrets：LINE_CHANNEL_ACCESS_TOKEN、LINE_USER_ID；沒設定就跳過、不算失敗。
 * 同一個市場同一個交易日只推一次：已推過的日期記在 market-data/notified.json。
 */
import { join } from 'node:path'
import { DEF } from '../engine'
import type { AlertItem } from './build'
import { OUT_DIR, readJson, writeJson } from './util'

type Side = { date: string; long: AlertItem[]; short: AlertItem[] } | null
const TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN
const TO = process.env.LINE_USER_ID
const SITE = process.env.SITE_URL ?? 'https://brianw108.github.io/taiwan-stock-strategy/'
const TOP = Number(process.env.ALERT_TOP ?? 8)
const STATE = process.env.NOTIFIED_FILE ?? 'market-data/notified.json'

const ymd = (d: string) => `${d.slice(4, 6)}/${d.slice(6, 8)}`
const names = (ids: string[]) => ids.map((id) => DEF[id]?.name ?? id).join('、')
const line = (x: AlertItem) =>
  `${x.tier === 'homerun' ? '⚾💥 全壘打 ' : x.tier === 'aligned' ? '◎ ' : '・'}${x.code} ${x.name} ${x.c}（${x.pct > 0 ? '+' : ''}${x.pct}%）\n   ${names(x.ids)}`

export function message(label: string, s: NonNullable<Side>): string {
  const part = (title: string, list: AlertItem[]) =>
    list.length ? `【${title}】${list.length} 檔${list.some((x) => x.tier === 'homerun') ? `（全壘打 ${list.filter((x) => x.tier === 'homerun').length}）` : ''}${list.length > TOP ? `，列前 ${TOP}` : ''}\n${list.slice(0, TOP).map(line).join('\n')}` : `【${title}】今天沒有`
  return [`⚾ 好球帶｜${label} ${ymd(s.date)} 收盤進場訊號`, part('做多', s.long), part('做空', s.short), `只列大方向順向的：100 日線同側，且 60、100 日線同方向走（四線糾結表態只看 100 日線）\n⚾💥 全壘打＝再加上 PPP／逆PPP 排列\n◎ 大方向同向＝尚未排成 PPP\n出場：越過 10 日線超過 1% 或連兩天，一次全出\n${SITE}`].join('\n\n')
}

async function push(text: string) {
  const r = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ to: TO, messages: [{ type: 'text', text: text.slice(0, 4900) }] }),
  })
  if (!r.ok) throw new Error(`LINE 推播失敗 HTTP ${r.status}：${await r.text()}`)
}

async function main() {
  if (!TOKEN || !TO) { console.log('未設定 LINE_CHANNEL_ACCESS_TOKEN／LINE_USER_ID，略過推播'); return }
  const alerts = readJson<{ tw: Side; us: Side }>(join(OUT_DIR, 'alerts.json'), { tw: null, us: null })
  const done = readJson<Record<string, string>>(STATE, {})
  for (const [key, label] of [['tw', '台股'], ['us', '美股']] as const) {
    const s = alerts[key]
    if (!s || done[key] === s.date) continue
    await push(message(label, s))
    done[key] = s.date
    console.log(`已推播 ${label} ${s.date}：做多 ${s.long.length}、做空 ${s.short.length}`)
  }
  writeJson(STATE, done)
}

if (!process.env.NO_MAIN) main().catch((e) => { console.error(e); process.exit(1) })
