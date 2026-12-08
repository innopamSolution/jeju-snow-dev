import { useMemo, useState } from 'react'
import type { AddOrderItem } from './AddOrder'

// UI-001-04-04-01 진행 중인 작업 > 작업 기록 상태바 (시간축)
// 그 차량의 진행 중인 작업에 들어온 기록만 표시한다 — 단말 이벤트 신고(PTH·ICE·ROCK·ETC)와 관제의 지시 추가.
// 노선이 바뀌어도 쓸 수 있도록 노선(km)이 아니라 시간을 기준으로 하며, 축은 지시 시각 ~ 현재.
// 마커·아래 줄에 마우스를 올리면 도움말(툴팁)로 전체 내용을 띄운다 — 영역 크기·위치는 바뀌지 않음.

export type EventCode = 'PTH' | 'ICE' | 'ROCK' | 'ETC'
const EVENT_LABEL: Record<EventCode, string> = { PTH: '포트홀', ICE: '결빙', ROCK: '낙석', ETC: '기타' }

// 진행 중인 작업 시각 (시안: 지시 14:20:08 · 제설 시작 14:32:05 · 현재 14:52:00) — 지시 후 경과 초
const ORDER_AT = 14 * 3600 + 20 * 60 + 8
const START = 11 * 60 + 57
const NOW = 31 * 60 + 52
const LIFT_GAP = 9 // 이 간격(%)보다 가까운 이벤트 칩은 한 단 위로

interface EventReport { code: EventCode; at: number; km: number; text: string }
// 차량 단말 이벤트 신고 (목업) — 진행 중인 작업 중에 신고된 것만. 신고가 없는 차량은 표시하지 않는다.
const EVENTS: Record<string, EventReport[]> = {
  '11호차': [
    { code: 'ICE', at: 16 * 60 + 4, km: 0.8, text: '그늘 구간 노면 결빙' },
    { code: 'PTH', at: 24 * 60 + 43, km: 1.6, text: '1차로 지름 약 40cm' },
    { code: 'ROCK', at: 27 * 60 + 12, km: 2.0, text: '갓길 낙석, 통행 지장 없음' },
  ],
}
// 목업 지시 추가(오래된 순)의 시각 — 화면에서 새로 보낸 지시는 현재 시각에 둔다
const SAMPLE_ORDER_AT = [21 * 60 + 22, 29 * 60 + 54]

const clock = (sec: number, withSec = false) => {
  const t = ORDER_AT + Math.round(sec)
  const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = t % 60
  return `${hh}:${String(mm).padStart(2, '0')}${withSec ? ':' + String(ss).padStart(2, '0') : ''}`
}
const pct = (sec: number) => `${(Math.min(sec, NOW) / NOW) * 100}%`

type Mark =
  | { id: string; kind: 'event'; at: number; code: EventCode; text: string }
  | { id: string; kind: 'order'; at: number; text: string }

// 도움말 — 마커 위치에 따라 왼쪽·가운데·오른쪽 정렬해 상태바 밖으로 넘치지 않게
const tipAlign = (sec: number) => { const p = sec / NOW; return p < 0.25 ? 'start' : p > 0.75 ? 'end' : 'center' }
const Tip = ({ at, text, align }: { at: number; text: string; align: string }) => (
  <span className={`wtl__tip wtl__tip--${align}`} role="tooltip"><b>{clock(at, true)}</b> {text}</span>
)

