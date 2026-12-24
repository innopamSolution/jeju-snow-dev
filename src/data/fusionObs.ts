// 기상·제설 융합 분석 — 기상조건 탭 목업 관측 기록
// 기록 1건 = 제설 출동일에 제설 차량 센서가 값을 수집한 구간 · 1시간. 결빙이 없었던 기록도 들어 있어야 발생률의 분모(n)가 된다
// 지도 · 막대 · 발생률 표 · 요약은 모두 이 기록을 기간 · 관할로 거른 뒤 계산한다 (집계값을 따로 적어 두지 않는다)
// 난수는 고정 씨앗이라 새로 고쳐도 값이 같다. DB 연결 뒤에는 이 파일을 API 응답으로 바꾼다

import { ALL_LINKS } from './geo'
import type { LonLat } from './geo'
import { PRIORITY_ROUTES } from './priorityRoutes'
import { AXIS_DEFS } from './trafficAxes'

// 실제 제설 노선 구간 — 노선.shp 링크 387개(관할 · 행정동 · 길이 · 모양은 실제 값)
// 노선.shp 에 노선명이 없다. 제설 우선노선 · 교통량 축에서 형상으로 판별해 둔 이름만 쓰고(도심은 추정), 나머지는 「행정동 구간 번호」로 부른다
const NAME = new Map<number, string>()
AXIS_DEFS.forEach((d) => d.links.forEach((id) => NAME.set(id, d.name)))
PRIORITY_ROUTES.forEach((d) => d.links.forEach((id) => NAME.set(id, d.name)))
const JUR: Record<string, string> = { 도로과: '도청', 제주시: '제주시', 서귀포: '서귀포시' } // 노선.shp 관할 → 조회필터 관할
// 고도(m) 근사 — 자료에 고도가 없어 한라산 둘레 타원에서의 거리로 어림한다. 목업 기온 · 적설을 만들 때만 쓴다
const elevOf = ([lon, lat]: LonLat) => {
  const [x, y] = [(lon - 126.533) * 93.1, (lat - 33.362) * 111]
  const [c, s] = [Math.cos(0.26), Math.sin(0.26)]
  const r = Math.min(1, Math.hypot((x * c + y * s) / 36, (y * c - x * s) / 15.5))
  return 1500 * Math.pow(1 - r, 1.8)
}
export type IceLink = { id: number; name: string; short: string; jur: string; dong: string; km: number; coords: LonLat[]; mid: LonLat; elev: number }
export const ICE_LINKS: IceLink[] = ALL_LINKS.map((l) => {
  const mid = l.coords[Math.floor(l.coords.length / 2)]
  const dong = l.dong.split(' ').pop()!
  const road = NAME.get(l.id)
  return { id: l.id, name: road ? `${road} · ${dong}` : `${dong} 구간 ${l.id}`, short: road ?? `${dong} ${l.id}`, jur: JUR[l.jur] ?? l.jur, dong: l.dong, km: l.len / 1000, coords: l.coords, mid, elev: elevOf(mid) }
})

export const PRECIP = ['강수 없음', '비', '눈'] as const
export const TEMPS = ['0℃ 초과', '0 ~ -2℃', '-2 ~ -4℃', '-4℃ 이하']
// 직전 24시간 기상 — p = 강수(PRECIP 순번), snow = 신적설(cm), t = 최저기온(℃) / ice = 결빙 여부 / lag = 강수 종료 → 결빙(시간)
export type Obs = { date: string; link: number; jur: string; p: number; snow: number; t: number; ice: boolean; lag: number | null }

export const tempCol = (t: number) => (t > 0 ? 0 : t > -2 ? 1 : t > -4 ? 2 : 3)
// 기상조건 — 위에서부터 먼저 맞는 하나. 0 폭설 후 영하권 / 1 강수 후 영하권 / 2 영하권 기온 지속 / 3 그 외
export const condOf = (o: Obs) => (o.t > 0 ? 3 : o.snow >= 5 ? 0 : o.p > 0 ? 1 : 2)

// 목업 생성용 결빙 확률(%) — [강수][최저기온]. 화면 값이 아니라 기록을 만들 때만 쓴다
const ICE_PROB = [[0.5, 3, 8, 14], [1, 8, 17, 26], [1.5, 11, 24, 40]]

