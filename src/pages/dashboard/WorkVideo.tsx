import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../../components/Icon'
import type { Vehicle } from '../../data/dashboard'
import type { LonLat } from '../../data/geo'
import { BP, useMedia } from '../../useMedia'
import { VideoPlayer } from './VehicleHistory'
import { CLIP_SEC, closeFloat, currentWork, dismissFail, openFloat, removeCurrentClip, requestClip, stopClip, useWorkVideo } from './workVideoStore'
import type { Clip } from './workVideoStore'

// 재생 중인 영상의 촬영 구간 — 지도에 강조선·재생 위치로 표시한다
export interface ClipView {
  key: string
  path: LonLat[]
  pos: number // 재생 위치 0~1
}
// v=null 이면 key 의 표시를 지운다 (다른 플레이어가 차지했으면 그대로 둔다)
export type OnClipView = (v: ClipView | null, key: string) => void

// 지도 위 미니 플레이어가 붙는 자리 (Dashboard)
export const CLIP_FLOAT_HOST = 'clip-float-host'

// UI-001-04-04 진행 중인 작업 > 작업 영상 (시안 A v2 · 13·14인치 대응 시안 1)
// 카드에는 「작업 영상 n · [작업 영상 호출]」과 썸네일 한 줄만 두고, 재생은 지도 위 미니 플레이어에서 한다.
// 수신 중·실패는 썸네일 맨 앞 칩과 버튼 상태로 보여 준다.
export default function WorkVideo({ vehicle, onClipView, onExpand }: { vehicle: Vehicle; onClipView?: OnClipView; onExpand: (clip: Clip) => void }) {
  const d = useWorkVideo()
  const w = currentWork(d, vehicle.name)
  const loading = w.req === 'loading'

  const reqChip =
    w.req === 'loading' ? (
      <div className="clip pending" role="listitem">
        <span className="clip__th" role="status" aria-label="차량에서 영상을 받는 중"><Icon name="loader" size={16} /></span>
        <small>수신 중…</small>
        <button className="clip__act" onClick={() => stopClip(vehicle.name)} aria-label="수신 중지" title="수신 중지"><Icon name="close" size={12} /></button>
      </div>
    ) : w.req === 'fail' ? (
      <div className="clip failed" role="listitem">
        <button className="clip__btn" onClick={() => requestClip(vehicle)} aria-label="영상을 받지 못했어요 · 차량 단말 응답 없음. 다시 요청" title="다시 요청">
          <span className="clip__th" role="alert"><Icon name="refresh" size={14} /><em>다시 요청</em></span>
          <small>수신 실패</small>
        </button>
        <button className="clip__del" onClick={() => dismissFail(vehicle.name)} aria-label="수신 실패 항목 삭제" title="삭제"><Icon name="trash" size={12} /></button>
      </div>
    ) : null

  return (
    <div className="wv">
      <div className="wv__head">
        <Icon name="video" size={16} />
        <b>작업 영상</b>
        <em>{w.clips.length}</em>
        <button className="btn btn--sm btn--primary" disabled={loading} onClick={() => requestClip(vehicle)}>
          <Icon name={loading ? 'loader' : 'video'} />
          {loading ? '수신 중…' : '작업 영상 호출'}
        </button>
      </div>
      {(w.clips.length > 0 || reqChip) && (
        <ClipViewer
          clips={w.clips}
          scope={`now:${vehicle.name}`}
          title={vehicle.name}
          lead={reqChip}
          autoPlayId={w.fresh}
          onDelete={(id) => removeCurrentClip(vehicle.name, id)}
          onClipView={onClipView}
          onExpand={onExpand}
        />
      )}
    </div>
  )
}

