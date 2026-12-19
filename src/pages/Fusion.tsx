import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Dropdown, fmtDate } from '../components/Controls'
import type { LayoutContext } from '../components/Layout'
import Icon from '../components/Icon'
import Feature from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { boundingExtent } from 'ol/extent.js'
import { Stroke, Style } from 'ol/style.js'
import { A } from '../assets'
import VehicleIcon, { vehicleTypeColor } from '../components/VehicleIcon'
import { WORKING_MAP_IDS } from '../data/dashboard'
import { JEJU_CENTER, ROUTES, SEGMENTS_GEO, VEHICLES_GEO, vehicleTrack } from '../data/geo'
import { createBaseLayers } from '../map/basemap'
import { fromLonLat, useOlMap } from '../map/useOlMap'
import { BP, useMedia } from '../useMedia'
import './fusion.css'

// UI-SIRS-003 기상·제설 융합 분석 — 교차 분석 지도는 OpenLayers + K-Geo플랫폼(브이월드) 배경지도
// card.dx/dy: 구간 마커 기준 상세 카드 위치(px)
// 배지 색 — component library Palette badge 색조
const ISSUE_BADGE: Record<string, string> = { '작업 누락': 'tone-red', '제설 취약': 'tone-yellow' }
const ROADS = [
  {
    id: 1, name: '1100도로 · 성판악', issue: '작업 누락', pending: '미조치 6h', hot: true,
    seg: 'K-12', route: '1100도로', vehicle: 1, pin: { size: 22, color: '#dc2638' }, card: { dx: -114, dy: 263, w: 232 },
    wx: ['-4.1℃', '적설 3.2cm · 풍속 7m/s'], road: ['-3.8℃', '아이스', '#ef4444', '수막 0.4mm'], car: ['4호', '05:40 이후 미통과', '#d92332'],
  },
  {
    id: 2, name: '비자림로 · 송당', issue: '제설 취약', pending: '미조치 5h', hot: true,
    seg: 'V-2', route: '비자림로', vehicle: null, pin: { size: 18, color: '#dc2638' }, card: { dx: -88, dy: 97, w: 222 },
    wx: ['-3.0℃', '적설 2.1cm · 풍속 9m/s'], road: ['-2.4℃', '아이스', '#ef4444', '재결빙 진행'], car: ['—', '08:10 1회 살포 후 미재살포', '#d92332'],
  },
  {
    id: 3, name: '5·16도로 · 교래', issue: '작업 누락', pending: '미조치 4h', hot: true,
    seg: 'K-16-2', route: '5·16도로', vehicle: 7, pin: { size: 18, color: '#dc2638' }, card: { dx: -112, dy: -187, w: 222 },
    wx: ['-2.6℃', '적설 1.8cm · 풍속 5m/s'], road: ['-2.9℃', '적설', '#ec4899', '적설심 2.0cm'], car: ['1호', '진행 중 · 구간 미도달', '#d92332'],
  },
  {
    id: 4, name: '번영로 · 대천', issue: '작업 누락', pending: '미조치 3h', hot: false,
    seg: 'B-4', route: '번영로', vehicle: 4, pin: { size: 18, color: '#ffb020' }, card: { dx: -111, dy: -293, w: 222 },
    wx: ['-1.2℃', '강수 0.5mm · 습도 91%'], road: ['-0.4℃', '젖음', '#1d4ed8', '결빙 전이 주의'], car: ['7호', '10:30 인근 통과 · 미살포', '#999'],
  },
  {
    id: 5, name: '평화로 · 광령', issue: '제설 취약', pending: '미조치 2h', hot: false,
    seg: 'P-2', route: '평화로', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -110, dy: -164, w: 222 },
    wx: ['-1.5℃', '습도 88% · 풍속 4m/s'], road: ['-1.2℃', '슬러시', '#f97316', '마찰 0.45'], car: ['—', '07:30 1회 살포', '#999'],
  },
]

