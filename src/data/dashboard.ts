// UI-001 통합 관제 대시보드 목업 데이터
import { NO_VEHICLE_DATA } from './demo'

export const SNOW_STATUS_KEYS = [
  { key: '미작업', color: '#8e96a3' }, // 지도 기본망(상태 없는 노선)과 같은 회색
  { key: '제설 필요', color: '#dc7200' },
  { key: '진행 중', color: '#f59e0b' },
  { key: '완료', color: '#169c55' },
]

// 행정시(관할)별 종합 현황 — 도청·제주시·서귀포시 합계 = 전체
export const JURISDICTIONS = ['전체', '도청', '제주시', '서귀포시']
export interface JurData {
  status: number[]
  refreeze: number
  refreezeTop: string
  missing: number
  missingTop: string
}
export const JUR_DATA: Record<string, JurData> = {
  도청: {
    status: [1, 2, 3, 8], refreeze: 3, refreezeTop: 'K-12 1100도로 · 10:40 재결빙 예상', missing: 3, missingTop: '5·16도로 교래 · 위험 발생 후 4h 미조치',
  },
  제주시: {
    status: [1, 1, 1, 5], refreeze: 1, refreezeTop: 'B-4 번영로 · 11:10 재결빙 예상', missing: 2, missingTop: '비자림로 송당 · 위험 발생 후 6h 미조치',
  },
  서귀포시: {
    status: [0, 0, 1, 3], refreeze: 1, refreezeTop: 'N-3 남조로 · 11:30 재결빙 예상', missing: 1, missingTop: '남조로 수망 · 위험 발생 후 2h 미조치',
  },
}
JUR_DATA.전체 = {
  status: [2, 3, 5, 16], refreeze: 5, refreezeTop: 'K-12 1100도로 · 10:40 재결빙 예상', missing: 6, missingTop: '5·16도로 교래 · 위험 발생 후 4h 미조치',
}
// /empty: 차량이 없으면 진행 중 0, 재결빙(AI)·작업 누락(차량 궤적) 알림 없음
if (NO_VEHICLE_DATA) Object.values(JUR_DATA).forEach((d) => Object.assign(d, { status: [d.status[0], d.status[1], 0, d.status[3]], refreeze: 0, refreezeTop: '', missing: 0, missingTop: '' }))

// 목업 값 생성용 고정 해시
const hash = (str: string) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7)

// 제설 차량 목록 (UI-001-04) — mapId 는 지도 위 차량 아이콘과 연결
export const VEHICLE_STATUS: Record<string, { label: string; tone: string; color: string }> = {
  // 배지 = component library Grade badge 모양. 제설 중은 Figma 노랑(working), 대기·종료는 라이브러리 vehicle · neutral
  // color = 차량 운행 현황 색 (현황 요약 점 · 지도 차량 아이콘 차체)
  working: { label: '제설 중', tone: 'working', color: '#ffb020' },
  standby: { label: '대기', tone: 'vehicle', color: '#3979ee' },
  done: { label: '종료', tone: 'neutral', color: '#9198a5' },
}

// 관할: 지방도(1100도로·5·16도로·평화로·번영로)는 도청, 차고지·노선 위치에 따라 제주시/서귀포시
const JEJU_CITY = ['노형', '애월', '한림', '조천']
const jurOf = (info: string) =>
  /1100도로|5·16도로|평화로|번영로/.test(info) ? '도청' : JEJU_CITY.some((k) => info.includes(k)) ? '제주시' : '서귀포시'
