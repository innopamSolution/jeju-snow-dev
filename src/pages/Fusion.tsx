import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { CalendarField, Dropdown, Pagination } from '../components/Controls'
import type { RangeError } from '../components/DateRange'
import type { LayoutContext } from '../components/Layout'
import Feature from 'ol/Feature.js'
import LineString from 'ol/geom/LineString.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { boundingExtent } from 'ol/extent.js'
import Point from 'ol/geom/Point.js'
import { Fill, Stroke, Style, Text } from 'ol/style.js'
import { A } from '../assets'
import Icon from '../components/Icon'
import { JEJU_CENTER, ROUTES, SEGMENTS_GEO } from '../data/geo'
import type { LonLat } from '../data/geo'
import { allObs, allWorks, byLink, condOf, ICE_LINKS, PRECIP, rateOf, summarize, TEMPS, UNITS } from '../data/fusionObs'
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
// → 작업 시작(T1) → 작업 종료(T2). 지연: T0 후 60분이 지나 시작(또는 아직 시작 전) · 누락: T0 후 24시간 동안 작업 시작 없음 (12/29 임시 기준)
// 세는 단위 = 도로(관할별) × 하루 1건. 지시 취소 · 2시간 안에 해제된 특보 · AI 위험은 대상에서 뺀다
// 특보 → 지시 → 작업 시작 단계를 나눠 '지시 지연'과 '현장 착수 지연'을 구분해 보인다
// 시각은 0시부터 분. win = 타임라인 구간, snow·temp = win 시작부터 1시간마다 값, passes = 구간 통과(spray = 살포 기록), surf = 노면 상태 구간
// wx · road · car = 지도 카드에 보이는 값 — 모두 목업 (카드 요약 3줄은 summaryOf 가 계산)
const DELAY_MIN = 60
const SEL_W = 360 // 고른 건 지도 카드 크기
const SEL_H = 250
const MISS_MIN = 24 * 60 // 누락 기준 — 임시(12/29), 확정되면 여기만 바꾼다
const KIND_BADGE: Record<string, string> = { 누락: 'tone-red', 지연: 'tone-yellow' }
const SRC_LABEL = ['기상', '차량', '노면'] as const
const SRC_COLOR = ['#6546c7', '#222', '#2878ee'] // 기상 · 차량 · 노면 (UI-006 데이터 레이어 색)
const SURF_BG: Record<string, string> = { 건조: '#e5e7eb', 젖음: '#bfdbfe', 적설: '#f8e7f4', 아이스: '#ffe4e7', 슬러시: '#ffead8' }
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
// 취약구간 지점 — 'L-번호'는 노선.shp 링크의 가운데 점
const segGeo = (seg: string): LonLat => (seg.startsWith('L-') ? ICE_LINKS.find((g) => g.id === Number(seg.slice(2)))!.mid : SEGMENTS_GEO[seg])
// 화면 노선 데이터에 없는 노선은 링크를 끝점끼리 이어 선형을 만든다
const CHAINS: Record<string, number[]> = { 명림로: [232, 231, 230, 229], 연북로: [259, 282, 374, 283, 291, 343, 375, 234, 346, 233] }
function lineOf(name: string): LonLat[] | undefined {
  const ids = CHAINS[name]
  if (!ids) return ROUTES.find((x) => x.name === name)?.coords
  const d = (p: LonLat, q: LonLat) => Math.hypot(p[0] - q[0], p[1] - q[1])
  const cs = ids.map((id) => ICE_LINKS.find((g) => g.id === id)!.coords)
  const near = (p: LonLat, c: LonLat[]) => Math.min(d(p, c[0]), d(p, c[c.length - 1]))
  let out = near(cs[0][0], cs[1]) < near(cs[0][cs[0].length - 1], cs[1]) ? [...cs[0]].reverse() : cs[0]
  cs.slice(1).forEach((c) => { const end = out[out.length - 1]; out = out.concat(d(end, c[0]) <= d(end, c[c.length - 1]) ? c : [...c].reverse()) })
  return out
}
// 노선 위에서 대상 구간 지점 기준 a~b km 를 잘라 낸다 (b < a 면 거꾸로 지나간 궤적)
function routeSlice(routeName: string, at: LonLat, a: number, b: number): LonLat[] {
  const c = lineOf(routeName)
  if (!c) return []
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
    id: 1, name: '1100도로 · 성판악', kind: '누락', adv: { t: 220, name: '대설경보', obs: '적설 1.2cm/h' } as Adv, ord: null as number | null, date: '12.18', t0: 220, t1: null as number | null, t2: null as number | null, end: 1660,
    win: [180, 420], snow: [0.4, 1.2, 1.8, 1.5], temp: [-2.1, -3.0, -3.8, -4.1],
    passes: [{ t: 190, car: '4호', spray: true }] as Pass[], surf: [] as Surf[],
    seg: 'K-12', route: '1100도로', jur: '도청', vehicle: 1, pin: { size: 22, color: '#dc2638' }, card: { dx: -114, dy: 263, w: 232 },
    wx: ['-4.1℃', '적설 3.2cm · 풍속 7m/s'], road: ['', '', '', ''], car: ['지시 없음', '특보 후 24시간 미통과', '#d92332'],
  },
  {
    track: [{ car: '2호', a: -8, b: -1.2, spray: false, from: 380, to: 408 }, { car: '2호', a: -1.2, b: 5, spray: true, from: 410, to: 470 }] as Track[],
    id: 2, name: '비자림로 · 송당', kind: '지연', adv: { t: 300, name: '대설주의보', obs: '적설 1.6cm/h' } as Adv, ord: 340 as number | null, date: '12.18', t0: 300, t1: 410 as number | null, t2: 470 as number | null, end: 470,
    win: [240, 480], snow: [0.2, 1.6, 2.1, 0.8], temp: [-1.0, -2.2, -3.0, -2.8],
    passes: [{ t: 410, car: '2호', spray: true }, { t: 450, car: '2호', spray: true }] as Pass[],
    surf: [{ from: 410, to: 440, st: '아이스' }, { from: 440, to: 470, st: '젖음' }] as Surf[],
    seg: 'V-2', route: '비자림로', jur: '도청', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -88, dy: 97, w: 222 },
    wx: ['-3.0℃', '적설 2.1cm · 풍속 9m/s'], road: ['-2.4℃', '아이스', '#ef4444', '06:50 첫 관측'], car: ['2호', '지시 +40분 · 착수 +70분', '#d92332'],
  },
  {
    track: [{ car: '1호', a: -7, b: -1, spray: false, from: 425, to: 463 }, { car: '1호', a: -1, b: 4, spray: true, from: 465, to: 520 }] as Track[],
    id: 3, name: '5·16도로 · 교래', kind: '지연', adv: null as Adv, ord: 390 as number | null, date: '12.17', t0: 390, t1: 465 as number | null, t2: 520 as number | null, end: 520,
    win: [360, 540], snow: [1.2, 1.8, 0.9], temp: [-2.0, -2.6, -2.4],
    passes: [{ t: 465, car: '1호', spray: true }, { t: 505, car: '1호', spray: true }] as Pass[],
    surf: [{ from: 465, to: 485, st: '적설' }, { from: 485, to: 520, st: '젖음' }] as Surf[],
    seg: 'K-16-2', route: '5·16도로', jur: '도청', vehicle: 7, pin: { size: 18, color: '#ffb020' }, card: { dx: -112, dy: -187, w: 222 },
    wx: ['-2.6℃', '적설 1.8cm · 풍속 5m/s'], road: ['-2.9℃', '적설', '#ec4899', '07:45 첫 관측'], car: ['1호', '지시 75분 뒤 작업 시작', '#d92332'],
  },
  {
    track: [{ car: '7호', a: -5, b: 5, spray: false, from: 555, to: 635, label: '7호 통과 09:20 · 10:30 (살포 없음)' }] as Track[],
    id: 4, name: '번영로 · 대천', kind: '누락', adv: null as Adv, ord: 490 as number | null, date: '12.18', t0: 490, t1: null as number | null, t2: null as number | null, end: 1930,
    win: [480, 660], snow: [0, 0, 0], temp: [-0.6, -1.0, -1.2],
    passes: [{ t: 560, car: '7호', spray: false }, { t: 630, car: '7호', spray: false }] as Pass[], surf: [] as Surf[],
    seg: 'B-4', route: '번영로', jur: '도청', vehicle: 4, pin: { size: 18, color: '#dc2638' }, card: { dx: -122, dy: -293, w: 244 },
    wx: ['-1.2℃', '강수 0.5mm · 습도 91%'], road: ['', '', '', ''], car: ['7호', '지시 후 통과 2회 · 살포 없음', '#d92332'],
  },
  {
    track: [{ car: '3호', a: -6, b: -1, spray: false, from: 470, to: 483 }, { car: '3호', a: -1, b: 4, spray: true, from: 485, to: 530 }] as Track[],
    id: 5, name: '평화로 · 광령', kind: '지연', adv: { t: 450, name: '대설주의보', obs: '적설 0.5cm/h' } as Adv, ord: 420 as number | null, date: '12.16', t0: 420, t1: 485 as number | null, t2: 530 as number | null, end: 530,
    win: [390, 570], snow: [0.3, 0.5, 0.2], temp: [-1.0, -1.5, -1.3],
    passes: [{ t: 485, car: '3호', spray: true }, { t: 525, car: '3호', spray: true }] as Pass[],
    surf: [{ from: 485, to: 505, st: '슬러시' }, { from: 505, to: 530, st: '젖음' }] as Surf[],
    seg: 'P-2', route: '평화로', jur: '도청', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -110, dy: -164, w: 222 },
    wx: ['-1.5℃', '습도 88% · 풍속 4m/s'], road: ['-1.2℃', '슬러시', '#f97316', '08:05 첫 관측'], car: ['3호', '08:05 작업 시작 · 65분 지연', '#d92332'],
  },
  // 제주시 · 서귀포시 관할 — 노선.shp 실제 관할 구간
  {
    track: [{ car: '11호', a: -2, b: 2.5, spray: true, from: 432, to: 455 }] as Track[],
    id: 6, name: '명림로 · 봉개', kind: '지연', adv: null as Adv, ord: 360 as number | null, date: '12.18', t0: 360, t1: 432 as number | null, t2: 455 as number | null, end: 455,
    win: [300, 480], snow: [0.6, 1.4, 0.7], temp: [-1.6, -2.4, -2.1],
    passes: [{ t: 432, car: '11호', spray: true }] as Pass[], surf: [{ from: 432, to: 455, st: '적설' }] as Surf[],
    seg: 'L-230', route: '명림로', jur: '제주시', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -100, dy: -150, w: 222 },
    wx: ['-2.4℃', '적설 1.4cm · 풍속 5m/s'], road: ['-2.0℃', '적설', '#ec4899', '07:12 첫 관측'], car: ['11호', '지시 72분 뒤 작업 시작', '#d92332'],
  },
  {
    track: [{ car: '12호', a: -3, b: 4, spray: true, from: 466, to: 504 }] as Track[],
    id: 7, name: '연북로 · 아라', kind: '지연', adv: null as Adv, ord: 400 as number | null, date: '12.17', t0: 400, t1: 466 as number | null, t2: 504 as number | null, end: 504,
    win: [360, 540], snow: [0.3, 0.6, 0.2], temp: [-0.4, -0.8, -0.6],
    passes: [{ t: 466, car: '12호', spray: true }] as Pass[], surf: [{ from: 466, to: 504, st: '슬러시' }] as Surf[],
    seg: 'L-343', route: '연북로', jur: '제주시', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -110, dy: -150, w: 222 },
    wx: ['-0.8℃', '적설 0.6cm · 풍속 4m/s'], road: ['-0.5℃', '슬러시', '#f97316', '07:46 첫 관측'], car: ['12호', '지시 66분 뒤 작업 시작', '#d92332'],
  },
  {
    track: [{ car: '21호', a: -2, b: 2.5, spray: true, from: 385, to: 399 }] as Track[],
    id: 8, name: '1100도로 · 중문', kind: '지연', adv: { t: 300, name: '대설주의보', obs: '적설 0.8cm/h' } as Adv, ord: 330 as number | null, date: '12.18', t0: 300, t1: 385 as number | null, t2: 399 as number | null, end: 399,
    win: [240, 420], snow: [0.2, 0.8, 0.5], temp: [-1.0, -1.8, -1.6],
    passes: [{ t: 385, car: '21호', spray: true }] as Pass[], surf: [{ from: 385, to: 399, st: '적설' }] as Surf[],
    seg: 'L-211', route: '1100도로', jur: '서귀포시', vehicle: null, pin: { size: 18, color: '#ffb020' }, card: { dx: -240, dy: 20, w: 222 },
    wx: ['-1.8℃', '적설 0.8cm · 풍속 6m/s'], road: ['-1.5℃', '적설', '#ec4899', '06:25 첫 관측'], car: ['21호', '지시 +30분 · 착수 +55분', '#d92332'],
  },
  {
    track: [{ car: '22호', a: -2, b: 3, spray: false, from: 520, to: 535, label: '22호 통과 08:45 (살포 없음)' }] as Track[],
    id: 9, name: '5·16도로 · 영천', kind: '누락', adv: null as Adv, ord: 450 as number | null, date: '12.17', t0: 450, t1: null as number | null, t2: null as number | null, end: 1890,
    win: [420, 600], snow: [0.4, 0.3, 0], temp: [-1.2, -1.4, -0.9],
    passes: [{ t: 525, car: '22호', spray: false }] as Pass[], surf: [] as Surf[],
    seg: 'L-186', route: '5·16도로', jur: '서귀포시', vehicle: null, pin: { size: 18, color: '#dc2638' }, card: { dx: 20, dy: 20, w: 232 },
    wx: ['-1.4℃', '적설 0.4cm · 습도 88%'], road: ['', '', '', ''], car: ['22호', '지시 후 통과 1회 · 살포 없음', '#d92332'],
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
// 누락 = 기준 뒤 24시간 안에 작업 시작이 없음. 그 전까지는 늦게 시작했거나 아직 시작하지 않은 건 모두 지연
const kindOf = (r: Road) => ((r.t1 == null ? lagOf(r) >= MISS_MIN : lagOf(r) > MISS_MIN) ? '누락' : lagOf(r) > DELAY_MIN ? '지연' : '')
// 원인 — 특보 · 지시 · 작업 시작 중 어디에서 시간이 가장 많이 걸렸는지
const causeOf = (r: Road) => {
  if (r.ord == null) return '지시 없음'
  if (r.t1 == null) return '지시 후 미작업'
  const [o, st] = splitOf(r)
  return (o ?? 0) > (st ?? 0) ? '지시 지연' : '착수 지연'
}
// 도로별 묶음 — 대상 = 조회 기간에 기준 시각이 잡힌 건(정상 + 지연 + 누락)
type WeakRoad = { road: string; total: number; miss: number; late: number; avgLate: number; causes: [string, number][]; cases: Road[] }
const WEAK_VIEWS = [['road', '도로별'], ['case', '건별']] as const

// 선택 건 타임라인 — 같은 시간축에 기상(1시간마다 적설 · 기온) / 노면(상태 띠). 운행 궤적은 지도에 그린다
function CrossTimeline({ r }: { r: Road }) {
  const [w0, w1] = r.win
  const L = 44, R = 352
  const x = (t: number) => L + ((t - w0) / (w1 - w0)) * (R - L)
  const hours = Array.from({ length: (w1 - w0) / 60 + 1 }, (_, i) => w0 + i * 60)
  const stop = Math.min(r.t1 ?? r.end, w1) // 누락은 24시간이라 그림 끝에서 자른다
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
          {x(s.to) - x(s.from) > 30 && <text x={(x(s.from) + x(s.to)) / 2} y={rows[1][1] + 3} fontSize={9} textAnchor="middle" fill="#222">{s.st}</text>}
        </g>
      ))}
      {[[r.adv?.t, '특보', '#dc2638'], [r.ord, '지시', '#222'], [r.t1, '작업 시작', '#2878ee'], [r.t2, '종료', '#169c55']].map(([t, l, c]) => t != null && (
        <g key={l as string}>
          <line x1={x(t as number)} x2={x(t as number)} y1={12} y2={bot} stroke={c as string} strokeWidth={1.5} strokeDasharray={l === '특보' || l === '지시' ? '3 2' : undefined} />
          <text x={x(t as number)} y={9} fontSize={9} fontWeight={700} textAnchor={l === '종료' ? 'end' : 'middle'} fill={c as string}>{t === r.t0 ? `${l}(기준)` : l}</text>
        </g>
      ))}
      {/* 기상 값은 마커 선 위에 — 흰 테두리로 선과 겹쳐도 읽힌다 */}
      {r.snow.map((v, i) => (
        <text key={i} x={x(w0 + i * 60 + 30)} y={rows[0][1] - 2} fontSize={9} textAnchor="middle" fill="#444" stroke="#fff" strokeWidth={3} paintOrder="stroke" strokeLinejoin="round">
          <tspan fontWeight={700} fill={v > 0 ? '#6546c7' : '#999'}>{v > 0 ? `눈 ${v}cm` : '눈 없음'}</tspan>
          {/* 기온은 눈 아래 줄 */}
          <tspan x={x(w0 + i * 60 + 30)} dy={11} fontWeight={600} fill="#344054">{r.temp[i]}℃</tspan>
        </text>
      ))}
      {hours.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={bot + 2} y2={bot + 6} stroke="#bfc3c9" />
          <text x={x(t)} y={bot + 17} fontSize={9} textAnchor={t === w1 ? 'end' : t === w0 ? 'start' : 'middle'} fill="#999">{hm(t)}</text>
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
const todayIso = () => isoOf(new Date())
// 최근 N년 — 오늘을 종료일로 하는 꼭 N년 (예: 오늘 2026-12-24 → 1년 = 2025-12-25 ~ 2026-12-24)
function lastYears(n: number): [from: string, to: string] {
  const now = new Date()
  return [isoOf(new Date(now.getFullYear() - n, now.getMonth(), now.getDate() + 1)), isoOf(now)]
}
// YYYY-MM-DD 이고 실제 있는 날짜인지 (2027-02-30 같은 날짜는 Date 가 다음 달로 넘기므로 되돌려 비교)
const isValidDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && isoOf(new Date(`${s}T00:00:00`)) === s
// 기간 입력 검수 — 오류가 여러 개면 E1 → E3 순서로 첫 번째 하나만 돌려준다. 오류 칸을 빨갛게 하고 [조회]를 막는다
function checkPeriod(from: string, to: string): RangeError | null {
  if (!from || !to) return { field: !from && !to ? 'both' : !from ? 'from' : 'to', message: '시작일과 종료일을 모두 입력하세요.' } // E1
  if (!isValidDate(from)) return { field: 'from', message: '올바른 날짜를 입력하세요. (예: 2026-11-15)' } // E2
  if (!isValidDate(to)) return { field: 'to', message: '올바른 날짜를 입력하세요. (예: 2026-11-15)' }
  if (to < from) return { field: 'to', message: '종료일은 시작일과 같거나 이후여야 합니다.' } // E3
  return null
}
// 기상조건별 결빙 발생 — [조건, 판정 기준]. 직전 24시간 관측값 기준, 1건은 위에서부터 먼저 맞는 조건 하나에만 넣는다 (condOf)
const ICE_ROWS: [label: string, rule: string, etc?: boolean][] = [
  ['폭설 후 영하권', '24시간 신적설 5cm 이상 · 대설주의보 기준'],
  ['강수 후 영하권', '비 또는 신적설 5cm 미만 후 기온 0℃ 이하'],
  ['영하권 기온 지속', '무강수 · 기온 0℃ 이하'],
  ['그 외', '위 조건에 해당하지 않음', true],
]
// 강수 × 최저기온별 결빙 발생률(%) = 결빙 발생 구간·시간 ÷ 제설 차량이 센서값을 수집한 구간·시간(n)
const PRECIP_OBS = ['', '강수량 관측', '적설량 관측']
const MIN_N = 30 // 표본이 이보다 적으면 '표본 부족'
// 발생률 5단계 — 표의 칸과 지도의 노선 구간이 같은 구간 · 같은 색을 쓴다. 등급 이름 없이 진하기로만 구분
const RATE_STEPS: [min: number, label: string, color: string, fg: string][] = [[40, '40~', '#1e3a8a', '#fff'], [30, '30~39', '#1d4ed8', '#fff'], [20, '20~29', '#3b82f6', '#101828'], [10, '10~19', '#93c5fd', '#101828'], [0, '0~9', '#bfdbfe', '#101828']]
const stepOf = (v: number) => RATE_STEPS.find(([min]) => v >= min)! // 발생률은 0 이상이라 마지막 칸(0)에서 반드시 걸린다
const FEW = '#98a2b3' // 표본 부족 — 표 · 지도 모두 발생률 색을 쓰지 않는다
const TOP_LABELS = 10 // 지도에 이름을 적는 상위 구간 수 — 나머지는 마우스를 올리거나 눌러서 본다
// 분석 요약 — 서술 없이 값만 [항목, 조건, 값]. 조회한 기록의 집계에서 계산
const summaryRows = ({ conds, total, matrix }: ReturnType<typeof summarize>): [item: string, cond: string, value: string][] => {
  const top = matrix.flatMap((cells, r) => cells.map((c, k) => ({ r, k, n: c.n, v: rateOf(c) }))).filter((x) => x.n >= MIN_N && x.v > 0).sort((a, b) => b.v - a.v)[0]
  const most = [0, 1, 2].reduce((m, k) => (conds[k] > conds[m] ? k : m), 0)
  const after = conds[0] + conds[1] // 폭설 후 + 강수 후 영하권
  return [
    ['결빙 발생률 최고', top ? `${PRECIP[top.r]} · 최저기온 ${TEMPS[top.k]}` : '표본 부족', top ? `${top.v}%` : '-'],
    ['결빙 최다 기상조건', conds[most] ? ICE_ROWS[most][0] : '해당 없음', conds[most] ? `${conds[most].toLocaleString()}건` : '-'],
    ['강수 후 영하권 비중', '폭설 후 + 강수 후', total ? `${after.toLocaleString()}건 (${Math.round((after / total) * 100)}%)` : '-'],
  ]
}
const FILTERS: [label: string, options: string[]][] = [
  ['관할', ['전체', '도청', '제주시', '서귀포시']],
]

// 제설 대응시간 분석 — 분석 기간 작업 평균
// 기준 시각(T0) = 대설특보(실측 있을 때) · 작업 지시 중 먼저 온 시각 → 작업 시작(T1) → 작업 종료(T2)
// 차량 시동·이동 시각은 받을 수 있는 데이터가 없어 나누지 않는다
// 대응시간 = 착수 + 작업 = 기준 시각 → 작업 종료 (12/23 확정). 막대는 실제 걸린 시간(시간 단위), 연장 차이를 감안한 비교는 km당 값(대응시간 ÷ 제설 대상 연장)을 함께 보인다
// 비교 단위 = 노선 × 관할(UNITS). 조회 기간의 작업 기록 평균이며, 지연 건은 취약구간 목록의 값을 그대로 쓴다. 작업이 없었던 누락 건은 뺀다
// 조회한 관할 안에서 같은 노선은 한 줄로 합친다 — 연장 · 작업은 더하고, 착수는 연장으로 가중 평균
type Resp = { road: string; km: number; start: number; work: number; count: number }
const RANK_MAX = 8 // 순위 표시 개수
const WEAK_PAGE = 10 // 미제설(취약) 구간 목록 한 쪽 건수
const matchJur = (jur: string, f: string[]) => f[0] === '전체' || jur === f[0]
const isoOfRoad = (d: string) => `${Number(d.slice(0, 2)) >= 11 ? 2026 : 2027}-${d.replace('.', '-')}` // 목업 날짜 MM.DD → 이번 시즌 ISO
const unitKey = (r: { route: string; jur: string }) => `${r.route}|${r.jur}`
function responseOf(from: string, to: string, f: string[]): Resp[] {
  const today = todayIso()
  const byCase = new Map(ROADS.map((r) => [`${isoOfRoad(r.date)}|${unitKey(r)}`, r]))
  const rows = UNITS.filter((u) => matchJur(u.jur, f)).flatMap((u): Resp[] => {
    const list = allWorks().filter((w) => w.key === u.key && w.date >= from && w.date <= to && w.date <= today).flatMap((w) => {
      const c = byCase.get(`${w.date}|${w.key}`)
      if (!c) return [[w.start, w.work]]
      return c.t1 != null && c.t2 != null ? [[c.t1 - c.t0, c.t2 - c.t1]] : []
    })
    if (!list.length) return []
    const avg = (k: number) => Math.round(list.reduce((a, x) => a + x[k], 0) / list.length)
    return [{ road: u.road, km: u.km, start: avg(0), work: avg(1), count: list.length }]
  })
  const byRoad = new Map<string, Resp>()
  rows.forEach((x) => {
    const m = byRoad.get(x.road)
    if (!m) { byRoad.set(x.road, x); return }
    const km = Math.round((m.km + x.km) * 10) / 10
    byRoad.set(x.road, { road: x.road, km, start: Math.round((m.start * m.km + x.start * x.km) / (m.km + x.km)), work: m.work + x.work, count: m.count + x.count })
  })
  return [...byRoad.values()]
}
// 구간 색 — 착수(기다린 시간)는 옅게, 작업은 진하게
const STAGES: [label: string, from: string, to: string, bg: string, fg: string][] = [
  ['착수', '특보·지시', '작업 시작', '#c2c1eb', '#1c1a52'],
  ['작업', '작업 시작', '작업 종료', '#312f82', '#fff'],
]
// 막대 축 — 눈금이 5칸을 넘지 않게 간격(시간)을 고른다. 값이 커져도 숫자가 겹치지 않는다
const AXIS_STEPS = [1, 2, 3, 4, 6, 8, 12, 24]
function hourAxis(maxMin: number) {
  const h = maxMin / 60
  const step = AXIS_STEPS.find((x) => h / x <= 5) ?? Math.ceil(h / 5 / 24) * 24
  const max = Math.max(step, Math.ceil(h / step) * step)
  return { max, ticks: Array.from({ length: max / step + 1 }, (_, i) => i * step) }
}
// 순위 기준 — 기본은 대응시간
const RANK_BY = [
  { key: 'total', label: '대응시간 빠른 순', value: (r: Resp) => r.start + r.work },
  { key: 'start', label: '착수 빠른 순', value: (r: Resp) => r.start },
] as const
type FusionRoad = (typeof ROADS)[number]

export default function Fusion() {
  const [sel, setSel] = useState<number | null>(null) // 처음엔 아무 건도 고르지 않은 제주 전체 보기
  const [rankBy, setRankBy] = useState<(typeof RANK_BY)[number]['key']>('total')
  const [weakPage, setWeakPage] = useState(1) // 미제설(취약) 구간 목록 쪽
  const [weakView, setWeakView] = useState<(typeof WEAK_VIEWS)[number][0]>('road')
  const [openRoad, setOpenRoad] = useState<string | null>(null) // 도로별 보기에서 펼친 도로
  const { setToast } = useOutletContext<Partial<LayoutContext> | undefined>() ?? {}
  const [tab, setTab] = useState('weather')
  const [cell, setCell] = useState<[number, number] | null>(null) // 강수×최저기온 매트릭스에서 고른 셀 [행, 열]
  const [bar, setBar] = useState<number | null>(null) // 기상조건별 결빙 막대에서 고른 조건 (ICE_ROWS 순번)
  const wx = tab === 'weather'
  const [filters, setFilters] = useState(() => FILTERS.map(([, o]) => o[0]))
  const [period, setPeriod] = useState<[string, string]>(DEFAULT_PERIOD) // 기간 칸에 고른 기간
  const periodErr = checkPeriod(period[0], period[1])
  const [applied, setApplied] = useState<[string, string]>(DEFAULT_PERIOD) // [조회]로 적용한 기간 — 목록·지도·대응시간에 적용
  const [appliedF, setAppliedF] = useState(() => FILTERS.map(([, o]) => o[0])) // [조회]로 적용한 관할
  // 기상 탭 — 조회한 기간 · 관할의 관측 기록(오늘까지)에서 패널 집계와 지도를 함께 계산한다
  const queryKey = [...applied, ...appliedF].join('|')
  const { obs, stat } = useMemo(() => {
    const today = todayIso()
    const list = allObs().filter((o) => o.date >= applied[0] && o.date <= applied[1] && o.date <= today && (appliedF[0] === '전체' || o.jur === appliedF[0]))
    return { obs: list, stat: summarize(list) }
  }, [applied, appliedF])
  const iceMax = Math.max(1, ...stat.conds)
  // 지도 — 고른 조건(막대 또는 칸)의 노선 구간별 결빙 건수 · 발생률
  const linkStat = useMemo(() => byLink(obs, bar, cell), [obs, bar, cell])
  const pick = [...linkStat.values()].reduce((a, c) => ({ n: a.n + c.n, ice: a.ice + c.ice }), { n: 0, ice: 0 }) // 지도 범례 — 패널에서 고른 조건의 합계
  const [hover, setHover] = useState<number | null>(null) // 마우스를 올린 구간
  const [pin, setPin] = useState<number | null>(null) // 눌러서 고정한 구간
  const infoId = pin ?? hover
  const info = wx && infoId != null ? ICE_LINKS.find((g) => g.id === infoId && (appliedF[0] === '전체' || g.jur === appliedF[0])) : undefined
  const iceKey = `${wx}|${bar}|${cell?.join('-')}|${queryKey}`
  // 조회 조건에 맞는 지연·누락 건 — 기간(건 날짜) · 관할
  const shown = ROADS.filter((r) => { const d = isoOfRoad(r.date); return d >= applied[0] && d <= applied[1] && matchJur(r.jur, appliedF) })
  const shownKey = shown.map((r) => r.id).join(',')
  const selRoad = shown.find((r) => r.id === sel)
  const rankValue = RANK_BY.find((x) => x.key === rankBy)!.value
  const responseAll = useMemo(() => responseOf(applied[0], applied[1], appliedF), [applied, appliedF])
  const response = [...responseAll].sort((a, b) => rankValue(a) - rankValue(b)).slice(0, RANK_MAX)
  const rankAxis = hourAxis(Math.max(0, ...response.map((r) => r.start + r.work))) // 막대 전체 폭(시간)

  // 선택 건 운행 궤적 레이어 (목록·마커로 고르면 채운다)
  const trackSrc = useRef(new VectorSource())
  // 노선 강조 — 조회 조건에 맞는 건의 노선만 핀 색으로 (style 함수가 ref 를 읽고, 조건이 바뀌면 다시 그린다)
  const routeSrc = useRef(new VectorSource())
  const hitRef = useRef<FusionRoad[]>([])
  const iceSrc = useRef(new VectorSource()) // 기상 탭 노선 구간(발생률 색)
  const iceTagSrc = useRef(new VectorSource()) // 기상 탭 상위 구간 이름
  const jurRef = useRef('전체') // 지도 style 함수가 읽는 조회 관할
  const wxRef = useRef(true) // 지도 style 함수가 읽는 현재 탭(기상 여부)
  // 교차 분석 지도 — 노선 라인(취약구간 노선 강조) · 차량 궤적(점선)
  const { elRef, mapRef, tick, pixelOf, sizeOf } = useOlMap({
    center: JEJU_CENTER,
    zoom: 10,
    layers: () => {
      const base = createBaseLayers()
      const src = routeSrc.current
      const plain = new Style({ stroke: new Stroke({ color: 'rgba(72,128,255,0.8)', width: 4, lineCap: 'round' }) })
      UNITS.forEach((unit) => unit.links.forEach((g) => {
        const f = new Feature(new LineString(g.coords.map((c) => fromLonLat(c))))
        f.setStyle(() => {
          const hit = hitRef.current.find((r) => unitKey(r) === unit.key)
          if (wxRef.current) return undefined // 기상 탭 — 취약 노선 선은 숨기고 발생률 구간만
          if (jurRef.current !== '전체' && jurRef.current !== unit.jur) return undefined // 조회한 관할의 노선만
          return hit
            ? [new Style({ stroke: new Stroke({ color: '#fff', width: 9 }) }), new Style({ stroke: new Stroke({ color: hit.pin.color, width: 5, lineCap: 'round' }) })]
            : plain
        })
        src.addFeature(f)
      }))
      return [...base.normal, new VectorLayer({ source: src }), new VectorLayer({ source: iceSrc.current, zIndex: 3 }), new VectorLayer({ source: iceTagSrc.current, zIndex: 4, declutter: true }), new VectorLayer({ source: trackSrc.current, zIndex: 5 })]
    },
  })
  // 조회 조건이 바뀌면 — 노선 강조 다시 그리고, 고른 건이 빠졌으면 선택 해제
  useEffect(() => {
    const hit = ROADS.filter((r) => shownKey.split(',').includes(String(r.id)))
    hitRef.current = wx ? [] : hit // 기상 탭에서는 취약 노선 강조를 끈다
    wxRef.current = wx
    jurRef.current = appliedF[0]
    routeSrc.current.changed()
    if (sel != null && !hit.some((r) => r.id === sel)) setSel(null)
  }, [shownKey, wx, appliedF]) // eslint-disable-line react-hooks/exhaustive-deps
  // 기상 탭 — 실제 노선 구간을 발생률 색으로. 표본이 적은 구간은 회색 점선, 관측이 없거나 다른 관할이면 가는 회색
  useEffect(() => {
    const src = iceSrc.current
    const tags = iceTagSrc.current
    src.clear()
    tags.clear()
    if (!wx) return
    const top: { name: string; at: LonLat; rate: number }[] = []
    src.addFeatures(ICE_LINKS.map((g) => {
      const f = new Feature(new LineString(g.coords.map((c) => fromLonLat(c))))
      const c = linkStat.get(g.id)
      f.set('link', g.id)
      if (!c) {
        f.setStyle(new Style({ stroke: new Stroke({ color: 'rgba(102,112,133,.55)', width: 1.2 }) }))
        return f
      }
      const rate = rateOf(c)
      const color = stepOf(rate)[2]
      if (c.n < MIN_N) f.setStyle(new Style({ zIndex: 1, stroke: new Stroke({ color: FEW, width: 2.5, lineDash: [5, 5] }) }))
      else {
        f.setStyle([new Style({ zIndex: 2, stroke: new Stroke({ color: '#fff', width: 7 }) }), new Style({ zIndex: 3 + rate, stroke: new Stroke({ color, width: 4.5, lineCap: 'round' }) })])
        if (rate > 0) top.push({ name: g.short, at: g.mid, rate })
      }
      return f
    }))
    top.sort((a, b) => b.rate - a.rate).slice(0, TOP_LABELS).forEach((x) => {
      const tag = new Feature(new Point(fromLonLat(x.at)))
      tag.setStyle(new Style({ zIndex: -x.rate, text: new Text({
        text: `${x.name} ${x.rate}%`, font: '700 11px Pretendard, sans-serif', fill: new Fill({ color: '#101828' }),
        backgroundFill: new Fill({ color: '#fff' }), backgroundStroke: new Stroke({ color: '#d0d5dd', width: 1 }), padding: [3, 6, 2, 6], offsetY: -18,
      }) }))
      tags.addFeature(tag)
    })
  }, [iceKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // 기상 탭 — 구간에 마우스를 올리면 상세, 누르면 고정(빈 곳을 누르면 해제)
  useEffect(() => {
    const map = mapRef.current
    const el = map?.getTargetElement()
    if (!map || !el || !wx) return
    const hit = (pixel: number[]) => map.forEachFeatureAtPixel(pixel, (f): number | undefined => f.get('link'), { hitTolerance: 5 }) ?? null
    const move = (e: { pixel: number[]; dragging: boolean }) => {
      if (e.dragging) return
      const id = hit(e.pixel)
      el.style.cursor = id != null ? 'pointer' : ''
      setHover(id)
    }
    const click = (e: { pixel: number[] }) => setPin(hit(e.pixel))
    map.on('pointermove', move)
    map.on('click', click)
    return () => {
      map.un('pointermove', move)
      map.un('click', click)
      el.style.removeProperty('cursor')
      setHover(null)
      setPin(null)
    }
  }, [wx, mapRef])
  const stacked = useMedia(BP.tablet) // 태블릿·모바일: 지도 위, 분석 패널 아래로 쌓음
  // 데스크톱에서 분석 조건 카드는 지도 왼쪽 위에 떠 있다 — 그 높이만큼 고른 건의 상세 카드를 아래에 놓는다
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
        const pts = pick.track.flatMap((t) => routeSlice(pick.route, segGeo(pick.seg), t.a, t.b)).concat([segGeo(pick.seg)])
        map.getView().fit(boundingExtent(pts.map((c) => fromLonLat(c))), { padding: stacked ? [SEL_H + 40, 40, 60, 40] : [60, 480, 80, SEL_W + 80], maxZoom: 14, duration: 400 })
        return
      }
      const all = ROUTES.flatMap((r) => r.coords).concat([[126.18, 33.3], [126.93, 33.45]])
      map.getView().fit(boundingExtent(all.map((c) => fromLonLat(c))), { padding: stacked ? [40, 30, 30, 30] : [40, 470, 50, 40] })
    }
    fit()
    let t = 0
    const onResize = () => { clearTimeout(t); t = setTimeout(fit, 150) }
    window.addEventListener('resize', onResize)
    return () => { clearTimeout(t); window.removeEventListener('resize', onResize) }
  }, [stacked, mapRef, sel])
  // 고른 건의 운행 궤적 — 살포한 구간은 진한 실선, 이동·살포 없이 지난 구간은 점선, 구간마다 차량 · 시각 꼬리표
  useEffect(() => {
    const src = trackSrc.current
    src.clear()
    const pick = ROADS.find((r) => r.id === sel)
    if (!pick) return
    const at = segGeo(pick.seg)
    const target = new Feature(new LineString(routeSlice(pick.route, at, -1.2, 1.2).map((c) => fromLonLat(c))))
    target.setStyle(new Style({ stroke: new Stroke({ color: pick.pin.color === '#dc2638' ? 'rgba(220,38,56,.32)' : 'rgba(255,176,32,.45)', width: 20, lineCap: 'round' }), zIndex: 1 }))
    src.addFeature(target)
    pick.track.forEach((t, i) => {
      const line = routeSlice(pick.route, at, t.a, t.b)
      if (line.length < 2) return
      const f = new Feature(new LineString(line.map((c) => fromLonLat(c))))
      f.setStyle(t.spray
        ? [new Style({ stroke: new Stroke({ color: '#fff', width: 8 }), zIndex: 2 }), new Style({ stroke: new Stroke({ color: '#222', width: 4.5, lineCap: 'round' }), zIndex: 3 })]
        : [new Style({ stroke: new Stroke({ color: '#fff', width: 6 }), zIndex: 2 }), new Style({ stroke: new Stroke({ color: '#222', width: 2.5, lineDash: [6, 6] }), zIndex: 3 })])
      src.addFeature(f)
      // 꼬리표 — 궤적 가운데(같은 자리면 조금 비켜) · 끝 화살표 점
      const mid = line[Math.floor(line.length * (0.35 + i * 0.3)) % line.length]
      const tag = new Feature(new Point(fromLonLat(mid)))
      tag.setStyle(new Style({ zIndex: 6, text: new Text({
        text: t.label ?? `${t.car} ${t.spray ? '살포' : '이동·통과'} ${hm(t.from)}~${hm(t.to)}`, font: '600 11px Pretendard, sans-serif',
        fill: new Fill({ color: t.spray ? '#fff' : '#222' }), backgroundFill: new Fill({ color: t.spray ? '#222' : '#fff' }),
        backgroundStroke: new Stroke({ color: '#222', width: 1 }), padding: [3, 5, 2, 5], offsetY: -16,
      }) }))
      src.addFeature(tag)
      const endPt = new Feature(new Point(fromLonLat(line[line.length - 1])))
      endPt.setStyle(new Style({ zIndex: 4, text: new Text({ text: '▶', font: '10px sans-serif', fill: new Fill({ color: '#222' }),
        rotation: -Math.atan2(line[line.length - 1][1] - line[line.length - 2][1], line[line.length - 1][0] - line[line.length - 2][0]) }) }))
      src.addFeature(endPt)
    })
  }, [sel])
  void tick
  const px = (r: FusionRoad) => pixelOf(segGeo(r.seg)) ?? [-999, -999]
  // 상세 카드 위치 — 마커 기준 오프셋에 두되, 지도 보이는 영역(데스크톱은 오른쪽 분석 패널·아래 차트 제외) 밖으로 나가지 않게 고정
  const CARD_H = 104
  // 선택한 건은 지도 위 큰 카드(단일 뷰: 타임라인 + 원인)로 연다
  const hOf = (id: number) => (sel === id ? SEL_H : CARD_H)
  const GAP = 10
  const [mw, mh] = sizeOf() ?? [1246, 919]
  // 데스크톱: 오른쪽 분석 패널(426px)을 피하고, 아래는 저작권 표기·축척 막대(약 40px)를 비운다
  const BOTTOM = 44
  const bounds = stacked ? { top: GAP, right: mw - GAP, bottom: mh - BOTTOM } : { top: 16, right: mw - 426 - GAP, bottom: mh - BOTTOM }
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
  const condBox: Box | null = stacked ? null : { left: 24, top: 16, w: 320, h: condH } // 왼쪽 위 조회 조건 카드 자리 — 구간 카드가 겹치지 않게
  ;[...shown].sort((a, b) => (a.id === sel ? -1 : b.id === sel ? 1 : a.id - b.id)).forEach((r) => {
    // 고른 건이 있으면 그 카드만 — 지도 왼쪽 위에 고정해 궤적을 가리지 않는다
    if (sel != null && sel !== r.id) return
    if (sel === r.id) { placed.set(r.id, { left: stacked ? GAP : 24, top: condBox ? condBox.top + condBox.h + GAP : bounds.top, w: SEL_W, h: SEL_H }); return }
    if (compact && sel !== r.id) return
    const flip = r.card.dy > 0 ? -hOf(r.id) - 24 : 24 // 마커 아래 ↔ 위
    const tries = [place(r, r.card.dy), place(r, flip)]
    // 다른 구간의 핀을 가리지 않게 핀 자리도 피한다
    const pinBoxes = shown.filter((o) => o.id !== r.id).map((o) => { const q = px(o); return { left: q[0] - 12, top: q[1] - 12, w: 24, h: 24 } })
    const ok = tries.find((c) => (!condBox || !overlaps(c, condBox)) && [...placed.values()].every((q) => !overlaps(c, q)) && pinBoxes.every((q) => !overlaps(c, q)))
    if (ok || sel === r.id) placed.set(r.id, ok ?? tries[0])
  })
  const cardShown = (r: FusionRoad) => placed.has(r.id)
  const cardPos = (r: FusionRoad) => placed.get(r.id) ?? place(r, r.card.dy)
  // 지연·누락 건 — 오래 늦은 순
  const weak = shown.filter((r) => kindOf(r)).sort((a, b) => lagOf(b) - lagOf(a))
  // 표시 번호 = 목록 순서(늦은 시간이 긴 순). 목록 · 지도 핀 · 카드가 같은 번호를 쓴다
  // 목록은 10건씩. 지도에서 고르면 그 건이 있는 쪽으로, 조회 조건이 바뀌면 첫 쪽으로
  // 대상 건수 — 작업 기록과 지연·누락 건을 날짜 × 노선으로 합쳐 한 번만 센다
  const targets = useMemo(() => {
    const today = todayIso()
    const keys = new Set([
      ...allWorks().filter((w) => w.date >= applied[0] && w.date <= applied[1] && w.date <= today && matchJur(w.key.split('|')[1], appliedF)).map((w) => `${w.date}|${w.key}`),
      ...ROADS.filter((r) => shownKey.split(',').includes(String(r.id))).map((r) => `${isoOfRoad(r.date)}|${unitKey(r)}`),
    ])
    const m = new Map<string, number>()
    keys.forEach((k) => { const road = k.split('|')[1]; m.set(road, (m.get(road) ?? 0) + 1) })
    return m
  }, [applied, appliedF, shownKey])
  const weakTotal = [...targets.values()].reduce((a, b) => a + b, 0)
  const weakRoads: WeakRoad[] = [...new Set(weak.map((r) => r.route))].map((road) => {
    const cases = weak.filter((r) => r.route === road)
    const lates = cases.filter((r) => kindOf(r) === '지연')
    const cnt = new Map<string, number>()
    cases.forEach((r) => cnt.set(causeOf(r), (cnt.get(causeOf(r)) ?? 0) + 1))
    return {
      road, cases, total: targets.get(road) ?? cases.length, miss: cases.length - lates.length, late: lates.length,
      avgLate: lates.length ? Math.round(lates.reduce((a, r) => a + lagOf(r), 0) / lates.length) : 0,
      causes: [...cnt].sort((a, b) => b[1] - a[1]),
    }
  }).sort((a, b) => b.cases.length - a.cases.length || b.miss - a.miss || b.cases.length / b.total - a.cases.length / a.total)
  const weakPages = Math.max(1, Math.ceil((weakView === 'road' ? weakRoads : weak).length / WEAK_PAGE))
  const weakCur = Math.min(weakPage, weakPages)
  const weakShown = weak.slice((weakCur - 1) * WEAK_PAGE, weakCur * WEAK_PAGE)
  const roadShown = weakRoads.slice((weakCur - 1) * WEAK_PAGE, weakCur * WEAK_PAGE)
  const selIdx = weakView === 'road' ? weakRoads.findIndex((w) => w.cases.some((r) => r.id === sel)) : weak.findIndex((r) => r.id === sel)
  useEffect(() => {
    if (selIdx < 0) return
    setWeakPage(Math.floor(selIdx / WEAK_PAGE) + 1)
    if (weakView === 'road') setOpenRoad(weakRoads[selIdx].road)
  }, [sel, selIdx, weakView]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setWeakPage(1); setOpenRoad(null) }, [queryKey])
  const noOf = (r: FusionRoad) => weak.indexOf(r) + 1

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
        {selRoad && <img className="fusion__halo" src={A.fusionHalo} alt="" style={{ left: px(selRoad)[0] - 18, top: px(selRoad)[1] - 18 }} />}
        {!wx && shown.map((r) => {
          const p = px(r)
          return (
            <button
              key={r.id}
              className="fpin"
              style={{ left: p[0] - r.pin.size / 2, top: p[1] - r.pin.size / 2, width: r.pin.size, height: r.pin.size, background: r.pin.color, fontSize: r.pin.size > 20 ? 11 : 10 }}
              onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}
              aria-label={r.name}
            >
              {noOf(r)}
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
      {/* 기상 탭 — 결빙 발생률 범례 */}
      {wx && (
        <div className="ftrack-legend ice-legend" aria-label="결빙 발생 구간 범례">
          <b>결빙 발생률(%)</b>
          <span className="cond">{bar != null ? ICE_ROWS[bar][0] : cell ? `${PRECIP[cell[0]]} · 최저기온 ${TEMPS[cell[1]]}` : '전체 기상조건'} · 결빙 {pick.ice.toLocaleString()}건 / 관측 {pick.n.toLocaleString()}건</span>
          {[...RATE_STEPS].reverse().map(([min, label, color]) => <span key={min}><i style={{ background: color }} />{label}</span>)}
          <span><i className="few" />표본 부족(n {MIN_N} 미만)</span>
          <span><i className="none" />관측 없음</span>
        </div>
      )}
      {info && (() => {
        const p = pixelOf(info.mid) ?? [-999, -999]
        const c = linkStat.get(info.id)
        const mine = [0, 1, 2, 3].map(() => ({ n: 0, ice: 0 }))
        obs.forEach((o) => { if (o.link === info.id) { const m = mine[condOf(o)]; m.n++; if (o.ice) m.ice++ } })
        const W = 250, H = 178
        const left = clamp(p[0] + 14, GAP, Math.max(GAP, bounds.right - W))
        const top = clamp(p[1] + 14, bounds.top, Math.max(bounds.top, bounds.bottom - H))
        return (
          <section className="fcard fcard--link" style={{ left, top, width: W, pointerEvents: pin != null ? 'auto' : 'none' }} aria-label={`${info.name} 결빙 발생률`}>
            <span className="fcard__head"><b>{info.name}</b><span style={{ flex: 1 }} /><strong>{!c ? '관측 없음' : c.n < MIN_N ? '표본 부족' : `${rateOf(c)}%`}</strong></span>
            <small>{info.jur} 관할 · {info.dong} · {info.km.toFixed(1)}km</small>
            <hr />
            <small>{bar != null ? `${ICE_ROWS[bar][0]} ` : cell ? `${PRECIP[cell[0]]} · ${TEMPS[cell[1]]} ` : ''}결빙 {c?.ice ?? 0}건 / 관측 {c?.n ?? 0}건</small>
            <ul>{ICE_ROWS.map(([label], k) => <li key={label}><span>{label}</span><b>{mine[k].ice}건</b><small>n={mine[k].n}</small></li>)}</ul>
          </section>
        )
      })()}
      {!wx && shown.filter(cardShown).map((r) => {
        const c = cardPos(r)
        const head = (
          <span className="fcard__head">
            <i style={{ background: r.pin.color }}>{noOf(r)}</i>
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
          <div className="fcond__period">
            <div className="fcond__dates">
              <CalendarField value={period[0]} onChange={(v) => setPeriod([v, period[1]])} label="시작일" width="100%" focusable invalid={periodErr?.field === 'from' || periodErr?.field === 'both'} />
              <span>~</span>
              <CalendarField value={period[1]} onChange={(v) => setPeriod([period[0], v])} label="종료일" width="100%" focusable invalid={periodErr?.field === 'to' || periodErr?.field === 'both'} />
            </div>
            <div className="label-tabs label-tabs--sm fcond__years">
              {[1, 2, 3].map((n) => {
                const [yf, yt] = lastYears(n)
                const on = period[0] === yf && period[1] === yt
                return <button key={n} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => setPeriod([yf, yt])}>최근 {n}년</button>
              })}
            </div>
            {periodErr && <p className="fcond__err" role="alert">{periodErr.message}</p>}
          </div>
        </div>
        {FILTERS.map(([label, options], i) => (
          <div key={label} className="fcond__field">
            <small>{label}</small>
            <Dropdown value={filters[i]} options={options} onChange={(v) => setFilters((f) => f.map((x, k) => (k === i ? v : x)))} width={150} />
          </div>
        ))}
        <div className="fcond__actions">
          <button className="btn btn--gray" onClick={() => { setFilters(FILTERS.map(([, o]) => o[0])); setAppliedF(FILTERS.map(([, o]) => o[0])); setPeriod(DEFAULT_PERIOD); setApplied(DEFAULT_PERIOD); setCell(null); setBar(null); setPin(null) }}>초기화</button>
          <button className="btn btn--primary" disabled={!!periodErr} onClick={() => { setApplied(period); setAppliedF(filters); setToast?.('조회 조건을 적용했습니다 (목업 데이터).') }}>조회</button>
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
        {tab === 'weather' && obs.length === 0 ? (
          <p className="fside__empty">조회 조건에 맞는 센서 관측 기록이 없습니다.</p>
        ) : tab === 'weather' ? (
          <>
            <div className="fside__head">
              <p className="fside__title">기상조건별 위험요소(결빙) 발생</p>
              <small>단위: 건</small>
            </div>
            <p className="fside__note">실제 제설차량 센서 AI 분석결과인 결빙 위험을 기준으로 관측</p>
            <div className="wxbars wxbars--rule">
              {ICE_ROWS.map(([label, rule, etc], i) => {
                const count = stat.conds[i]
                return (
                <button type="button" key={label} className={`wxbars__item${bar === i ? ' on' : ''}`} aria-pressed={bar === i} title={`${label} (${rule}) · 결빙 ${count}건 · ${Math.round((count / Math.max(1, stat.total)) * 100)}% — 누르면 지도에 이 조건의 결빙 구간`}
                  onClick={() => { setBar(bar === i ? null : i); setCell(null) }}>
                  <span className="wxbars__label"><b className={etc ? 'etc' : ''}>{label}</b><small>{rule}</small></span>
                  <div className="wxbars__row">
                    <span className="wxbars__bar">
                      <i style={{ width: `${(count / iceMax) * 100}%`, background: etc ? '#d0d5dd' : '#3b82f6' }} />
                    </span>
                    <b>{count.toLocaleString()}</b>
                  </div>
                </button>
                )
              })}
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
                {PRECIP.map((precip, r) => (
                  <tr key={precip}>
                    <th scope="row"><b>{precip}</b>{PRECIP_OBS[r] && <small>{PRECIP_OBS[r]}</small>}</th>
                    {stat.matrix[r].map((x, c) => {
                      const n = x.n
                      const v = rateOf(x)
                      const few = n < MIN_N
                      const [, , bg, fg] = few ? [0, '', '#f8f8f8', '#667085'] : stepOf(v)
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
                {[...RATE_STEPS].reverse().map(([min, label, bg, fg]) => <i key={min} style={{ background: bg, color: fg }}>{label}</i>)}
              </span>
            </div>
            <div className="flag">
              <span className="flag__main"><small>강수 종료 → 결빙</small><b>중앙값 {stat.lag.all != null ? `${stat.lag.all}시간` : '-'}</b></span>
              <span className="flag__sub"><span>폭설 후 <b>{stat.lag.snow != null ? `${stat.lag.snow}시간` : '-'}</b></span><span>강수 후 <b>{stat.lag.rain != null ? `${stat.lag.rain}시간` : '-'}</b></span></span>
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
                {summaryRows(stat).map(([item, cond, value]) => (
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
            <div className="pill-tabs rank__sort" role="tablist" aria-label="순위 기준">
              {RANK_BY.map((x) => (
                <button key={x.key} role="tab" aria-selected={rankBy === x.key} className={rankBy === x.key ? 'pill on' : 'pill'} onClick={() => setRankBy(x.key)}>{x.label}</button>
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
                  {rankAxis.ticks.map((h) => (
                    <i key={h} style={{ left: `${(h / rankAxis.max) * 100}%` }}>{h === rankAxis.max ? `${h}시간` : h}</i>
                  ))}
                </span>
                <span>대응시간</span>
              </div>
              {response.map((r, i) => {
                const { road, km, start, work, count } = r
                // 막대 = 착수 + 작업 (합 = 대응시간). 글자는 막대 폭이 될 때만
                const perKm = (start + work) / km
                const pct = (min: number) => `${(min / 60 / rankAxis.max) * 100}%`
                const inBar = (min: number) => (min / 60 / rankAxis.max >= 0.11 ? (min / 60).toFixed(1) : '')
                return (
                  <div key={road} className={`rank-row${i === 0 ? ' top' : ''}`} title={`${road} ${km}km · 작업 ${count}건 평균 · 대응시간 ${durText(start + work)} = 착수 ${durText(start)} + 작업 ${durText(work)} · km당 ${perKm.toFixed(1)}분`}>
                    <span className="rank-row__name">
                      <b>{road}</b>
                      <small>{km.toFixed(1)}km</small>
                    </span>
                    <span className="rank-row__bar">
                      {rankAxis.ticks.slice(1, -1).map((h) => <i key={h} className="grid" style={{ left: pct(h * 60) }} />)}
                      <i className="s" style={{ left: 0, width: pct(start), background: STAGES[0][3], color: STAGES[0][4] }}>{inBar(start)}</i>
                      <i className="w" style={{ left: pct(start), width: pct(work), background: STAGES[1][3], color: STAGES[1][4] }}>{inBar(work)}</i>
                    </span>
                    <span className="rank-row__val">
                      {/* 결과 = 대응시간(착수 + 작업). 아래 줄은 정렬 기준에 맞춰 보조값 */}
                      <b>{durText(start + work)}</b>
                      <small>{rankBy === 'start' ? `착수 ${durText(start)}` : `${perKm.toFixed(1)}분/km`}</small>
                    </span>
                  </div>
                )
              })}
              {response.length === 0 && <p className="fside__empty">조회 조건에 맞는 제설 작업 기록이 없습니다.</p>}
            </div>
            <hr className="fside__hr" />
            <div className="fside__head">
              <p className="fside__title">미제설(취약) 구간 교차 분석</p>
            </div>
            {/* 정의 — 기준 = 특보 발효 · 작업 지시 중 먼저 온 시각 */}
            <p className="weak-def">기준(특보·지시 중 먼저) 뒤 <b>1시간 넘게</b> 늦으면 지연, <b>24시간</b> 안에 시작하지 않으면 누락</p>
            <dl className="weak-sum">
              <div><dt>제설 대상</dt><dd>{weakTotal}<small>건</small></dd></div>
              <div><dt>누락</dt><dd className="miss">{weak.filter((r) => kindOf(r) === '누락').length}<small>건</small></dd></div>
              <div><dt>지연</dt><dd className="late">{weak.filter((r) => kindOf(r) === '지연').length}<small>건</small></dd></div>
              <div><dt>발생률</dt><dd>{weakTotal ? ((weak.length / weakTotal) * 100).toFixed(1) : '-'}<small>%</small></dd></div>
            </dl>
            <div className="pill-tabs rank__sort weak-view" role="tablist" aria-label="보기 기준">
              {WEAK_VIEWS.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={weakView === k} className={weakView === k ? 'pill on' : 'pill'} onClick={() => { setWeakView(k); setWeakPage(1) }}>{label}</button>
              ))}
            </div>
            {/* 컴포넌트 라이브러리 Table (머리 #f0f1f4 · 선택 #e7f1ff · 폭을 넘으면 가로 스크롤) */}
            {weakView === 'road' ? (
              <div className="xtbl-wrap">
                <table className="xtbl xtbl--road">
                  <thead>
                    <tr>
                      <th scope="col">도로</th>
                      <th scope="col">누락</th>
                      <th scope="col">지연</th>
                      <th scope="col">발생률</th>
                      <th scope="col">주된 원인</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roadShown.map((w) => {
                      const on = openRoad === w.road
                      const [cause, n] = w.causes[0]
                      return (
                        <Fragment key={w.road}>
                          <tr className={on ? 'selected' : ''} onClick={() => setOpenRoad(on ? null : w.road)}>
                            <th scope="row">
                              <button type="button" aria-expanded={on}>
                                <Icon name="chevron-down" />
                                <span><b>{w.road}</b><small>대상 {w.total}건</small></span>
                              </button>
                            </th>
                            <td className={w.miss ? '' : 'off'}><b className={w.miss ? 'miss' : ''}>{w.miss}</b></td>
                            <td className={w.late ? '' : 'off'}><b className={w.late ? 'late' : ''}>{w.late}</b>{w.late > 0 && <small>평균 {durText(w.avgLate)}</small>}</td>
                            <td><b>{((w.cases.length / w.total) * 100).toFixed(1)}%</b></td>
                            <td><b>{cause}</b><small>{n}건{w.cases.length > n ? ` · 그 외 ${w.cases.length - n}건` : ''}</small></td>
                          </tr>
                          {on && (
                            <tr className="weak-cases">
                              <td colSpan={5}>
                                {w.cases.map((r) => (
                                  <button key={r.id} type="button" className={sel === r.id ? 'on' : ''} aria-pressed={sel === r.id} onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}>
                                    <i style={{ background: r.pin.color }}>{noOf(r)}</i>
                                    <span><b>{r.date} {hm(r.t0)}</b><small>{r.name.split(' · ')[1]} · {baseOf(r)} 기준</small></span>
                                    <em className={`pbadge ${KIND_BADGE[kindOf(r)]}`}>{kindOf(r)}</em>
                                    <span className="v"><b className={kindOf(r) === '누락' ? 'miss' : 'late'}>{r.t1 != null ? durText(lagOf(r)) : '작업 없음'}</b><small>{splitText(r)}</small></span>
                                  </button>
                                ))}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
                {weak.length === 0 && <p className="fside__empty">조회 조건에 맞는 지연·누락 건이 없습니다.</p>}
              </div>
            ) : (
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
                    {weakShown.map((r) => {
                      const [road, place] = r.name.split(' · ')
                      return (
                        <tr key={r.id} className={sel === r.id ? 'selected' : ''} onClick={() => setSel((cur) => (cur === r.id ? null : r.id))}
                          title={`${r.name} · ${r.kind} · 기준 ${baseOf(r)} ${r.date} ${hm(r.t0)} → ${r.t1 != null ? `작업 시작 ${hm(r.t1)}` : '작업 없음'} (${splitText(r)})`}>
                          <th scope="row">
                            <button type="button" aria-pressed={sel === r.id}>
                              <i style={{ background: r.pin.color }}>{noOf(r)}</i>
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
            )}
            {weak.length > 0 && <Pagination page={weakCur} pages={weakPages} onChange={setWeakPage} max={5} />}
          </>
        )}
      </aside>
    </div>
  )
}
