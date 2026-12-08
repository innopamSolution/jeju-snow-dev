import { useEffect, useMemo, useState } from 'react'
import type { AddOrderItem } from './AddOrder'

// UI-001-04-04-01 진행 중인 작업 > 작업 기록 상태바 (시간축)
// 단말에서 신고한 이벤트(PTH·ICE·ROCK·ETC)와 관제가 보낸 지시 추가만 시간 위치에 표시한다.
// 노선이 바뀌어도 쓸 수 있도록 노선(km)이 아니라 시간을 기준으로 한다.
//  - 축: 지시 시각 ~ max(지시 + 30분, 현재)
//  - 30분 전에는 축이 고정되고 진행바·현재선이 좌→우로 채워짐, 이후에는 축이 늘어나며 마커가 왼쪽으로 압축됨
//  - 새 기록은 들어오는 순간 마커가 나타남, [다시 보기]는 지시부터 현재까지 약 8초에 재생

export type EventCode = 'PTH' | 'ICE' | 'ROCK' | 'ETC'
const EVENT_LABEL: Record<EventCode, string> = { PTH: '포트홀', ICE: '결빙', ROCK: '낙석', ETC: '기타' }

const ORDER_MIN = 14 * 60 + 20 // 지시 14:20:08 (시안)
const ORDER_SEC = 8
const START = 11 + 57 / 60 // 제설 시작 14:32:05 (지시 후 분)
const DESIGN_NOW = 31 + 52 / 60 // 시안 기준 현재 14:52:00
const WINDOW = 30 // 기본 축 길이(분)
const REPLAY_MS = 8000
const LIFT_GAP = 9 // 이 간격(%)보다 가까운 이벤트 칩은 한 단 위로

interface EventReport { code: EventCode; at: number; km: number; text: string }

// 시안의 11호차 신고 (지시 후 분)
const DESIGN_EVENTS: EventReport[] = [
  { code: 'ICE', at: 16.07, km: 0.8, text: '그늘 구간 노면 결빙' },
  { code: 'PTH', at: 24.72, km: 1.6, text: '1차로 지름 약 40cm' },
  { code: 'ROCK', at: 27.2, km: 2.0, text: '갓길 낙석, 통행 지장 없음' },
]
const POOL: EventReport[] = [
  { code: 'ICE', at: 9.5, km: 0.4, text: '교량 위 노면 결빙' },
  { code: 'ETC', at: 18.3, km: 1.1, text: '도로표지 파손' },
  { code: 'PTH', at: 22.6, km: 1.4, text: '2차로 포트홀, 지름 약 30cm' },
  { code: 'ROCK', at: 26.4, km: 1.9, text: '갓길 낙석 소량' },
]
const SAMPLE_ORDER_AT = [21.37, 29.9] // 목업 지시 추가 (오래된 순)

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7)
function eventsOf(name: string): EventReport[] {
  if (name === '11호차') return DESIGN_EVENTS
  const h = hash(name)
  return POOL.filter((_, i) => (h >> i) & 1)
}
const clock = (m: number, withSec = false) => {
  const t = Math.floor((ORDER_MIN * 60 + ORDER_SEC + m * 60))
  const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60
  return `${hh}:${String(mm).padStart(2, '0')}${withSec ? ':' + String(ss).padStart(2, '0') : ''}`
}

type Mark =
  | { id: string; kind: 'event'; at: number; code: EventCode; text: string }
  | { id: string; kind: 'order'; at: number; text: string }

