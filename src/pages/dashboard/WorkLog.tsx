import { useMemo, useState } from 'react'
import type { Vehicle } from '../../data/dashboard'
import { ADD_ORDER_TONE } from './AddOrder'
import type { AddOrderItem } from './AddOrder'
import { NOW, clock, workInfo } from './currentWorks'
import { EVENT_LABEL, workMarks } from './WorkTimeline'
import type { EventCode } from './WorkTimeline'
import { currentWork, useWorkVideo } from './workVideoStore'

// UI-001-04-04 현재 작업 > 작업 타임라인 (시간순, 최신이 위)
// 진행 중인 작업에서 일어난 일 — 현재 위치 · 지시 추가(전달 상태) · 작업 영상 수신 · 단말 이벤트 신고 · 제설 시작 · 작업 지시
// 칩(component library Chips)으로 종류를 거른다. 이벤트 색은 작업 기록 상태바와 같다

export type Kind = 'order' | 'event' | 'video' | 'base' | 'end'
export interface Item {
  id: string
  kind: Kind
  at: string // 시각 표기
  sort: number // 정렬용 시각(초)
  tag?: { label: string; cls: string }
  title: string
  note?: string
  status?: { label: string; tone: string }
  now?: boolean
  action?: { label: string; onClick: () => void } // 오른쪽 글자 버튼 (예: 재생 ›)
}

// 타임라인 목록 — 현재 작업의 작업 타임라인과 작업 이력의 작업 진행이 함께 쓴다
export function TimelineList({ items, compact = false }: { items: Item[]; compact?: boolean }) {
  return (
    <ol className={`wlog__list${compact ? ' wlog__list--sm' : ''}`}>
      {items.map((i) => (
        <li key={i.id} className={`wlog__item wlog--${i.kind}${i.now ? ' now' : ''}`}>
          <span className={`wlog__dot ${i.tag?.cls ?? ''}`} aria-hidden />
          <time>{i.at}</time>
          <p className="wlog__title">
            {i.tag && <span className={`wtl__chip ${i.tag.cls}`}>{i.tag.label}</span>}
            <b>{i.title}</b>
            {i.status && <span className={`pbadge tone-${i.status.tone}`}>{i.status.label}</span>}
            {i.action && (
              <button type="button" className="wlog__act" onClick={i.action.onClick}>
                {i.action.label}
              </button>
            )}
          </p>
          {i.note && <small>{i.note}</small>}
        </li>
      ))}
    </ol>
  )
}
const FILTERS: { key: Kind | null; label: string }[] = [
  { key: null, label: '전체' },
  { key: 'order', label: '지시' },
  { key: 'event', label: '이벤트 신고' },
  { key: 'video', label: '작업 영상' },
]
// 영상 녹화 시각(HH:MM) → 오늘 0시부터의 초
const secOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return Math.min((h * 60 + m) * 60, NOW)
}

export default function WorkLog({ vehicle, addOrders, canceled = false }: { vehicle: Vehicle; addOrders: AddOrderItem[]; canceled?: boolean }) {
  const [filter, setFilter] = useState<Kind | null>(null)
  const videos = useWorkVideo()
  const clips = currentWork(videos, vehicle.name).clips

  const items = useMemo<Item[]>(() => {
    const { order, start, km } = workInfo(vehicle.name)
    const wait = order == null ? 0 : start - order
    const marks: Item[] = workMarks(vehicle.name, addOrders).map((m) =>
      m.kind === 'event'
        ? { id: m.id, kind: 'event', at: clock(m.at, true), sort: m.at, tag: { label: m.code, cls: `ev-${m.code as EventCode}` }, title: `${EVENT_LABEL[m.code]} 신고`, note: `${m.km.toFixed(1)}km 지점 · ${m.note}` }
        : { id: m.id, kind: 'order', at: clock(m.at, true), sort: m.at, tag: { label: order == null ? '지시' : '지시 추가', cls: 'ev-order' }, title: m.note, status: { label: m.status, tone: ADD_ORDER_TONE[m.status] } },
    )
    const vids: Item[] = clips.map((c) => ({ id: `v${c.id}`, kind: 'video', at: `${c.at}`, sort: secOf(c.at) + 0.5, tag: { label: '영상', cls: 'ev-video' }, title: '작업 영상 수신', note: '진행 중인 작업 > 작업 영상에서 재생' }))
    const base: Item[] = [
      { id: 'now', kind: 'base', at: `${clock(NOW)} 현재`, sort: NOW + 1, title: '제설 작업 중', note: `이동 ${km.toFixed(1)}km`, now: true },
      ...(canceled ? [{ id: 'cancel', kind: 'order', at: clock(NOW, true), sort: NOW + 0.9, tag: { label: '작업 취소', cls: 'ev-cancel' }, title: '작업 취소 요청' } as Item] : []),
      { id: 'start', kind: 'base', at: clock(start, true), sort: start, title: '제설 시작', note: order == null ? undefined : `작업 지시 후 ${Math.floor(wait / 60)}분 ${String(wait % 60).padStart(2, '0')}초` }, // 지시가 없으면 단말기를 켠 때가 제설 시작이고 첫 기록이다
      ...(order == null ? [] : [{ id: 'order', kind: 'base', at: clock(order, true), sort: order, title: '작업 지시' } as Item]),
    ]
    return [...marks, ...vids, ...base].sort((a, b) => b.sort - a.sort)
  }, [vehicle, addOrders, clips, canceled])

  const count = (k: Kind | null) => (k ? items.filter((i) => i.kind === k || (k === 'order' && i.id === 'order')).length : items.length)
  const shown = filter ? items.filter((i) => i.kind === filter || (filter === 'order' && i.id === 'order') || i.now) : items

  return (
    <div className="wlog">
      <div className="wlog__head">
        <p className="section-title">작업 타임라인</p>
        <span>최신순 · {items.length}건</span>
      </div>
      <div className="chips wlog__chips" role="group" aria-label="타임라인 종류">
        {FILTERS.map((f) => (
          <button key={f.label} type="button" className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}>
            <span>{f.label}</span>
            <strong>{count(f.key)}</strong>
          </button>
        ))}
      </div>
      <TimelineList items={shown} />
    </div>
  )
}
