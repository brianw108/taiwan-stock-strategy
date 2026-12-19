import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CRON_EVERY5, CRON_US, CRON_US_CLOSE, slotAt, usSlotAt } from '../worker/intraday'

/** Cloudflare 的 cron 星期：數字 1-5 是週日到週四，必須寫 MON-FRI 才會包含週五 */
const crons = (readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8').match(/crons\s*=\s*\[([^\]]*)\]/)?.[1] ?? '')
  .split(',').map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean)

/** 簡化版 cron 比對（只支援這個專案用到的寫法：*、*\/n、a-b、單一數字、MON-FRI） */
function hit(cron: string, t: Date): boolean {
  const [mi, h, , , dow] = cron.split(' ')
  const ok = (f: string, v: number) => f === '*' || (f.startsWith('*/') ? v % Number(f.slice(2)) === 0 : f.includes('-') ? v >= Number(f.split('-')[0]) && v <= Number(f.split('-')[1]) : Number(f) === v)
  const days = dow === 'MON-FRI' ? [1, 2, 3, 4, 5] : dow === '*' ? [0, 1, 2, 3, 4, 5, 6] : []
  return ok(mi, t.getUTCMinutes()) && ok(h, t.getUTCHours()) && days.includes(t.getUTCDay())
}

describe('Worker 排程', () => {
  it('wrangler.toml 的星期一律寫 MON-FRI，程式裡的 cron 字串與設定一致', () => {
    expect(crons.length).toBeGreaterThan(0)
    for (const c of crons) expect(c.split(' ')[4]).toBe('MON-FRI')
    for (const c of [CRON_EVERY5, CRON_US, CRON_US_CLOSE]) expect(crons).toContain(c)
  })

  it('週五台股 13:40（UTC 05:40）會觸發並對應到 tw_auto', () => {
    const t = new Date('2026-12-18T05:40:00Z') // 週五
    expect(t.getUTCDay()).toBe(5)
    expect(hit(CRON_EVERY5, t)).toBe(true)
    expect(slotAt(t)).toBe('tw_auto')
  })

  it('週五美股收盤後 16:10（冬令 UTC 21:10、夏令 UTC 20:10，都還是週五）會觸發並對應到 us_auto', () => {
    for (const iso of ['2026-12-18T21:10:00Z', '2026-07-17T20:10:00Z']) {
      const t = new Date(iso)
      expect(t.getUTCDay()).toBe(5)
      expect(hit(CRON_US_CLOSE, t)).toBe(true)
      expect(usSlotAt(t)).toBe('us_auto')
    }
  })

  it('週五美股開盤時段（美東 09:15、10:30）也會觸發', () => {
    for (const [iso, slot] of [['2026-12-18T14:15:00Z', 'us_open'], ['2026-12-18T15:30:00Z', 'us_hour']] as const) {
      const t = new Date(iso)
      expect(hit(CRON_US, t)).toBe(true)
      expect(usSlotAt(t)).toBe(slot)
    }
  })

  it('週六不觸發', () => {
    expect(hit(CRON_EVERY5, new Date('2026-12-19T05:40:00Z'))).toBe(false)
    expect(hit(CRON_US_CLOSE, new Date('2026-12-19T21:10:00Z'))).toBe(false)
  })
})