const Flag = ({ size = 10 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v18h2v-7h11l-2-4 2-4H7V3z" fill="currentColor" /></svg>
)

// 목업 시계 — 앱을 연 순간을 시안의 현재(14:52)로 보고 실제 시간만큼 흐른다 (차량을 다시 열어도 이어짐)
const EPOCH = Date.now()
const liveAt = (ms: number) => DESIGN_NOW + (ms - EPOCH) / 60000

export default function WorkTimeline({ vehicle, addOrders }: { vehicle: string; addOrders: AddOrderItem[] }) {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [replayFrom, setReplayFrom] = useState(() => Date.now()) // 처음 열 때 한 번 재생
  const [sel, setSel] = useState<string | null>(null)

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 100)
    return () => clearInterval(t)
  }, [])

  const live = liveAt(nowMs)
  const replayed = (nowMs - replayFrom) / REPLAY_MS
  const replaying = replayed < 1
  const now = replaying ? live * Math.max(0, replayed) : live

  // 지시 추가 시각 — 목업 샘플은 고정 시각, 새로 보낸 건은 보낸 순간(sentAt)
  const orders = useMemo(() => {
    const oldestFirst = [...addOrders].reverse()
    const samples = oldestFirst.filter((o) => o.sentAt === undefined)
    return oldestFirst.map((o) => {
      const at = o.sentAt !== undefined
        ? liveAt(o.sentAt)
        : SAMPLE_ORDER_AT[SAMPLE_ORDER_AT.length - samples.length + samples.indexOf(o)] ?? SAMPLE_ORDER_AT[0]
      return { id: `o${o.id}`, kind: 'order' as const, at, text: o.text }
    })
  }, [addOrders])

  const all: Mark[] = useMemo(
    () => [
      ...eventsOf(vehicle).map((e, i) => ({ id: `e${i}`, kind: 'event' as const, at: e.at, code: e.code, text: `${EVENT_LABEL[e.code]} · ${e.km.toFixed(1)}km · ${e.text}` })),
      ...orders.map((o) => ({ ...o, text: `지시 추가 · ${o.text}` })),
    ].sort((a, b) => a.at - b.at),
    [vehicle, orders],
  )

  const end = Math.max(now, WINDOW)
  const pct = (m: number) => `${(m / end) * 100}%`
  const nowP = (now / end) * 100
  const startP = (START / end) * 100
  const visible = all.filter((m) => m.at <= now)
  const events = visible.filter((m): m is Extract<Mark, { kind: 'event' }> => m.kind === 'event')
  const orderMarks = visible.filter((m) => m.kind === 'order')
  let prev = -99
  const lifted = new Set<string>()
  for (const e of events) {
    const p = (e.at / end) * 100
    if (p - prev < LIFT_GAP) { lifted.add(e.id); prev = -99 } else prev = p
  }
  const picked = visible.find((m) => m.id === sel) ?? visible[visible.length - 1]

  return (
    <div className="wtl">
      <div className="wtl__head">
        <b>작업 기록</b>
        <button className="wtl__replay" onClick={() => { setSel(null); setReplayFrom(Date.now()) }} aria-label="지시부터 다시 재생">
          <svg width="8" height="8" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8-14 8z" fill="currentColor" /></svg>
          {replaying ? '재생 중' : '다시 보기'}
        </button>
        <span className="wtl__legend">
          <span><i className="wtl__sq" />이벤트 신고 {all.filter((m) => m.kind === 'event').length}</span>
          <span><Flag size={9} />지시 추가 {orders.length}</span>
        </span>
      </div>

      <div className="wtl__track-area">
        <div className="wtl__events">
          {events.map((e) => (
            <div key={e.id} className="wtl__mk" style={{ left: pct(e.at) }}>
              <button className={`wtl__chip ev-${e.code}${picked?.id === e.id ? ' on' : ''}`} onClick={() => setSel(e.id)} aria-label={`${EVENT_LABEL[e.code]} 신고 ${clock(e.at, true)}`}>
                {e.code}
              </button>
              <span className={`wtl__stem ev-${e.code}`} style={{ height: lifted.has(e.id) ? 18 : 4 }} />
            </div>
          ))}
        </div>
        <div className="wtl__bar">
          <div className="wtl__fill" style={{ width: `${nowP}%` }} />
          {now >= START && <div className="wtl__work" style={{ left: `${startP}%`, width: `${nowP - startP}%` }} />}
          {events.map((e) => <span key={e.id} className={`wtl__tick wtl__mk ev-${e.code}`} style={{ left: pct(e.at) }} />)}
          <span className="wtl__now wtl__mk" style={{ left: `${nowP}%` }} />
        </div>
        <div className="wtl__orders">
          {orderMarks.map((o) => (
            <div key={o.id} className="wtl__mk" style={{ left: pct(o.at) }}>
              <button className={`wtl__flag${picked?.id === o.id ? ' on' : ''}`} onClick={() => setSel(o.id)} aria-label={`지시 추가 ${clock(o.at, true)}`}>
                <Flag />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="wtl__axis">
        <span>{clock(0)} 지시</span>
        {now >= START && startP > 22 && nowP - startP > 30 && <span className="wtl__mk" style={{ left: `${startP}%` }}>{clock(START)} 제설 시작</span>}
        {now < WINDOW - 8 && <span className="wtl__end">{clock(WINDOW)}</span>}
        {nowP >= 18 && <span className="wtl__mk wtl__nowlabel" style={{ left: `${Math.min(nowP, 91)}%` }}>{clock(now)}{replaying ? '' : ' 현재'}</span>}
      </div>

      <div className="wtl__detail">
        {picked ? (
          <>
            {picked.kind === 'event' ? <span className={`wtl__chip ev-${picked.code}`}>{picked.code}</span> : <span className="wtl__chip ev-order">지시</span>}
            <span className="wtl__time">{clock(picked.at, true)}</span>
            <span className="wtl__text" title={picked.text}>{picked.text}</span>
          </>
        ) : (
          <span className="wtl__text wtl__text--empty">아직 이벤트 신고·지시 추가가 없습니다</span>
        )}
      </div>
    </div>
  )
}
