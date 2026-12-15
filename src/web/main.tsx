import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Dashboard } from './pages/Dashboard'
import { Alerts } from './pages/Alerts'
import { Method } from './pages/Method'
import { Paper } from './pages/Paper'
import { Replay } from './pages/Replay'
import { Stock } from './pages/Stock'
import { useHashRoute } from './lib/store'
import type { Market } from './lib/data'
import './styles.css'

const NAV: [string, string, string][] = [['', '標的', '◎'], ['paper', '模擬', '◈'], ['scan', '選股', '⌕'], ['method', '方法', '☰']]

function App() {
  const r = useHashRoute()
  const top = r[0] === 's' ? 'scan' : r[0] === 'replay' ? 'paper' : r[0] ?? ''
  let page = <Alerts />
  if (r[0] === 'scan') page = <Dashboard />
  else if (r[0] === 'paper') page = <Paper />
  else if (r[0] === 's' && r[1] && r[2]) page = <Stock key={r[1] + r[2]} market={r[1] as Market | 'index'} code={r[2]} />
  else if (r[0] === 'replay') page = <Replay market={r[1] as Market | undefined} code={r[2]} />
  else if (r[0] === 'method') page = <Method />
  return (
    <>
      <header className="nav">
        <a className="brand" href="#/"><b>線圖訊號室</b><span>相場式 × 老王</span></a>
        <nav>{NAV.map(([k, name, icon]) => <a key={k} href={`#/${k}`} className={top === k ? 'on' : ''}><i>{icon}</i>{name}</a>)}</nav>
      </header>
      <main>{page}</main>
      <footer>資料來源：臺灣證券交易所、證券櫃檯買賣中心、Yahoo Finance。僅供學習研究，不構成投資建議。</footer>
    </>
  )
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}))
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
