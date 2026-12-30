import { useMemo } from 'react'
import type { AddOrderItem, AddOrderStatus } from './AddOrder'
import { NOW, clock, hms, sameDay, workInfo } from './currentWorks'

// UI-001-04-04-01 진행 중인 작업 > 작업 기록 상태바 (시간축)
// 그 차량의 진행 중인 작업에 들어온 기록만 표시한다 — 단말 이벤트 신고(PTH·ICE·ROCK·ETC)와 관제의 지시 추가.
// 노선이 바뀌어도 쓸 수 있도록 노선(km)이 아니라 시간을 기준으로 하며, 축은 지시 시각 ~ 현재.
// 지시 없이 시작한 작업은 단말기를 켠 때가 곧 제설 시작이라, 축이 제설 시작 ~ 현재다.
// 표시에 마우스를 올리면 시각·내용이 나온다. 자세한 내용은 아래 작업 타임라인에서 본다.

export type EventCode = 'PTH' | 'ICE' | 'ROCK' | 'ETC'
export const EVENT_LABEL: Record<EventCode, string> = { PTH: '포트홀', ICE: '결빙', ROCK: '낙석', ETC: '기타' }

const LIFT_GAP = 9 // 이 간격(%)보다 가까운 이벤트 칩은 한 단 위로

export type Mark =
  | { id: string; kind: 'event'; at: number; code: EventCode; text: string; km: number; note: string }
  | { id: string; kind: 'order'; at: number; text: string; note: string; status: AddOrderStatus }

// 진행 중인 작업의 기록(이벤트 신고 · 지시 추가), 오래된 순 — 상태바와 작업 타임라인이 함께 쓴다
export function workMarks(vehicle: string, addOrders: AddOrderItem[]): Mark[] {
  const oldestFirst = [...addOrders].reverse()
  const orders = oldestFirst.map((o) => ({
    id: `o${o.id}`,
    kind: 'order' as const,
    at: o.at ?? NOW, // 화면에서 새로 보낸 지시는 현재 시각
    text: `지시 추가 · ${o.text}`,
    note: o.text,
    status: o.status,
  }))
  const events = workInfo(vehicle).events.map((e, i) => ({
    id: `e${i}`, kind: 'event' as const, at: e.at, code: e.code, km: e.km, note: e.text, text: `${EVENT_LABEL[e.code]} · ${e.km.toFixed(1)}km · ${e.text}`,
  }))
  return [...events, ...orders].sort((a, b) => a.at - b.at)
}

const Flag = ({ size = 10 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v18h2v-7h11l-2-4 2-4H7V3z" fill="currentColor" /></svg>
)

export default function WorkTimeline({ vehicle, addOrders }: { vehicle: string; addOrders: AddOrderItem[] }) {
  const all: Mark[] = useMemo(() => workMarks(vehicle, addOrders), [vehicle, addOrders])
  const events = all.filter((m): m is Extract<Mark, { kind: 'event' }> => m.kind === 'event')
  const orders = all.filter((m) => m.kind === 'order')
  const { order, start } = workInfo(vehicle)
  const from = order ?? start // 축의 시작
  const ratio = (sec: number) => ((Math.min(sec, NOW) - from) / (NOW - from)) * 100
  const pct = (sec: number) => `${ratio(sec)}%`
  // 제설 시작 라벨이 양 끝 라벨과 겹칠 자리면 지시 라벨 옆에 붙인다
  const joined = ratio(start) < 32 || ratio(start) > 70
  const startLabel = `${clock(start)} 제설 시작`
  let prev = -99
  const lifted = new Set<string>()
  for (const e of events) {
    const p = ratio(e.at)
    if (p - prev < LIFT_GAP) { lifted.add(e.id); prev = -99 } else prev = p
  }
  const label = (m: Mark) => `${clock(m.at, true)} ${m.text}`

  return (
    <div className="wtl">
      <div className="wtl__events">
        {events.map((e) => (
          <div key={e.id} className="wtl__mk" style={{ left: pct(e.at) }}>
            <span className={`wtl__chip ev-${e.code}`} role="img" title={label(e)} aria-label={label(e)}>{e.code}</span>
            <span className={`wtl__stem ev-${e.code}`} style={{ height: lifted.has(e.id) ? 18 : 4 }} />
          </div>
        ))}
      </div>
      <div className="wtl__bar">
        <div className="wtl__work" style={{ left: pct(start), right: 0, borderRadius: order == null ? 3 : undefined }} />
        {events.map((e) => <span key={e.id} className={`wtl__tick wtl__mk ev-${e.code}`} style={{ left: pct(e.at) }} />)}
        <span className="wtl__now" />
      </div>
      <div className="wtl__orders">
        {orders.map((o) => (
          <div key={o.id} className="wtl__mk" style={{ left: pct(o.at) }}>
            <span className="wtl__flag" role="img" title={label(o)} aria-label={label(o)}><Flag /></span>
          </div>
        ))}
      </div>
      <div className="wtl__axis">
        <span>{order == null ? startLabel : joined ? `${clock(order)} 지시 · ${sameDay(order, start) ? hms(start) : clock(start)} 제설 시작` : `${clock(order)} 지시`}</span>
        {order != null && !joined && <span className="wtl__mk" style={{ left: pct(start) }}>{startLabel}</span>}
        <span className="wtl__nowlabel">{clock(NOW)} 현재</span>
      </div>
    </div>
  )
}