const Flag = ({ size = 10 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v18h2v-7h11l-2-4 2-4H7V3z" fill="currentColor" /></svg>
)

export default function WorkTimeline({ vehicle, addOrders }: { vehicle: string; addOrders: AddOrderItem[] }) {
  const [sel, setSel] = useState<string | null>(null)

  const all: Mark[] = useMemo(() => {
    const oldestFirst = [...addOrders].reverse()
    const samples = oldestFirst.filter((o) => o.id < 0)
    const orders = oldestFirst.map((o) => ({
      id: `o${o.id}`,
      kind: 'order' as const,
      at: o.id < 0 ? SAMPLE_ORDER_AT[SAMPLE_ORDER_AT.length - samples.length + samples.indexOf(o)] ?? SAMPLE_ORDER_AT[0] : NOW,
      text: `지시 추가 · ${o.text}`,
    }))
    const events = (EVENTS[vehicle] ?? []).map((e, i) => ({
      id: `e${i}`, kind: 'event' as const, at: e.at, code: e.code, text: `${EVENT_LABEL[e.code]} · ${e.km.toFixed(1)}km · ${e.text}`,
    }))
    return [...events, ...orders].sort((a, b) => a.at - b.at)
  }, [vehicle, addOrders])

  const events = all.filter((m): m is Extract<Mark, { kind: 'event' }> => m.kind === 'event')
  const orders = all.filter((m) => m.kind === 'order')
  let prev = -99
  const lifted = new Set<string>()
  for (const e of events) {
    const p = (e.at / NOW) * 100
    if (p - prev < LIFT_GAP) { lifted.add(e.id); prev = -99 } else prev = p
  }
  const picked = all.find((m) => m.id === sel) ?? all[all.length - 1]

  return (
    <div className="wtl">
      <div className="wtl__head">
        <b>작업 기록</b>
        <span className="wtl__legend">
          <span><i className="wtl__sq" />이벤트 신고 {events.length}</span>
          <span><Flag size={9} />지시 추가 {orders.length}</span>
        </span>
      </div>

      <div className="wtl__events">
        {events.map((e) => (
          <div key={e.id} className="wtl__mk" style={{ left: pct(e.at) }}>
            <button className={`wtl__chip ev-${e.code}${picked?.id === e.id ? ' on' : ''}`} onClick={() => setSel(e.id)} aria-label={`${EVENT_LABEL[e.code]} 신고 ${clock(e.at, true)}`}>
              {e.code}
            </button>
            <Tip at={e.at} text={e.text} align={tipAlign(e.at)} />
            <span className={`wtl__stem ev-${e.code}`} style={{ height: lifted.has(e.id) ? 18 : 4 }} />
          </div>
        ))}
      </div>
      <div className="wtl__bar">
        <div className="wtl__fill" />
        <div className="wtl__work" style={{ left: pct(START), right: 0 }} />
        {events.map((e) => <span key={e.id} className={`wtl__tick wtl__mk ev-${e.code}`} style={{ left: pct(e.at) }} />)}
        <span className="wtl__now" />
      </div>
      <div className="wtl__orders">
        {orders.map((o) => (
          <div key={o.id} className="wtl__mk" style={{ left: pct(o.at) }}>
            <button className={`wtl__flag${picked?.id === o.id ? ' on' : ''}`} onClick={() => setSel(o.id)} aria-label={`지시 추가 ${clock(o.at, true)}`}>
              <Flag />
            </button>
            <Tip at={o.at} text={o.text} align={tipAlign(o.at)} />
          </div>
        ))}
      </div>

      <div className="wtl__axis">
        <span>{clock(0)} 지시</span>
        <span className="wtl__mk" style={{ left: pct(START) }}>{clock(START)} 제설 시작</span>
        <span className="wtl__nowlabel">{clock(NOW)} 현재</span>
      </div>

      <div className="wtl__detail">
        {picked ? (
          <>
            {picked.kind === 'event' ? <span className={`wtl__chip ev-${picked.code}`}>{picked.code}</span> : <span className="wtl__chip ev-order">지시</span>}
            <span className="wtl__time">{clock(picked.at, true)}</span>
            <span className="wtl__text">{picked.text}</span>
            <span className="wtl__tip wtl__tip--full" role="tooltip"><b>{clock(picked.at, true)}</b> {picked.text}</span>
          </>
        ) : (
          <span className="wtl__text wtl__text--empty">이 작업에 이벤트 신고·지시 추가가 없습니다</span>
        )}
      </div>
    </div>
  )
}
