// 제설 차량의 이동 (목업) — 제설 작업 상태가 '진행중'인 구간에 있는 차량만, 단말 위치가 계속 들어오는 것처럼 실제 도로 위를 움직인다.
// 이어진 진행중 구간 안에서만 오가고(왕복 제설), 다른 상태 구간의 차량은 제자리에 있다. 운영에서는 이 파일 대신 단말 수신 위치를 쓴다.
// 위치는 모듈에 두어 탭·화면을 옮겨도 이어진다 (새로고침하면 처음 위치)
import { ROUTES, VEHICLES_GEO, distKm, nearestVertex } from './geo'
import type { LonLat, Route } from './geo'

// 실제 속도(약 30km/h)는 제주 전역 화면에서 움직임이 보이지 않아, 화면에서 초당 일정 픽셀만큼 가도록 빠르게 돌린다.
// 크게 확대해 실제 속도가 더 빠르게 보이는 축척부터는 실제 속도를 쓴다
const PX_PER_SEC = 1.5
const REAL_KM_PER_SEC = 30 / 3600
const TRAIL_KM = 3 // 궤적으로 남기는 지나온 길

interface Motion {
  path: LonLat[]
  cum: number[] // 꼭짓점까지의 누적 거리(km)
  total: number
  moving: boolean // 진행중 구간에 있는 차량
  lo: number // 오가는 범위(노선 위 거리 km) — 이어진 진행중 구간의 처음과 끝
  hi: number
  run: number // lo 부터 왕복을 펼친 주행 거리(km): 0~span 가는 길, span~2·span 돌아오는 길, 이후 반복
  pace: number // 차량마다 조금 다른 속도
  flipped: boolean
}

// at 이 놓인 구간이 진행중이면 앞뒤로 이어진 진행중 구간의 범위(노선 위 거리)
function workingRange(route: Route, cum: number[], at: LonLat): [number, number] | null {
  const working = (i: number) => route.states[i] === '진행중'
  let a = route.edges.findIndex((e) => distKm(e[nearestVertex(e, at)], at) < 1e-6)
  if (a < 0 || !working(a)) return null
  let b = a
  while (working(a - 1)) a--
  while (working(b + 1)) b++
  const last = route.edges[b]
  return [cum[nearestVertex(route.coords, route.edges[a][0])], cum[nearestVertex(route.coords, last[last.length - 1])]]
}

const motions = new Map<number, Motion>(
  VEHICLES_GEO.map((v) => {
    const route = ROUTES.find((r) => r.name === v.road)! // 차량 노선은 모두 ROUTES 에 있다
    const path = route.coords
    const cum = [0]
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + distKm(path[i - 1], path[i]))
    const total = cum[cum.length - 1]
    const range = workingRange(route, cum, v.at)
    const [lo, hi] = range ?? [0, total]
    return [v.id, { path, cum, total, moving: !!range, lo, hi, run: cum[nearestVertex(path, v.at)] - lo, pace: 0.85 + ((v.id * 7) % 10) / 30, flipped: false }]
  }),
)

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
// 펼친 거리 → 노선 위 거리와 진행 방향(1 정방향 · -1 되돌아오는 길)
function unfold(m: Motion): [s: number, dir: 1 | -1] {
  const span = m.hi - m.lo
  const r = m.run % (2 * span)
  return r <= span ? [m.lo + r, 1] : [m.hi - (r - span), -1]
}
function pointAt(m: Motion, s: number): LonLat {
  let lo = 0
  let hi = m.cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (m.cum[mid] <= s) lo = mid
    else hi = mid
  }
  const d = m.cum[hi] - m.cum[lo]
  const k = d ? clamp((s - m.cum[lo]) / d, 0, 1) : 0
  const a = m.path[lo]
  const b = m.path[hi]
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
}

// 진행중 구간의 차량을 sec 초만큼 앞으로 — kmPerPx: 지금 축척에서 1픽셀의 실제 거리
export function advanceVehicles(sec: number, kmPerPx: number) {
  const step = Math.max(REAL_KM_PER_SEC, PX_PER_SEC * kmPerPx) * sec
  motions.forEach((m) => { if (m.moving) m.run += step * m.pace })
}

export function vehicleAt(id: number): LonLat {
  const m = motions.get(id)!
  return pointAt(m, unfold(m)[0])
}

// 차량 앞뒤 spanKm 지점 (진행 방향 순서) — 짧은 굽이마다 아이콘이 떨리지 않게 폭을 두고 방향을 잰다
export function vehicleHeading(id: number, spanKm: number): [LonLat, LonLat] {
  const m = motions.get(id)!
  const [s, dir] = unfold(m)
  return [pointAt(m, clamp(s - dir * spanKm, 0, m.total)), pointAt(m, clamp(s + dir * spanKm, 0, m.total))]
}

// 왼쪽으로 향하면 위아래를 뒤집는다. 남북 방향 도로에서 좌우가 번갈아 뒤집히지 않도록 15° 여유를 둔다
export function vehicleFlip(id: number, deg: number): 1 | -1 {
  const m = motions.get(id)!
  m.flipped = Math.abs(deg) > (m.flipped ? 75 : 105)
  return m.flipped ? -1 : 1
}

// 차량이 방금 지나온 길 km 만큼 — 진행 방향 순서, 마지막 점이 차량 위치. 되돌아온 직후에는 꺾인 길을 따라간다
export function vehicleTrail(id: number, km = TRAIL_KM): LonLat[] {
  const m = motions.get(id)!
  const [s, dir] = unfold(m)
  // 진행 방향 반대로 s 에서 from 까지
  const back = (from: number, to: number) => {
    const mid = m.path.filter((_, i) => m.cum[i] > Math.min(from, to) && m.cum[i] < Math.max(from, to))
    if (to < from) mid.reverse()
    return [pointAt(m, from), ...mid, pointAt(m, to)]
  }
  // 아직 한 번도 돌아서지 않았으면 범위 밖 앞쪽 노선까지 지나온 길
  if (m.run <= m.hi - m.lo) return back(s, Math.max(0, s - km)).reverse()
  const end = dir === 1 ? m.lo : m.hi // 마지막으로 돌아선 곳
  const room = Math.abs(s - end)
  const rest = Math.min(km - room, m.hi - m.lo)
  const out = rest <= 0 ? back(s, s - dir * km) : [...back(s, end), ...back(end, end + dir * rest).slice(1)]
  return out.reverse()
}