// 기상·결빙 융합 분석 — 기상청 공공데이터(ASOS·AWS: 기온·강수량·적설량·습도)와 위험요소(결빙)를 시간·위치로 결합
// 위험요소(결빙) = AI 분석결과 위험구간 중 위험 유형 '결빙'. 실제로는 제설 차량 GNSS·노면센서·염분센서에서 산출되며, 개발 서버는 목업 값
// 기상조건별 결빙 발생 — [조건, 판정 기준, 건수]
const ICE_ROWS: [label: string, rule: string, count: number][] = [
  ['폭설 후 영하', '적설 5cm 이상 후 기온 0℃ 이하', 128],
  ['폭우 후 영하', '일강수 30mm 이상 후 기온 0℃ 이하', 74],
  ['강수 후 영하', '그 밖의 강수 후 기온 0℃ 이하', 96],
  ['영하권 지속', '무강수 · 최저기온 -3℃ 이하', 112],
  ['고습 · 0℃ 내외', '습도 80% 이상 · 기온 -1~1℃', 63],
  ['강설 중', '시간당 강설 관측 중', 41],
  ['맑음 · 영상', '무강수 · 기온 0℃ 초과', 18],
]
const ICE_TOTAL = ICE_ROWS.reduce((n, [, , c]) => n + c, 0)
const ICE_MAX = Math.max(...ICE_ROWS.map(([, , c]) => c))
// 강수 종료 후 경과시간별 결빙 발생률(%) — '폭우·폭설 후' 패턴
const AFTER_HOURS = ['~3h', '3~6h', '6~12h', '12~24h', '24h~']
const AFTER: [key: string, label: string, vals: number[]][] = [
  ['snow', '폭설 후', [18, 34, 52, 61, 44]],
  ['rain', '폭우 후', [22, 41, 58, 49, 27]],
  ['etc', '일반 강수 후', [9, 18, 29, 31, 20]],
]
// 최저기온 × 강수 형태별 결빙 발생률(%) — 셀 등급: 관심 <30 · 주의 30~60 · 경계 60~80 · 심각 ≥80
const PRECIP = ['없음', '비', '진눈깨비', '눈']
const MATRIX: [temp: string, vals: number[]][] = [
  ['0℃ 이상', [2, 6, 10, 12]], ['0 ~ -2℃', [14, 38, 46, 41]], ['-2 ~ -4℃', [29, 57, 63, 58]], ['-4℃ 이하', [41, 68, 82, 72]],
]
const CELL: [min: number, bg: string, fg: string, grade: string][] = [[80, '#dc2638', '#fff', '심각'], [60, '#df7300', '#fff', '경계'], [30, '#ffb020', '#111', '주의'], [0, '#f2f4f7', '#667085', '관심']]
const cellOf = (v: number) => CELL.find(([min]) => v >= min)! // 발생률은 0 이상이라 마지막 칸(0)에서 반드시 걸린다
const SUMMARY: [grade: '심각' | '경계' | '주의', title: string, act: string][] = [
  ['심각', '최저기온 -4℃ 이하 + 진눈깨비 시 결빙 발생률 82%', '예보 시 중산간 노선 제설제 사전 살포'],
  ['경계', '폭우 후 6~12시간 58% · 폭설 후 12~24시간 61%', '강수 종료 후 야간 기온 하강 전 재살포'],
  ['주의', '고습(80%↑) · 0℃ 내외에서 블랙아이스 63건', '교량 · 그늘 구간 순찰 강화'],
]
const FILTERS: [label: string, options: string[]][] = [
  ['관할', ['전체', '도청', '제주시', '서귀포시']],
  ['노선', ['전체 노선', '1100도로', '5·16도로', '평화로', '번영로', '비자림로', '산록도로', '남조로']],
  ['기상 조건', ['전체', ...ICE_ROWS.map(([l]) => l)]],
]

