import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Dropdown, fmtDate } from '../components/Controls'
import DateRange from '../components/DateRange'
import type { RangeError } from '../components/DateRange'
import type { LayoutContext } from '../components/Layout'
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
// 미제설 취약 구간 교차 분석 (STA-007) — 기상 · 차량 궤적 · 노면 센서 세 조건이 한 구간에서 몇 개 겹치는지(3중·2중·1중)
// 조건(UI-006 시안 v2 가정값, 분석사 협의 필요)
//   기상: 적설 1cm/h 이상 또는 기온 0℃ 이하 · 궤적: 마지막 제설 통과 후 120분 경과 또는 미통과(통과했지만 미살포 포함)
//   노면: 노면온도 0℃ 이하이면서 노면상태가 적설·결빙(아이스)·슬러시
// 기간 분석 — 분석 기간 안에서 구간별로 교차가 몇 번 생겼는지(n3 = 3중, n2 = 2중)와 누적 시간(total, 분)을 집계
// cond · brief · wx · road · car = 가장 최근 교차 시점(last)의 값, dur = 그때 교차가 이어진 시간(분)
const CROSS_BADGE: Record<number, string> = { 3: 'tone-red', 2: 'tone-yellow', 1: 'tone-blue' }
const COND_LABEL = ['기상', '궤적', '노면'] as const
const COND_COLOR = ['#a855f7', '#202224', '#2878ee'] // 기상 · 궤적 · 노면 (UI-006 데이터 레이어 색)
const durText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`)
const ROADS = [
  {
    id: 1, name: '1100도로 · 성판악', cond: [true, true, true], dur: 190, hot: true, n3: 4, n2: 2, total: 580, last: '12.18 05:40',
    brief: [['-4.1℃', '적설 3.2cm'], ['05:40 이후', '미통과'], ['-3.8℃', '아이스']] as [string, string][],
    seg: 'K-12', route: '1100도로', vehicle: 1, pin: { size: 22, color: '#dc2638' }, card: { dx: -114, dy: 263, w: 232 },
    wx: ['-4.1℃', '적설 3.2cm · 풍속 7m/s'], road: ['-3.8℃', '아이스', '#ef4444', '수막 0.4mm'], car: ['4호', '05:40 이후 미통과', '#d92332'],
  },
  {
    id: 2, name: '비자림로 · 송당', cond: [true, true, true], dur: 160, hot: true, n3: 3, n2: 3, total: 430, last: '12.18 08:10',
    brief: [['-3.0℃', '적설 2.1cm'], ['08:10 살포', '이후 공백'], ['-2.4℃', '아이스']] as [string, string][],
    seg: 'V-2', route: '비자림로', vehicle: null, pin: { size: 18, color: '#dc2638' }, card: { dx: -88, dy: 97, w: 222 },
    wx: ['-3.0℃', '적설 2.1cm · 풍속 9m/s'], road: ['-2.4℃', '아이스', '#ef4444', '재결빙 진행'], car: ['—', '08:10 1회 살포 후 미재살포', '#d92332'],
  },
  {
    id: 3, name: '5·16도로 · 교래', cond: [true, true, true], dur: 110, hot: true, n3: 2, n2: 4, total: 400, last: '12.17 22:30',
    brief: [['-2.6℃', '적설 1.8cm'], ['진행 중', '구간 미도달'], ['-2.9℃', '적설']] as [string, string][],
    seg: 'K-16-2', route: '5·16도로', vehicle: 7, pin: { size: 18, color: '#dc2638' }, card: { dx: -112, dy: -187, w: 222 },
    wx: ['-2.6℃', '적설 1.8cm · 풍속 5m/s'], road: ['-2.9℃', '적설', '#ec4899', '적설심 2.0cm'], car: ['1호', '진행 중 · 구간 미도달', '#d92332'],
  },
  {
    id: 4, name: '번영로 · 대천', cond: [true, true, false], dur: 80, hot: false, n3: 0, n2: 5, total: 300, last: '12.18 10:30',
    brief: [['-1.2℃', '강수 0.5mm'], ['10:30 통과', '미살포'], ['-0.4℃', '젖음']] as [string, string][],
    seg: 'B-4', route: '번영로', vehicle: 4, pin: { size: 18, color: '#ffb020' }, card: { dx: -111, dy: -293, w: 222 },
    wx: ['-1.2℃', '강수 0.5mm · 습도 91%'], road: ['-0.4℃', '젖음', '#1d4ed8', '결빙 전이 주의'], car: ['7호', '10:30 인근 통과 · 미살포', '#999'],
  },
  {
    id: 5, name: '평화로 · 광령', cond: [true, false, true], dur: 50, hot: false, n3: 1, n2: 2, total: 200, last: '12.16 06:20',
    brief: [['-1.5℃', '습도 88%'], ['09:50', '재살포'], ['-1.2℃', '슬러시']] as [string, string][],
    seg: 'P-2', route: '평화로', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -110, dy: -164, w: 222 },
    wx: ['-1.5℃', '습도 88% · 풍속 4m/s'], road: ['-1.2℃', '슬러시', '#f97316', '마찰 0.45'], car: ['3호', '09:50 재살포', '#999'],
  },
]

// 기상·결빙 융합 분석 — 기상청 공공데이터(ASOS·AWS: 기온·강수량·적설량)와 위험요소(결빙)를 시간·위치로 결합
// 위험요소(결빙) = AI 분석결과 위험구간 중 위험 유형 '결빙'. 제설 차량 센서값이 있어야 산출되므로 제설 출동일의 데이터만 있다
// (출동하지 않는 폭우는 대상이 아님). 개발 서버는 목업 값
// 분석 기간 — 한 칸에서 시작일·종료일을 자유롭게 고른다(동절기 선택 없음). 기본값은 안내 문구의 예시와 같은 제주도 제설대책기간
// 제주도 제설대책기간은 해마다 다르다 — 2024-25·2025-26: 12.01 ~ 03.15, 2026-27: 11.15 ~ 03.15
const DEFAULT_PERIOD: [from: string, to: string] = ['2026-11-15', '2027-03-15']
const PERIOD_GUIDE = '제주도 제설 대책 기간을 중심으로 검색 권장 (예: 2026.11.15 ~ 2027.03.15)'
// 조회 기간 길이 제한 없음 — 기간이 길수록 칸마다 표본이 늘어 발생률이 안정된다. 속도는 일 단위 사전 집계를 전제로 한다
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
// YYYY-MM-DD 이고 실제 있는 날짜인지 (2027-02-30 같은 날짜는 Date 가 다음 달로 넘기므로 되돌려 비교)
const isValidDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && isoOf(new Date(`${s}T00:00:00`)) === s
// 기간 입력 검수 — 오류가 여러 개면 E1 → E3 순서로 첫 번째 하나만 돌려준다. 기간 선택 창에서 오류 칸을 빨갛게 하고 [적용]을 막는다
function checkPeriod(from: string, to: string): RangeError | null {
  if (!from || !to) return { field: !from && !to ? 'both' : !from ? 'from' : 'to', message: '시작일과 종료일을 모두 입력하세요.' } // E1
  if (!isValidDate(from)) return { field: 'from', message: '올바른 날짜를 입력하세요. (예: 2026-11-15)' } // E2
  if (!isValidDate(to)) return { field: 'to', message: '올바른 날짜를 입력하세요. (예: 2026-11-15)' }
  if (to < from) return { field: 'to', message: '종료일은 시작일과 같거나 이후여야 합니다.' } // E3
  return null
}
// 비교 — 입력한 기간의 1년·2년 전 같은 날짜. 이전 기간은 수집 데이터가 없어 아직 고를 수 없다(목업)
const COMPARE = ['비교 안 함', '1년 전 같은 기간', '2년 전 같은 기간']
const DISPATCH_DAYS = 38 // 분석 기간 제설 출동일 수 (목업)
// 기상조건별 결빙 발생 — [조건, 판정 기준, 건수]. 결빙 발생 직전 24시간 관측값 기준, 1건은 위에서부터 먼저 맞는 조건 하나에만 넣는다
const ICE_ROWS: [label: string, rule: string, count: number, etc?: boolean][] = [
  ['폭설 후 영하권', '24시간 신적설 5cm 이상 · 대설주의보 기준', 128],
  ['강수 후 영하권', '비 또는 신적설 5cm 미만 후 기온 0℃ 이하', 170],
  ['영하권 기온 지속', '무강수 · 기온 0℃ 이하', 112],
  ['그 외', '위 조건에 해당하지 않음', 122, true],
]
const ICE_TOTAL = ICE_ROWS.reduce((n, [, , c]) => n + c, 0)
const ICE_MAX = Math.max(...ICE_ROWS.map(([, , c]) => c))
// 강수 × 최저기온별 결빙 발생률(%) — [강수, 관측 항목, [발생률, 표본 n][]]
// 발생률 = 제설 차량이 센서값을 수집한 구간·시간 중 결빙이 발생한 비율, n = 수집 구간·시간 수
const TEMPS = ['0℃ 초과', '0 ~ -2℃', '-2 ~ -4℃', '-4℃ 이하']
const MATRIX: [precip: string, obs: string, cells: [rate: number, n: number][]][] = [
  ['강수 없음', '', [[2, 210], [12, 184], [24, 126], [36, 58]]],
  ['비', '강수량 관측', [[6, 96], [33, 88], [52, 61], [64, 33]]],
  ['눈', '적설량 관측', [[9, 18], [41, 72], [62, 94], [79, 66]]],
]
const MIN_N = 30 // 표본이 이보다 적으면 '표본 부족'
// 발생률 농도 — 등급 이름 없이 진하기로만 구분
const SHADE: [min: number, bg: string, fg: string][] = [[80, '#1e3a8a', '#fff'], [60, '#2563eb', '#fff'], [40, '#93c5fd', '#101828'], [20, '#dbeafe', '#101828'], [0, '#eff6ff', '#101828']]
const shadeOf = (v: number) => SHADE.find(([min]) => v >= min)! // 발생률은 0 이상이라 마지막 칸(0)에서 반드시 걸린다
// 강수 종료 → 결빙까지 걸린 시간 중앙값(시간)
const LAG = { all: 7, snow: 9, rain: 6 }
const SUMMARY = [
  <>눈이 온 뒤 최저기온 -4℃ 이하에서 결빙 발생률이 <b>79%</b>로 가장 높습니다.</>,
  <>같은 최저기온에서는 강수가 있을 때 발생률이 높습니다. (-2 ~ -4℃: 강수 없음 24% → 비 52% → 눈 62%)</>,
  <>결빙 {ICE_TOTAL}건 중 강수 후 영하권(폭설 포함)이 {ICE_ROWS[0][2] + ICE_ROWS[1][2]}건으로 {Math.round(((ICE_ROWS[0][2] + ICE_ROWS[1][2]) / ICE_TOTAL) * 100)}%입니다.</>,
  <>강수가 끝난 뒤 결빙까지 걸린 시간의 중앙값은 {LAG.all}시간입니다.</>,
]
const FILTERS: [label: string, options: string[]][] = [
  ['관할', ['전체', '도청', '제주시', '서귀포시']],
  ['노선', ['전체 노선', '1100도로', '5·16도로', '평화로', '번영로', '비자림로', '산록도로', '남조로']],
  ['기상 조건', ['전체', ...ICE_ROWS.filter(([, , , etc]) => !etc).map(([l]) => l)]],
]

// 제설 대응시간 분석 — 분석 기간 작업 평균
// 기준 시점(T0) = 작업 지시 시각, 지시 없이 나간 자체 출동은 적설·결빙 발생 시각 → 작업 시작(T1) → 작업 종료(T2)
// 차량 시동·이동 시각은 받을 수 있는 데이터가 없어 나누지 않는다
// [노선, 제설 대상 연장(km), 착수(T1−T0, 분), 작업(T2−T1, 분)] — 목업 값 (대응시간 규칙 미정)
const RESPONSE: [name: string, km: number, start: number, work: number][] = [
  ['1100도로', 28.0, 15, 19], ['평화로', 25.4, 19, 22], ['5·16도로', 35.0, 24, 28], ['번영로', 27.5, 22, 33],
  ['비자림로', 27.9, 32, 31], ['일주동로', 32.6, 38, 32], ['남조로', 22.7, 45, 38],
]
// 구간 색 — 착수(기다린 시간)는 옅게, 작업은 진하게
const STAGES: [label: string, from: string, to: string, bg: string, fg: string][] = [
  ['착수', '발생·지시', '작업 시작', '#c9c6ee', '#1c1a52'],
  ['작업', '작업 시작', '작업 종료', '#312f82', '#fff'],
]
const RANK_SCALE = 90 // 막대 전체 폭 = 90분
// 순위 기준 — 연장이 길면 작업이 오래 걸리므로 합계가 아니라 착수 시간과 km당 작업 시간으로 비교
const RANK_BY = [
  { key: 'start', label: '착수 빠른 순', value: (r: (typeof RESPONSE)[number]) => r[2] },
  { key: 'perKm', label: 'km당 작업 빠른 순', value: (r: (typeof RESPONSE)[number]) => r[3] / r[1] },
] as const
type FusionRoad = (typeof ROADS)[number]

export default function Fusion() {
  const [sel, setSel] = useState<number | null>(1)
  const [rankBy, setRankBy] = useState<(typeof RANK_BY)[number]['key']>('start')
  const { setToast } = useOutletContext<Partial<LayoutContext> | undefined>() ?? {}
  const [tab, setTab] = useState('weather')
  const [cell, setCell] = useState<[number, number] | null>(null) // 강수×최저기온 매트릭스에서 고른 셀 [행, 열]
  const [filters, setFilters] = useState(() => FILTERS.map(([, o]) => o[0]))
  const [period, setPeriod] = useState<[string, string]>(DEFAULT_PERIOD) // 기간 칸에 고른 기간
  const [applied, setApplied] = useState<[string, string]>(DEFAULT_PERIOD) // [조회]로 적용한 기간 — 분석 기준 문구에 표시
  const [compare, setCompare] = useState(COMPARE[0])
  const [today] = useState(() => isoOf(new Date())) // 오늘 — 미래 날짜 안내·집계 기준일
  const mmdd = (iso: string) => iso.slice(5).replace('-', '.')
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
  const crossOf = (r: FusionRoad) => r.cond.filter(Boolean).length
  // 기간 집계 — 3중 교차 횟수가 많은 순, 같으면 누적 시간이 긴 순
  const weak = [...ROADS].sort((a, b) => b.n3 - a.n3 || b.total - a.total)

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
            <em className={`pbadge ${CROSS_BADGE[crossOf(r)]}`}>{crossOf(r)}중 교차</em>
            <span style={{ flex: 1 }} />
            <strong style={{ color: r.hot ? '#d92332' : '#8c6b00' }}>{r.last}</strong>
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
        <div className="fcond__row">
        <div className="fcond__field fcond__field--period">
          <small>기간</small>
          <DateRange from={period[0]} to={period[1]} onChange={(f, t) => setPeriod([f, t])} validate={checkPeriod} live presets={[]} note={PERIOD_GUIDE} />
        </div>
        <div className="fcond__field">
          <small>비교</small>
          <Dropdown
            value={compare}
            options={COMPARE}
            onChange={(v) => (v === COMPARE[0] ? setCompare(v) : setToast?.('비교할 이전 기간의 수집 데이터가 없습니다.'))}
            width={150}
          />
        </div>
        {FILTERS.map(([label, options], i) => (
          <div key={label} className="fcond__field">
            <small>{label}</small>
            <Dropdown value={filters[i]} options={options} onChange={(v) => setFilters((f) => f.map((x, k) => (k === i ? v : x)))} width={150} />
          </div>
        ))}
        <div className="fcond__actions">
          <button className="btn btn--gray" onClick={() => { setFilters(FILTERS.map(([, o]) => o[0])); setPeriod(DEFAULT_PERIOD); setApplied(DEFAULT_PERIOD); setCompare(COMPARE[0]); setCell(null) }}>초기화</button>
          <button className="btn btn--primary" onClick={() => { setApplied(period); setToast?.('조회 조건을 적용했습니다 (목업 데이터).') }}>조회</button>
        </div>
        </div>
        <p className="fcond__hint">
          ⓘ {PERIOD_GUIDE}
          {period[1] > today && <> · 오늘({mmdd(today)})까지의 데이터로 집계합니다.</>}
        </p>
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
              {fmtDate(applied[0])} ~ {fmtDate(applied[1])}{applied[1] > today && ` (${mmdd(today)} 기준 집계)`} · 위험요소(결빙) {ICE_TOTAL}건 · 제설 출동 {DISPATCH_DAYS}일
            </p>
            <div className="fside__head">
              <p className="fside__title">기상조건별 위험요소(결빙) 발생</p>
              <small>단위: 건</small>
            </div>
            <p className="fside__note">실제 제설차량 센서 AI 분석결과인 결빙 위험을 기준으로 관측</p>
            <div className="wxbars wxbars--rule">
              {ICE_ROWS.map(([label, rule, count, etc]) => (
                <div key={label} className="wxbars__item" title={`${label} (${rule}) · 결빙 ${count}건 · ${Math.round((count / ICE_TOTAL) * 100)}%`}>
                  <span className="wxbars__label"><b className={etc ? 'etc' : ''}>{label}</b><small>{rule}</small></span>
                  <div className="wxbars__row">
                    <span className="wxbars__bar">
                      <i style={{ width: `${(count / ICE_MAX) * 100}%`, background: etc ? '#d0d5dd' : '#3b82f6' }} />
                    </span>
                    <b>{count}</b>
                  </div>
                </div>
              ))}
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">강수 × 최저기온별 결빙 발생률</p>
              <small>단위: %</small>
            </div>
            <p className="fside__note">n = 차량 센서 수집 구간·시간 수 · 칸을 누르면 해당 조건의 결빙 구간을 지도에 기존 카드 방식으로 표시합니다.</p>
            <table className="icemx">
              <thead>
                <tr>
                  <th scope="col">강수 \ 최저기온</th>
                  {TEMPS.map((t) => <th key={t} scope="col">{t}</th>)}
                </tr>
              </thead>
              <tbody>
                {MATRIX.map(([precip, obs, cells], r) => (
                  <tr key={precip}>
                    <th scope="row"><b>{precip}</b>{obs && <small>{obs}</small>}</th>
                    {cells.map(([v, n], c) => {
                      const few = n < MIN_N
                      const [, bg, fg] = few ? [0, '#f8f8f8', '#667085'] : shadeOf(v)
                      const on = cell?.[0] === r && cell?.[1] === c
                      return (
                        <td key={c}>
                          <button
                            className={`${on ? 'on' : ''}${few ? ' few' : ''}`}
                            style={{ background: bg, color: fg }}
                            title={`${precip} × 최저기온 ${TEMPS[c]} · ${few ? '표본 부족' : `${v}%`} (n=${n})`}
                            onClick={() => {
                              setCell(on ? null : [r, c])
                              if (!on) setToast?.(`${precip} × 최저기온 ${TEMPS[c]} 조건의 결빙 구간을 지도에 표시합니다 (목업).`)
                            }}
                          >
                            {few ? <small className="few">표본 부족</small> : <b>{v}</b>}
                            <small>n={n}</small>
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="fside__legend fside__legend--shade">
              <span>발생률</span>
              <span className="shade">
                {[...SHADE].reverse().map(([min, bg, fg], i, arr) => (
                  <i key={min} style={{ background: bg, color: fg }}>{i === arr.length - 1 ? `${min}~` : `${min}~${arr[i + 1][0] - 1}`}</i>
                ))}
              </span>
            </div>
            <p className="fside__note">발생률 = 제설 차량이 센서값을 수집한 구간·시간 중 결빙이 발생한 비율. 제설 출동일의 데이터만 들어갑니다. n {MIN_N} 미만인 칸은 &lsquo;표본 부족&rsquo;으로 표시합니다.</p>
            <div className="flag">
              <span className="flag__main"><small>강수 종료 → 결빙</small><b>중앙값 {LAG.all}시간</b></span>
              <span className="flag__sub"><span>폭설 후 <b>{LAG.snow}시간</b></span><span>강수 후 <b>{LAG.rain}시간</b></span></span>
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">분석 요약</p>
            </div>
            <ul className="fsum fsum--list">
              {SUMMARY.map((line, i) => <li key={i}>{line}</li>)}
            </ul>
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
                <span className="rank__ticks">
                  {[0, 30, 60, 90].map((m) => (
                    <i key={m} style={{ left: `${(m / RANK_SCALE) * 100}%` }}>{m}{m === RANK_SCALE ? '분' : ''}</i>
                  ))}
                </span>
                <span>{rankBy === 'start' ? '착수' : 'km당 작업'}</span>
              </div>
              {response.map((r, i) => {
                const [name, km, start, work] = r
                const perKm = work / km
                const pct = (m: number) => `${(m / RANK_SCALE) * 100}%`
                return (
                  <div key={name} className={`rank-row${i === 0 ? ' top' : ''}`} title={`${name} ${km}km · 착수(발생·지시 → 작업 시작) ${start}분 · 작업(작업 시작 → 종료) ${work}분 · km당 ${perKm.toFixed(2)}분`}>
                    <span className="rank-row__name">
                      <b>{name}</b>
                      <small>{km.toFixed(1)}km</small>
                    </span>
                    <span className="rank-row__bar">
                      {[30, 60].map((m) => <i key={m} className="grid" style={{ left: pct(m) }} />)}
                      <i style={{ left: 0, width: pct(start), background: STAGES[0][3], color: STAGES[0][4] }}>{start}</i>
                      <i style={{ left: pct(start), width: pct(work), background: STAGES[1][3], color: STAGES[1][4] }}>{work}</i>
                    </span>
                    <span className="rank-row__val">
                      {rankBy === 'start' ? (
                        <><b>{start}<small>분</small></b><small>km당 {perKm.toFixed(1)}분</small></>
                      ) : (
                        <><b>{perKm.toFixed(1)}<small>분</small></b><small>착수 {start}분</small></>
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
            {/* 컴포넌트 라이브러리 Table — 머리 #f0f1f4 · 짝수 행 bg-row-even · 선택 행 bg-row-selected · 폭을 넘으면 표 안에서 가로 스크롤 */}
            <div className="xtbl-wrap">
              <table className="xtbl">
                <thead>
                  <tr>
                    <th scope="col" rowSpan={2}>구간</th>
                    <th scope="col" rowSpan={2}>기간 교차</th>
                    <th scope="colgroup" colSpan={3}>최근 교차 시점</th>
                  </tr>
                  <tr>
                    {COND_LABEL.map((l, k) => <th key={l} scope="col"><i style={{ background: COND_COLOR[k] }} />{l}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {weak.map((r) => {
                    const [road, place] = r.name.split(' · ')
                    return (
                      <tr key={r.id} className={sel === r.id ? 'selected' : ''} onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}
                        title={`${r.name} · 기간 내 3중 ${r.n3}회 · 2중 ${r.n2}회 · 누적 ${durText(r.total)} · 최근 ${r.last} ${crossOf(r)}중 교차 ${durText(r.dur)} 지속`}>
                        <th scope="row">
                          <button type="button" aria-pressed={sel === r.id}>
                            <i style={{ background: r.hot ? '#dc2638' : '#ffb020' }}>{r.id}</i>
                            <span><b>{road}</b><small>{place} · {r.last.split(' ')[0]}</small></span>
                          </button>
                        </th>
                        <td className="xtbl__sum">
                          <b style={r.n3 ? undefined : { color: '#999' }}><em>3중</em> {r.n3}회</b>
                          <small>2중 {r.n2}회</small>
                          <small>누적 {(r.total / 60).toFixed(1)}시간</small>
                        </td>
                        {r.brief.map(([v, sub], k) => (
                          <td key={k} className={r.cond[k] ? 'met' : 'off'}>
                            <b>{v}</b>
                            <small>{sub}</small>
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