export interface Vehicle {
  type: string
  name: string
  info: string
  status: string
  battery: number
  jur: string
  mapId?: number
  plate?: string
  delayed?: boolean
}
type VehicleExtra = Partial<Pick<Vehicle, 'jur' | 'mapId' | 'plate' | 'delayed'>>
const v = (type: string, name: string, info: string, status: string, battery: number, extra: VehicleExtra = {}): Vehicle => ({ type, name, info, status, battery, jur: extra.jur ?? jurOf(info), ...extra })
const ALL_VEHICLES: Vehicle[] = [
  v('임차', '11호차', '평화로 · 32km/h', 'working', 100, { mapId: 3, plate: '제주 98사 1011' }),
  v('유니목', '9965', '1100도로 · 28km/h', 'working', 100, { mapId: 1 }),
  v('유니목', '0693', '5·16도로 · 24km/h', 'working', 92, { mapId: 2 }),
  v('덤프', '9108', '번영로 · 35km/h', 'working', 88, { mapId: 4 }),
  v('임차', '3호차', '평화로 · 30km/h', 'working', 76, { mapId: 10 }),
  v('다목적', '4337', '산록도로 · 22km/h', 'working', 64, { mapId: 6 }),
  v('임차', '7호차', '5·16도로 · 26km/h', 'working', 81, { mapId: 7 }),
  v('덤프', '9109', '산록도로 · 18km/h', 'working', 57, { mapId: 8 }),
  v('임차', '4호차', '번영로 · 3분 전 수신', 'working', 18, { mapId: 5, delayed: true }),
  v('유니목', '3666', '1100도로 · 20km/h', 'working', 66, { mapId: 9 }),
  v('임차', '10호차', '노형 차고지 · 42분', 'standby', 100),
  v('임차', '12호차', '노형 차고지 · 42분', 'standby', 81),
  v('임차', '13호차', '서귀포 차고지 · 1h', 'standby', 100),
  v('임차', '14호차', '서귀포 차고지 · 1h', 'standby', 100),
  v('임차', '2호차', '조천 차고지 · 25분', 'standby', 89),
  v('임차', '5호차', '조천 차고지 · 25분', 'standby', 100),
  v('임차', '6호차', '애월 차고지 · 18분', 'standby', 95),
  v('임차', '8호차', '애월 차고지 · 18분', 'standby', 100),
  v('임차', '9호차', '한림 차고지 · 10분', 'standby', 72),
  v('다목적', '4338', '노형 차고지 · 42분', 'standby', 100),
  v('덤프', '9110', '서귀포 차고지 · 1h', 'standby', 90),
  v('유니목', '2959', '07:10 종료 · 3h 20m', 'done', 100, { jur: '도청' }),
  v('유니목', '4600', '06:55 종료 · 2h 05m', 'done', 1),
  v('임차', '1호차', '06:40 종료 · 2h 50m', 'done', 1, { jur: '제주시' }),
  v('덤프', '9111', '07:30 종료 · 3h 10m', 'done', 45),
  v('다목적', '4339', '07:05 종료 · 1h 40m', 'done', 60, { jur: '제주시' }),
  v('유니목', '5120', '06:20 종료 · 2h 30m', 'done', 33),
  v('임차', '15호차', '07:45 종료 · 3h 05m', 'done', 70),
]

// 데이터 없음(/empty) 시연: 차량 단말 수신 데이터가 없는 상태 — 목록·지도·작업 지시 차량 선택이 모두 빈다
export const VEHICLES: Vehicle[] = NO_VEHICLE_DATA ? [] : ALL_VEHICLES

// 지도에는 제설 중인 차량만 표시한다 (VEHICLES_GEO id = mapId)
export const WORKING_MAP_IDS = new Set(VEHICLES.filter((x) => x.status === 'working' && x.mapId != null).map((x) => x.mapId!))

// 위험구간 목록 (GIS-003) — 읍면동 묶음 · 노면온도 순. 색 = 위험 유형(HAZARD_COLORS), 굵기 = 등급
export const HAZARD_GRADES = ['심각', '경계', '주의']
export const HAZARD_GRADE_STYLE: Record<string, { tone: string; text: string; bar: number }> = {
  // 배지 = component library Grade badge (심각 danger · 경계 warning · 주의 tone-yellow)
  심각: { tone: 'danger', text: '#d92332', bar: 7 },
  경계: { tone: 'warning', text: '#d97800', bar: 5 },
  주의: { tone: 'caution', text: '#8c6b00', bar: 3 },
}
export interface HazardRow {
  road: string
  dong: string
  type: string
  grade: string
  surface: number
  salt: number
  air: number
  sky: string
}
const row = (road: string, dong: string, type: string, grade: string, surface: number, salt: number, air: number, sky: string): HazardRow =>
  ({ road, dong, type, grade, surface, salt, air, sky })
