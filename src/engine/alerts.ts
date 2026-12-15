import { DEF } from './catalog'
import type { Analysis, Side } from './types'

/**
 * 「進場標的」（每日通知與模擬交易候選清單共用）：
 *   主要看老王：今天新觸發 ≥ 1 個老王的進場訊號（kind = entry），且該方向分數 ≥ 40、反方向 < 30。
 *   輔助看相場式：同方向的相場式進場訊號在今天或昨天也觸發 → 「全壘打」。
 *   只有相場式、沒有老王訊號的不列入。
 */
export const ALERT_MIN = 40
export const ALERT_MAX_OPPOSITE = 30
/** 相場式輔助訊號可往回看幾根（0＝只看今天；1＝今天或昨天） */
export const AIBA_LOOKBACK = 1

/** 老王的趨勢／出場類訊號裡，影片明確當作進場點的（做多：四海遊龍；做空：三聲無奈、四面楚歌、破前低、破大量低點、多方缺口封閉＝假突破） */
export const LAOWANG_EXTRA_ENTRY = new Set(['si_hai', 'san_sheng', 'si_mian', 'break_prev_low', 'bigvol_break_low', 'gap_fill_up'])

export interface Candidate {
  side: Side
  tier: 'homerun' | 'laowang'
  /** 老王今天觸發的進場訊號 */
  ids: string[]
  /** 相場式同方向的輔助訊號（今天或昨天） */
  aiba: string[]
  score: number
  strike: boolean
}

export function entryCandidates(a: Analysis): Candidate[] {
  const L = a.ma[5].length - 1
  if (L < 0) return []
  const out: Candidate[] = []
  for (const side of ['bull', 'bear'] as Side[]) {
    const entry = (src: 'laowang' | 'aiba', back: number) => [...new Set(a.signals
      .filter((s) => s.i >= L - back && s.i <= L && s.side === side && (DEF[s.id]?.kind === 'entry' || (src === 'laowang' && LAOWANG_EXTRA_ENTRY.has(s.id))) && DEF[s.id].source === src)
      .map((s) => s.id))]
    const ids = entry('laowang', 0)
    if (!ids.length) continue
    const mine = side === 'bull' ? a.score.bull : a.score.bear
    const opp = side === 'bull' ? a.score.bear : a.score.bull
    if (mine < ALERT_MIN || opp >= ALERT_MAX_OPPOSITE) continue
    const aiba = entry('aiba', AIBA_LOOKBACK)
    out.push({ side, tier: aiba.length ? 'homerun' : 'laowang', ids, aiba, score: mine, strike: a.score.strike === side })
  }
  return out
}
