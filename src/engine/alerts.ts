import { DEF } from './catalog'
import type { Analysis, Side } from './types'

/**
 * 「進場標的」（每日通知與模擬交易候選清單共用）：
 *   主要看老王：今天新觸發 ≥ 1 個老王的進場訊號，且該方向分數 ≥ 40、反方向 < 30。
 *   輔助看相場式的大方向（只看 100 日線與 PPP，不看相場式的進場訊號）：
 *     全壘打   ＝ 做多：收盤在 100 日線之上「且」PPP；做空：100 日線之下「且」逆PPP
 *     大方向同向 ＝ 只有 100 日線同向，還沒排成 PPP／逆PPP
 *     僅老王   ＝ 其餘
 */
export const ALERT_MIN = 40
export const ALERT_MAX_OPPOSITE = 30

/** 老王的趨勢／出場類訊號裡，影片明確當作進場點的（做多：四海遊龍；做空：三聲無奈、四面楚歌、破前低、破大量低點、多方缺口封閉＝假突破） */
export const LAOWANG_EXTRA_ENTRY = new Set(['si_hai', 'san_sheng', 'si_mian', 'break_prev_low', 'bigvol_break_low', 'gap_fill_up'])

/** 較弱的訊號：單獨出現不通知，要同方向還有其他老王進場訊號才算 */
export const WEAK_ALONE = new Set(['kd_gold_low', 'gap_up', 'gap_fill_down', 'gap_fill_up'])

export type Tier = 'homerun' | 'aligned' | 'laowang'
export const TIER_RANK: Record<Tier, number> = { homerun: 2, aligned: 1, laowang: 0 }

export interface Candidate {
  side: Side
  tier: Tier
  /** 老王今天觸發的進場訊號 */
  ids: string[]
  score: number
}

export function entryCandidates(a: Analysis): Candidate[] {
  const L = a.ma[5].length - 1
  if (L < 0) return []
  const { above100, ppp } = a.state
  const out: Candidate[] = []
  for (const side of ['bull', 'bear'] as Side[]) {
    const ids = [...new Set(a.signals
      .filter((s) => s.i === L && s.side === side && DEF[s.id]?.source === 'laowang' && (DEF[s.id].kind === 'entry' || LAOWANG_EXTRA_ENTRY.has(s.id)))
      .map((s) => s.id))]
    if (!ids.some((id) => !WEAK_ALONE.has(id))) continue
    const mine = side === 'bull' ? a.score.bull : a.score.bear
    const opp = side === 'bull' ? a.score.bear : a.score.bull
    if (mine < ALERT_MIN || opp >= ALERT_MAX_OPPOSITE) continue
    const dirOk = side === 'bull' ? above100 === true : above100 === false
    const pppOk = side === 'bull' ? ppp === 'ppp' : ppp === 'reverse'
    out.push({ side, tier: dirOk && pppOk ? 'homerun' : dirOk ? 'aligned' : 'laowang', ids, score: mine })
  }
  return out
}