// 제설 대응시간 분석 — 분석 기간 강설 이벤트 평균
// 발생(대설특보 등 제설 필요) → 시동(출동) → 작업 시작(살포 시작) → 작업 완료
// [노선, 제설 대상 연장(km), 출동 대기(발생→시동, 분), 이동(시동→작업 시작, 분), 작업(작업 시작→완료, 분)] — 목업 값
const RESPONSE: [name: string, km: number, wait: number, move: number, work: number][] = [
  ['1100도로', 28.0, 9, 6, 19], ['평화로', 25.4, 12, 7, 22], ['5·16도로', 35.0, 15, 9, 28], ['번영로', 27.5, 14, 8, 33],
  ['비자림로', 27.9, 22, 10, 31], ['일주동로', 32.6, 26, 12, 32], ['남조로', 22.7, 31, 14, 38],
]
// 구간 색 — 앞(대기)일수록 옅게, 실제 작업은 진하게
const STAGES: [label: string, from: string, to: string, bg: string, fg: string][] = [
  ['출동 대기', '발생', '시동', '#d6d4f2', '#1c1a52'],
  ['이동', '시동', '작업 시작', '#8f8bd8', '#fff'],
  ['작업', '작업 시작', '작업 완료', '#312f82', '#fff'],
]
// 순위 기준 — 연장이 길면 작업이 오래 걸리므로 합계가 아니라 착수 시간(발생→작업 시작)과 km당 작업 시간으로 비교
const RANK_BY = [
  { key: 'start', label: '착수 빠른 순', value: (r: (typeof RESPONSE)[number]) => r[2] + r[3] },
  { key: 'perKm', label: 'km당 작업 빠른 순', value: (r: (typeof RESPONSE)[number]) => r[4] / r[1] },
] as const
type FusionRoad = (typeof ROADS)[number]

