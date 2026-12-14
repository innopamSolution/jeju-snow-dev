// 기상청 초단기예보 · 기상특보 — 좌측 메뉴 기상 위젯 목업 데이터
//   초단기예보(getUltraSrtFcst): 발표 매시 30분, 이후 6시간 · 5km 격자
//     T1H 기온(℃) · UUU 동서바람성분(m/s) · VVV 남북바람성분(m/s) · VEC 풍향(deg) · WSD 풍속(m/s)
//     SKY 하늘상태(1 맑음 · 3 구름많음 · 4 흐림) · PTY 강수형태(0 없음 · 1 비 · 2 비/눈 · 3 눈 · 5 빗방울 · 6 빗방울눈날림 · 7 눈날림)
//     LGT 낙뢰(0 없음) · RN1 1시간 강수량(mm, 범주 문자열) · REH 습도(%) · POP 강수확률(%, 2026.6.23 12KST 이후 제공)
//   기상특보: REG_ID 특보구역코드 · REG_KO 구역명 · WRN 종류 · LVL 수준 · CMD 명령 · TM_FC 발표시각 · TM_EF 발효시각
// 값은 목업이다. 격자 좌표·특보 구역코드는 연계 확정 시 교체한다.
import { A } from '../assets'

export interface UltraFcst {
  fcstTime: string // HHmm
  T1H: number
  UUU: number
  VVV: number
  VEC: number
  WSD: number
  SKY: 1 | 3 | 4
  PTY: 0 | 1 | 2 | 3 | 5 | 6 | 7
  LGT: number
  RN1: string // '강수없음' | '1.0mm 미만' | '1.5' ...
  REH: number
  POP?: number
}

export interface KmaWarning {
  REG_ID: string
  REG_KO: string
  WRN: string // S 대설 · W 강풍 · C 한파 · R 호우 · V 풍랑 · D 건조 · F 안개 …
  LVL: 1 | 2 | 3 // 1 예비특보 · 2 주의보 · 3 경보
  CMD: number // 1 발표 · 2 대치 · 3 해제 · 4 대치해제 · 5 연장 · 6 변경 · 7 변경해제
  TM_FC: string // yyyyMMddHHmm
  TM_EF: string
}

// 위젯 기준 시각 (목업 시계)
export const WX_NOW = '202612141740'
export const WX_BASE = { date: '20261214', time: '1730' } // 초단기예보 발표

// 지점 = 초단기예보 격자 대표점 · 해당 특보구역
//   시안: 산지 = 특보 + 초단기예보 눈 / 제주시 = 초단기예보 눈만 / 서귀포 = 이슈 없음
export interface WxSpot {
  key: string
  label: string
  grid: string // nx,ny
  reg: string // 특보구역코드
  now: UltraFcst // 초단기실황 (17:00 관측)
  fcst: UltraFcst[]
}

const f = (t: string, T1H: number, VEC: number, WSD: number, SKY: UltraFcst['SKY'], PTY: UltraFcst['PTY'], RN1: string, REH: number, POP: number, LGT = 0): UltraFcst => {
  const r = (VEC * Math.PI) / 180
  return { fcstTime: t, T1H, VEC, WSD, UUU: +(-WSD * Math.sin(r)).toFixed(1), VVV: +(-WSD * Math.cos(r)).toFixed(1), SKY, PTY, LGT, RN1, REH, POP }
}

export const WX_SPOTS: WxSpot[] = [
  {
    key: 'mt', label: '산지', grid: '53,35', reg: 'L1013000',
    now: f('1700', -2.1, 320, 7.4, 4, 7, '1.0mm 미만', 91, 70),
    fcst: [
      f('1800', -2.6, 320, 8.1, 4, 3, '1.0mm 미만', 93, 80),
      f('1900', -3.2, 315, 8.8, 4, 3, '1.6', 95, 90),
      f('2000', -3.8, 315, 9.4, 4, 3, '2.4', 96, 90),
      f('2100', -4.1, 310, 9.0, 4, 3, '2.1', 96, 90, 1),
      f('2200', -4.5, 310, 8.2, 4, 3, '1.2', 95, 80),
      f('2300', -4.8, 305, 7.6, 4, 7, '1.0mm 미만', 93, 70),
    ],
  },
  {
    key: 'north', label: '제주시', grid: '53,38', reg: 'L1013100',
    now: f('1700', 1.8, 330, 5.2, 4, 0, '강수없음', 78, 30),
    fcst: [
      f('1800', 1.4, 330, 5.6, 4, 0, '강수없음', 80, 40),
      f('1900', 0.9, 325, 6.1, 4, 6, '1.0mm 미만', 84, 60),
      f('2000', 0.4, 320, 6.4, 4, 2, '1.0mm 미만', 87, 70),
      f('2100', -0.2, 320, 6.2, 4, 3, '1.0mm 미만', 89, 70),
      f('2200', -0.6, 315, 5.8, 4, 7, '1.0mm 미만', 88, 60),
      f('2300', -0.9, 315, 5.1, 3, 0, '강수없음', 85, 30),
    ],
  },
  {
    key: 'south', label: '서귀포', grid: '52,33', reg: 'L1013200',
    now: f('1700', 6.4, 340, 3.6, 3, 0, '강수없음', 62, 10),
    fcst: [
      f('1800', 6.0, 340, 3.8, 3, 0, '강수없음', 64, 10),
      f('1900', 5.6, 335, 3.9, 3, 0, '강수없음', 66, 10),
      f('2000', 5.2, 330, 3.7, 1, 0, '강수없음', 67, 0),
      f('2100', 4.9, 330, 3.4, 1, 0, '강수없음', 68, 0),
      f('2200', 4.6, 325, 3.1, 1, 0, '강수없음', 69, 0),
      f('2300', 4.4, 325, 2.9, 1, 0, '강수없음', 70, 0),
    ],
  },
]

