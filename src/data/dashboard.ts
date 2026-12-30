// UI-001 통합 관제 대시보드 목업 데이터
import { NO_VEHICLE_DATA } from './demo'

export const SNOW_STATUS_KEYS = [
  { key: '미작업', color: '#8e96a3' }, // 지도 기본망(상태 없는 노선)과 같은 회색
  { key: '제설 필요', color: '#df7300' },
  { key: '진행 중', color: '#ffb020' },
  { key: '완료', color: '#169c55' },
]

// 행정시(관할)별 종합 현황 — 도청·제주시·서귀포시 합계 = 전체
export const JURISDICTIONS = ['전체', '도청', '제주시', '서귀포시']
export interface JurData {
  status: number[] // 미작업 · 제설 필요 · 진행 중 · 완료 (위험 알림 카드는 알림 목록으로 계산 → data/warnings.ts)
}
export const JUR_DATA: Record<string, JurData> = {
  도청: {
    status: [1, 2, 3, 8],
  },
  제주시: {
    status: [1, 1, 1, 5],
  },
  서귀포시: {
    status: [0, 0, 1, 3],
  },
}
JUR_DATA.전체 = {
  status: [2, 3, 5, 16],
}
// /empty: 차량이 없으면 진행 중 0, 재결빙(AI)·작업 누락(차량 궤적) 알림 없음
if (NO_VEHICLE_DATA) Object.values(JUR_DATA).forEach((d) => Object.assign(d, { status: [d.status[0], d.status[1], 0, d.status[3]] }))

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
  jur: string
  mapId?: number
  plate?: string
  delayed?: boolean
  phone?: string // 차량 단말 전화번호 (하드웨어구성.xlsx 「차량 및 단말기」)
  sensor?: boolean // 노면상태 탐지 센서(IP-MRSS2E) · 염분센서(IP-500-13) 부착 차량
}
type VehicleExtra = Partial<Pick<Vehicle, 'jur' | 'mapId' | 'plate' | 'delayed' | 'phone'>>
// 차량 단말 연계 항목: 위치(노선)·상태·수신 시각 — 배터리·속도는 연계되지 않아 두지 않는다
const v = (type: string, name: string, info: string, status: string, extra: VehicleExtra = {}): Vehicle => ({ type, name, info, status, jur: extra.jur ?? jurOf(info), ...extra })
// 노면·염분 센서 부착 예정 차량 (하드웨어구성.xlsx, 12/15) — 유니목 0693 · 1540 · 3666
const SENSOR_VEHICLES = new Set(['유니목 0693', '유니목 1540', '유니목 3666'])
// 차량 목록 = 하드웨어구성.xlsx 「차량 및 단말기」 시트 (12/15) 중 '사용' 27대 (유니목 1540_25 '사용안함' 제외)
//   차종·명칭·단말 전화번호는 시트 그대로. 위치·상태는 목업 (제설 중 6 · 대기 17 · 종료 4) — 제설 중은 '진행중' 구간을 달리는 차량 5대와 종료 기록이 없는 9112
//   시트의 유니목 '693'은 앞자리 0이 빠진 값으로 보고 '0693'으로 둔다
const ALL_VEHICLES: Vehicle[] = [
  v('유니목', '9965', '1100도로', 'working', { mapId: 1, phone: '821027053676' }),
  v('임차', '3호차', '평화로', 'working', { mapId: 10, phone: '821027054133' }),
  v('임차', '7호차', '5·16도로', 'working', { mapId: 7, phone: '821027053947' }),
  v('임차', '4호차', '번영로 · 3분 전 수신', 'working', { mapId: 5, delayed: true, phone: '821027054144' }),
  v('유니목', '3666', '1100도로', 'working', { mapId: 9, phone: '821027053791' }),
  v('덤프', '9112', '서귀포 차고지', 'working', { phone: '821027052616' }), // 차고지에 있지만 종료 기록이 없어 제설 중으로 남은 차량 — 지도 아이콘 없음
  v('임차', '11호차', '애월 차고지 · 18분', 'standby', { jur: '도청', plate: '제주 98사 1011', phone: '821027053982' }),
  v('유니목', '0693', '노형 차고지 · 42분', 'standby', { jur: '도청', phone: '821027053744' }),
  v('덤프', '9108', '조천 차고지 · 25분', 'standby', { jur: '도청', phone: '821027053852' }),
  v('다목적', '4337', '서귀포 차고지 · 1h', 'standby', { phone: '821027053850' }),
  v('임차', '10호차', '노형 차고지 · 42분', 'standby', { phone: '821027053978' }),
  v('임차', '12호차', '노형 차고지 · 42분', 'standby', { phone: '821027054034' }),
  v('임차', '13호차', '서귀포 차고지 · 1h', 'standby', { phone: '821027054039' }),
  v('임차', '14호차', '서귀포 차고지 · 1h', 'standby', { phone: '821027054046' }),
  v('임차', '2호차', '조천 차고지 · 25분', 'standby', { phone: '821027054089' }),
  v('임차', '5호차', '조천 차고지 · 25분', 'standby', { phone: '821027054163' }),
  v('임차', '6호차', '애월 차고지 · 18분', 'standby', { phone: '821027054176' }),
  v('임차', '8호차', '애월 차고지 · 18분', 'standby', { phone: '821027053964' }),
  v('임차', '9호차', '한림 차고지 · 10분', 'standby', { phone: '821027053968' }),
  v('유니목', '1540', '노형 차고지 · 42분', 'standby', { phone: '821027053886' }),
  v('덤프', '9110', '서귀포 차고지 · 1h', 'standby', { phone: '821027053898' }),
  v('덤프', '9115', '조천 차고지 · 25분', 'standby', { phone: '821027052794' }),
  v('덤프', '9116', '한림 차고지 · 10분', 'standby', { phone: '821027054066' }),
  v('유니목', '2959', '07:10 종료 · 3h 20m', 'done', { jur: '도청', phone: '821027053701' }),
  v('유니목', '4600', '06:55 종료 · 2h 05m', 'done', { phone: '821027053793' }),
  v('임차', '1호차', '06:40 종료 · 2h 50m', 'done', { jur: '제주시', phone: '821027054091' }),
  v('덤프', '9114', '07:30 종료 · 3h 10m', 'done', { phone: '821027052638' }),
]