interface ClipViewerProps {
  clips: Clip[] // 최신순
  scope: string
  title: string // 미니 플레이어 머리글 (차량 · 일자)
  lead?: ReactNode // 썸네일 줄 맨 앞 칩 (수신 중·실패)
  autoPlayId?: number | null
  playReq?: { id: number; n: number } | null // 바깥(작업 진행 목록)에서 고른 영상 — n 이 바뀔 때마다 그 영상을 연다
  onDelete: (id: number) => void
  onClipView?: OnClipView
  onExpand: (clip: Clip) => void
}
// 저장된 영상 썸네일 + 삭제 확인 + 플레이어 — 진행 중인 작업과 작업 이력 펼침에서 함께 쓴다.
// PC: 썸네일을 누르면 지도 위 미니 플레이어로 재생 · 모바일: 썸네일 위에 바로 재생
export function ClipViewer({ clips, scope, title, lead, autoPlayId, playReq, onDelete, onClipView, onExpand }: ClipViewerProps) {
  const inline = useMedia(BP.mobile)
  const d = useWorkVideo()
  const [sel, setSel] = useState<number | null>(clips[0]?.id ?? null)
  const [confirm, setConfirm] = useState<number | null>(null)
  // 이 화면을 보는 동안 영상이 도착하면 그 영상을 열어 자동 재생 (다시 열었을 때는 자동 재생하지 않음)
  const [seenFresh, setSeenFresh] = useState(autoPlayId)
  const [autoId, setAutoId] = useState<number | null>(null)
  if (autoPlayId !== seenFresh) {
    setSeenFresh(autoPlayId)
    if (autoPlayId != null) {
      setSel(autoPlayId)
      setAutoId(autoPlayId)
    }
  }
  useEffect(() => {
    if (autoId != null && !inline) openFloat(scope)
  }, [autoId, inline, scope])
  const [seenReq, setSeenReq] = useState(playReq?.n ?? 0)
  if (playReq && playReq.n !== seenReq) {
    setSeenReq(playReq.n)
    setSel(playReq.id)
    setConfirm(null)
  }
  useEffect(() => {
    if (playReq && !inline) openFloat(scope)
  }, [playReq, inline, scope])
  const clip = clips.find((c) => c.id === sel) ?? clips[0]
  const open = !!clip && (inline || d.float === scope)
  const key = `${scope}:${clip?.id ?? '-'}`
  // 플레이어가 닫히거나 다른 영상으로 바뀌면 지도 표시를 지운다
  useEffect(() => () => onClipView?.(null, key), [key, open, onClipView])
  // 목록이 닫히면(행 접기·패널 이동) 미니 플레이어도 닫는다
  useEffect(() => () => { closeFloat(scope) }, [scope])
  // 새 영상·요청이 생기면 썸네일 줄을 맨 앞(최신)으로 되돌린다
  const stripRef = useRef<HTMLDivElement>(null)
  const head = `${lead ? 'lead' : ''}${clips[0]?.id ?? ''}`
  useEffect(() => {
    stripRef.current?.scrollTo({ left: 0, behavior: 'smooth' })
  }, [head])
  const host = typeof document === 'undefined' ? null : document.getElementById(CLIP_FLOAT_HOST)

  const player = open && clip && (
    <VideoPlayer
      key={clip.id}
      duration={CLIP_SEC}
      video={clip.video}
      autoPlay={clip.id === autoId}
      onExpand={() => onExpand(clip)}
      onState={(pos, playing) => {
        // 재생을 시작한 뒤부터 지도에 촬영 구간 표시
        if (playing || pos > 0) onClipView?.({ key, path: clip.path, pos: pos / CLIP_SEC }, key)
      }}
    />
  )

  return (
    <>
      {inline && player}
      {!inline && player && host && createPortal(
        <FloatWindow title={`${title} | ${clip.at}`} onClose={() => closeFloat(scope)}>
          {player}
        </FloatWindow>,
        host,
      )}
      <div className="clips-wrap">
      <div className="clips" ref={stripRef} role="list" aria-label="저장된 작업 영상 (최신순)">
        {lead}
        {clips.map((c) => {
          const on = c.id === clip?.id
          return (
            <div key={c.id} className={`clip${on ? ' on' : ''}${on && open ? ' playing' : ''}`} role="listitem">
              <button
                className="clip__btn"
                onClick={() => { setSel(c.id); setConfirm(null); if (!inline) openFloat(scope) }}
                aria-pressed={on && open}
                aria-label={`${c.at} 영상 재생`}
              >
                <span className="clip__th"><span className="clip__play" aria-hidden /></span>
                <small>{c.at}</small>
              </button>
              {/* 삭제 버튼은 마우스를 올렸을 때(키보드 포커스 포함)만 보인다 */}
              <button className="clip__del" onClick={() => setConfirm(c.id)} aria-label={`${c.at} 영상 삭제`} title="삭제">
                <Icon name="trash" size={12} />
              </button>
            </div>
          )
        })}
      </div>
      {/* 삭제 확인 — 가로 스크롤 영역에 잘리지 않도록 썸네일 줄 바깥(아래)에 띄운다 */}
      {confirm != null && clips.some((c) => c.id === confirm) && (
        <div className="clip-confirm" role="dialog" aria-label="영상 삭제 확인">
          <b>이 영상을 삭제할까요?</b>
          <small>삭제하면 작업 이력에서도 볼 수 없어요.</small>
          <div>
            <button className="btn btn--sm btn--outline" onClick={() => setConfirm(null)}>취소</button>
            <button className="btn btn--sm btn--primary" onClick={() => { const id = confirm; setConfirm(null); onDelete(id) }}>삭제</button>
          </div>
        </div>
      )}
      </div>
    </>
  )
}

// 미니 플레이어 창 — 머리글을 끌어 지도 위 어디로든 옮긴다 (지도 조작은 막지 않음).
// 옮긴 위치는 닫았다 다시 열어도 유지되고, 머리글을 두 번 누르면 처음 자리로 돌아간다.
let floatOffset = { x: 0, y: 0 }
function FloatWindow({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const [off, setOff] = useState(floatOffset)
  const drag = useRef<{ px: number; py: number; ox: number; oy: number; min: { x: number; y: number }; max: { x: number; y: number } } | null>(null)
  const move = (o: { x: number; y: number }) => {
    floatOffset = o
    setOff(o)
  }
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button') || !ref.current) return
    // 지도 영역(.dash) 밖으로 나가지 않게 이동 범위를 잡는다
    const box = ref.current.getBoundingClientRect()
    const area = (ref.current.closest('.dash') ?? document.body).getBoundingClientRect()
    drag.current = {
      px: e.clientX, py: e.clientY, ox: off.x, oy: off.y,
      min: { x: off.x - (box.left - area.left), y: off.y - (box.top - area.top) },
      max: { x: off.x + (area.right - box.right), y: off.y + (area.bottom - box.bottom) },
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
    move({ x: clamp(d.ox + e.clientX - d.px, d.min.x, d.max.x), y: clamp(d.oy + e.clientY - d.py, d.min.y, d.max.y) })
  }
  const onUp = () => {
    drag.current = null
  }
  return (
    <section ref={ref} className="clip-float" role="dialog" aria-label="작업 영상 재생" style={{ transform: `translate(${off.x}px, ${off.y}px)` }}>
      <header
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={() => move({ x: 0, y: 0 })}
        title="끌어서 옮기기 · 두 번 누르면 처음 자리로"
      >
        <Icon name="video" size={16} />
        <b>작업 영상</b>
        <span>{title}</span>
        <button onClick={onClose} aria-label="닫기" title="닫기"><Icon name="close" size={18} /></button>
      </header>
      {children}
    </section>
  )
}
