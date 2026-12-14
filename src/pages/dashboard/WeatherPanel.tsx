// UI-SIRS-001-01 우측 패널 · 기상 현황 (제설 현황과 위험구간 목록 사이) (LNK-001) — 시안 「섹션 · 기상 현황」(912:18182) 형식
//   ① 기상특보 (제설 관련 대설·한파·강풍 우선)  ② 기본 기상 4타일 (초단기실황)
//   ③ 초단기예보 6시간 (눈·영하 시간 강조)
import { useState } from 'react'
import { Dropdown } from '../../components/Controls'
import {
  CMD_NAME, SNOW_WRN, WX_BASE, WX_NOW, WX_SPOTS, WX_WARNINGS, hhmm, isSnowy, rn1Text, skyIcon, skyText,
  sortWarnings, vecName, warnState, warnTitle,
} from '../../data/kmaWeather'
import type { KmaWarning } from '../../data/kmaWeather'

const LVL_TONE: Record<number, string> = { 1: 'neutral', 2: 'warning', 3: 'danger' }

function Warn({ w, now }: { w: KmaWarning; now: string }) {
  const st = warnState(w, now)
  return (
    <div title={`${w.REG_KO} ${warnTitle(w)} · ${hhmm(w.TM_FC)} ${CMD_NAME[w.CMD]} · ${hhmm(w.TM_EF)} 발효`} className={`wxp-warn tone-${LVL_TONE[w.LVL]}${SNOW_WRN.has(w.WRN) ? ' snow' : ''}`}>
      <b>{warnTitle(w)}</b>
      <small>{w.REG_KO} · {hhmm(w.TM_FC)} {CMD_NAME[w.CMD]}{w.LVL > 1 ? ` · ${hhmm(w.TM_EF)} 발효` : ''}</small>
      <em className={`grade grade--${st.active && w.LVL > 1 ? LVL_TONE[w.LVL] : 'neutral'}`}>{w.LVL === 1 ? '특보 가능성' : st.text}</em>
    </div>
  )
}

export default function WeatherPanel() {
  const [key, setKey] = useState(WX_SPOTS[0].key)
  const spot = WX_SPOTS.find((s) => s.key === key) ?? WX_SPOTS[0]
  const warns = sortWarnings(WX_WARNINGS)
  const mine = warns.filter((w) => w.REG_ID === spot.reg)
  const n = spot.now

  return (
    <section className="dp__sec wxp" aria-label="기상 현황">
      <div className="dp__head">
        <p className="section-title">기상 현황</p>
        <div className="wxp__tools">
          <Dropdown value={spot.label} options={WX_SPOTS.map((s) => s.label)} onChange={(v) => setKey(WX_SPOTS.find((s) => s.label === v)?.key ?? key)} width={90} size="sm" />
        </div>
      </div>

      {/* ① 기상특보 — 선택 지점의 특보구역 먼저 */}
      <div className="wxp__warns">
        {mine.length ? mine.map((w) => <Warn key={w.WRN + w.TM_FC} w={w} now={WX_NOW} />) : <p className="wxp__none">{spot.label} 구역 발효 특보 없음</p>}
      </div>

      {/* ② 기본 기상 — 초단기실황 4타일 */}
      <div className="wxp__tiles">
        <div>
          <p>기온</p>
          <p><b className={n.T1H <= 0 ? 'cold' : ''}>{n.T1H.toFixed(1)}</b><small>℃</small></p>
          <span>{skyText(n)}</span>
        </div>
        <div>
          <p>강수량(1h)</p>
          <p><b>{rn1Text(n.RN1)}</b><small>{n.RN1 === '강수없음' ? '' : 'mm'}</small></p>
          <span>{n.PTY ? skyText(n) : '강수 없음'}</span>
        </div>
        <div title={`UUU ${n.UUU} · VVV ${n.VVV} m/s`}>
          <p>풍속</p>
          <p><b>{n.WSD}</b><small>m/s</small></p>
          <span><i className="wxp__arrow" style={{ transform: `rotate(${n.VEC + 180}deg)` }}>↑</i>{vecName(n.VEC)}풍</span>
        </div>
        <div>
          <p>습도</p>
          <p><b>{n.REH}</b><small>%</small></p>
          <span>{n.LGT ? '낙뢰 있음' : `${+n.fcstTime.slice(0, 2)}시 실황`}</span>
        </div>
      </div>

      {/* ③ 초단기예보 6시간 */}
      <div className="wxp__fc">
        <div className="wxp__fc-head">
          <b>초단기예보 · 6시간</b>
          <small>{+WX_BASE.time.slice(0, 2)}:{WX_BASE.time.slice(2)} 발표 · {spot.label}</small>
        </div>
        <ol>
          {spot.fcst.map((x) => (
            <li key={x.fcstTime} className={isSnowy(x) ? 'snow' : ''} title={`${skyText(x)} · ${vecName(x.VEC)} ${x.WSD}m/s · 습도 ${x.REH}%${x.LGT ? ' · 낙뢰' : ''}`}>
              <span className="t">{+x.fcstTime.slice(0, 2)}시</span>
              <img src={skyIcon(x)} alt={skyText(x)} />
              <b className={x.T1H <= 0 ? 'cold' : ''}>{x.T1H.toFixed(1)}°</b>
              <span className="p">{x.POP ?? '-'}%</span>
              <span className="r">{rn1Text(x.RN1)}</span>
              {x.LGT > 0 && <i className="lgt" title="낙뢰">⚡</i>}
            </li>
          ))}
        </ol>
        <p className="wxp__legend"><i className="snow" />눈 예보 <i className="cold" />영하 · 강수확률 · 1시간 강수(mm)</p>
      </div>
    </section>
  )
}
