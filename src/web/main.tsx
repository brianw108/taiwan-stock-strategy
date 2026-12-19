import { useToast } from './lib/toast'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Alerts } from './pages/Alerts'
import { Method } from './pages/Method'
import { Paper } from './pages/Paper'
import { Replay } from './pages/Replay'
import { Stock } from './pages/Stock'
import { Today } from './pages/Today'
import { Watch } from './pages/Watch'
import { useHashRoute } from './lib/store'
import type { Market } from './lib/data'
import './styles.css'

const NAV: [string, string, string][] = [['today', '重點', '★'], ['', '標的', '◎'], ['watch', '自選', '☆'], ['paper', '部位', '◈'], ['sim', '模擬', '◇'], ['method', '方法', '☰']]

function App() {
  const r = useHashRoute()
  const top = r[0] === 's' ? '' : r[0] === 'replay' ? 'sim' : r[0] ?? ''
  let page = <Alerts />
  if (r[0] === 'paper') page = <Paper key="real" kind="real" />
  else if (r[0] === 'sim') page = <Paper key="sim" kind="sim" />
  else if (r[0] === 's' && r[1] && r[2]) page = <Stock key={r[1] + r[2]} market={r[1] as Market | 'index'} code={r[2]} />
  else if (r[0] === 'replay') page = <Replay market={r[1] as Market | undefined} code={r[2]} />
  else if (r[0] === 'method') page = <Method />
  else if (r[0] === 'today') page = <Today />
  else if (r[0] === 'watch') page = <Watch />
  return (
    <>
      <header className="nav">
        <a className="brand" href="#/"><b>好球帶</b><span>相場式 × 老王</span></a>
        <ToastBar />
        <nav>{NAV.map(([k, name, icon]) => <a key={k} href={`#/${k}`} className={top === k ? 'on' : ''}><i>{icon}</i>{name}</a>)}</nav>
      </header>
      <main>{page}</main>
      <footer>資料來源：臺灣證券交易所、證券櫃檯買賣中心、Yahoo Finance。僅供學習研究，不構成投資建議。</footer>
    </>
  )
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // 註冊時要求每次都檢查新版；新版接手後自動重新整理一次，手機 App 就不會卡在舊畫面
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
    .then((r) => { void r.update(); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update() }) }).catch(() => {}))
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload() } })
}

function ToastBar() {
  const t = useToast()
  if (!t) return null
  return <div className="toast" key={t.id}><span>{t.text}</span>{t.link && <a href={t.link[1]}>{t.link[0]}</a>}</div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