function rng(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

// 제설 출동일 — [날짜, 강수, 중산간 신적설(cm), 중산간 최저기온(℃)]
type Day = [date: string, p: number, snow: number, t: number]
// 2026-27 겨울 초반은 취약구간 목록(12.16~12.18)과 날씨가 맞게 직접 적는다
const DAYS_NOW: Day[] = [
  ['2026-11-27', 2, 1.0, -1.2], ['2026-12-03', 0, 0, -2.4], ['2026-12-07', 2, 3.0, -2.8], ['2026-12-08', 0, 0, -3.2],
  ['2026-12-14', 1, 0, -1.6], ['2026-12-16', 2, 1.5, -2.2], ['2026-12-17', 2, 3.5, -3.0], ['2026-12-18', 2, 6.5, -3.8], ['2026-12-19', 0, 0, -3.4],
]
// 제설대책기간(2024-25·2025-26: 12.01~03.15, 2026-27: 11.15~03.15) 밖 — 산간에만 잠깐 눈이 온 날. 산간 구간(고도 OFF_ELEV 이상)만 출동한다
const DAYS_OFF: Day[] = [['2024-03-20', 2, 1.0, -0.6], ['2024-11-28', 2, 1.5, -0.8], ['2025-03-17', 2, 2.0, -1.0], ['2025-11-19', 1, 0, -0.4], ['2026-03-18', 2, 1.0, -0.6]]
const OFF_ELEV = 700
// 나머지 겨울 — 달마다 출동 확률 · 평균 기온을 달리해 만든다
const MONTH: Record<number, [prob: number, temp: number]> = { 12: [0.18, -2.0], 1: [0.3, -2.8], 2: [0.22, -2.4], 3: [0.08, -1.0] }
function makeDays(from: string, to: string, rand: () => number): Day[] {
  const out: Day[] = []
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const [prob, temp] = MONTH[d.getUTCMonth() + 1]
    const [go, kind, amount, dev] = [rand(), rand(), rand(), rand()]
    if (go >= prob) continue
    const p = kind < 0.36 ? 0 : kind < 0.58 ? 1 : 2
    out.push([d.toISOString().slice(0, 10), p, p === 2 ? Math.round((0.5 + amount * amount * 9) * 10) / 10 : 0, Math.round((temp + (dev - 0.5) * 4) * 10) / 10])
  }
  return out
}

let dayCache: Day[] | null = null
const allDays = () => (dayCache ??= (() => {
  const rand = rng(20261224)
  return [
    ...makeDays('2023-12-01', '2024-03-15', rand), ...makeDays('2024-12-01', '2025-03-15', rand), ...makeDays('2025-12-01', '2026-03-15', rand),
    ...DAYS_NOW, ...makeDays('2026-12-25', '2027-03-15', rand), ...DAYS_OFF,
  ].sort((a, b) => (a[0] < b[0] ? -1 : 1))
})())
const offSeason = new Set(DAYS_OFF.map(([d]) => d))
const dtOf = (elev: number) => Math.max(-2, Math.min(3.6, ((600 - elev) / 100) * 0.6)) // 중산간 기준 기온과의 차이

function makeObs(): Obs[] {
  const rand = rng(1224)
  const days = allDays()
  const out: Obs[] = []
  // 구간마다 기온 차 · 적설 배율(고도) · 결빙이 잘 생기는 정도(그늘 · 경사 등, 0.7~1.3)
  const links = ICE_LINKS.map((g) => ({
    g,
    dt: dtOf(g.elev),
    snow: Math.max(0.2, Math.min(1.4, g.elev / 600)),
    prone: 0.7 + rand() * 0.6,
  }))
  days.forEach(([date, dp, dsnow, dayT]) => links.forEach(({ g, dt, snow: ratio, prone }) => {
    // 제설 차량은 얼 만한 곳에 나간다 — 영하권 구간은 하루 4~7번, 0℃ 안팎은 1~3번, 더 따뜻한 저지대는 출동 없음. 지나간 때에만 센서 기록이 남는다
    const visit = rand()
    const cold = dayT + dt
    const off = offSeason.has(date)
    const passes = off ? (g.elev >= OFF_ELEV ? 1 + Math.floor(visit * 2) : 0) : cold <= -1 ? 4 + Math.floor(visit * 4) : cold <= 0.5 ? 1 + Math.floor(visit * 3) : 0
    for (let h = 0; h < passes; h++) {
      const [dev, hit, wait] = [rand(), rand(), rand()]
      const t = Math.round((dayT + dt + (dev - 0.5) * 2.4) * 10) / 10
      const p = dp === 2 && t > 0.6 ? 1 : dp // 저지대가 따뜻하면 눈 대신 비
      const snow = p === 2 ? Math.round(dsnow * ratio * 10) / 10 : 0
      const ice = hit * 100 < Math.min(92, ICE_PROB[p][tempCol(t)] * prone)
      out.push({ date, link: g.id, jur: g.jur, p, snow, t, ice, lag: ice && p > 0 ? Math.round((snow >= 5 ? 5 : 3) + wait * 8) : null })
    }
  }))
  return out
}
// 처음 쓸 때 한 번만 만든다 — 다른 화면을 여는 속도에 영향을 주지 않게
let cache: Obs[] | null = null
export const allObs = () => (cache ??= makeObs())