ALL_VEHICLES.forEach((x) => { if (SENSOR_VEHICLES.has(`${x.type} ${x.name}`)) x.sensor = true })
export const VEHICLES: Vehicle[] = NO_VEHICLE_DATA ? [] : ALL_VEHICLES

// 지도에는 제설 중인 차량만 표시한다 (VEHICLES_GEO id = mapId)
export const WORKING_MAP_IDS = new Set(VEHICLES.filter((x) => x.status === 'working' && x.mapId != null).map((x) => x.mapId!))

// 위험구간 목록 (GIS-003) — 읍면동 묶음 · 노면온도 순. 색 = 제설 대응등급(line), 굵기는 등급과 무관하게 같다
// (v1.7: 적설·결빙 구분(예측요소)은 판단 데이터가 없어 삭제하고 대응등급으로 통합)
export const HAZARD_GRADES = ['심각', '경계', '주의']
export const HAZARD_GRADE_STYLE: Record<string, { tone: string; text: string; line: string }> = {
  // 배지 = component library Grade badge (심각 danger · 경계 warning · 주의 tone-yellow)
  // line = 디자인 라이브러리 risk-severe · risk-alert · risk-caution (지도 선 · 목록 스와치 · 범례)
  심각: { tone: 'danger', text: '#d92332', line: '#dc2638' },
  경계: { tone: 'warning', text: '#d97800', line: '#df7300' },
  주의: { tone: 'caution', text: '#8c6b00', line: '#ffb020' },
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
  snow: boolean // 노면센서 눈 감지 (obsrvn.roadSttsCd = 6) — 목업은 기상 「눈」 구간을 눈 감지로 둔다
}
const row = (road: string, dong: string, type: string, grade: string, surface: number, salt: number, air: number, sky: string): HazardRow =>
  ({ road, dong, type, grade, surface, salt, air, sky, snow: sky === '눈' })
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
