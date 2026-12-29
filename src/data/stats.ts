// UI-002 통계 — 조회 조건으로 결정되는 목업 통계 생성기 (같은 조건이면 항상 같은 값)

// 행정시(제주시 · 서귀포시)와 소속 읍면동 전체. 도청이 관리하는 지방도 구간도 위치한 읍면동에 포함해 집계한다
export const SIDO = ['전체', '제주시', '서귀포시']
export const DONG: Record<string, string[]> = {
  제주시: ['구좌읍', '애월읍', '조천읍', '한림읍', '우도면', '추자면', '한경면', '건입동', '노형동', '도두동', '봉개동', '삼도1동', '삼도2동', '삼양동', '아라동', '연동', '오라동', '외도동', '용담1동', '용담2동', '이도1동', '이도2동', '이호동', '일도1동', '일도2동', '화북동'],
  서귀포시: ['남원읍', '대정읍', '성산읍', '안덕면', '표선면', '대륜동', '대천동', '동홍동', '서홍동', '송산동', '영천동', '예래동', '정방동', '중문동', '중앙동', '천지동', '효돈동'],
}
export const dongOptions = (sido: string) => ['읍면동 전체', ...(sido === '전체' ? [] : DONG[sido])]
export const HAZARD_TYPES = ['전체', '결빙', '적설']
export const GRADE_OPTIONS = ['전체 (주의 이상)', '심각', '경계', '주의']
export type Grade = '심각' | '경계' | '주의'
export const GRADES: Grade[] = ['심각', '경계', '주의']
export const GRADE_COLORS: Record<string, string> = { 심각: '#dc2638', 경계: '#df7300', 주의: '#ffb020' }

export interface StatsFilter {
  from: string
  to: string
  unit: string
  sido: string
  dong: string
  hazard: string
  grade: string
}
export const DEFAULT_FILTER: StatsFilter = { from: '2026-11-01', to: '2026-11-30', unit: '일', sido: '전체', dong: '읍면동 전체', hazard: '전체', grade: '전체 (주의 이상)' }

const seed = (str: string) => [...str].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0), 2166136261)
export function rng(str: string) {
  let a = seed(str)
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const days = (from: string, to: string) => Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000) + 1)

// 기록이 있는 날 — 제설철(11~3월)이면서 오늘까지. 그 밖의 날짜는 0건(목업 가정)
function activeDays(from: string, n: number) {
  const today = new Date()
  return Array.from({ length: n }, (_, i) => {
    const [y, m, day] = from.split('-').map(Number)
    const d = new Date(y, m - 1, day + i)
    return d <= today && (d.getMonth() >= 10 || d.getMonth() <= 2)
  })
}

// 집계 단위별 묶음 — 날짜마다 몇 번째 칸인지와 x축 라벨 (일: 11/1 · 주: 1주 · 월: 11월)
function buckets(from: string, n: number, unit: string) {
  const start = new Date(from)
  const labels: string[] = []
  const at = Array.from({ length: n }, (_, i) => {
    const d = new Date(start)
    d.setDate(d.getDate() + i)
    const label = unit === '일' ? `${d.getMonth() + 1}/${d.getDate()}` : unit === '주' ? `${Math.floor(i / 7) + 1}주` : `${d.getMonth() + 1}월`
    if (labels[labels.length - 1] !== label) labels.push(label)
    return labels.length - 1
  })
  return { labels, at }
}

// 합계(total)를 비중대로 나눈 정수 — 나눈 값을 더하면 항상 total
function spread(total: number, weights: number[]) {
  const all = weights.reduce((s, w) => s + w, 0) || 1
  let cum = 0
  let used = 0
  return weights.map((w) => {
    cum += w
    const v = Math.round((cum / all) * total) - used
    used += v
    return v
  })
}

