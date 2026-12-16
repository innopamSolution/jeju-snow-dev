// 제설 중인 차량의 이동 (목업) — 차량 단말 위치가 계속 들어오는 것처럼 담당 노선의 실제 도로 위를 오간다.
// 노선 끝에 닿으면 되돌아온다(왕복 제설). 운영에서는 이 파일 대신 단말 수신 위치를 쓴다.
// 위치는 모듈에 두어 탭·화면을 옮겨도 이어진다 (새로고침하면 처음 위치)
import { ROUTES, VEHICLES_GEO, distKm, nearestVertex } from './geo'
import type { LonLat } from './geo'

// 실제 속도(약 30km/h)는 제주 전역 화면에서 움직임이 보이지 않아, 화면에서 초당 일정 픽셀만큼 가도록 빠르게 돌린다.
// 크게 확대해 실제 속도가 더 빠르게 보이는 축척부터는 실제 속도를 쓴다
const PX_PER_SEC = 6
const REAL_KM_PER_SEC = 30 / 3600
const TRAIL_KM = 3 // 궤적으로 남기는 지나온 길

interface Motion {
  path: LonLat[]
  cum: number[] // 꼭짓점까지의 누적 거리(km)
  total: number
  run: number // 왕복을 펼친 주행 거리(km): 0~total 가는 길, total~2·total 돌아오는 길
  pace: number // 차량마다 조금 다른 속도
  flipped: boolean
}

const motions = new Map<number, Motion>(
  VEHICLES_GEO.map((v) => {
    const path = ROUTES.find((r) => r.name === v.road)!.coords // 차량 노선은 모두 ROUTES 에 있다
    const cum = [0]
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + distKm(path[i - 1], path[i]))
    return [v.id, { path, cum, total: cum[cum.length - 1], run: cum[nearestVertex(path, v.at)], pace: 0.85 + ((v.id * 7) % 10) / 30, flipped: false }]
  }),
)

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
// 펼친 거리 → 노선 위 거리와 진행 방향(1 정방향 · -1 되돌아오는 길)
function unfold(m: Motion, run: number): [s: number, dir: 1 | -1] {
  const r = ((run % (2 * m.total)) + 2 * m.total) % (2 * m.total)
  return r <= m.total ? [r, 1] : [2 * m.total - r, -1]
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

// 모든 차량을 sec 초만큼 앞으로 — kmPerPx: 지금 축척에서 1픽셀의 실제 거리
export function advanceVehicles(sec: number, kmPerPx: number) {
  const step = Math.max(REAL_KM_PER_SEC, PX_PER_SEC * kmPerPx) * sec
  motions.forEach((m) => { m.run = (m.run + step * m.pace) % (2 * m.total) })
}

export function vehicleAt(id: number): LonLat {
  const m = motions.get(id)!
  return pointAt(m, unfold(m, m.run)[0])
}

// 차량 앞뒤 spanKm 지점 (진행 방향 순서) — 짧은 굽이마다 아이콘이 떨리지 않게 폭을 두고 방향을 잰다
export function vehicleHeading(id: number, spanKm: number): [LonLat, LonLat] {
  const m = motions.get(id)!
  const [s, dir] = unfold(m, m.run)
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
  const [s, dir] = unfold(m, m.run)
  // 진행 방향 반대로 s 에서 from 까지
  const back = (from: number, to: number) => {
    const mid = m.path.filter((_, i) => m.cum[i] > Math.min(from, to) && m.cum[i] < Math.max(from, to))
    if (to < from) mid.reverse()
    return [pointAt(m, from), ...mid, pointAt(m, to)]
  }
  const end = dir === 1 ? 0 : m.total // 이번 방향으로 출발한 노선 끝
  const room = Math.abs(s - end)
  const rest = Math.min(km - room, m.total)
  const out = rest <= 0 ? back(s, s - dir * km) : [...back(s, end), ...back(end, end + dir * rest).slice(1)]
  return out.reverse()
}
