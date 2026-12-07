// 차량 탑재 노면센서 측정값 (목업) — UI-001-03-01 도로센서 정보 팝업
// 차량이 지나는 구간의 노면 상태(ROUTES.surface)에 맞춰 수막·결빙·적설 두께와 온도를 만든다.
import { ROUTES, nearestRegionGeo } from './geo'
import type { VehicleGeo } from './geo'

export interface RoadSensor {
  device: string
  measuredAt: string
  location: string
  lat: number
  lon: number
  surface: string
  water: number // 수막 두께 mm
  ice: number // 결빙 두께 mm
  snow: number // 적설 두께 mm
  roadTemp: number // 노면온도 ℃
  airTemp: number // 대기온도 ℃
  samples: number
}

// 노면 상태별 기준값 [수막, 결빙, 적설, 노면온도, 대기온도]
const BASE: Record<string, [number, number, number, number, number]> = {
  오류: [0, 0, 0, 0.4, 1.2],
  건조: [0, 0, 0, 2.8, 3.4],
  습기: [0.12, 0, 0, 1.1, 1.9],
  젖음: [0.48, 0, 0, 0.6, 1.4],
  적설: [0, 0.05, 12.5, -1.8, -1.2],
  아이스: [0, 0.42, 0, -3.9, -2.1],
  슬러시: [1.35, 0.08, 4.2, -0.6, -0.3],
}

const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
const pad = (n: number) => String(n).padStart(2, '0')

// 차량이 놓인 노선 구간의 노면 상태
const surfaceAt = (v: VehicleGeo) => {
  const r = ROUTES.find((x) => x.name === v.road)
  if (!r) return '오류'
  let best = 0
  let bestD = Infinity
  r.edges.forEach((e, i) => e.forEach((q) => { const d = d2(q, v.at); if (d < bestD) { bestD = d; best = i } }))
  return r.surface[best] ?? '오류'
}

export function roadSensor(v: VehicleGeo, now = new Date()): RoadSensor {
  const surface = surfaceAt(v)
  const [water, ice, snow, roadTemp, airTemp] = BASE[surface] ?? BASE.오류
  // 차량마다 조금씩 다른 값 (같은 차량은 항상 같은 값)
  const j = ((v.id * 37) % 11) / 10 - 0.5
  const t = new Date(now.getTime() - v.id * 23_000)
  return {
    device: `ROVER JINSYS-${String(v.id).padStart(5, '0')}`,
    measuredAt: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`,
    location: `${v.road} · ${nearestRegionGeo(v.at).name}`,
    lon: v.at[0],
    lat: v.at[1],
    surface,
    water: water ? Math.max(0, water + j * 0.1) : 0,
    ice: ice ? Math.max(0, ice + j * 0.06) : 0,
    snow: snow ? Math.max(0, snow + j * 2) : 0,
    roadTemp: roadTemp + j * 0.6,
    airTemp: airTemp + j * 0.4,
    samples: 96 + ((v.id * 53) % 64),
  }
}