// 기상특보 (발효 중 + 발효 예정) — 시안: 산지만 특보, 제주시·서귀포 없음
export const WX_WARNINGS: KmaWarning[] = [
  { REG_ID: 'L1013000', REG_KO: '제주도산지', WRN: 'S', LVL: 2, CMD: 1, TM_FC: '202612141730', TM_EF: '202612141800' },
  { REG_ID: 'L1013000', REG_KO: '제주도산지', WRN: 'W', LVL: 2, CMD: 1, TM_FC: '202612141100', TM_EF: '202612141400' },
]

// ── 코드 풀이 ─────────────────────────────
export const WRN_NAME: Record<string, string> = { S: '대설', W: '강풍', C: '한파', R: '호우', V: '풍랑', D: '건조', F: '안개', O: '해일', T: '태풍', Y: '황사', H: '폭염' }
export const LVL_NAME: Record<number, string> = { 1: '예비특보', 2: '주의보', 3: '경보' }
export const CMD_NAME: Record<number, string> = { 1: '발표', 2: '대치', 3: '해제', 4: '대치해제', 5: '연장', 6: '변경', 7: '변경해제' }
// 제설과 직결되는 특보 — 목록에서 먼저 보이고 강조한다
export const SNOW_WRN = new Set(['S', 'C', 'W'])
const WRN_RANK: Record<string, number> = { S: 0, C: 1, W: 2 }

export const warnTitle = (w: KmaWarning) => (w.LVL === 1 ? `${WRN_NAME[w.WRN] ?? w.WRN} 예비특보` : `${WRN_NAME[w.WRN] ?? w.WRN}${LVL_NAME[w.LVL]}`)
export const hhmm = (tm: string) => `${tm.slice(8, 10)}:${tm.slice(10, 12)}`
const toMin = (tm: string) => Date.UTC(+tm.slice(0, 4), +tm.slice(4, 6) - 1, +tm.slice(6, 8), +tm.slice(8, 10), +tm.slice(10, 12)) / 60000
// 발효 상태: 발효 중 / N분 후 발효
export const warnState = (w: KmaWarning, now = WX_NOW) => {
  const d = toMin(w.TM_EF) - toMin(now)
  if (d <= 0) return { active: true, text: '발효 중' }
  return { active: false, text: d < 60 ? `${d}분 후 발효` : `${Math.floor(d / 60)}시간 ${d % 60 ? `${d % 60}분 ` : ''}후 발효` }
}
export const sortWarnings = (list: KmaWarning[]) =>
  [...list].filter((w) => w.CMD !== 3 && w.CMD !== 4).sort((a, b) => b.LVL - a.LVL || (WRN_RANK[a.WRN] ?? 9) - (WRN_RANK[b.WRN] ?? 9))

export const PTY_NAME: Record<number, string> = { 0: '', 1: '비', 2: '비/눈', 3: '눈', 5: '빗방울', 6: '빗방울눈날림', 7: '눈날림' }
export const SKY_NAME: Record<number, string> = { 1: '맑음', 3: '구름많음', 4: '흐림' }
export const skyText = (x: UltraFcst) => (x.PTY ? PTY_NAME[x.PTY] : SKY_NAME[x.SKY])
export const isSnowy = (x: UltraFcst) => [2, 3, 6, 7].includes(x.PTY)
export const skyIcon = (x: UltraFcst) => (x.PTY === 3 || x.PTY === 7 ? A.wxSnow : x.PTY ? A.wxRainSnow : x.SKY === 4 ? A.wxCloud : A.wxSunCloud)
const DIR16 = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서']
export const vecName = (deg: number) => DIR16[Math.floor(((deg + 11.25) % 360) / 22.5)]
export const rn1Text = (r: string) => (r === '강수없음' ? '-' : r === '1.0mm 미만' ? '~1' : r)

