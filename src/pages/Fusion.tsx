import { useEffect, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Dropdown } from '../components/Controls'
import DateRange from '../components/DateRange'
import type { RangeError } from '../components/DateRange'
import type { LayoutContext } from '../components/Layout'
import Feature from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import HeatmapLayer from 'ol/layer/Heatmap.js'
import { boundingExtent } from 'ol/extent.js'
import Point from 'ol/geom/Point.js'
import { Fill, Stroke, Style, Text } from 'ol/style.js'
import { A } from '../assets'
import VehicleIcon, { vehicleTypeColor } from '../components/VehicleIcon'
import Icon from '../components/Icon'
import { WORKING_MAP_IDS } from '../data/dashboard'
import { JEJU_CENTER, ROUTES, SEGMENTS_GEO, VEHICLES_GEO, vehicleTrack } from '../data/geo'
import type { LonLat } from '../data/geo'
import { createBaseLayers } from '../map/basemap'
import { fromLonLat, useOlMap } from '../map/useOlMap'
import { BP, useMedia } from '../useMedia'
import './fusion.css'

// UI-SIRS-003 기상·제설 융합 분석 — 교차 분석 지도는 OpenLayers + K-Geo플랫폼(브이월드) 배경지도
// card.dx/dy: 구간 마커 기준 상세 카드 위치(px)
// 미제설(취약) 구간 교차 분석 (STA-007) — 제설 작업이 지연·누락된 건을 고르고, 그 건의 실제 기상 · 차량 궤적 · 노면 센서 값을
// 같은 시간축에 함께 보여 원인을 찾게 한다
// 기준 시각(T0) = 제설 개시 조건 중 먼저 성립한 시각 (사용자 확정 12/23)
//   · 대설특보 발효 — 특보 구역 노선 중 실제 적설·노면(적설·결빙) 관측이 있을 때만
//   · 작업 지시 — 지시에 지정된 노선
//   AI 위험구간은 제설 차량이 달려야 생기는 값이라 기준에서 뺀다(노면 근거로만 씀)
// → 작업 시작(T1) → 작업 종료(T2). 지연: T1 − T0 > 60분 · 누락: T0 후 2시간 동안 작업 시작 없음
// 특보 → 지시 → 작업 시작 단계를 나눠 '지시 지연'과 '현장 착수 지연'을 구분해 보인다
// 시각은 0시부터 분. win = 타임라인 구간, snow·temp = win 시작부터 1시간마다 값, passes = 구간 통과(spray = 살포 기록), surf = 노면 상태 구간
// wx · road · car = 지도 카드에 보이는 값 — 모두 목업 (카드 요약 3줄은 summaryOf 가 계산)
const DELAY_MIN = 60
const SEL_W = 360 // 고른 건 지도 카드 크기
const SEL_H = 250
const MISS_MIN = 120
const KIND_BADGE: Record<string, string> = { 누락: 'tone-red', 지연: 'tone-yellow' }
const SRC_LABEL = ['기상', '차량', '노면'] as const
const SRC_COLOR = ['#a855f7', '#202224', '#2878ee'] // 기상 · 차량 · 노면 (UI-006 데이터 레이어 색)
const SURF_BG: Record<string, string> = { 건조: '#e5e7eb', 젖음: '#bfdbfe', 적설: '#fbcfe8', 아이스: '#fecaca', 슬러시: '#fed7aa' }
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
// 노선 위에서 대상 구간 지점 기준 a~b km 를 잘라 낸다 (b < a 면 거꾸로 지나간 궤적)
function routeSlice(routeName: string, at: LonLat, a: number, b: number): LonLat[] {
  const route = ROUTES.find((x) => x.name === routeName)
  if (!route) return []
  const c = route.coords
  const km = (p: LonLat, q: LonLat) => Math.hypot((p[0] - q[0]) * 93.1, (p[1] - q[1]) * 111.0)
  const acc = [0]
  for (let i = 1; i < c.length; i++) acc.push(acc[i - 1] + km(c[i - 1], c[i]))
  let k = 0
  c.forEach((p, i) => { if (km(p, at) < km(c[k], at)) k = i })
  const [lo, hi] = [acc[k] + Math.min(a, b), acc[k] + Math.max(a, b)]
  const out = c.filter((_, i) => acc[i] >= lo && acc[i] <= hi)
  return b < a ? out.reverse() : out
}
const durText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`)
type Pass = { t: number; car: string; spray: boolean }
// 지도 궤적(목업) — 노선 위 대상 구간 기준 앞(-)·뒤(+) km 범위, spray = 살포하며 지난 구간, from·to = 지난 시각(분)
type Track = { car: string; a: number; b: number; spray: boolean; from: number; to: number; label?: string }
// 노면 = 제설 차량 센서값 — 제설 작업(살포) 중에만 들어온다. 값이 없는 시간은 비워 둔다
type Surf = { from: number; to: number; st: string }
// adv = 대설특보(발효 시각 · 이름 · 실측 근거 = 기상 관측 적설. 노면은 제설 시작 뒤에만 생겨 개시 조건에 못 씀), ord = 작업 지시 시각 — 없으면 null
type Adv = { t: number; name: string; obs: string } | null
const ROADS = [
  {
    track: [{ car: '4호', a: -6, b: 4, spray: true, from: 170, to: 200 }] as Track[],
    id: 1, name: '1100도로 · 성판악', kind: '누락', adv: { t: 220, name: '대설경보', obs: '적설 1.2cm/h' } as Adv, ord: null as number | null, date: '12.18', t0: 220, t1: null as number | null, t2: null as number | null, end: 400,
    win: [180, 420], snow: [0.4, 1.2, 1.8, 1.5], temp: [-2.1, -3.0, -3.8, -4.1],
    passes: [{ t: 190, car: '4호', spray: true }] as Pass[], surf: [] as Surf[],
    seg: 'K-12', route: '1100도로', vehicle: 1, pin: { size: 22, color: '#dc2638' }, card: { dx: -114, dy: 263, w: 232 },
    wx: ['-4.1℃', '적설 3.2cm · 풍속 7m/s'], road: ['', '', '', ''], car: ['지시 없음', '특보 후 3시간 미통과', '#d92332'],
  },
  {
    track: [{ car: '2호', a: -8, b: -1.2, spray: false, from: 380, to: 408 }, { car: '2호', a: -1.2, b: 5, spray: true, from: 410, to: 470 }] as Track[],
    id: 2, name: '비자림로 · 송당', kind: '지연', adv: { t: 300, name: '대설주의보', obs: '적설 1.6cm/h' } as Adv, ord: 340 as number | null, date: '12.18', t0: 300, t1: 410 as number | null, t2: 470 as number | null, end: 470,
    win: [240, 480], snow: [0.2, 1.6, 2.1, 0.8], temp: [-1.0, -2.2, -3.0, -2.8],
    passes: [{ t: 410, car: '2호', spray: true }, { t: 450, car: '2호', spray: true }] as Pass[],
    surf: [{ from: 410, to: 440, st: '아이스' }, { from: 440, to: 470, st: '젖음' }] as Surf[],
    seg: 'V-2', route: '비자림로', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -88, dy: 97, w: 222 },
    wx: ['-3.0℃', '적설 2.1cm · 풍속 9m/s'], road: ['-2.4℃', '아이스', '#ef4444', '06:50 첫 관측 · 작업 뒤 젖음'], car: ['2호', '지시 +40분 · 착수 +70분', '#d92332'],
  },
  {
    track: [{ car: '1호', a: -7, b: -1, spray: false, from: 425, to: 463 }, { car: '1호', a: -1, b: 4, spray: true, from: 465, to: 520 }] as Track[],
    id: 3, name: '5·16도로 · 교래', kind: '지연', adv: null as Adv, ord: 390 as number | null, date: '12.17', t0: 390, t1: 465 as number | null, t2: 520 as number | null, end: 520,
    win: [360, 540], snow: [1.2, 1.8, 0.9], temp: [-2.0, -2.6, -2.4],
    passes: [{ t: 465, car: '1호', spray: true }, { t: 505, car: '1호', spray: true }] as Pass[],
    surf: [{ from: 465, to: 485, st: '적설' }, { from: 485, to: 520, st: '젖음' }] as Surf[],
    seg: 'K-16-2', route: '5·16도로', vehicle: 7, pin: { size: 18, color: '#ffb020' }, card: { dx: -112, dy: -187, w: 222 },
    wx: ['-2.6℃', '적설 1.8cm · 풍속 5m/s'], road: ['-2.9℃', '적설', '#ec4899', '07:45 첫 관측 · 적설심 2.0cm'], car: ['1호', '지시 75분 뒤 작업 시작', '#d92332'],
  },
  {
    track: [{ car: '7호', a: -5, b: 5, spray: false, from: 555, to: 635, label: '7호 통과 09:20 · 10:30 (살포 없음)' }] as Track[],
    id: 4, name: '번영로 · 대천', kind: '누락', adv: null as Adv, ord: 490 as number | null, date: '12.18', t0: 490, t1: null as number | null, t2: null as number | null, end: 630,
    win: [480, 660], snow: [0, 0, 0], temp: [-0.6, -1.0, -1.2],
    passes: [{ t: 560, car: '7호', spray: false }, { t: 630, car: '7호', spray: false }] as Pass[], surf: [] as Surf[],
    seg: 'B-4', route: '번영로', vehicle: 4, pin: { size: 18, color: '#dc2638' }, card: { dx: -111, dy: -293, w: 222 },
    wx: ['-1.2℃', '강수 0.5mm · 습도 91%'], road: ['', '', '', ''], car: ['7호', '지시 후 통과 2회 · 살포 없음', '#d92332'],
  },
  {
    track: [{ car: '3호', a: -6, b: -1, spray: false, from: 470, to: 483 }, { car: '3호', a: -1, b: 4, spray: true, from: 485, to: 530 }] as Track[],
    id: 5, name: '평화로 · 광령', kind: '지연', adv: { t: 450, name: '대설주의보', obs: '적설 0.5cm/h' } as Adv, ord: 420 as number | null, date: '12.16', t0: 420, t1: 485 as number | null, t2: 530 as number | null, end: 530,
    win: [390, 570], snow: [0.3, 0.5, 0.2], temp: [-1.0, -1.5, -1.3],
    passes: [{ t: 485, car: '3호', spray: true }, { t: 525, car: '3호', spray: true }] as Pass[],
    surf: [{ from: 485, to: 505, st: '슬러시' }, { from: 505, to: 530, st: '젖음' }] as Surf[],
    seg: 'P-2', route: '평화로', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -110, dy: -164, w: 222 },
    wx: ['-1.5℃', '습도 88% · 풍속 4m/s'], road: ['-1.2℃', '슬러시', '#f97316', '08:05 첫 관측 · 마찰 0.45'], car: ['3호', '08:05 작업 시작 · 65분 지연', '#d92332'],
  },
]
type Road = (typeof ROADS)[number]
// 기준 = 먼저 온 개시 조건. 이름 · 단계(특보 → 지시 → 작업 시작) 분리
const baseOf = (r: Road) => (r.adv && (r.ord == null || r.adv.t <= r.ord) ? '특보' : '지시')
// 특보가 먼저면 [지시 지연, 현장 착수] 로 나눈다. 지시가 없으면 지시 지연 = 전부
const splitOf = (r: Road): [order: number | null, start: number | null] => {
  if (baseOf(r) === '지시') return [null, (r.t1 ?? r.end) - r.t0]
  if (r.ord == null) return [(r.t1 ?? r.end) - r.t0, null]
  return [r.ord - r.t0, (r.t1 ?? r.end) - r.ord]
}
// 카드 요약 3줄 — 기상: 적설 합 · 최저기온 / 차량: 살포한 시각만(궤적은 지도) / 노면: 상태별 관측 건수(10분 1건, 작업 중에만)
const summaryOf = (r: Road): [number, string][] => {
  const snow = Math.round(r.snow.reduce((a, b) => a + b, 0) * 10) / 10
  const out: [number, string][] = [[0, `${snow > 0 ? `적설 ${snow}cm` : '눈 없음'} · 최저 ${Math.min(...r.temp)}℃`]]
  const spray = r.track.filter((t) => t.spray)
  out.push([1, spray.length ? spray.map((t) => `${t.car} 살포 ${hm(t.from)}~${hm(t.to)}`).join(' · ') : `${r.track[0]?.car ?? ''} 살포 없음`.trim()])
  const cnt = new Map<string, number>()
  r.surf.forEach((x) => cnt.set(x.st, (cnt.get(x.st) ?? 0) + Math.ceil((x.to - x.from) / 10)))
  if (cnt.size) out.push([2, [...cnt].map(([st, n]) => `${st} ${n}건`).join(' · ')])
  return out
}
const splitText = (r: Road) => {
  const [o, st] = splitOf(r)
  if (r.ord == null) return '지시 없음'
  if (r.t1 == null) return o != null ? `지시 +${o}분 · 작업 없음` : '지시 후 작업 없음'
  return [o != null && `지시 +${o}분`, st != null && `착수 +${st}분`].filter(Boolean).join(' · ')
}
// 지연 = 기준 → 작업 시작, 누락 = 기준 뒤 작업 없이 지난 시간
const lagOf = (r: Road) => (r.t1 != null ? r.t1 - r.t0 : r.end - r.t0)
const kindOf = (r: Road) => (r.t1 == null ? (r.end - r.t0 >= MISS_MIN ? '누락' : '') : r.t1 - r.t0 > DELAY_MIN ? '지연' : '')

// 선택 건 타임라인 — 같은 시간축에 기상(1시간마다 적설 · 기온) / 노면(상태 띠). 운행 궤적은 지도에 그린다
function CrossTimeline({ r }: { r: Road }) {
  const [w0, w1] = r.win
  const L = 44, R = 352
  const x = (t: number) => L + ((t - w0) / (w1 - w0)) * (R - L)
  const hours = Array.from({ length: (w1 - w0) / 60 + 1 }, (_, i) => w0 + i * 60)
  const stop = r.t1 ?? r.end
  // 노면은 작업을 시작해야 생긴다 — 작업이 없었던 건(누락)은 노면 줄 자체를 그리지 않는다
  const hasSurf = r.surf.length > 0
  const rows: [number, number][] = hasSurf ? [[0, 34], [2, 60]] : [[0, 34]] // [SRC 순번, 줄 가운데 y] — 기상 · 노면
  const bot = hasSurf ? 78 : 52 // 표시 영역 아래 끝 — 노면 줄이 없으면 26 줄인다
  return (
    <svg className="xtl" viewBox={`0 0 360 ${bot + 22}`} role="img" aria-label={`${r.name} ${hm(w0)}~${hm(w1)} 기상${hasSurf ? ' · 노면' : ''} 타임라인`}>
      <rect x={x(r.t0)} y={12} width={x(stop) - x(r.t0)} height={bot - 12} fill={r.t1 == null ? '#dc2638' : '#ffb020'} opacity={0.08} />
      {rows.map(([k, y]) => (
        <g key={k}>
          <circle cx={6} cy={y} r={3} fill={SRC_COLOR[k]} />
          <text x={12} y={y + 3} fontSize={10} fontWeight={600} fill="#222">{SRC_LABEL[k]}</text>
        </g>
      ))}
      {r.surf.map((s, i) => (
        <g key={i}>
          <rect x={x(s.from)} y={rows[1][1] - 7} width={x(s.to) - x(s.from)} height={14} fill={SURF_BG[s.st] ?? '#e5e7eb'} />
          {x(s.to) - x(s.from) > 30 && <text x={(x(s.from) + x(s.to)) / 2} y={rows[1][1] + 3} fontSize={8.5} textAnchor="middle" fill="#222">{s.st}</text>}
        </g>
      ))}
      {[[r.adv?.t, '특보', '#dc2638'], [r.ord, '지시', '#202224'], [r.t1, '작업 시작', '#2878ee'], [r.t2, '종료', '#169c55']].map(([t, l, c]) => t != null && (
        <g key={l as string}>
          <line x1={x(t as number)} x2={x(t as number)} y1={12} y2={bot} stroke={c as string} strokeWidth={1.5} strokeDasharray={l === '특보' || l === '지시' ? '3 2' : undefined} />
          <text x={x(t as number)} y={9} fontSize={8.5} fontWeight={700} textAnchor={l === '종료' ? 'end' : 'middle'} fill={c as string}>{t === r.t0 ? `${l}(기준)` : l}</text>
        </g>
      ))}
      {/* 기상 값은 마커 선 위에 — 흰 테두리로 선과 겹쳐도 읽힌다 */}
      {r.snow.map((v, i) => (
        <text key={i} x={x(w0 + i * 60 + 30)} y={rows[0][1] - 2} fontSize={9} textAnchor="middle" fill="#444" stroke="#fff" strokeWidth={3} paintOrder="stroke" strokeLinejoin="round">
          <tspan fontWeight={700} fill={v > 0 ? '#7e22ce' : '#999'}>{v > 0 ? `눈 ${v}cm` : '눈 없음'}</tspan>
          {/* 기온은 눈 아래 줄 */}
          <tspan x={x(w0 + i * 60 + 30)} dy={11} fontWeight={600} fill="#344054">{r.temp[i]}℃</tspan>
        </text>
      ))}
      {hours.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={bot + 2} y2={bot + 6} stroke="#c4c9d2" />
          <text x={x(t)} y={bot + 17} fontSize={8.5} textAnchor={t === w1 ? 'end' : t === w0 ? 'start' : 'middle'} fill="#999">{hm(t)}</text>
        </g>
      ))}
    </svg>
  )
}

// 기상·결빙 융합 분석 — 기상청 공공데이터(ASOS·AWS: 기온·강수량·적설량)와 위험요소(결빙)를 시간·위치로 결합
// 위험요소(결빙) = AI 분석결과 위험구간 중 위험 유형 '결빙'. 제설 차량 센서값이 있어야 산출되므로 제설 출동일의 데이터만 있다
// (출동하지 않는 폭우는 대상이 아님). 개발 서버는 목업 값
// 분석 기간 — 한 칸에서 시작일·종료일을 자유롭게 고른다(동절기 선택·비교 없음). 기본값은 2026-27 제주도 제설대책기간
// 제주도 제설대책기간은 해마다 다르다 — 2024-25·2025-26: 12.01 ~ 03.15, 2026-27: 11.15 ~ 03.15
const DEFAULT_PERIOD: [from: string, to: string] = ['2026-11-15', '2027-03-15']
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
// 기상 탭 지도 — 조회 기간 결빙 발생 구간(목업). f = 노선 위 위치(0~1), half = 구간 반 길이(km), cond = ICE_ROWS 조건별 건수, high = 중산간(추운 칸에 더 몰림)
// n = 그 구간에서 센서값을 수집한 구간·시간 수(발생률 분모)
type IceSeg = { id: string; route: string; name: string; f: number; half: number; cond: number[]; high: boolean; n: number }
const ICE_SEGS: IceSeg[] = [
  { id: 'i1', route: '1100도로', name: '1100도로 · 어리목 입구', f: 0.45, half: 1.6, cond: [22, 18, 14, 6], high: true , n: 90 },
  { id: 'i2', route: '1100도로', name: '1100도로 · 영실 입구', f: 0.62, half: 1.4, cond: [18, 20, 10, 4], high: true , n: 80 },
  { id: 'i3', route: '5·16도로', name: '5·16도로 · 성판악', f: 0.45, half: 1.6, cond: [20, 16, 12, 5], high: true , n: 95 },
  { id: 'i4', route: '5·16도로', name: '5·16도로 · 수악교', f: 0.7, half: 1.2, cond: [8, 14, 6, 6], high: false , n: 110 },
  { id: 'i5', route: '평화로', name: '평화로 · 광령', f: 0.4, half: 1.4, cond: [6, 18, 8, 10], high: false , n: 160 },
  { id: 'i6', route: '번영로', name: '번영로 · 대천', f: 0.72, half: 1.4, cond: [4, 16, 6, 8], high: false , n: 150 },
  { id: 'i7', route: '비자림로', name: '비자림로 · 송당', f: 0.4, half: 1.4, cond: [12, 10, 8, 4], high: false , n: 100 },
  { id: 'i8', route: '산록도로', name: '산록도로 · 어승생', f: 0.5, half: 1.6, cond: [14, 12, 18, 4], high: true , n: 70 },
  { id: 'i9', route: '남조로', name: '남조로 · 교래', f: 0.5, half: 1.2, cond: [10, 14, 6, 5], high: false , n: 120 },
]
const segAt = (g: IceSeg): LonLat => { const c = ROUTES.find((x) => x.name === g.route)?.coords ?? [[126.53, 33.38]]; return c[Math.floor(g.f * (c.length - 1))] }
// 강수×최저기온 칸의 결빙 건수 — 칸의 발생 건(발생률 × n) 비율로 나누고, 중산간은 추운 칸(-2℃ 이하)에 더 몰린다 (목업 계산)
const CELL_EVENTS = MATRIX.map(([, , cells]) => cells.map(([v, n]) => (v * n) / 100))
const CELL_SUM = CELL_EVENTS.flat().reduce((a, b) => a + b, 0)
const segTotal = (g: IceSeg) => g.cond.reduce((a, b) => a + b, 0)
const segCount = (g: IceSeg, bar: number | null, cell: [number, number] | null) => {
  if (cell) return Math.round(segTotal(g) * (CELL_EVENTS[cell[0]][cell[1]] / CELL_SUM) * (cell[1] >= 2 ? (g.high ? 1.7 : 0.5) : g.high ? 0.6 : 1.5))
  return bar != null ? g.cond[bar] : segTotal(g)
}
// 구간 발생률(%) — 고른 조건의 수집 구간·시간으로 나눈다. 조건별 수집 비중은 목업 가정(막대: 조건별 시간 비중)
const COND_SHARE = [0.15, 0.3, 0.25, 0.3]
const segRate = (g: IceSeg, v: number, bar: number | null, cell: [number, number] | null) => {
  if (cell) return v > 0 ? Math.min(95, Math.round(MATRIX[cell[0]][2][cell[1]][0] * (g.high ? 1.15 : 0.45))) : 0 // 칸: 표의 발생률에 중산간·저지대 차이만 준다
  const n = bar != null ? g.n * COND_SHARE[bar] : g.n
  return Math.min(95, Math.round((v / Math.max(1, n)) * 100))
}
// 히트맵 색 — 낮음(파랑) → 높음(빨강), 위험 등급색 계열
const HEAT_GRADIENT = ['#93c5fd', '#2563eb', '#ffb020', '#df7300', '#dc2638']
// 지도 선 색 — 가장 많은 구간 대비 비율로 4단계 (진할수록 많음)
const ICE_TONE: [min: number, color: string][] = [[75, '#1e3a8a'], [50, '#2563eb'], [25, '#60a5fa'], [0, '#93c5fd']]
const iceTone = (pct: number) => ICE_TONE.find(([m]) => pct >= m)![1]
// 발생률 농도 — 등급 이름 없이 진하기로만 구분
const SHADE: [min: number, bg: string, fg: string][] = [[80, '#1e3a8a', '#fff'], [60, '#2563eb', '#fff'], [40, '#93c5fd', '#101828'], [20, '#dbeafe', '#101828'], [0, '#eff6ff', '#101828']]
const shadeOf = (v: number) => SHADE.find(([min]) => v >= min)! // 발생률은 0 이상이라 마지막 칸(0)에서 반드시 걸린다
// 강수 종료 → 결빙까지 걸린 시간 중앙값(시간)
const LAG = { all: 7, snow: 9, rain: 6 }
// 분석 요약 — 서술 없이 값만 [항목, 조건, 값]. 위 집계에서 계산
const TOP_RATE = MATRIX.flatMap(([precip, , cells]) => cells.map(([v, n], c) => ({ precip, temp: TEMPS[c], v, n }))).filter((x) => x.n >= MIN_N).reduce((m, x) => (x.v > m.v ? x : m))
const TOP_COND = ICE_ROWS.filter(([, , , etc]) => !etc).reduce((m, r) => (r[2] > m[2] ? r : m))
const AFTER_PRECIP = ICE_ROWS[0][2] + ICE_ROWS[1][2] // 폭설 후 + 강수 후 영하권
const SUMMARY: [item: string, cond: string, value: string][] = [
  ['결빙 발생률 최고', `${TOP_RATE.precip} · 최저기온 ${TOP_RATE.temp}`, `${TOP_RATE.v}%`],
  ['결빙 최다 기상조건', TOP_COND[0], `${TOP_COND[2]}건`],
  ['강수 후 영하권 비중', '폭설 후 + 강수 후', `${AFTER_PRECIP}건 (${Math.round((AFTER_PRECIP / ICE_TOTAL) * 100)}%)`],
]
const FILTERS: [label: string, options: string[]][] = [
  ['관할', ['전체', '도청', '제주시', '서귀포시']],
  ['노선', ['전체 노선', '1100도로', '5·16도로', '평화로', '번영로', '비자림로', '산록도로', '남조로']],
  ['기상 조건', ['전체', ...ICE_ROWS.filter(([, , , etc]) => !etc).map(([l]) => l)]],
]

// 제설 대응시간 분석 — 분석 기간 작업 평균
// 기준 시각(T0) = 대설특보(실측 있을 때) · 작업 지시 중 먼저 온 시각 → 작업 시작(T1) → 작업 종료(T2)
// 차량 시동·이동 시각은 받을 수 있는 데이터가 없어 나누지 않는다
// [노선, 제설 대상 연장(km), 착수(T1−T0, 분), 작업(T2−T1, 분)] — 목업 값 (대응시간 규칙 미정)
const RESPONSE: [name: string, km: number, start: number, work: number][] = [
  ['1100도로', 28.0, 15, 19], ['평화로', 25.4, 19, 22], ['5·16도로', 35.0, 24, 28], ['번영로', 27.5, 22, 33],
  ['비자림로', 27.9, 32, 31], ['일주동로', 32.6, 38, 32], ['남조로', 22.7, 45, 38],
]
// 노선 → 관할 (목업). DB 연결 뒤에는 구간 기준자료의 관할 코드로 바꾼다
const ROUTE_JUR: Record<string, string> = {
  '1100도로': '도청', '5·16도로': '도청', 평화로: '제주시', 번영로: '제주시', 비자림로: '제주시', 산록도로: '서귀포시', 일주동로: '서귀포시', 남조로: '서귀포시',
}
// [조회] 조건에 맞는지 — 관할 · 노선 (기간은 건마다 날짜로 따로 본다)
const matchRoute = (route: string, f: string[]) => (f[0] === '전체' || ROUTE_JUR[route] === f[0]) && (f[1] === '전체 노선' || route === f[1])
const isoOfRoad = (d: string) => `${Number(d.slice(0, 2)) >= 11 ? 2026 : 2027}-${d.replace('.', '-')}` // 목업 날짜 MM.DD → 이번 시즌 ISO
// 구간 색 — 착수(기다린 시간)는 옅게, 작업은 진하게
const STAGES: [label: string, from: string, to: string, bg: string, fg: string][] = [
  ['착수', '특보·지시', '작업 시작', '#c9c6ee', '#1c1a52'],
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
  const [sel, setSel] = useState<number | null>(null) // 처음엔 아무 건도 고르지 않은 제주 전체 보기
  const [rankBy, setRankBy] = useState<(typeof RANK_BY)[number]['key']>('start')
  const { setToast } = useOutletContext<Partial<LayoutContext> | undefined>() ?? {}
  const [tab, setTab] = useState('weather')
  const [cell, setCell] = useState<[number, number] | null>(null) // 강수×최저기온 매트릭스에서 고른 셀 [행, 열]
  const [bar, setBar] = useState<number | null>(null) // 기상조건별 결빙 막대에서 고른 조건 (ICE_ROWS 순번)
  const wx = tab === 'weather'
  // 기상 탭 지도 — 고른 조건(막대 또는 칸)의 구간별 결빙 건수
  const [iceMode, setIceMode] = useState<'heat' | 'line'>('heat') // 기상 탭 지도 표시 — 발생률 히트맵 | 건수 구간 선
  const iceRows = ICE_SEGS.map((g) => { const v = segCount(g, bar, cell); return { g, v, rate: segRate(g, v, bar, cell) } }).sort((a, b) => (iceMode === 'heat' ? b.rate - a.rate : b.v - a.v))
  const iceMax = Math.max(1, ...iceRows.map((x) => x.v))
  const iceKey = `${wx}|${bar}|${cell?.join('-')}|${iceMode}`
  const [filters, setFilters] = useState(() => FILTERS.map(([, o]) => o[0]))
  const [period, setPeriod] = useState<[string, string]>(DEFAULT_PERIOD) // 기간 칸에 고른 기간
  const [applied, setApplied] = useState<[string, string]>(DEFAULT_PERIOD) // [조회]로 적용한 기간 — 목록·지도·대응시간에 적용
  const [appliedF, setAppliedF] = useState(() => FILTERS.map(([, o]) => o[0])) // [조회]로 적용한 관할 · 노선 · 기상 조건
  // 조회 조건에 맞는 지연·누락 건 — 기간(건 날짜) · 관할 · 노선. 기상 조건은 기상 탭 집계에만 쓴다
  const shown = ROADS.filter((r) => { const d = isoOfRoad(r.date); return d >= applied[0] && d <= applied[1] && matchRoute(r.route, appliedF) })
  const shownKey = shown.map((r) => r.id).join(',')
  const selRoad = shown.find((r) => r.id === sel)
  const rankValue = RANK_BY.find((x) => x.key === rankBy)!.value
  const response = RESPONSE.filter((r) => matchRoute(r[0], appliedF)).sort((a, b) => rankValue(a) - rankValue(b))
  // 선택 건 운행 궤적 레이어 (목록·마커로 고르면 채운다)
  const trackSrc = useRef(new VectorSource())
  // 노선 강조 — 조회 조건에 맞는 건의 노선만 핀 색으로 (style 함수가 ref 를 읽고, 조건이 바뀌면 다시 그린다)
  const routeSrc = useRef(new VectorSource())
  const hitRef = useRef<FusionRoad[]>([])
  const iceSrc = useRef(new VectorSource()) // 기상 탭 결빙 발생 구간
  const heatSrc = useRef(new VectorSource()) // 기상 탭 발생률 히트맵 점
  const wxRef = useRef(true) // 지도 style 함수가 읽는 현재 탭(기상 여부)
  // 교차 분석 지도 — 노선 라인(취약구간 노선 강조) · 차량 궤적(점선)
  const { elRef, mapRef, tick, pixelOf, sizeOf } = useOlMap({
    center: JEJU_CENTER,
    zoom: 10,
    layers: () => {
      const base = createBaseLayers()
      const src = routeSrc.current
      const plain = new Style({ stroke: new Stroke({ color: 'rgba(72,128,255,0.8)', width: 4, lineCap: 'round' }) })
      ROUTES.forEach((route) => {
        const f = new Feature(new LineString(route.coords.map((c) => fromLonLat(c))))
        f.setStyle(() => {
          const hit = hitRef.current.find((r) => r.route === route.name)
          return hit
            ? [new Style({ stroke: new Stroke({ color: '#fff', width: 9 }) }), new Style({ stroke: new Stroke({ color: hit.pin.color, width: 5, lineCap: 'round' }) })]
            : plain
        })
        src.addFeature(f)
      })
      ROADS.filter((r) => r.vehicle && WORKING_MAP_IDS.has(r.vehicle)).forEach((r) => {
        const v = VEHICLES_GEO.find((x) => x.id === r.vehicle)! // ROADS 의 차량 번호는 모두 VEHICLES_GEO 에 있다 (현재 차량 궤적 — 조회 조건과 무관)
        const f = new Feature(new LineString(vehicleTrack(v).trail.map((c) => fromLonLat(c))))
        const dash = new Style({ stroke: new Stroke({ color: '#222', width: 2, lineDash: [5, 5] }) })
        f.setStyle(() => (wxRef.current ? undefined : dash)) // 기상 탭에서는 차량 궤적을 숨긴다
        src.addFeature(f)
      })
      return [...base.normal, new VectorLayer({ source: src }), new HeatmapLayer({ source: heatSrc.current, zIndex: 3, blur: 24, radius: 13, gradient: HEAT_GRADIENT, weight: (f) => f.get('w') as number }), new VectorLayer({ source: iceSrc.current, zIndex: 4 }), new VectorLayer({ source: trackSrc.current, zIndex: 5 })]
    },
  })
  // 조회 조건이 바뀌면 — 노선 강조 다시 그리고, 고른 건이 빠졌으면 선택 해제
  useEffect(() => {
    const hit = ROADS.filter((r) => shownKey.split(',').includes(String(r.id)))
    hitRef.current = wx ? [] : hit // 기상 탭에서는 취약 노선 강조를 끈다
    wxRef.current = wx
    routeSrc.current.changed()
    if (sel != null && !hit.some((r) => r.id === sel)) setSel(null)
  }, [shownKey, wx]) // eslint-disable-line react-hooks/exhaustive-deps
  // 기상 탭 — 결빙 발생 구간을 노선 위에 건수 진하기로. 조건을 고르면 해당 건수로 다시 칠하고, 0건 구간은 회색
  useEffect(() => {
    const src = iceSrc.current
    const heat = heatSrc.current
    src.clear()
    heat.clear()
    if (!wx) return
    const filtered = bar != null || cell != null
    iceRows.forEach(({ g, v, rate }) => {
      const line = routeSlice(g.route, segAt(g), -g.half, g.half)
      if (line.length < 2) return
      if (iceMode === 'heat') {
        // 구간을 촘촘한 점으로 나눠 발생률을 무게로 — 높을수록 빨갛게 번진다
        if (rate <= 0) return
        line.slice(1).forEach((q, i) => {
          const p = line[i]
          for (let k = 0; k < 6; k++) {
            const t = k / 6
            const pt = new Feature(new Point(fromLonLat([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])))
            pt.set('w', Math.pow(rate / 100, 1.6) * 0.32) // 점이 겹쳐 쌓이므로 무게는 작게 — 발생률이 높을수록 빨강
            heat.addFeature(pt)
          }
        })
        const tag = new Feature(new Point(fromLonLat(line[Math.floor(line.length / 2)])))
        tag.setStyle(new Style({ zIndex: 3, text: new Text({
          text: `${g.name.split(' · ')[1]} ${rate}%`, font: '700 11px Pretendard, sans-serif', fill: new Fill({ color: '#101828' }),
          backgroundFill: new Fill({ color: '#fff' }), backgroundStroke: new Stroke({ color: '#d0d5dd', width: 1 }), padding: [3, 6, 2, 6], offsetY: -22,
        }) }))
        src.addFeature(tag)
        return
      }
      const f = new Feature(new LineString(line.map((c) => fromLonLat(c))))
      const color = v > 0 ? iceTone((v / iceMax) * 100) : 'rgba(152,162,179,.7)'
      f.setStyle([new Style({ stroke: new Stroke({ color: '#fff', width: v > 0 ? 12 : 8, lineCap: 'round' }), zIndex: 1 }), new Style({ stroke: new Stroke({ color, width: v > 0 ? 7 : 4, lineCap: 'round' }), zIndex: 2 })])
      src.addFeature(f)
      if (v <= 0 && filtered) return
      const tag = new Feature(new Point(fromLonLat(line[Math.floor(line.length / 2)])))
      tag.setStyle(new Style({ zIndex: 3, text: new Text({
        text: `${g.name.split(' · ')[1]} ${v}건`, font: '700 11px Pretendard, sans-serif', fill: new Fill({ color: '#101828' }),
        backgroundFill: new Fill({ color: '#fff' }), backgroundStroke: new Stroke({ color, width: 1.5 }), padding: [3, 6, 2, 6], offsetY: -18,
      }) }))
      src.addFeature(tag)
    })
  }, [iceKey]) // eslint-disable-line react-hooks/exhaustive-deps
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
      const pick = ROADS.find((r) => r.id === sel)
      if (pick) {
        // 고른 건 — 운행 궤적과 대상 구간이 다 보이게 확대. 왼쪽 위 상세 카드 자리는 비운다
        const pts = pick.track.flatMap((t) => routeSlice(pick.route, SEGMENTS_GEO[pick.seg], t.a, t.b)).concat([SEGMENTS_GEO[pick.seg]])
        map.getView().fit(boundingExtent(pts.map((c) => fromLonLat(c))), { padding: stacked ? [SEL_H + 40, 40, 60, 40] : [condH + 60, 480, 80, SEL_W + 80], maxZoom: 14, duration: 400 })
        return
      }
      const all = ROUTES.flatMap((r) => r.coords).concat([[126.18, 33.3], [126.93, 33.45]])
      map.getView().fit(boundingExtent(all.map((c) => fromLonLat(c))), { padding: stacked ? [40, 30, 30, 30] : [condH + 40, 470, 50, 40] })
    }
    fit()
    let t = 0
    const onResize = () => { clearTimeout(t); t = setTimeout(fit, 150) }
    window.addEventListener('resize', onResize)
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize) }
  }, [stacked, mapRef, condH, sel])
  // 고른 건의 운행 궤적 — 살포한 구간은 진한 실선, 이동·살포 없이 지난 구간은 점선, 구간마다 차량 · 시각 꼬리표
  useEffect(() => {
    const src = trackSrc.current
    src.clear()
    const pick = ROADS.find((r) => r.id === sel)
    if (!pick) return
    const at = SEGMENTS_GEO[pick.seg]
    const target = new Feature(new LineString(routeSlice(pick.route, at, -1.2, 1.2).map((c) => fromLonLat(c))))
    target.setStyle(new Style({ stroke: new Stroke({ color: pick.pin.color === '#dc2638' ? 'rgba(220,38,56,.32)' : 'rgba(255,176,32,.45)', width: 20, lineCap: 'round' }), zIndex: 1 }))
    src.addFeature(target)
    pick.track.forEach((t, i) => {
      const line = routeSlice(pick.route, at, t.a, t.b)
      if (line.length < 2) return
      const f = new Feature(new LineString(line.map((c) => fromLonLat(c))))
      f.setStyle(t.spray
        ? [new Style({ stroke: new Stroke({ color: '#fff', width: 8 }), zIndex: 2 }), new Style({ stroke: new Stroke({ color: '#202224', width: 4.5, lineCap: 'round' }), zIndex: 3 })]
        : [new Style({ stroke: new Stroke({ color: '#fff', width: 6 }), zIndex: 2 }), new Style({ stroke: new Stroke({ color: '#202224', width: 2.5, lineDash: [6, 6] }), zIndex: 3 })])
      src.addFeature(f)
      // 꼬리표 — 궤적 가운데(같은 자리면 조금 비켜) · 끝 화살표 점
      const mid = line[Math.floor(line.length * (0.35 + i * 0.3)) % line.length]
      const tag = new Feature(new Point(fromLonLat(mid)))
      tag.setStyle(new Style({ zIndex: 6, text: new Text({
        text: t.label ?? `${t.car} ${t.spray ? '살포' : '이동·통과'} ${hm(t.from)}~${hm(t.to)}`, font: '600 11px Pretendard, sans-serif',
        fill: new Fill({ color: t.spray ? '#fff' : '#202224' }), backgroundFill: new Fill({ color: t.spray ? '#202224' : '#fff' }),
        backgroundStroke: new Stroke({ color: '#202224', width: 1 }), padding: [3, 5, 2, 5], offsetY: -16,
      }) }))
      src.addFeature(tag)
      const endPt = new Feature(new Point(fromLonLat(line[line.length - 1])))
      endPt.setStyle(new Style({ zIndex: 4, text: new Text({ text: '▶', font: '10px sans-serif', fill: new Fill({ color: '#202224' }),
        rotation: -Math.atan2(line[line.length - 1][1] - line[line.length - 2][1], line[line.length - 1][0] - line[line.length - 2][0]) }) }))
      src.addFeature(endPt)
    })
  }, [sel])
  void tick
  const px = (r: FusionRoad) => pixelOf(SEGMENTS_GEO[r.seg]) ?? [-999, -999]
  // 상세 카드 위치 — 마커 기준 오프셋에 두되, 지도 보이는 영역(데스크톱은 오른쪽 분석 패널·아래 차트 제외) 밖으로 나가지 않게 고정
  const CARD_H = 104
  // 선택한 건은 지도 위 큰 카드(단일 뷰: 타임라인 + 원인)로 연다
  const hOf = (id: number) => (sel === id ? SEL_H : CARD_H)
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
    const w = sel === r.id ? SEL_W : r.card.w
    const h = hOf(r.id)
    const left = clamp(p[0] + r.card.dx, GAP, Math.max(GAP, bounds.right - w))
    const top = clamp(p[1] + dy, bounds.top, Math.max(bounds.top, bounds.bottom - h))
    return { left, top, w, h }
  }
  // 카드 배치 — 선택한 구간부터 놓고, 앞서 놓은 카드와 겹치면 마커 반대편(위↔아래)으로 옮겨 보고, 그래도 겹치면 그 카드는 숨긴다(마커는 남음)
  type Box = { left: number; top: number; w: number; h: number }
  const overlaps = (a: Box, b: Box) => a.left < b.left + b.w + 6 && b.left < a.left + a.w + 6 && a.top < b.top + b.h + 6 && b.top < a.top + a.h + 6
  const placed = new Map<number, Box>()
  ;[...shown].sort((a, b) => (a.id === sel ? -1 : b.id === sel ? 1 : a.id - b.id)).forEach((r) => {
    // 고른 건이 있으면 그 카드만 — 지도 왼쪽 위에 고정해 궤적을 가리지 않는다
    if (sel != null && sel !== r.id) return
    if (sel === r.id) { placed.set(r.id, { left: stacked ? GAP : 24, top: bounds.top, w: SEL_W, h: SEL_H }); return }
    if (compact && sel !== r.id) return
    const flip = r.card.dy > 0 ? -hOf(r.id) - 24 : 24 // 마커 아래 ↔ 위
    const tries = [place(r, r.card.dy), place(r, flip)]
    const ok = tries.find((c) => [...placed.values()].every((q) => !overlaps(c, q)))
    if (ok || sel === r.id) placed.set(r.id, ok ?? tries[0])
  })
  const cardShown = (r: FusionRoad) => placed.has(r.id)
  const cardPos = (r: FusionRoad) => placed.get(r.id) ?? place(r, r.card.dy)
  // 지연·누락 건 — 오래 늦은 순
  const weak = shown.filter((r) => kindOf(r)).sort((a, b) => lagOf(b) - lagOf(a))

  return (
    <div className={`fusion${sel ? " has-sel" : ""}`}>
      <div className="fusion__mapwrap">
      <div ref={elRef} className="fusion__ol" />
      <div className="fusion__overlays">
        {!wx && <svg className="fusion__links" width="100%" height="100%">
          {shown.filter(cardShown).filter((r) => r.id !== sel).map((r) => {
            const p = px(r)
            const c = cardPos(r)
            const x2 = Math.max(c.left, Math.min(c.left + c.w, p[0]))
            const y2 = c.top + c.h / 2 < p[1] ? c.top + c.h - 8 : c.top
            return <line key={r.id} x1={p[0]} y1={p[1]} x2={x2} y2={y2} className={sel === r.id ? 'on' : ''} />
          })}
        </svg>}
        {!wx && ROADS.filter((r) => r.vehicle && WORKING_MAP_IDS.has(r.vehicle)).map((r) => {
          const v = VEHICLES_GEO.find((x) => x.id === r.vehicle)!
          const t = vehicleTrack(v)
          const p = pixelOf(v.at) ?? [-99, -99]
          const a = pixelOf(t.from) ?? [0, 0]
          const b = pixelOf(t.to) ?? [1, 0]
          const rot = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
          return <VehicleIcon key={r.id} type={v.type} color={vehicleTypeColor(v.type)} className="fusion__veh" style={{ left: p[0], top: p[1], transform: `translate(-50%, -50%) rotate(${rot}deg)${Math.abs(rot) > 90 ? ' scaleY(-1)' : ''}` }} />
        })}
        {selRoad && <img className="fusion__halo" src={A.fusionHalo} alt="" style={{ left: px(selRoad)[0] - 18, top: px(selRoad)[1] - 18 }} />}
        {!wx && shown.map((r) => {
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
      {selRoad && (
        <div className="ftrack-legend" aria-label="운행 궤적 범례">
          <span><i className="spray" />살포</span>
          <span><i className="move" />이동·통과(살포 없음)</span>
          <span><i className="target" style={{ background: selRoad.pin.color === '#dc2638' ? 'rgba(220,38,56,.32)' : 'rgba(255,176,32,.45)' }} />대상 구간</span>
        </div>
      )}
      {/* 기상 탭 — 결빙 구간 범례 + 고른 조건의 상위 구간 카드 (왼쪽 위 고정) */}
      {wx && (
        <div className="ftrack-legend ice-legend" aria-label="결빙 발생 구간 범례">
          <span className="ice-legend__mode" role="tablist" aria-label="지도 표시">
            {([['heat', '발생률 히트맵'], ['line', '건수 구간']] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={iceMode === k} className={iceMode === k ? 'on' : ''} onClick={() => setIceMode(k)}>{l}</button>
            ))}
          </span>
          {iceMode === 'heat' ? (
            <span className="ice-legend__grad"><small>낮음</small><i style={{ background: `linear-gradient(90deg, ${HEAT_GRADIENT.join(', ')})` }} /><small>높음</small></span>
          ) : (
            <>
              {[...ICE_TONE].reverse().map(([m, c]) => <span key={m}><i style={{ background: c }} />{m === 0 ? '적음' : m === 75 ? '많음' : ''}</span>)}
              {(bar != null || cell != null) && <span><i style={{ background: 'rgba(152,162,179,.7)' }} />해당 없음</span>}
            </>
          )}
        </div>
      )}
      {wx && (bar != null || cell != null) && (
        <section className="fcard fcard--view ice-card on" style={{ left: stacked ? GAP : 24, top: bounds.top, width: 300 }} aria-label="조건별 결빙 구간">
          <span className="fcard__head">
            <b>{cell ? `${MATRIX[cell[0]][0]} × 최저기온 ${TEMPS[cell[1]]}` : ICE_ROWS[bar!][0]}</b>
            <span style={{ flex: 1 }} />
            <strong style={{ color: '#2563eb' }}>{cell ? `발생률 ${MATRIX[cell[0]][2][cell[1]][0]}%` : `결빙 ${ICE_ROWS[bar!][2]}건`}</strong>
          </span>
          <ol className="ice-card__list">
            {iceRows.filter((x) => x.v > 0).slice(0, 5).map(({ g, v, rate }) => (
              iceMode === 'heat'
                ? <li key={g.id}><span>{g.name}</span><i><em style={{ width: `${rate}%`, background: rate >= 60 ? '#dc2638' : rate >= 40 ? '#df7300' : '#2563eb' }} /></i><b>{rate}%</b></li>
                : <li key={g.id}><span>{g.name}</span><i><em style={{ width: `${(v / iceMax) * 100}%`, background: iceTone((v / iceMax) * 100) }} /></i><b>{v}건</b></li>
            ))}
          </ol>
          <button type="button" className="fcard__close" onClick={() => { setBar(null); setCell(null) }} aria-label="닫기"><Icon name="close" /></button>
        </section>
      )}
      {!wx && shown.filter(cardShown).map((r) => {
        const c = cardPos(r)
        const head = (
          <span className="fcard__head">
            <i style={{ background: r.pin.color }}>{r.id}</i>
            <b>{r.name}</b>
            <em className={`pbadge ${KIND_BADGE[r.kind]}`}>{r.kind}</em>
            <span style={{ flex: 1 }} />
            <strong style={{ color: r.kind === '누락' ? '#d92332' : '#8c6b00' }}>{r.kind === '누락' ? '작업 없음 ' : '+'}{durText(lagOf(r))}</strong>
          </span>
        )
        // 선택한 건 — 지도 위 단일 뷰: 같은 시간축 기상 · 궤적 · 노면 + 원인 한 줄씩
        if (sel === r.id) return (
          <section key={r.id} className="fcard fcard--view on" style={{ left: c.left, top: c.top, width: c.w }} aria-label={`${r.name} 교차 분석`}>
            {head}
            
            <CrossTimeline r={r} />
            <ul className="fcard__causes">
              {summaryOf(r).map(([k, text]) => (
                <li key={k}><span><i style={{ background: SRC_COLOR[k] }} />{SRC_LABEL[k]}</span>{text}</li>
              ))}
            </ul>
            <button type="button" className="fcard__close" onClick={() => setSel(null)} aria-label="닫기"><Icon name="close" /></button>
          </section>
        )
        return (
          <button key={r.id} className="fcard" style={{ left: c.left, top: c.top, width: c.w }} onClick={() => setSel(r.id)}>
            {head}
            <hr />
            <span className="fcard__line"><small>기상</small><b>{r.wx[0]}</b><span>{r.wx[1]}</span></span>
            {r.road[1] && <span className="fcard__line"><small>노면</small><b>{r.road[0]}</b><b className="tag" style={{ color: r.road[2] }}>{r.road[1]}</b><span>{r.road[3]}</span></span>}
            <span className="fcard__line"><small>차량</small><b>{r.car[0]}</b><span style={{ color: r.car[2], fontWeight: r.car[2] === '#999' ? 400 : 500 }}>{r.car[1]}</span></span>
          </button>
        )
      })}

      </div>
      </div>

      {/* 분석 조건 */}
      <section className="fcond" ref={condRef}>
        <div className="fcond__row">
        <div className="fcond__field fcond__field--period">
          <small>기간</small>
          <DateRange from={period[0]} to={period[1]} onChange={(f, t) => setPeriod([f, t])} validate={checkPeriod} live presets={[]} />
        </div>
        {FILTERS.map(([label, options], i) => (
          <div key={label} className="fcond__field">
            <small>{label}</small>
            <Dropdown value={filters[i]} options={options} onChange={(v) => setFilters((f) => f.map((x, k) => (k === i ? v : x)))} width={150} />
          </div>
        ))}
        <div className="fcond__actions">
          <button className="btn btn--gray" onClick={() => { setFilters(FILTERS.map(([, o]) => o[0])); setAppliedF(FILTERS.map(([, o]) => o[0])); setPeriod(DEFAULT_PERIOD); setApplied(DEFAULT_PERIOD); setCell(null) }}>초기화</button>
          <button className="btn btn--primary" onClick={() => { setApplied(period); setAppliedF(filters); setToast?.('조회 조건을 적용했습니다 (목업 데이터).') }}>조회</button>
        </div>
        </div>
      </section>

      {/* 우측 분석 패널 — 기상조건 융합 분석 / 제설 대응·취약구간 분석 */}
      <aside className="fside">
        <div className="tabs-line" role="tablist">
          {[['weather', '기상조건 융합 분석'], ['response', '제설 대응/취약구간 분석']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setSel(null) }}>
              <span>{l}</span>
              <i />
            </button>
          ))}
        </div>
        {tab === 'weather' ? (
          <>
            <div className="fside__head">
              <p className="fside__title">기상조건별 위험요소(결빙) 발생</p>
              <small>단위: 건</small>
            </div>
            <p className="fside__note">실제 제설차량 센서 AI 분석결과인 결빙 위험을 기준으로 관측</p>
            <div className="wxbars wxbars--rule">
              {ICE_ROWS.map(([label, rule, count, etc], i) => (
                <button type="button" key={label} className={`wxbars__item${bar === i ? ' on' : ''}`} aria-pressed={bar === i} title={`${label} (${rule}) · 결빙 ${count}건 · ${Math.round((count / ICE_TOTAL) * 100)}% — 누르면 지도에 이 조건의 결빙 구간`}
                  onClick={() => { setBar(bar === i ? null : i); setCell(null) }}>
                  <span className="wxbars__label"><b className={etc ? 'etc' : ''}>{label}</b><small>{rule}</small></span>
                  <div className="wxbars__row">
                    <span className="wxbars__bar">
                      <i style={{ width: `${(count / ICE_MAX) * 100}%`, background: etc ? '#d0d5dd' : '#3b82f6' }} />
                    </span>
                    <b>{count}</b>
                  </div>
                </button>
              ))}
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">강수 × 최저기온별 결빙 발생률</p>
              <small>단위: %</small>
            </div>
            <p className="fside__note">발생률(%) = 결빙 발생 구간·시간 ÷ 센서 수집 구간·시간(n) × 100</p>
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
                              setBar(null)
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
            <div className="flag">
              <span className="flag__main"><small>강수 종료 → 결빙</small><b>중앙값 {LAG.all}시간</b></span>
              <span className="flag__sub"><span>폭설 후 <b>{LAG.snow}시간</b></span><span>강수 후 <b>{LAG.rain}시간</b></span></span>
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">분석 요약</p>
            </div>
            <table className="fsumt">
              <thead>
                <tr><th scope="col">항목</th><th scope="col">조건</th><th scope="col">값</th></tr>
              </thead>
              <tbody>
                {SUMMARY.map(([item, cond, value]) => (
                  <tr key={item}><th scope="row">{item}</th><td>{cond}</td><td className="v">{value}</td></tr>
                ))}
              </tbody>
            </table>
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
                  <div key={name} className={`rank-row${i === 0 ? ' top' : ''}`} title={`${name} ${km}km · 착수(특보·지시 → 작업 시작) ${start}분 · 작업(작업 시작 → 종료) ${work}분 · km당 ${perKm.toFixed(2)}분`}>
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
              {response.length === 0 && <p className="fside__empty">조회 조건에 맞는 노선이 없습니다.</p>}
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">미제설(취약) 구간 교차 분석</p>
            </div>
            {/* 지연·누락 건 — 컴포넌트 라이브러리 Table (머리 #f0f1f4 · 짝수 행 #f8f8f8 · 선택 #e7f1ff · 폭을 넘으면 가로 스크롤) */}
            <div className="xtbl-wrap">
              <table className="xtbl">
                <thead>
                  <tr>
                    <th scope="col">구간</th>
                    <th scope="col">구분</th>
                    <th scope="col">기준</th>
                    <th scope="col">작업 시작</th>
                    <th scope="col">늦은 시간</th>
                  </tr>
                </thead>
                <tbody>
                  {weak.map((r) => {
                    const [road, place] = r.name.split(' · ')
                    return (
                      <tr key={r.id} className={sel === r.id ? 'selected' : ''} onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}
                        title={`${r.name} · ${r.kind} · 기준 ${baseOf(r)} ${r.date} ${hm(r.t0)} → ${r.t1 != null ? `작업 시작 ${hm(r.t1)}` : '작업 없음'} (${splitText(r)})`}>
                        <th scope="row">
                          <button type="button" aria-pressed={sel === r.id}>
                            <i style={{ background: r.pin.color }}>{r.id}</i>
                            <span><b>{road}</b><small>{place}</small></span>
                          </button>
                        </th>
                        <td><em className={`pbadge ${KIND_BADGE[r.kind]}`}>{r.kind}</em></td>
                        <td><b>{r.date} {hm(r.t0)}</b><small>{baseOf(r) === '특보' ? (r.ord != null ? `특보 → 지시 ${hm(r.ord)}` : '특보 · 지시 없음') : '작업 지시'}</small></td>
                        <td className={r.t1 == null ? 'off' : ''}><b>{r.t1 != null ? hm(r.t1) : '없음'}</b><small>{r.t2 != null ? `종료 ${hm(r.t2)}` : ' '}</small></td>
                        <td><b style={{ color: r.kind === '누락' ? '#d92332' : '#8c6b00' }}>{durText(lagOf(r))}</b><small className="split">{splitText(r)}</small></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {weak.length === 0 && <p className="fside__empty">조회 조건에 맞는 지연·누락 건이 없습니다.</p>}
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
