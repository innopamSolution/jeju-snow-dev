import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Dropdown } from '../../components/Controls'
import type { LayoutContext } from '../../components/Layout'
import { JURISDICTIONS, JUR_DATA, SNOW_STATUS_KEYS } from '../../data/dashboard'
import type { HazardItem } from '../../data/dashboard'
import HazardList from './HazardList'
import WeatherPanel from './WeatherPanel'
import { alertStore } from '../../data/alerts'
import { warnCards } from '../../data/warnings'
import { useStore } from '../../store'

// UI-SIRS-001-01 종합 현황 패널 (⑨~⑫)
export default function DashboardPanel({ hazardSel, onShowPlace }: { hazardSel: string | null; onShowPlace: (row: HazardItem) => void }) {
  const { openAlerts } = useOutletContext<LayoutContext>()
  const [jur, setJur] = useState('전체')
  const d = JUR_DATA[jur]
  const total = d.status.reduce((s, n) => s + n, 0)
  const done = d.status[3]
  // 위험 알림 카드 — 알림 목록(재결빙 위험 알림 · 미조치 알림)에서 센다
  const alerts = useStore(alertStore)
  const w = warnCards(alerts, jur)

  return (
    <div className="dp">
      <div className="dp__head">
        <p className="section-title">제설 현황</p>
        <Dropdown value={jur} options={JURISDICTIONS} onChange={setJur} width={110} size="sm" />
      </div>
      <div className="stat-split">
        {SNOW_STATUS_KEYS.map((s, i) => (
          <div key={s.key}>
            <p><i style={{ background: s.color }} />{s.key}</p>
            <p><b>{d.status[i]}</b><small>구간</small></p>
          </div>
        ))}
      </div>
      <div className="stack-bar">
        <div>
          {SNOW_STATUS_KEYS.map((s, i) =>
            d.status[i] > 0 ? <i key={s.key} style={{ background: s.color, flex: d.status[i] }} title={`${s.key} ${d.status[i]}구간`} /> : null,
          )}
        </div>
        <b>완료율 {total ? Math.round((done / total) * 100) : 0}%</b>
      </div>
      {/* 재결빙·작업 누락 알림이 없으면(/empty) 영역을 숨긴다 */}
      {w.refreeze.segs.length + w.missing.segs.length > 0 && (
      <div className="warn-banner">
        {/* 알림이 없는 카드는 줄째 숨긴다 ('없음' 표기 안 함) */}
        {w.refreeze.segs.length > 0 && (
        <div>
          <span className="warn-banner__ic">!</span>
          <div className="warn-banner__txt">
            <p><b>재결빙 위험 {w.refreeze.segs.length}구간</b><em className="grade grade--danger">조치 필요</em></p>
            <small>최우선 {w.refreeze.top}</small>
          </div>
          <button data-open-alerts onClick={() => openAlerts('재결빙')}>목록 보기 ›</button>
        </div>
        )}
        {w.missing.segs.length > 0 && (
        <div>
          <span className="warn-banner__ic">!</span>
          <div className="warn-banner__txt">
            <p><b>작업 누락 의심 {w.missing.segs.length}구간</b><em className="grade grade--warning">미조치</em></p>
            <small>최장 {w.missing.top}</small>
          </div>
          <button data-open-alerts onClick={() => openAlerts('미조치')}>목록 보기 ›</button>
        </div>
        )}
      </div>
      )}

      <hr />
      <WeatherPanel />
      <hr />
      <HazardList selected={hazardSel} onShowPlace={onShowPlace} />
    </div>
  )
}
