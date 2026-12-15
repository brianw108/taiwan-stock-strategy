import { DEF, SOURCE_NAME, type Side } from '../../engine'

export function Spark({ data, w = 84, h = 28 }: { data: number[]; w?: number; h?: number }) {
  if (data.length < 2) return <svg width={w} height={h} />
  const lo = Math.min(...data), hi = Math.max(...data), r = hi - lo || 1
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - lo) / r) * (h - 4)).toFixed(1)}`).join(' ')
  const up = data[data.length - 1] >= data[0]
  return (
    <svg width={w} height={h} className="spark" aria-hidden>
      <polyline points={pts} fill="none" stroke={up ? 'var(--up)' : 'var(--down)'} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

export function SigBadge({ id, age, onClick }: { id: string; age?: number; onClick?: () => void }) {
  const d = DEF[id]
  if (!d) return null
  return (
    <span className={`badge ${d.side} src-${d.source}`} title={`${SOURCE_NAME[d.source]}｜${d.rule}`} onClick={onClick}>
      {d.name}{age ? <i>{age}天前</i> : null}
    </span>
  )
}

/** 多空分數條：左紅（多）右綠（空） */
export function ScoreBar({ bull, bear }: { bull: number; bear: number }) {
  return (
    <div className="scorebar" title={`多方 ${bull}｜空方 ${bear}`}>
      <b className="up">{bull}</b>
      <div><span className="b" style={{ width: `${bull}%` }} /></div>
      <div className="r"><span className="s" style={{ width: `${bear}%` }} /></div>
      <b className="down">{bear}</b>
    </div>
  )
}

/** 綜合評分圓環：50 為中性；> 50 偏多（橘紅）、< 50 偏空（綠）。由多空分數換算，僅是規則加總，不是預測 */
export function ScoreRing({ bull, bear, size = 112 }: { bull: number; bear: number; size?: number }) {
  const score = Math.max(0, Math.min(100, Math.round(50 + (bull - bear) / 2)))
  const tone = score >= 58 ? 'up' : score <= 42 ? 'down' : 'flat'
  const label = tone === 'up' ? '偏多' : tone === 'down' ? '偏空' : '中性'
  const r = size / 2 - 8, c = 2 * Math.PI * r
  const color = tone === 'up' ? 'var(--up)' : tone === 'down' ? 'var(--down)' : 'var(--muted)'
  return (
    <div className="ring" style={{ width: size, height: size }} title={`多方 ${bull}｜空方 ${bear}；綜合 = 50 + (多 − 空) ÷ 2`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--panel2)" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={`${(score / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div><b style={{ color }}>{score}</b><small>{label}</small></div>
    </div>
  )
}

export const sideName = (s: Side) => (s === 'bull' ? '多' : '空')

export function Loading({ error }: { error?: string | null }) {
  return error ? (
    <div className="empty">
      <p>資料載入失敗：{error}</p>
      <p className="muted">若是剛部署，請等每日排程第一次跑完；本機開發請先執行 <code>npm run data:fetch && npm run data:build</code>。</p>
    </div>
  ) : (
    <div className="empty muted">載入中…</div>
  )
}
