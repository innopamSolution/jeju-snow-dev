// PC 진입점 (index.html) — 주소는 /jeju-snow-dev/stats 형태(데이터 없음 모드는 /jeju-snow-dev/empty/stats). 모바일 기기로 열면 모바일 진입점(mobile.html)으로 넘긴다.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { isMobileDevice, mobileUrl } from './entry'
import { ROUTER_BASE } from './data/demo'

if (isMobileDevice()) {
  window.location.replace(mobileUrl())
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter basename={ROUTER_BASE}>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
}
