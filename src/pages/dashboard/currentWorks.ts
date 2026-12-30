import type { AddOrderStatus } from './AddOrder'
import type { EventCode } from './WorkTimeline'

// 진행 중인 작업 (목업) — 제설 중인 차량마다 다른 상황을 둔다. 시각은 오늘 0시부터의 초, 전날이면 음수.
// 9965 지시 후 막 시작 · 3호차 지시 없이 방금 시작(기록 없음) · 7호차 오래 작업(지시·이벤트 많음) · 4호차 전날 밤부터 · 3666 지시 없이 몇 시간째 · 9112 종료 기록 없이 하루 넘음(종료 확인 필요)
const TODAY = '2026-11-04' // 목업 기준일 (작업 이력의 최근 일자)
const t = (h: number, m: number, s = 0) => h * 3600 + m * 60 + s
const DAY = 86400
export const NOW = t(14, 52)

export interface CurrentWorkInfo {
  order: number | null // 작업 지시 시각, 지시 없이 단말기를 켜고 시작했으면 null
  start: number // 제설 시작
  km: number
  memo?: string // 최초 지시의 전달 메모
  events: { code: EventCode; at: number; km: number; text: string }[] // 오래된 순
  orders: { at: number; text: string; status: AddOrderStatus }[] // 작업 중 보낸 지시, 오래된 순
}

const WORKS: Record<string, CurrentWorkInfo> = {
  '9965': {
    order: t(14, 20, 8), start: t(14, 32, 5), km: 2.1, memo: '노면 결빙 구간이 많습니다. 제설제 살포 병행 바랍니다.',
    events: [
      { code: 'ICE', at: t(14, 36, 12), km: 0.8, text: '그늘 구간 노면 결빙' },
      { code: 'PTH', at: t(14, 44, 51), km: 1.6, text: '1차로 지름 약 40cm' },
      { code: 'ROCK', at: t(14, 47, 20), km: 2.0, text: '갓길 낙석, 통행 지장 없음' },
    ],
    orders: [
      { at: t(14, 41, 30), text: '교차로 진입부 제설제 추가 살포 바랍니다.', status: '미확인' },
      { at: t(14, 50, 2), text: '재결빙 주의, 감속 운행 바랍니다.', status: '전송중' },
    ],
  },
  '3호차': { order: null, start: t(14, 48, 25), km: 0.3, events: [], orders: [] },
  '7호차': {
    order: t(9, 5, 12), start: t(9, 11, 40), km: 36.9, memo: '오르막 구간부터 작업 바랍니다.',
    events: [
      { code: 'ICE', at: t(9, 58, 14), km: 5.2, text: '교량 위 노면 결빙' },
      { code: 'ETC', at: t(11, 26, 40), km: 14.8, text: '갓길 정차 차량으로 1차로만 작업' },
      { code: 'PTH', at: t(12, 47, 5), km: 23.4, text: '2차로 지름 약 25cm' },
      { code: 'ICE', at: t(13, 9, 31), km: 25.9, text: '터널 출구 노면 결빙' },
    ],
    orders: [
      { at: t(10, 14, 20), text: '갓길 정차 차량 주의, 서행 작업 바랍니다.', status: '확인' },
      { at: t(11, 40, 8), text: '교차로 진입부 제설제 추가 살포 바랍니다.', status: '확인' },
      { at: t(13, 22, 45), text: '터널 출구 결빙 구간 다시 살포 바랍니다.', status: '확인' },
      { at: t(14, 31, 16), text: '작업 종료 후 노면 상태 사진 전송 바랍니다.', status: '미확인' },
    ],
  },
  '4호차': {
    order: t(21, 40, 15) - DAY, start: t(22, 3, 30) - DAY, km: 108.5, memo: '',
    events: [
      { code: 'ICE', at: t(23, 52, 9) - DAY, km: 11.7, text: '그늘 구간 노면 결빙' },
      { code: 'ROCK', at: t(6, 18, 33), km: 53.2, text: '갓길 낙석, 통행 지장 없음' },
    ],
    orders: [{ at: t(5, 30, 10), text: '출근 시간 전 교차로 구간 우선 작업 바랍니다.', status: '확인' }],
  },
  '3666': {
    order: null, start: t(11, 41, 20), km: 20.8,
    events: [{ code: 'PTH', at: t(12, 55, 48), km: 8.1, text: '1차로 지름 약 30cm' }],
    orders: [{ at: t(14, 50, 2), text: '재결빙 주의, 감속 운행 바랍니다.', status: '전송중' }],
  },
  '9112': {
    order: null, start: t(11, 37, 22) - DAY, km: 18.6,
    events: [{ code: 'ICE', at: t(12, 48, 30) - DAY, km: 7.9, text: '그늘 구간 노면 결빙' }],
    orders: [],
  },
}
const NONE: CurrentWorkInfo = { order: null, start: NOW, km: 0, events: [], orders: [] }
export const workInfo = (name: string) => WORKS[name] ?? NONE
// 제설 시작 후 24시간이 지나도 종료 기록이 없으면 「종료 확인 필요」 (12/30 확정)
const OVERDUE = 24 * 3600
export const needsEndCheck = (v: { name: string; status: string }) => v.status === 'working' && NOW - workInfo(v.name).start >= OVERDUE

const two = (n: number) => String(n).padStart(2, '0')
// 오늘이 아니면 「11.03」, 오늘이면 빈 값
const dayOf = (sec: number) => {
  const d = new Date(`${TODAY}T00:00:00`)
  d.setDate(d.getDate() + Math.floor(sec / DAY))
  return { key: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, label: sec < 0 ? `${two(d.getMonth() + 1)}.${two(d.getDate())} ` : '' }
}
export const hms = (sec: number, withSec = false) => {
  const s = ((Math.round(sec) % DAY) + DAY) % DAY
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}${withSec ? ':' + two(s % 60) : ''}`
}
// 시각 표기 — 시작한 날이 오늘이 아니면 날짜를 붙인다 (「11.03 22:03」)
export const clock = (sec: number, withSec = false) => dayOf(sec).label + hms(sec, withSec)
export const sameDay = (a: number, b: number) => dayOf(a).key === dayOf(b).key
// 작업 이력과 시각을 비교할 때 — '2026-11-03 22:03'
export const stamp = (sec: number) => `${dayOf(sec).key} ${hms(sec)}`
