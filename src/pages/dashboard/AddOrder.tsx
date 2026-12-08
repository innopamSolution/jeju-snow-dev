import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../../components/Icon'
import { VEHICLES } from '../../data/dashboard'

// 진행 중인 작업 > 지시 추가 — 제설 중인 차량에 보내는 추가 지시 작성 팝업 (Small 400)
const MAX = 200

// 추가 지시 한 건 — 전송중 → 미확인(전송 완료, 작업자 확인 전) → 확인
export type AddOrderStatus = '전송중' | '미확인' | '확인'
export interface AddOrderItem {
  id: number
  text: string
  status: AddOrderStatus
  sentAt?: number // 보낸 시각(ms) — 작업 기록 상태바 위치 (목업 샘플은 없음)
}
// component library 텍스트 배지(Palette badge) 색
export const ADD_ORDER_TONE: Record<AddOrderStatus, string> = { 전송중: 'blue', 미확인: 'orange', 확인: 'green' }

// 목업 샘플 — 제설 중 차량마다 지시 0·1·2건, 상태를 섞어 남긴다 (최근 순, 자동으로 바뀌지 않음)
const SAMPLE_TEXT = [
  '성판악 이후 2km 구간 재결빙 주의, 감속 운행 바랍니다.',
  '교차로 진입부 제설제 추가 살포 바랍니다.',
  '갓길 정차 차량 주의, 서행 작업 바랍니다.',
  '작업 종료 후 노면 상태 사진 전송 바랍니다.',
]
const SAMPLE_STATUS: AddOrderStatus[][] = [
  ['전송중', '미확인'],
  [],
  ['미확인'],
  ['미확인', '확인'],
  ['확인'],
  ['전송중'],
  ['전송중', '확인'],
]
// 한 묶음(7대)마다 모든 조합이 한 번씩 나오되, 차량 순서대로 보이지 않게 섞는다
export function sampleAddOrders(): Record<string, AddOrderItem[]> {
  const names = VEHICLES.filter((v) => v.status === 'working').map((v) => v.name)
  return Object.fromEntries(
    names.map((name, i) => [
      name,
      SAMPLE_STATUS[(i * 3) % SAMPLE_STATUS.length].map((status, k) => ({ id: -(i * 2 + k + 1), text: SAMPLE_TEXT[(i + k) % SAMPLE_TEXT.length], status })),
    ]),
  )
}

export default function AddOrder({ onClose, onSend }: { onClose: () => void; onSend: (text: string) => void }) {
  const [text, setText] = useState('')
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  return createPortal(
    <div className="vmodal-dim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="vmodal addo" role="dialog" aria-modal="true" aria-label="추가 지시">
        <div className="vmodal__head">
          <b>추가 지시</b>
          <button onClick={onClose} aria-label="닫기"><Icon name="close" /></button>
        </div>
        <div className="addo__body">
          <label className="textarea-wrap">
            <textarea
              className="textarea"
              value={text}
              maxLength={MAX}
              placeholder="작업자에게 전달할 내용을 입력하세요."
              onChange={(e) => setText(e.target.value)}
              aria-label="추가 지시 내용"
              autoFocus
            />
            <small>{text.length} / {MAX}</small>
          </label>
          <p>전송 후 차량 단말에 음성으로 안내되고, 작업자 확인 시 표기됩니다.</p>
        </div>
        <div className="addo__foot">
          <button className="btn btn--outline" onClick={onClose}>취소</button>
          <button className="btn btn--primary" onClick={() => onSend(text.trim())} disabled={!text.trim()}>전송</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
