import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { A } from '../../assets'
import Icon from '../../components/Icon'
import { VEHICLE_STATUS } from '../../data/dashboard'
import type { Vehicle } from '../../data/dashboard'
import AddOrder, { ADD_ORDER_TONE } from './AddOrder'
import type { AddOrderItem, AddOrderStatus } from './AddOrder'
import CancelOrder from './CancelOrder'
import type { WorkOrderData } from './WorkOrder'
import WorkLog, { TimelineList } from './WorkLog'
import { pastWorkLog, workView } from './pastWork'
import type { OnWorkView } from './pastWork'
import WorkTimeline, { NOW, START, clock, workMarks } from './WorkTimeline'
import WorkVideo, { ClipViewer } from './WorkVideo'
import type { OnClipView } from './WorkVideo'
import { CLIP_SEC, currentWork, historyClips, removeHistoryClip, useWorkVideo } from './workVideoStore'
import type { ClipVideo } from './workVideoStore'

// UI-001-04-02·04·05 차량 현황 조회 — 목록의 상태 버튼 → 현재 작업(진행 중인 작업 또는 작업 지시 · 작업 영상 호출·재생·삭제),
// 이력 버튼 → 작업 이력(종료된 작업만, 저장 영상 펼쳐 재생 · 크게 보기). 두 화면은 섞지 않는다
const DAY = ['일', '월', '화', '수', '목', '금', '토']
// 시안의 11호차 이력 (일자 · 시작 · 끝 · 길이(초) · 노선 · 운행 상태)
const DESIGN_LOG: [date: string, from: string, to: string, sec: number, road: string, state: string][] = [
  ['2026-11-04', '14:32', '14:47', 912, '평화로', '제설 중'],
  ['2026-11-04', '11:05', '11:38', 1984, '평화로', '제설 중'],
  ['2026-11-04', '07:20', '07:52', 1930, '1100도로', '제설 중'],
  ['2026-11-03', '22:14', '22:41', 1650, '5·16도로', '제설 중'],
  ['2026-11-03', '16:48', '17:02', 862, '평화로', '이동'],
  ['2026-11-03', '09:10', '09:44', 2058, '번영로', '제설 중'],
  ['2026-11-02', '20:30', '21:02', 1925, '산록도로', '제설 중'],
  ['2026-11-02', '13:15', '13:28', 820, '평화로', '이동'],
  ['2026-11-01', '06:05', '06:40', 2102, '1100도로', '제설 중'],
  ['2026-10-31', '23:40', '00:12', 1931, '5·16도로', '제설 중'],
  ['2026-10-31', '18:22', '18:51', 1787, '평화로', '제설 중'],
  ['2026-10-30', '05:50', '06:21', 1886, '번영로', '제설 중'],
]
const ROADS = ['평화로', '1100도로', '5·16도로', '번영로', '산록도로', '비자림로', '남조로']
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7)
const mmss = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`

// 차량별 이력 — 시안 이력을 바탕으로 차량마다 노선을 바꿔 만든다 (목업)
export function historyOf(vehicle: Vehicle) {
  const h = hash(vehicle.name)
  const home = vehicle.info.split(' · ')[0]
  return DESIGN_LOG.map(([date, from, to, sec, road, state], i) => {
    const r = i === 0 && ROADS.includes(home) ? home : vehicle.name === '11호차' ? road : ROADS[(ROADS.indexOf(road) + h) % ROADS.length]
    const d = new Date(`${date}T00:00:00`)
    return { id: i, date: date.replaceAll('-', '.'), day: `${DAY[d.getDay()]}요일`, from, to, sec, road: r, state }
  })
}

// 작업 지시 없이 작업자가 제설을 시작한 차량 (목업)
export const SELF_START = new Set(['3호차', '3666'])

// 지시 내용 — 추가 지시와 최초 지시를 최신순 한 목록으로. 최근 3건만 보이고, 더 있으면 맨 아래 버튼으로 펼친다
const ORDER_SHOWN = 3
function OrderList({ memo, at = clock(0), vehicle, addOrders, onAdd }: { memo?: string; at?: string; vehicle: string; addOrders: AddOrderItem[]; onAdd?: () => void }) {
  const [all, setAll] = useState(false)
  const rows = workMarks(vehicle, addOrders)
    .flatMap((m) => (m.kind === 'order' ? [{ id: m.id, first: false, at: m.at, text: m.note, status: m.status as AddOrderStatus | null }] : []))
    .reverse()
  if (memo != null) rows.push({ id: 'first', first: true, at: 0, text: memo, status: null })
  const rest = rows.length - ORDER_SHOWN
  return (
    <div className={`vh__order${rest > 0 ? ' has-more' : ''}`}>
      <div>
        <b>지시 내용 <em>{rows.length}</em></b>
        {onAdd && <button className="btn btn--blue-outline" onClick={onAdd}><Icon name="plus" />지시 추가</button>}
      </div>
      <ul className="vh__orders">
        {rows.length === 0 && <li className="empty">보낸 지시가 없습니다</li>}
        {(all ? rows : rows.slice(0, ORDER_SHOWN)).map((o) => (
          <li key={o.id}>
            <span className={`wtl__chip ${o.first ? 'is-first' : 'ev-order'}`}>{o.first ? '최초' : '추가'}</span>
            <time>{o.first ? at : clock(o.at)}</time>
            <p>{o.text || '전달 메모 없음'}</p>
            {o.status && <span className={`pbadge tone-${ADD_ORDER_TONE[o.status]}`}>{o.status}</span>}
          </li>
        ))}
      </ul>
      {rest > 0 && (
        <button type="button" className="vh__more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? '접기' : `이전 지시 ${rest}건`}<Icon name="chevron-down" size={14} />
        </button>
      )}
    </div>
  )
}

interface VehicleHistoryProps {
  vehicle: Vehicle
  mode: 'work' | 'history' // work = 현재 작업만, history = 작업 이력만
  order?: WorkOrderData // 이 화면에서 보낸 작업 지시 (목업)
  canceled: boolean // 제설 시작 후 지시를 취소함 — 차량에서 작업을 종료할 때까지 제설 중으로 본다 (목업)
  addOrders: AddOrderItem[] // 보낸 추가 지시, 최근 순 (목업)
  onBack: () => void
  onOrder: () => void
  onCancelOrder: () => void
  onAddOrder: (text: string) => void
  onClipView?: OnClipView // 재생 중인 영상의 촬영 구간 → 지도
  onWorkView?: OnWorkView // 작업 이력에서 고른 작업의 경로·시작·종료·이벤트 → 지도
}
export default function VehicleHistory({ vehicle, mode, order, canceled, addOrders, onBack, onOrder, onCancelOrder, onAddOrder, onClipView, onWorkView }: VehicleHistoryProps) {
  const list = useMemo(() => historyOf(vehicle), [vehicle])
  const [open, setOpen] = useState<number | null>(null)
  const [playReq, setPlayReq] = useState<{ id: number; n: number } | null>(null) // 작업 진행 목록의 [재생 ›]
  const seed = useMemo(() => [...vehicle.name].reduce((h, c) => h + c.charCodeAt(0), 0), [vehicle.name])
  // 펼친 작업 → 지도에 작업 경로 · 시작 · 종료 · 이벤트 신고 지점 (접거나 화면을 떠나면 지운다)
  const [adding, setAdding] = useState(false) // 추가 지시 작성 팝업
  const [canceling, setCanceling] = useState(false) // 작업 취소 확인 팝업
  const [big, setBig] = useState<{ title: string; video?: ClipVideo } | null>(null) // 크게 보기 제목 · 영상
  const videos = useWorkVideo()
  const openRow = mode === 'history' ? list.find((w) => w.id === open && !(vehicle.status === 'working' && w.id === 0)) : undefined
  const openClips = openRow ? historyClips(videos, vehicle.name, openRow) : []
  const clipSig = openClips.map((c) => `${c.id}@${c.at}`).join(',') // 영상 목록이 실제로 바뀔 때만 다시 만든다
  const openView = useMemo(
    () => (openRow ? workView(`work:${vehicle.name}:${openRow.id}`, openRow.road, openRow.id * 7 + vehicle.name.length + 3, pastWorkLog(seed, openRow, openClips, () => {}), openClips, (id) => setPlayReq((p) => ({ id, n: (p?.n ?? 0) + 1 }))) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openRow, clipSig, vehicle.name, seed],
  )
  useEffect(() => {
    if (!openView || !onWorkView) return
    onWorkView(openView, openView.key)
    return () => onWorkView(null, openView.key)
  }, [openView, onWorkView])
  const working = vehicle.status === 'working'
  const self = working && SELF_START.has(vehicle.name) // 지시 없이 제설 시작
  const st = VEHICLE_STATUS[vehicle.status]

  return (
    <div className={`vh vh--${mode}`}>
      <div className="vh__head">
        <button className="vh__back" onClick={onBack} aria-label="차량 목록으로">
          <Icon name="chevron-left" />
        </button>
        <b>{vehicle.name}</b>
        <span className="vh__type">{vehicle.type}</span>
        {working && <span className={`grade grade--${st.tone}`}><i />{st.label}</span>}
      </div>

      {mode === 'work' && (
        <>
        {working ? (
          <div className="vh__now vh__now--work">
            <div className="vh__hero">
              <div className="vh__now-top">
                <strong>진행 중인 작업{canceled && <span className="pbadge pbadge--cancel">작업 취소 요청됨</span>}</strong>
                {!self && !canceled && <button className="btn btn--sm btn--outline" onClick={() => setCanceling(true)}>작업 취소</button>}
              </div>
              {vehicle.delayed && <small>단말 수신 지연</small>}
              <div className="vh__num"><span>작업 <b>{Math.floor((NOW - START) / 60)}</b>분째</span><span>이동 <b>2.1</b>km</span></div>
              <WorkTimeline key={vehicle.name} vehicle={vehicle.name} addOrders={addOrders} self={self} />
            </div>
            <OrderList memo={self ? undefined : '노면 결빙 구간이 많습니다. 제설제 살포 병행 바랍니다.'} vehicle={vehicle.name} addOrders={addOrders} onAdd={() => setAdding(true)} />
            <WorkVideo vehicle={vehicle} onClipView={onClipView} onExpand={(c) => setBig({ title: `${vehicle.name} (${vehicle.type}) · 진행 중인 작업 · ${c.at} 작업 영상`, video: c.video })} />
          </div>
        ) : order ? (
          <div className="vh__now vh__now--work">
            <div className="vh__hero">
              <div className="vh__now-top">
                <strong>지시한 작업 <span className="pbadge tone-etc">{order.priority}</span></strong>
                <button className="btn btn--sm btn--outline" onClick={() => setCanceling(true)}>작업 취소</button>
              </div>
              <div className="vh__num"><span>지시 <b>{order.at.slice(0, 5)}</b></span><span>제설 시작 대기 중</span></div>
            </div>
            <OrderList memo={order.memo} at={order.at.slice(0, 5)} vehicle={vehicle.name} addOrders={addOrders} />
          </div>
        ) : (
          <div className="vh__now">
            <b>진행 중인 작업이 없습니다</b>
            <button className="btn btn--primary" onClick={onOrder}>작업 지시</button>
          </div>
        )}
          {working && <WorkLog vehicle={vehicle} addOrders={addOrders} self={self} canceled={canceled} />}
          {canceling && <CancelOrder vehicle={vehicle.name} working={working} onClose={() => setCanceling(false)} onConfirm={() => { setCanceling(false); onCancelOrder() }} />}
        </>
      )}

      {mode === 'history' && (
        <div className="vh__title">
          <b>작업 이력</b>
          <span>{list.length - (working ? 1 : 0)}건</span>
          <small>종료된 작업만 표시</small>
        </div>
      )}
      {mode === 'history' && (
        <>
        <div className="vh__th">
          <span className="c-date">일자</span>
          <span className="c-time">시간</span>
          <span className="c-info">운행 정보</span>
          <span className="c-chev" />
        </div>
        <div className="vh__list">
          {list.filter((r) => !(working && r.id === 0)).map((r) => {
            const on = open === r.id
            // 진행 중인 작업(맨 위)만 "제설 중", 지난 작업은 "제설 완료"
            const isNow = working && r.id === 0
            const state = r.state === '제설 중' && !isNow ? '제설 완료' : r.state
            // 진행 중인 작업의 영상은 위 카드에서 보고, 지난 작업은 펼쳐서 본다
            const clips = isNow ? currentWork(videos, vehicle.name).clips : historyClips(videos, vehicle.name, r)
            const canOpen = !isNow // 영상이 없어도 작업 진행은 펼쳐 본다
            const log = on && canOpen ? pastWorkLog(seed, r, clips, (id) => setPlayReq((p) => ({ id, n: (p?.n ?? 0) + 1 }))) : null
            return (
              <div key={r.id} className={`vh-item${on ? ' on' : ''}`}>
                {/* 펼치면 요약 · 녹화 영상(있을 때) · 작업 진행(시간순) */}
                <button className="vh-row" onClick={() => { setOpen(on ? null : r.id); setPlayReq(null) }} aria-expanded={canOpen ? on : undefined} aria-pressed={on}>
                  <span className="c-date"><b>{r.date}</b><small>{r.day}</small></span>
                  <span className="c-time"><b>{r.from} ~ {r.to}</b><small>{Math.floor(r.sec / 60)}분 {String(r.sec % 60).padStart(2, '0')}초</small></span>
                  <span className="c-info"><b>{r.road}</b><small>{state} · {clips.length ? `영상 ${clips.length}건` : '영상 없음'}</small></span>
                  {canOpen ? <img className="c-chev" src={on ? A.icChevronUp18 : A.icChevronDown18} alt="" /> : <span className="c-chev" />}
                </button>
                {on && log && (
                  <div className="vh-play">
                    <div className="vh-sum">
                      {log.summary.map((t) => <span key={t} className="pbadge tone-etc">{t}</span>)}
                    </div>
                    {clips.length > 0 && (
                      <ClipViewer
                        clips={openView ? clips.map((c) => ({ ...c, path: openView.clips.find((x) => x.id === c.id)?.path ?? c.path })) : clips}
                        scope={`hist:${vehicle.name}:${r.id}`}
                        title={`${vehicle.name} · ${r.date}`}
                        playReq={playReq}
                        onDelete={(id) => removeHistoryClip(vehicle.name, r, id)}
                        onClipView={onClipView}
                        onExpand={(c) => setBig({ title: `${vehicle.name} (${vehicle.type}) · ${r.date} ${c.at} · ${r.road}`, video: c.video })}
                      />
                    )}
                    <div className="vh-prog">
                      <p className="vh-prog__head"><b>작업 진행</b><span>시간순 · {log.items.length}건</span></p>
                      <TimelineList items={log.items} compact />
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        </>
      )}
      {adding && <AddOrder onClose={() => setAdding(false)} onSend={(t) => { onAddOrder(t); setAdding(false) }} />}
      {big && (
        <VideoModal
          title={big.title}
          duration={CLIP_SEC}
          video={big.video}
          onClose={() => setBig(null)}
        />
      )}
    </div>
  )
}

// 영상 플레이어 — 진행 중인 작업에 실시간 영상이 있으면 vplayer__screen 에 표출(연동 미정), 저장 영상은 일시정지 상태로 열리고, 재생하면 진행 막대가 움직인다 (영상 파일이 없으면 화면 그라데이션)
interface VideoPlayerProps {
  duration: number
  video?: ClipVideo // 있으면 재생 위치는 실제 영상 시각을 따른다
  onExpand?: () => void
  autoPlay?: boolean // 열자마자 재생 (방금 받은 작업 영상)
  onState?: (pos: number, playing: boolean) => void // 재생 위치(초)·재생 여부
}
export function VideoPlayer({ duration, video, onExpand, autoPlay = false, onState }: VideoPlayerProps) {
  const [playing, setPlaying] = useState(autoPlay)
  const [pos, setPos] = useState(0)
  // 영상 파일은 처음 재생을 시도할 때 불러온다 — 열어만 두면 내려받지 않음
  const [called, setCalled] = useState(autoPlay)
  if (playing && !called) setCalled(true)
  const el = useRef<HTMLVideoElement>(null)
  const report = useRef(onState)
  useEffect(() => {
    report.current = onState
  })
  useEffect(() => {
    report.current?.(pos, playing)
  }, [pos, playing])
  useEffect(() => {
    const v = el.current
    if (!v) return
    if (!playing) return v.pause()
    // 브라우저가 재생을 막거나 파일을 못 읽으면 일시정지 상태로 되돌린다 (재생 직후 멈춘 경우의 AbortError 는 무시)
    v.play().catch((e: DOMException) => e.name !== 'AbortError' && setPlaying(false))
  }, [playing])
  useEffect(() => {
    if (!playing || video) return
    const t = setInterval(() => setPos((p) => (p + 1 >= duration ? (setPlaying(false), duration) : p + 1)), 1000)
    return () => clearInterval(t)
  }, [playing, duration, video])
  const pct = (pos / duration) * 100
  const seek = (e: MouseEvent<HTMLSpanElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const to = Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * duration)
    setPos(to)
    if (el.current) el.current.currentTime = to
  }

  return (
    <div className={`vplayer${playing ? ' playing' : ''}`}>
      <div className="vplayer__screen" onClick={() => setPlaying((p) => !p)}>
        {video && called && (
          <video
            ref={el}
            src={video.src}
            poster={video.poster}
            muted
            playsInline
            preload="auto"
            onLoadedMetadata={(e) => { if (pos > 0 && pos < duration) e.currentTarget.currentTime = pos }} // 재생 전에 옮겨 둔 위치부터
            onTimeUpdate={(e) => setPos(Math.min(duration, Math.floor(e.currentTarget.currentTime)))}
            onEnded={() => { setPlaying(false); setPos(duration) }}
          />
        )}
        {!playing && (
          <span className="vplayer__big" aria-hidden>
            <img src={A.icPlayBrand} alt="" />
          </span>
        )}
      </div>
      <div className="vplayer__bar">
        <button onClick={() => setPlaying((p) => !p)} aria-label={playing ? '일시정지' : '재생'}>
          {playing ? <span className="vplayer__pause" /> : <img src={A.icPlayWhite} alt="" />}
        </button>
        <span className="vplayer__t">{mmss(pos)}</span>
        <span className="vplayer__track" onClick={seek}>
          <i style={{ width: `${pct}%` }} />
          <img src={A.icHandle} alt="" style={{ left: `calc(${pct}% - ${(pct / 100) * 12}px)` }} />
        </span>
        <span className="vplayer__t dim">{mmss(duration)}</span>
        {onExpand && (
          <button onClick={onExpand} aria-label="크게 보기">
            <img src={A.icExpand} alt="" />
          </button>
        )}
      </div>
    </div>
  )
}

// 팝업 · 영상 크게 보기 (UI-001-04-03) — 닫기(✕) 또는 ESC 시 목록으로 복귀
export function VideoModal({ title, duration, video, onClose }: { title: string; duration: number; video?: ClipVideo; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  return createPortal(
    <div className="vmodal-dim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="vmodal" role="dialog" aria-modal="true" aria-label="영상 크게 보기">
        <div className="vmodal__head">
          <b>{title}</b>
          <button onClick={onClose} aria-label="닫기"><Icon name="close" /></button>
        </div>
        <div className="vmodal__body">
          <VideoPlayer duration={duration} video={video} />
        </div>
      </div>
    </div>,
    document.body,
  )
}
