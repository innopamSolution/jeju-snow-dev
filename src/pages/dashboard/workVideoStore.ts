import { useSyncExternalStore } from 'react'
import { clipPathOnRoad } from '../../data/geo'
import { vehicleTrail } from '../../data/vehicleMotion'
import type { LonLat } from '../../data/geo'
import type { Vehicle } from '../../data/dashboard'
import snowplow01 from '../../assets/video/snowplow-01.mp4'
import snowplow01Poster from '../../assets/video/snowplow-01.jpg'
import snowplow02 from '../../assets/video/snowplow-02.mp4'
import snowplow02Poster from '../../assets/video/snowplow-02.jpg'

// 작업 영상 (목업) — 진행 중인 작업에서 [작업 영상 호출]로 차량 단말의 영상을 받아 작업에 저장한다.
// · 수신은 오래 걸리거나 실패할 수 있다 → 받는 동안에는 추가 요청 불가, [수신 중지]로 취소
// · 수신에 성공한 영상만 작업에 저장(최신순), 호출하지 않으면 0건
// · 패널·탭을 옮겨도 수신이 이어지도록 상태와 타이머를 모듈에 둔다 (새로고침하면 초기화)

export const CLIP_SEC = 60
export interface ClipVideo {
  src: string
  poster: string // 영상을 불러오는 동안 보이는 첫 장면
}
// 작업 영상 (목업) — 제설차 전방 영상 2종을 진행 중인 작업·작업 이력이 번갈아 함께 쓴다. 길이는 CLIP_SEC(60초)에 맞춰 둔 파일
// 파일은 재생을 시도할 때만 불러온다 (VideoPlayer)
const CLIP_VIDEOS: ClipVideo[] = [
  { src: snowplow01, poster: snowplow01Poster },
  { src: snowplow02, poster: snowplow02Poster },
]
export interface Clip {
  id: number
  at: string // 녹화 시각 HH:MM
  path: LonLat[] // 촬영 구간 (지도 표시용)
  video?: ClipVideo // 없으면 플레이어는 화면 그라데이션만 보여 준다
}
export type ClipReq = 'loading' | 'fail' | null
interface CurrentWork {
  clips: Clip[]
  req: ClipReq
  fresh: number | null // 방금 받은 영상 — 자동 재생
}
interface Db {
  cur: Record<string, CurrentWork> // 차량별 진행 중인 작업
  hist: Record<string, Clip[]> // `${차량}#${작업 id}` → 지난 작업 영상 (삭제한 경우만 기록)
  float: string | null // 지도 위 미니 플레이어를 연 목록 (한 번에 하나)
}

// 목업: 차량마다 받은 작업 영상 수를 다르게 둔다 (3호차·4호차는 0건)
const seed = (road: string, base: number, ats: [string, number][]): Clip[] => ats.map(([at, k], i) => ({ id: base - i, at, path: clipPathOnRoad(road, k), video: CLIP_VIDEOS[(i + 1) % CLIP_VIDEOS.length] }))
const SEED: Record<string, Clip[]> = {
  '9965': seed('1100도로', 1002, [['14:46', 12], ['14:41', 7]]),
  '7호차': seed('5·16도로', 1013, [['14:05', 15], ['12:15', 9], ['10:02', 4]]),
  '3666': seed('1100도로', 1021, [['13:20', 18]]),
}
let db: Db = { cur: Object.fromEntries(Object.entries(SEED).map(([name, clips]) => [name, { clips, req: null, fresh: null }])), hist: {}, float: null }
const listeners = new Set<() => void>()
const commit = (next: Db) => {
  db = next
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const useWorkVideo = () => useSyncExternalStore(subscribe, () => db, () => db)

const EMPTY: CurrentWork = { clips: [], req: null, fresh: null }
export const currentWork = (d: Db, name: string) => d.cur[name] ?? EMPTY
const patchCur = (name: string, p: Partial<CurrentWork>) => commit({ ...db, cur: { ...db.cur, [name]: { ...currentWork(db, name), ...p } } })

// 미니 플레이어 열기·닫기 — 다른 목록에서 열면 앞의 것은 닫힌다
export const openFloat = (scope: string) => commit({ ...db, float: scope })
export const closeFloat = (scope: string) => db.float === scope && commit({ ...db, float: null })

let seq = 0
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

// [작업 영상 호출] — 목업: 4~7초 뒤 25% 확률로 실패, 나머지는 저장 후 자동 재생
export function requestClip(vehicle: Vehicle) {
  const name = vehicle.name
  if (currentWork(db, name).req === 'loading') return // 받는 동안에는 추가 요청 불가
  patchCur(name, { req: 'loading', fresh: null })
  timers.set(
    name,
    setTimeout(() => {
      timers.delete(name)
      if (Math.random() < 0.25) return patchCur(name, { req: 'fail' })
      const { clips } = currentWork(db, name)
      // 촬영 구간 = 영상을 받은 때 차량이 방금 지나온 약 0.6km
      const path = vehicle.mapId != null ? vehicleTrail(vehicle.mapId, 0.6) : []
      const id = ++seq
      const clip: Clip = { id, at: hhmm(14 * 60 + 52), path, video: CLIP_VIDEOS[(id - 1) % CLIP_VIDEOS.length] }
      patchCur(name, { clips: [clip, ...clips], req: null, fresh: clip.id })
    }, 4000 + Math.random() * 3000),
  )
}
// [수신 중지] — 요청 취소, 저장하지 않음
export function stopClip(name: string) {
  clearTimeout(timers.get(name))
  timers.delete(name)
  patchCur(name, { req: null })
}
// 수신 실패 칩 삭제 — 실패한 요청은 저장되지 않으므로 표시만 지운다
export function dismissFail(name: string) {
  if (currentWork(db, name).req === 'fail') patchCur(name, { req: null })
}
export function removeCurrentClip(name: string, id: number) {
  const w = currentWork(db, name)
  patchCur(name, { clips: w.clips.filter((c) => c.id !== id), fresh: w.fresh === id ? null : w.fresh })
}

// 지난 작업 영상 — 시안 기준 작업별 0~3건 (목업)
const HIST_COUNT = [0, 2, 0, 1, 3, 1, 2, 0, 1, 0]
const histKey = (name: string, workId: number) => `${name}#${workId}`
export function historyClips(d: Db, name: string, work: { id: number; from: string; road: string }): Clip[] {
  const key = histKey(name, work.id)
  if (d.hist[key]) return d.hist[key]
  const [h, m] = work.from.split(':').map(Number)
  return Array.from({ length: HIST_COUNT[work.id % HIST_COUNT.length] }, (_, i) => ({
    id: -(work.id * 10 + i + 1),
    at: hhmm(h * 60 + m + 7 + i * 11),
    path: clipPathOnRoad(work.road, work.id * 7 + i * 3 + name.length),
    video: CLIP_VIDEOS[(work.id + i) % CLIP_VIDEOS.length],
  })).reverse() // 최신순
}
export function removeHistoryClip(name: string, work: { id: number; from: string; road: string }, id: number) {
  const key = histKey(name, work.id)
  commit({ ...db, hist: { ...db.hist, [key]: historyClips(db, name, work).filter((c) => c.id !== id) } })
}
