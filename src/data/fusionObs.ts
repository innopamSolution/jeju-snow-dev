// 기상·제설 융합 분석 — 기상조건 탭 목업 관측 기록
// 기록 1건 = 제설 출동일에 제설 차량 센서가 값을 수집한 구간 · 1시간. 결빙이 없었던 기록도 들어 있어야 발생률의 분모(n)가 된다
// 지도 · 막대 · 발생률 표 · 요약은 모두 이 기록을 기간 · 관할 · 노선으로 거른 뒤 계산한다 (집계값을 따로 적어 두지 않는다)
// 난수는 고정 씨앗이라 새로 고쳐도 값이 같다. DB 연결 뒤에는 이 파일을 API 응답으로 바꾼다

// f = 노선 위 위치(0~1), half = 구간 반 길이(km), dt = 그날 중산간 기준 기온과의 차이(℃), snow = 신적설 배율
export type IceSeg = { id: string; route: string; name: string; f: number; half: number; dt: number; snow: number }
export const ICE_SEGS: IceSeg[] = [
  { id: 'i1', route: '1100도로', name: '1100도로 · 어리목 입구', f: 0.45, half: 1.6, dt: -0.8, snow: 1.3 },
  { id: 'i2', route: '1100도로', name: '1100도로 · 영실 입구', f: 0.62, half: 1.4, dt: -0.6, snow: 1.2 },
  { id: 'i3', route: '5·16도로', name: '5·16도로 · 성판악', f: 0.45, half: 1.6, dt: -0.3, snow: 1.1 },
  { id: 'i4', route: '5·16도로', name: '5·16도로 · 수악교', f: 0.7, half: 1.2, dt: 0.9, snow: 0.8 },
  { id: 'i5', route: '평화로', name: '평화로 · 광령', f: 0.4, half: 1.4, dt: 1.8, snow: 0.5 },
  { id: 'i6', route: '번영로', name: '번영로 · 대천', f: 0.72, half: 1.4, dt: 1.6, snow: 0.5 },
  { id: 'i7', route: '비자림로', name: '비자림로 · 송당', f: 0.4, half: 1.4, dt: 1.0, snow: 0.7 },
  { id: 'i8', route: '산록도로', name: '산록도로 · 어승생', f: 0.5, half: 1.6, dt: 0, snow: 1.0 },
  { id: 'i9', route: '남조로', name: '남조로 · 교래', f: 0.5, half: 1.2, dt: 1.2, snow: 0.7 },
]

export const PRECIP = ['강수 없음', '비', '눈'] as const
export const TEMPS = ['0℃ 초과', '0 ~ -2℃', '-2 ~ -4℃', '-4℃ 이하']
// 직전 24시간 기상 — p = 강수(PRECIP 순번), snow = 신적설(cm), t = 최저기온(℃) / ice = 결빙 여부 / lag = 강수 종료 → 결빙(시간)
export type Obs = { date: string; seg: string; route: string; p: number; snow: number; t: number; ice: boolean; lag: number | null }

export const tempCol = (t: number) => (t > 0 ? 0 : t > -2 ? 1 : t > -4 ? 2 : 3)
// 기상조건 — 위에서부터 먼저 맞는 하나. 0 폭설 후 영하권 / 1 강수 후 영하권 / 2 영하권 기온 지속 / 3 그 외
export const condOf = (o: Obs) => (o.t > 0 ? 3 : o.snow >= 5 ? 0 : o.p > 0 ? 1 : 2)

// 목업 생성용 결빙 확률(%) — [강수][최저기온]. 화면 값이 아니라 기록을 만들 때만 쓴다
const ICE_PROB = [[2, 12, 24, 36], [6, 33, 52, 64], [9, 41, 62, 79]]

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
  ['2026-11-18', 1, 0, -0.6], ['2026-11-27', 2, 2.5, -2.4], ['2026-11-28', 0, 0, -2.8],
  ['2026-12-02', 1, 0, -1.8], ['2026-12-03', 0, 0, -3.4], ['2026-12-07', 2, 6.5, -4.2], ['2026-12-08', 0, 0, -4.8],
  ['2026-12-11', 1, 0, -3.2], ['2026-12-14', 0, 0, -2.2], ['2026-12-16', 2, 2.0, -2.6], ['2026-12-17', 2, 5.5, -3.6],
  ['2026-12-18', 2, 7.5, -4.6], ['2026-12-19', 0, 0, -4.4], ['2026-12-22', 1, 0, -4.6], ['2026-12-23', 0, 0, -1.6],
]
// 나머지 겨울 — 달마다 출동 확률 · 평균 기온을 달리해 만든다
const MONTH: Record<number, [prob: number, temp: number]> = { 12: [0.24, -2.4], 1: [0.4, -3.6], 2: [0.32, -3.0], 3: [0.14, -1.4] }
function makeDays(from: string, to: string, rand: () => number): Day[] {
  const out: Day[] = []
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const [prob, temp] = MONTH[d.getUTCMonth() + 1]
    const [go, kind, amount, dev] = [rand(), rand(), rand(), rand()]
    if (go >= prob) continue
    const p = kind < 0.36 ? 0 : kind < 0.58 ? 1 : 2
    out.push([d.toISOString().slice(0, 10), p, p === 2 ? Math.round((1 + amount * 10) * 10) / 10 : 0, Math.round((temp + (dev - 0.5) * 4) * 10) / 10])
  }
  return out
}

function makeObs(): Obs[] {
  const rand = rng(20261224)
  const days = [
    ...makeDays('2023-12-01', '2024-03-15', rand), ...makeDays('2024-12-01', '2025-03-15', rand), ...makeDays('2025-12-01', '2026-03-15', rand),
    ...DAYS_NOW, ...makeDays('2026-12-25', '2027-03-15', rand),
  ]
  const out: Obs[] = []
  days.forEach(([date, dp, dsnow, dt]) => ICE_SEGS.forEach((g) => {
    for (let h = 0; h < 10; h++) {
      const [seen, dev, hit, wait] = [rand(), rand(), rand(), rand()]
      if (seen > 0.88) continue // 차량이 지나지 않은 시간 — 기록 없음
      const t = Math.round((dt + g.dt + (dev - 0.5) * 2.4) * 10) / 10
      const p = dp === 2 && t > 0.6 ? 1 : dp // 저지대가 따뜻하면 눈 대신 비
      const snow = p === 2 ? Math.round(dsnow * g.snow * 10) / 10 : 0
      const ice = hit * 100 < ICE_PROB[p][tempCol(t)]
      out.push({ date, seg: g.id, route: g.route, p, snow, t, ice, lag: ice && p > 0 ? Math.round((snow >= 5 ? 5 : 3) + wait * 8) : null })
    }
  }))
  return out
}
export const OBS: Obs[] = makeObs()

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
// 거른 기록 → 구간별 결빙 건수 · 관측 수. 고른 조건(막대 또는 칸)이 있으면 그 날씨의 기록만 센다
export function bySegment(obs: Obs[], bar: number | null, cell: [number, number] | null) {
  const out = new Map<string, Cell>()
  obs.forEach((o) => {
    if (cell ? o.p !== cell[0] || tempCol(o.t) !== cell[1] : bar != null && condOf(o) !== bar) return
    const c = out.get(o.seg) ?? { n: 0, ice: 0 }
    c.n++
    if (o.ice) c.ice++
    out.set(o.seg, c)
  })
  return out
}
export const rateOf = (c: Cell) => (c.n ? Math.round((c.ice / c.n) * 100) : 0)
