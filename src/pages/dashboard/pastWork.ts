import { ADD_ORDER_TONE } from './AddOrder'
import { EVENT_LABEL } from './WorkTimeline'
import type { EventCode } from './WorkTimeline'
import type { Item } from './WorkLog'
import type { Clip } from './workVideoStore'
import { clipPathOnRoad, pointAlong, subPath } from '../../data/geo'
import type { LonLat } from '../../data/geo'

// 작업 이력에서 고른 작업 — 지도에 작업 경로 · 시작 · 종료 · 이벤트 신고 지점을 표시한다
export interface WorkView {
  key: string
  path: LonLat[]
  snow: boolean // 제설 작업(완료) · 이동만 한 운행
  start: { at: string; label: string }
  end: { at: string; label: string }
  marks: { id: string; code: EventCode; at: string; pos: LonLat }[]
  clips: { id: number; at: string; path: LonLat[] }[] // 녹화 영상 촬영 구간 (작업 경로 안)
  onPlay: (id: number) => void // 지도에서 영상 구간을 누르면 재생
}
export type OnWorkView = (v: WorkView | null, key: string) => void

// 작업 이력 > 펼침 > 작업 진행 (목업) — 지난 작업 한 건에서 일어난 일을 시간순으로 만든다.
// 지시 / 자체 출동, 이벤트 신고 0~2건, 지시 추가 0~1건(지시 작업만), 녹화 영상(저장된 것), 제설 종료
// 운영에서는 작업이 끝난 뒤에도 진행 중 기록(단말 이벤트·지시 추가·영상)을 작업에 보관해 그대로 보여 준다

export interface PastWork { id: number; from: string; to: string; sec: number; road: string; state: string }
const CODES: EventCode[] = ['ICE', 'PTH', 'ROCK', 'ETC']
const NOTES: Record<EventCode, string> = { ICE: '그늘 구간 노면 결빙', PTH: '1차로 지름 약 30cm', ROCK: '갓길 낙석, 통행 지장 없음', ETC: '갓길 정차 차량' }
const ADD_TEXT = ['교차로 진입부 제설제 추가 살포 바랍니다.', '재결빙 주의 구간 감속 운행 바랍니다.']

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
const fmt = (sec: number) => {
  const t = ((sec % 86400) + 86400) % 86400
  return `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}
const dur = (sec: number) => `${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초`

export function pastWorkLog(seed: number, w: PastWork, clips: Clip[], onPlay: (id: number) => void) {
  const snow = w.state !== '이동'
  const ordered = snow && (w.id + seed) % 3 !== 1 // 지시 작업 / 자체 출동
  const start = toMin(w.from) * 60 + 2
  const end = start + w.sec
  const km = Math.max(1, Math.round((w.sec / 60) * 1.2) / 10) // 평균 약 7km/h (목업)
  const items: Item[] = []
  const marks: { id: string; code: EventCode; at: string; t: number }[] = []
  if (ordered) {
    const wait = 300 + ((w.id * 97 + seed) % 420)
    items.push({ id: 'order', kind: 'base', at: fmt(start - wait), sort: start - wait, title: '작업 지시', note: '관제 → 작업자 김제설' })
    items.push({ id: 'start', kind: 'base', at: fmt(start), sort: start, title: '제설 시작', note: `출동 대기 ${dur(wait)}` })
  } else {
    items.push({ id: 'start', kind: 'base', at: fmt(start), sort: start, title: snow ? '제설 시작 · 자체 출동' : '운행 시작', note: snow ? '지시 없이 작업자가 시작' : '제설 없이 이동' })
  }
  const nEv = snow ? (w.id + seed) % 3 : 0
  for (let k = 0; k < nEv; k++) {
    const code = CODES[(w.id + seed + k * 2) % CODES.length]
    const at = start + Math.round(w.sec * (0.22 + k * 0.45))
    marks.push({ id: `e${k}`, code, at: fmt(at).slice(0, 5), t: 0.22 + k * 0.45 })
    items.push({ id: `e${k}`, kind: 'event', at: fmt(at), sort: at, tag: { label: code, cls: `ev-${code}` }, title: `${EVENT_LABEL[code]} 신고`, note: `${(km * (0.22 + k * 0.45)).toFixed(1)}km 지점 · ${NOTES[code]}` })
  }
  if (ordered && (w.id + seed) % 2 === 0) {
    const at = start + Math.round(w.sec * 0.55)
    items.push({ id: 'add', kind: 'order', at: fmt(at), sort: at, tag: { label: '지시 추가', cls: 'ev-order' }, title: ADD_TEXT[(w.id + seed) % ADD_TEXT.length], status: { label: '확인', tone: ADD_ORDER_TONE['확인'] } })
  }
  for (const c of clips) {
    const at = toMin(c.at) * 60
    items.push({ id: `v${c.id}`, kind: 'video', at: fmt(at), sort: at + 0.5, tag: { label: '영상', cls: 'ev-video' }, title: '작업 영상 녹화', action: { label: '재생 ›', onClick: () => onPlay(c.id) } })
  }
  items.push({ id: 'end', kind: 'end', at: fmt(end), sort: end, title: snow ? '제설 종료' : '운행 종료', note: `작업 시간 ${dur(w.sec)} · ${km.toFixed(1)}km` })
  items.sort((a, b) => a.sort - b.sort)
  return {
    items,
    km,
    marks,
    ordered,
    snow,
    startSec: start,
    sec: w.sec,
    startAt: fmt(start).slice(0, 5),
    endAt: fmt(end).slice(0, 5),
    summary: [ordered ? '지시' : snow ? '자체 출동' : '이동', `${km.toFixed(1)}km`, `이벤트 신고 ${nEv}`, ...(items.some((i) => i.id === 'add') ? ['지시 추가 1'] : []), `영상 ${clips.length}`],
  }
}

// 지난 작업의 경로 (목업) — 노선 위 seed 지점에서 작업 거리만큼. 이벤트는 거리 비율(t)로 경로 위에 놓는다
export function workView(key: string, road: string, seed: number, log: ReturnType<typeof pastWorkLog>, clips: Clip[], onPlay: (id: number) => void): WorkView | null {
  const path = clipPathOnRoad(road, seed, log.km)
  if (path.length < 2) return null
  return {
    key,
    path,
    snow: log.snow,
    start: { at: log.startAt, label: log.snow ? (log.ordered ? '제설 시작' : '제설 시작 · 자체') : '운행 시작' },
    end: { at: log.endAt, label: log.snow ? '제설 종료' : '운행 종료' },
    marks: log.marks.map((m) => ({ id: m.id, code: m.code, at: m.at, pos: pointAlong(path, m.t) })),
    // 녹화 시각이 작업 시간의 어디쯤인지로 경로 위 약 0.6km 구간을 잡는다 — 재생할 때 지도 강조도 이 구간
    clips: clips.map((c) => {
      const len = Math.min(0.5, 0.6 / log.km)
      const t0 = Math.max(0, Math.min(1 - len, (toMin(c.at) * 60 - log.startSec) / log.sec))
      return { id: c.id, at: c.at, path: subPath(path, t0, t0 + len) }
    }),
    onPlay,
  }
}