// 읍면동 값을 먼저 만들고 모든 카드·차트를 그 합계로 채운다 → 어느 카드에서 봐도 같은 값
export function statsData(f: StatsFilter) {
  const { from, to, unit, hazard, grade } = f
  const n = days(from, to)
  const shown = grade.startsWith('전체') ? GRADES : [grade as Grade] // 등급 선택값은 GRADE_OPTIONS 중 하나
  const active = activeDays(from, n)
  const last = active.lastIndexOf(true)
  const cities = cityStats(f, shown, active.filter(Boolean).length / 30)
  const cells = cities.flatMap((c) => c.rows.flatMap((d) => d.cells))

  // 유형·등급별 발생 (기간 누적)
  const count = (type: string, g: Grade) => cells.filter((c) => c.type === type && c.grade === g).reduce((s, c) => s + c.n, 0)
  const types = HAZARD_TYPES.slice(1).map((type) => ({ type, 심각: count(type, '심각'), 경계: count(type, '경계'), 주의: count(type, '주의') }))

  // 위험요소 발생 추이 — 날짜별로 나눈 뒤 집계 단위로 묶음
  const { labels, at } = buckets(from, n, unit)
  const group = (daily: number[]) => daily.reduce((out, v, i) => { out[at[i]] += v; return out }, labels.map(() => 0))
  const r = rng(`trend|${from}|${to}`)
  const daily = Object.fromEntries(GRADES.map((g) => {
    const weights = Array.from({ length: n }, (_, i) => {
      const w = 1 + 0.5 * Math.sin(i / 2.4 + r() * 0.8) + (r() - 0.3) * 0.5
      return active[i] ? w : 0
    })
    return [g, spread(types.filter((t) => hazard === '전체' || t.type === hazard).reduce((s, t) => s + t[g], 0), weights)]
  })) as Record<Grade, number[]>
  const series: Record<Grade, number[]> = { 심각: group(daily.심각), 경계: group(daily.경계), 주의: group(daily.주의) }

  // 위험요소 조치 실적 — 그 칸에 발생한 위험요소의 조치 완료 / 미완료(최근 이틀에 몰림)
  const occDaily = Array.from({ length: n }, (_, i) => shown.reduce((s, g) => s + daily[g][i], 0))
  const undoneDaily = occDaily.map((v, i) => { const x = r(); return i >= last - 1 ? Math.round(v * (0.3 + x * 0.3)) : x < 0.12 ? Math.min(1, v) : 0 })
  const undone = group(undoneDaily)
  const action = group(occDaily).map((v, i) => ({ done: v - undone[i], undone: undone[i] }))

  return { labels, series, shown, types, action, kpi: snowKpi(f, cities), cities, hazard, grade, empty: last < 0 }
}

export type StatsData = ReturnType<typeof statsData>

// 행정시·읍면동별 통계 — 위험 발생 빈도와 제설 현황은 서로 별개 집계(완료율에 위험 발생을 쓰지 않음)
// 제설: 건 = 노선 1곳에 제설이 필요해진 1회(미조치정보 tn_snwrmv_nactn_info 1행), 제설 완료 = 단말기 운행 종료(12/29 확정), 완료율 = 완료 ÷ 필요
// 위험 유형·등급 조건은 위험 발생에만 적용한다
export interface AreaStat { name: string; occ: number; need: number; done: number }
export const doneRate = (x: Pick<AreaStat, 'need' | 'done'>, digits = 0) => (x.need ? ((x.done / x.need) * 100).toFixed(digits) : '-')
const sumArea = (name: string, rows: AreaStat[]): AreaStat =>
  rows.reduce((s, x) => ({ name, occ: s.occ + x.occ, need: s.need + x.need, done: s.done + x.done }), { name, occ: 0, need: 0, done: 0 })

const UPLAND = ['노형동', '아라동', '오라동', '봉개동', '애월읍', '한림읍', '조천읍', '구좌읍', '중문동', '대정읍', '안덕면', '남원읍', '표선면', '성산읍'] // 중산간 도로가 지나는 곳 — 목업 비중을 높게
const TYPE_SHARE = [0.58, 0.42] // 결빙 · 적설
const GRADE_SHARE: Record<Grade, number> = { 심각: 0.11, 경계: 0.32, 주의: 0.57 }

function cityStats({ from, to, sido, dong, hazard }: StatsFilter, shown: Grade[], period: number) {
  const names = sido === '전체' ? SIDO.slice(1) : [sido]
  return names.map((city) => {
    const rows = DONG[city].filter((d) => dong === '읍면동 전체' || d === dong).map((name) => {
      const r = rng(`area|${from}|${to}|${city}|${name}`)
      const base = (UPLAND.includes(name) ? 14 + r() * 15 : 1 + r() * 3) * period
      const int = (v: number) => Math.floor(v + r()) // 짧은 기간에도 전부 0이 되지 않게 확률 반올림
      const cells = HAZARD_TYPES.slice(1).flatMap((type, i) => GRADES.map((g) => ({ type, grade: g, n: int(base * TYPE_SHARE[i] * GRADE_SHARE[g]) })))
      const need = int((UPLAND.includes(name) ? 18 + r() * 18 : 2 + r() * 5) * period)
      const done = Math.round(need * (0.6 + r() * 0.4))
      const occ = cells.filter((c) => (hazard === '전체' || c.type === hazard) && shown.includes(c.grade)).reduce((s, c) => s + c.n, 0)
      return { name, occ, need, done, cells }
    })
    return { ...sumArea(city, rows), rows }
  })
}

// 상단 카드 — 제설 필요 발생 · 제설 완료율 · 제설 완료 평균 시간(발효일시 → 운행 종료)
function snowKpi({ from, to, sido, dong }: StatsFilter, cities: AreaStat[]) {
  const r = rng(`snow|${from}|${to}|${sido}|${dong}`)
  const { need, done } = sumArea('', cities)
  const mins = 70 + Math.round(r() * 50)
  return { need, done, prevDelta: (r() * 30 - 6).toFixed(1), avg: { h: Math.floor(mins / 60), m: mins % 60 } }
}

export const fmtRange = (from: string, to: string) => `${from.replaceAll('-', '.')} ~ ${to.replaceAll('-', '.')}`
