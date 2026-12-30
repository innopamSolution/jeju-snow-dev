import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../../components/Icon'
import { VEHICLES } from '../../data/dashboard'
import { workInfo } from './currentWorks'

// 진행 중인 작업 > 지시 추가 — 제설 중인 차량에 보내는 추가 지시 작성 팝업 (Small 400)
const MAX = 200

// 추가 지시 한 건 — 전송중 → 미확인(전송 완료, 작업자 확인 전) → 확인
export type AddOrderStatus = '전송중' | '미확인' | '확인'
export interface AddOrderItem {
  id: number
  text: string
  status: AddOrderStatus
  at?: number // 보낸 시각(오늘 0시부터의 초), 없으면 현재
}
// component library 텍스트 배지(Palette badge) 색
export const ADD_ORDER_TONE: Record<AddOrderStatus, string> = { 전송중: 'blue', 미확인: 'orange', 확인: 'green' }

// 목업 샘플 — 제설 중 차량이 작업 중에 받은 지시 (최근 순, 상태는 자동으로 바뀌지 않음)
export function sampleAddOrders(): Record<string, AddOrderItem[]> {
  return Object.fromEntries(
    VEHICLES.filter((v) => v.status === 'working').map((v, i) => [v.name, workInfo(v.name).orders.map((o, k) => ({ id: -(i * 10 + k + 1), ...o })).reverse()]),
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