export type Cell = { n: number; ice: number }
const median = (v: number[]) => {
  if (!v.length) return null
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}
// 거른 기록 → 패널 집계
export function summarize(obs: Obs[]) {
  const conds = [0, 0, 0, 0]
  const matrix: Cell[][] = PRECIP.map(() => TEMPS.map(() => ({ n: 0, ice: 0 })))
  const lags: [snow: number[], rain: number[]] = [[], []]
  obs.forEach((o) => {
    const c = matrix[o.p][tempCol(o.t)]
    c.n++
    if (!o.ice) return
    c.ice++
    const k = condOf(o)
    conds[k]++
    if (o.lag != null && (k === 0 || k === 1)) lags[k].push(o.lag)
  })
  return { conds, total: conds.reduce((a, b) => a + b, 0), matrix, lag: { all: median(lags.flat()), snow: median(lags[0]), rain: median(lags[1]) } }
}
// 거른 기록 → 노선 구간별 결빙 건수 · 관측 수. 고른 조건(막대 또는 칸)이 있으면 그 날씨의 기록만 센다
export function byLink(obs: Obs[], bar: number | null, cell: [number, number] | null) {
  const out = new Map<number, Cell>()
  obs.forEach((o) => {
    if (cell ? o.p !== cell[0] || tempCol(o.t) !== cell[1] : bar != null && condOf(o) !== bar) return
    const c = out.get(o.link) ?? { n: 0, ice: 0 }
    c.n++
    if (o.ice) c.ice++
    out.set(o.link, c)
  })
  return out
}
export const rateOf = (c: Cell) => (c.n ? Math.round((c.ice / c.n) * 100) : 0)

// 제설 대응 단위 — 노선 × 관할. 같은 노선도 관할마다 따로 작업한다(예: 1100도로 = 도청 · 서귀포시). 연장은 노선.shp 실제 길이
// 서귀포시 관할은 노선명이 없는 구간이 많아 행정동으로 묶는다
export const JURS = ['도청', '제주시', '서귀포시']
export type Unit = { key: string; road: string; jur: string; km: number; links: IceLink[]; start: number; perKm: number }
const UNIT_DEFS: [road: string, jur: string, start: number, perKm: number][] = [ // start = 평소 착수(분), perKm = km당 작업(분) — 목업
  ['1100도로', '도청', 18, 2.5], ['5·16도로', '도청', 22, 2.6], ['평화로', '도청', 20, 2.3], ['번영로', '도청', 24, 2.6],
  ['남조로', '도청', 38, 2.7], ['비자림로', '도청', 26, 2.9], ['제1산록도로', '도청', 28, 2.6], ['제2산록도로', '도청', 34, 2.7],
  ['명림로', '제주시', 14, 2.8], ['연북로', '제주시', 20, 2.6], ['번영로', '제주시', 11, 2.4],
  ['1100도로', '서귀포시', 8, 2.7], ['5·16도로', '서귀포시', 13, 2.6], ['예래동', '서귀포시', 21, 2.8],
]
export const UNITS: Unit[] = UNIT_DEFS.map(([road, jur, start, perKm]) => {
  const links = ICE_LINKS.filter((g) => g.jur === jur && (g.short === road || g.short.startsWith(`${road} `)))
  return { key: `${road}|${jur}`, road, jur, links, km: Math.round(links.reduce((a, g) => a + g.km, 0) * 10) / 10, start, perKm }
})
// 작업 기록 — 출동일마다 단위별 1건 [착수(분), 작업(분)]. 단위에서 가장 높은 구간이 영하권인 날만 출동한다
export type Work = { date: string; key: string; start: number; work: number }
let workCache: Work[] | null = null
export const allWorks = () => (workCache ??= (() => {
  const rand = rng(77)
  return allDays().flatMap(([date, , , t]) => UNITS.flatMap((u) => {
    const [a, b] = [rand(), rand()]
    const elev = Math.max(...u.links.map((g) => g.elev))
    if (t + dtOf(elev) > 0 || (offSeason.has(date) && elev < OFF_ELEV)) return []
    return [{ date, key: u.key, start: Math.round(u.start * (0.75 + a * 0.5)), work: Math.round(u.km * u.perKm * (0.9 + b * 0.2)) }]
  }))
})())