export default function Fusion() {
  const [sel, setSel] = useState<number | null>(1)
  const [rankBy, setRankBy] = useState<(typeof RANK_BY)[number]['key']>('start')
  const { setToast } = useOutletContext<Partial<LayoutContext> | undefined>() ?? {}
  const [tab, setTab] = useState('weather')
  const [cell, setCell] = useState<[number, number] | null>(null) // 기온×강수 매트릭스에서 고른 셀 [행, 열]
  const [after, setAfter] = useState(AFTER[0][0]) // 경과시간 차트의 선행 강수 조건
  const [filters, setFilters] = useState(() => FILTERS.map(([, o]) => o[0]))
  const selRoad = ROADS.find((r) => r.id === sel)
  const rankValue = RANK_BY.find((x) => x.key === rankBy)!.value
  const response = [...RESPONSE].sort((a, b) => rankValue(a) - rankValue(b))
  // 교차 분석 지도 — 노선 라인(취약구간 노선 강조) · 차량 궤적(점선)
  const { elRef, mapRef, tick, pixelOf, sizeOf } = useOlMap({
    center: JEJU_CENTER,
    zoom: 10,
    layers: () => {
      const base = createBaseLayers()
      const src = new VectorSource()
      ROUTES.forEach((route) => {
        const hit = ROADS.find((r) => r.route === route.name)
        const f = new Feature(new LineString(route.coords.map((c) => fromLonLat(c))))
        f.setStyle(hit
          ? [new Style({ stroke: new Stroke({ color: '#fff', width: 9 }) }), new Style({ stroke: new Stroke({ color: hit.hot ? '#dc2638' : '#ffb020', width: 5, lineCap: 'round' }) })]
          : new Style({ stroke: new Stroke({ color: 'rgba(72,128,255,0.8)', width: 4, lineCap: 'round' }) }))
        src.addFeature(f)
      })
      ROADS.filter((r) => r.vehicle && WORKING_MAP_IDS.has(r.vehicle)).forEach((r) => {
        const v = VEHICLES_GEO.find((x) => x.id === r.vehicle)! // ROADS 의 차량 번호는 모두 VEHICLES_GEO 에 있다
        const f = new Feature(new LineString(vehicleTrack(v).trail.map((c) => fromLonLat(c))))
        f.setStyle(new Style({ stroke: new Stroke({ color: '#222', width: 2, lineDash: [5, 5] }) }))
        src.addFeature(f)
      })
      return [...base.normal, new VectorLayer({ source: src })]
    },
  })
  const stacked = useMedia(BP.tablet) // 태블릿·모바일: 지도 위, 분석 패널 아래로 쌓음
  // 데스크톱에서 분석 조건 카드는 지도 위에 떠 있고, 화면이 좁으면 줄바꿈돼 높이가 바뀐다 — 그 높이만큼 지도 맞춤·카드 영역을 내린다
  const condRef = useRef<HTMLElement>(null)
  const [condH, setCondH] = useState(92)
  useEffect(() => {
    const el = condRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setCondH(Math.round(el.getBoundingClientRect().height)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    // 지도 영역에 제주 전역 맞춤 (데스크톱은 오른쪽 분석 패널·아래 차트를 제외한 영역) — 창 크기가 바뀌면 다시 맞춤
    const fit = () => {
      const map = mapRef.current
      if (!map) return
      map.updateSize()
      const all = ROUTES.flatMap((r) => r.coords).concat([[126.18, 33.3], [126.93, 33.45]])
      map.getView().fit(boundingExtent(all.map((c) => fromLonLat(c))), { padding: stacked ? [40, 30, 30, 30] : [condH + 40, 470, 50, 40] })
    }
    fit()
    let t = 0
    const onResize = () => { clearTimeout(t); t = setTimeout(fit, 150) }
    window.addEventListener('resize', onResize)
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize) }
  }, [stacked, mapRef, condH])
  void tick
  const px = (r: FusionRoad) => pixelOf(SEGMENTS_GEO[r.seg]) ?? [-999, -999]
  // 상세 카드 위치 — 마커 기준 오프셋에 두되, 지도 보이는 영역(데스크톱은 오른쪽 분석 패널·아래 차트 제외) 밖으로 나가지 않게 고정
  const CARD_H = 104
  const GAP = 10
  const [mw, mh] = sizeOf() ?? [1246, 919]
  // 데스크톱: 위 조회 조건 카드(높이 condH)와 오른쪽 분석 패널(426px)을 피하고, 아래는 저작권 표기·축척 막대(약 40px)를 비운다
  const BOTTOM = 44
  const bounds = stacked ? { top: GAP, right: mw - GAP, bottom: mh - BOTTOM } : { top: 16 + condH + GAP, right: mw - 426 - GAP, bottom: mh - BOTTOM }
  // 지도 보이는 영역이 좁으면 선택한 구간 카드만 표시
  const compact = bounds.right < 700 || bounds.bottom - bounds.top < 320
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
  const place = (r: FusionRoad, dy: number) => {
    const p = px(r)
    const w = sel === r.id ? 232 : r.card.w
    const left = clamp(p[0] + r.card.dx, GAP, Math.max(GAP, bounds.right - w))
    const top = clamp(p[1] + dy, bounds.top, Math.max(bounds.top, bounds.bottom - CARD_H))
    return { left, top, w }
  }
  // 카드 배치 — 선택한 구간부터 놓고, 앞서 놓은 카드와 겹치면 마커 반대편(위↔아래)으로 옮겨 보고, 그래도 겹치면 그 카드는 숨긴다(마커는 남음)
  const overlaps = (a: { left: number; top: number; w: number }, b: { left: number; top: number; w: number }) =>
    a.left < b.left + b.w + 6 && b.left < a.left + a.w + 6 && a.top < b.top + CARD_H + 6 && b.top < a.top + CARD_H + 6
  const placed = new Map<number, { left: number; top: number; w: number }>()
  ;[...ROADS].sort((a, b) => (a.id === sel ? -1 : b.id === sel ? 1 : a.id - b.id)).forEach((r) => {
    if (compact && sel !== r.id) return
    const flip = r.card.dy > 0 ? -CARD_H - 24 : 24 // 마커 아래 ↔ 위
    const tries = [place(r, r.card.dy), place(r, flip)]
    const ok = tries.find((c) => [...placed.values()].every((q) => !overlaps(c, q)))
    if (ok || sel === r.id) placed.set(r.id, ok ?? tries[0])
  })
  const cardShown = (r: FusionRoad) => placed.has(r.id)
  const cardPos = (r: FusionRoad) => placed.get(r.id) ?? place(r, r.card.dy)
  const weak = [...ROADS].sort((a, b) => parseInt(b.pending.replace(/\D/g, ''), 10) - parseInt(a.pending.replace(/\D/g, ''), 10))

  return (
    <div className={`fusion${sel ? " has-sel" : ""}`}>
      <div className="fusion__mapwrap">
      <div ref={elRef} className="fusion__ol" />
      <div className="fusion__overlays">
        <svg className="fusion__links" width="100%" height="100%">
          {ROADS.filter(cardShown).map((r) => {
            const p = px(r)
            const c = cardPos(r)
            const x2 = Math.max(c.left, Math.min(c.left + c.w, p[0]))
            const y2 = c.top + CARD_H / 2 < p[1] ? c.top + CARD_H - 8 : c.top
            return <line key={r.id} x1={p[0]} y1={p[1]} x2={x2} y2={y2} className={sel === r.id ? 'on' : ''} />
          })}
        </svg>
        {ROADS.filter((r) => r.vehicle && WORKING_MAP_IDS.has(r.vehicle)).map((r) => {
          const v = VEHICLES_GEO.find((x) => x.id === r.vehicle)!
          const t = vehicleTrack(v)
          const p = pixelOf(v.at) ?? [-99, -99]
          const a = pixelOf(t.from) ?? [0, 0]
          const b = pixelOf(t.to) ?? [1, 0]
          const rot = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
          return <VehicleIcon key={r.id} type={v.type} color={vehicleTypeColor(v.type)} className="fusion__veh" style={{ left: p[0], top: p[1], transform: `translate(-50%, -50%) rotate(${rot}deg)${Math.abs(rot) > 90 ? ' scaleY(-1)' : ''}` }} />
        })}
        {selRoad && <img className="fusion__halo" src={A.fusionHalo} alt="" style={{ left: px(selRoad)[0] - 18, top: px(selRoad)[1] - 18 }} />}
        {ROADS.map((r) => {
          const p = px(r)
          return (
            <button
              key={r.id}
              className="fpin"
              style={{ left: p[0] - r.pin.size / 2, top: p[1] - r.pin.size / 2, width: r.pin.size, height: r.pin.size, background: r.pin.color, fontSize: r.pin.size > 20 ? 11 : 9.5 }}
              onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}
              aria-label={r.name}
            >
              {r.id}
            </button>
          )
        })}
      {ROADS.filter(cardShown).map((r) => (
        <button key={r.id} className={`fcard${sel === r.id ? ' on' : ''}`} style={{ left: cardPos(r).left, top: cardPos(r).top, width: cardPos(r).w }} onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}>
          <span className="fcard__head">
            <i style={{ background: r.hot ? '#dc2638' : '#ffb020' }}>{r.id}</i>
            <b>{r.name}</b>
            <em className={`pbadge ${ISSUE_BADGE[r.issue]}`}>{r.issue}</em>
            <span style={{ flex: 1 }} />
            <strong style={{ color: r.hot ? '#d92332' : '#8c6b00' }}>{r.pending}</strong>
          </span>
          <hr />
          <span className="fcard__line"><small>기상</small><b>{r.wx[0]}</b><span>{r.wx[1]}</span></span>
          <span className="fcard__line"><small>노면</small><b>{r.road[0]}</b><b className="tag" style={{ color: r.road[2] }}>{r.road[1]}</b><span>{r.road[3]}</span></span>
          <span className="fcard__line"><small>차량</small><b>{r.car[0]}</b><span style={{ color: r.car[2], fontWeight: r.car[2] === '#999' ? 400 : 500 }}>{r.car[1]}</span></span>
        </button>
      ))}

      </div>
      </div>

      {/* 분석 조건 */}
      <section className="fcond" ref={condRef}>
        <div className="fcond__field">
          <small>분석 기간</small>
          <button className="calendar" style={{ width: 290 }} onClick={() => setToast?.('분석 기간 선택 (목업) — 2025.12.01 ~ 2026.02.28 동절기')}>
            <span>{fmtDate('2025-12-01')} ~ {fmtDate('2026-02-28')}</span>
            <Icon name="calendar" />
          </button>
        </div>
        {FILTERS.map(([label, options], i) => (
          <div key={label} className="fcond__field">
            <small>{label}</small>
            <Dropdown value={filters[i]} options={options} onChange={(v) => setFilters((f) => f.map((x, k) => (k === i ? v : x)))} width={150} />
          </div>
        ))}
        <div className="fcond__actions">
          <button className="btn btn--gray" onClick={() => { setFilters(FILTERS.map(([, o]) => o[0])); setCell(null) }}>초기화</button>
          <button className="btn btn--primary" onClick={() => setToast?.('조회 조건을 적용했습니다 (목업 데이터).')}>조회</button>
        </div>
      </section>

      {/* 우측 분석 패널 — 기상조건 융합 분석 / 제설 대응·취약구간 분석 */}
      <aside className="fside">
        <div className="tabs-line" role="tablist">
          {[['weather', '기상조건 융합 분석'], ['response', '제설 대응/취약구간 분석']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              <span>{l}</span>
              <i />
            </button>
          ))}
        </div>
        {tab === 'weather' ? (
          <>
            <p className="fside__basis">
              2025.12.01 ~ 2026.02.28 · 결빙 위험요소 {ICE_TOTAL}건 · 기상 관측 12개소 (기상청 ASOS·AWS — 기온·강수량·적설량·습도)<br />
              위험요소(결빙) = AI 분석결과 위험구간 중 위험 유형 '결빙' · 개발 서버 목업 데이터
            </p>
            <div className="fside__head">
              <p className="fside__title">기상조건별 결빙 발생</p>
              <small>단위: 건</small>
            </div>
            <div className="wxbars">
              {ICE_ROWS.map(([label, rule, count]) => (
                <div key={label} className="wxbars__row" title={`${label} (${rule}) · 결빙 ${count}건 · ${Math.round((count / ICE_TOTAL) * 100)}%`}>
                  <span>{label}</span>
                  <span className="wxbars__bar">
                    <i style={{ width: `${(count / ICE_MAX) * 100}%`, background: '#1447e6' }} />
                  </span>
                  <b>{count}</b>
                </div>
              ))}
            </div>
            <p className="fside__note">
              {ICE_ROWS.slice(0, 5).map(([l, r]) => `${l}: ${r}`).join(' · ')} — 결빙 발생 시점 직전 24시간 기상 관측값으로 판정
            </p>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">강수 종료 후 경과시간별 결빙 발생률</p>
              <small>단위: %</small>
            </div>
            <div className="rank__sort" role="tablist" aria-label="선행 강수 조건">
              {AFTER.map(([k, l]) => (
                <button key={k} role="tab" aria-selected={after === k} className={after === k ? 'on' : ''} onClick={() => setAfter(k)}>{l}</button>
              ))}
            </div>
            <div className="sbars">
              {AFTER.find(([k]) => k === after)![2].map((v, i) => (
                <div key={AFTER_HOURS[i]} className="sbars__item" title={`강수 종료 후 ${AFTER_HOURS[i]} · 결빙 발생률 ${v}% (${cellOf(v)[3]})`}>
                  <small>{v}%</small>
                  <i style={{ height: v * 1.6, background: v < 30 ? '#d0d5dd' : cellOf(v)[1] }} />
                  <em>{AFTER_HOURS[i]}</em>
                </div>
              ))}
            </div>
            <p className="fside__note">발생률 = 강수 종료 후 해당 시간대에 기온 0℃ 이하였던 시간 중 결빙이 발생한 시간 비율</p>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">최저기온 × 강수 형태별 결빙 발생률</p>
              <small>단위: %</small>
            </div>
            <div className="matrix">
              <div className="matrix__row matrix__row--th">
                <span>기온 \ 강수</span>
                {PRECIP.map((p) => <span key={p}>{p}</span>)}
              </div>
              {MATRIX.map(([t, vals], r) => (
                <div key={t} className="matrix__row">
                  <span>{t}</span>
                  {vals.map((v, c) => {
                    const [, bg, fg, grade] = cellOf(v)
                    const on = cell?.[0] === r && cell?.[1] === c
                    return (
                      <button
                        key={c}
                        className={on ? 'on' : ''}
                        style={{ background: bg, color: fg }}
                        title={`${t} × ${PRECIP[c]} · ${v}% (${grade})`}
                        onClick={() => {
                          setCell(on ? null : [r, c])
                          if (!on) setToast?.(`${t} × ${PRECIP[c]} 조건 결빙 발생 구간을 지도에 표시합니다 (목업).`)
                        }}
                      >
                        {v}%
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
            <div className="fside__legend fside__legend--grade">
              {[...CELL].reverse().map(([min, bg, , g], i, arr) => (
                <span key={g}><i style={{ background: bg }} />{g} {i === 0 ? '30% 미만' : i === arr.length - 1 ? `${min} 이상` : `${min}~${arr[i + 1][0]}`}</span>
              ))}
            </div>
            <p className="fside__note">발생률 = 해당 기상조건 지속 시간 중 결빙이 발생한 시간 비율 · 셀 선택 시 지도에 해당 조건 결빙 구간 표시</p>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">분석 요약 · 사전 대응 기준</p>
            </div>
            <div className="fsum">
              {SUMMARY.map(([g, title, act]) => (
                <div key={g} className="fsum__row">
                  <em className={`grade grade--${{ 심각: 'danger', 경계: 'warning', 주의: 'caution' }[g]}`}>{g}</em>
                  <p><b>{title}</b><span>→ {act}</span></p>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="fside__head">
              <p className="fside__title">제설 대응시간 분석</p>
            </div>
            <div className="rank__sort" role="tablist" aria-label="순위 기준">
              {RANK_BY.map((x) => (
                <button key={x.key} role="tab" aria-selected={rankBy === x.key} className={rankBy === x.key ? 'on' : ''} onClick={() => setRankBy(x.key)}>{x.label}</button>
              ))}
            </div>
            <div className="rank__legend">
              {STAGES.map(([label, from, to, bg]) => (
                <span key={label}><i style={{ background: bg }} />{label} <em>{from} → {to}</em></span>
              ))}
            </div>
            <div className="rank">
              <div className="rank__axis" aria-hidden>
                <span>노선 · 연장</span>
                <span>구간 비율 (분)</span>
                <span>{rankBy === 'start' ? '착수' : 'km당'}</span>
              </div>
              {response.map((r, i) => {
                const [name, km, wait, move, work] = r
                const total = wait + move + work
                const parts = [wait, move, work]
                const perKm = work / km
                return (
                  <div key={name} className={`rank-row${i === 0 ? ' top' : ''}`} title={`${name} ${km}km · 발생→시동 ${wait}분 · 시동→작업 시작 ${move}분 · 작업 ${work}분 (km당 ${perKm.toFixed(2)}분)`}>
                    <span className="rank-row__name">
                      <b>{name}</b>
                      <small>{km.toFixed(1)}km</small>
                    </span>
                    <span className="rank-row__bar">
                      {parts.map((m, k) => (
                        <i key={k} style={{ width: `${(m / total) * 100}%`, background: STAGES[k][3], color: STAGES[k][4] }}>{m}</i>
                      ))}
                    </span>
                    <span className="rank-row__val">
                      {rankBy === 'start' ? (
                        <><b>{wait + move}<small>분</small></b><small>km당 {perKm.toFixed(1)}분</small></>
                      ) : (
                        <><b>{perKm.toFixed(1)}<small>분</small></b><small>착수 {wait + move}분</small></>
                      )}
                    </span>
                  </div>
                )
              })}
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">미제설 취약 구간 교차 분석</p>
            </div>
            <div className="weak__rows">
              {weak.map((r) => (
                <button key={r.id} className={`weak-row${sel === r.id ? ' on' : ''}`} onClick={() => setSel((cur) => (cur === r.id ? null : r.id))} aria-pressed={sel === r.id}>
                  <i style={{ background: r.hot ? '#dc2638' : '#ffb020' }}>{r.id}</i>
                  <span className="weak-row__main">
                    <b>{r.name}</b>
                    <em className={`pbadge ${ISSUE_BADGE[r.issue]}`}>{r.issue}</em>
                  </span>
                  <strong style={{ color: r.hot ? '#d92332' : '#8c6b00' }}>{r.pending}</strong>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