// 읍면동 묶음: [이름, 관할, 행정동, 도로, 등급별 건수(심각·경계·주의)] — 연동·노형은 시안 값 그대로
const GROUPS: [name: string, jur: string, dongs: string[], roads: string[], counts: number[]][] = [
  ['연동·노형', '제주시', ['노형동', '연동'], [], [4, 4, 4]],
  ['아라·오라', '제주시', ['아라동', '오라동'], ['5·16도로', '아연로', '오라로', '아봉로', '첨단로', '오남로', '산천단남길', '고다시길', '연북로', '오도로', '월평로', '영평길', '아란13길', '오라남로'], [3, 5, 6]],
  ['중문·예래', '서귀포시', ['중문동', '예래동'], ['1100도로', '일주서로', '중문관광로', '천제연로', '예래로', '대포로', '중문상로', '색달로', '하예로', '상예로'], [3, 4, 3]],
  ['서귀포 동지역', '서귀포시', ['동홍동', '서홍동', '영천동', '효돈동', '대륜동'], ['516로', '중산간동로', '중앙로', '일주동로', '동홍로', '신서로', '효돈로', '서홍로', '토평로', '솜반천로', '하신상로', '태평로'], [2, 4, 6]],
  ['봉개', '제주시', ['봉개동'], ['번영로', '명림로', '봉개로', '용강로', '회천길', '봉개서길', '용강7길', '명도암길', '절물로', '번영로2길', '회천동길'], [2, 5, 4]],
  ['남원읍', '서귀포시', ['남원읍'], ['남조로', '일주동로', '태위로', '한남로', '신례로', '의귀로', '수망로', '위미중앙로'], [2, 3, 3]],
  ['일도·이도·삼도', '제주시', ['일도2동', '이도2동', '이도1동', '삼도1동'], ['연삼로', '동광로', '중앙로', '고마로', '서광로', '신산로', '남성로', '동문로', '광양9길', '삼성로', '일주동로', '관덕로', '서사로'], [1, 5, 7]],
  ['외도·이호·도두', '제주시', ['외도동', '이호동', '도두동'], ['일주서로', '우정로', '도령로', '이호서로', '도두봉길', '외도천로', '도공로', '이호일동길', '사수동길'], [1, 4, 4]],
  ['화북·삼양', '제주시', ['화북동', '삼양동'], ['일주동로', '화삼로', '삼봉로', '선사로', '도련로', '화북로', '삼화로', '원당로'], [1, 3, 4]],
  ['애월읍', '제주시', ['애월읍'], ['평화로', '애원로', '납읍로', '일주서로', '광령평화길', '하소로', '애조로'], [1, 3, 3]],
  ['조천읍', '제주시', ['조천읍'], ['번영로', '비자림로', '남조로', '교래로', '신북로', '함와로'], [1, 2, 3]],
  ['안덕면', '서귀포시', ['안덕면'], ['평화로', '산록남로', '일주서로', '화순로', '안덕로'], [1, 2, 2]],
]
const DESIGN_ROWS = [
  row('1100로', '노형동', '결빙', '심각', -3.9, 8, -4.9, '눈'),
  row('도령로', '노형동', '결빙', '심각', -2.8, 11, -5.3, '눈'),
  row('신대로', '연동', '적설', '심각', -2.8, 6, -3.7, '눈'),
  row('평화로', '노형동', '적설', '경계', -1.8, 17, -3.5, '눈'),
  row('노형로', '노형동', '결빙', '경계', -1.4, 18, -2.9, '흐림'),
  row('월랑로', '노형동', '적설', '주의', -0.7, 22, -1.8, '눈'),
  row('1100로', '연동', '결빙', '주의', -0.5, 27, -1.2, '흐림'),
  row('산록북로', '노형동', '적설', '주의', -0.3, 29, -0.8, '흐림'),
  row('연북로', '연동', '결빙', '심각', -2.3, 13, -3.8, '눈'),
  row('연삼로', '연동', '적설', '경계', -1.6, 16, -3.1, '흐림'),
  row('원노형로', '노형동', '결빙', '경계', -1.2, 19, -2.2, '흐림'),
  row('신광로', '연동', '적설', '주의', -0.9, 24, -1.5, '흐림'),
]
// 등급별 노면온도·제설제 잔량 범위 — 나머지 묶음은 이 범위 안에서 고정 값으로 만든다
const GRADE_RANGE: Record<string, number[]> = { 심각: [-3.9, -2.2, 6, 14], 경계: [-1.9, -1.1, 15, 20], 주의: [-0.9, -0.2, 21, 30] }
const TYPES = ['결빙', '적설']
export interface HazardGroup {
  name: string
  jur: string
  rows: (HazardRow & { id: string; jur: string })[]
}
// 구간 관할 — 지방도(1100도로·5·16도로·평화로·번영로)는 도청, 나머지는 묶음의 행정시
const ROAD_DOCHEONG = /^(1100로|1100도로|5·16도로|516로|평화로|번영로)$/
export type HazardItem = HazardGroup['rows'][number]
// /empty: AI 분석 결과가 없으면 위험구간 목록(= 적설·결빙 위험구간 레이어)도 빈다
export const HAZARD_LIST: HazardGroup[] = NO_VEHICLE_DATA ? [] : GROUPS.map(([name, jur, dongs, roads, counts], gi) => {
  let n = 0
  const rows = gi === 0
    ? DESIGN_ROWS
    : HAZARD_GRADES.flatMap((grade, k) =>
        Array.from({ length: counts[k] }, (_, i) => {
          const h = hash(`${name}${grade}${i}`)
          const [t0, t1, s0, s1] = GRADE_RANGE[grade]
          const surface = +(t0 + ((t1 - t0) * (i + 0.5)) / counts[k]).toFixed(1)
          const air = +(surface - 0.4 - (h % 12) / 10).toFixed(1)
          n += 1
          return row(roads[(n - 1) % roads.length], dongs[(n - 1) % dongs.length], TYPES[h % 3], grade, surface, s0 + (h % (s1 - s0)), air, h % 2 ? '눈' : '흐림')
        }),
      )
  return { name, jur, rows: rows.map((r, i) => ({ ...r, id: `${gi}-${i}`, jur: ROAD_DOCHEONG.test(r.road) ? '도청' : jur })) }
})
