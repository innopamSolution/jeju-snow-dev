import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../../components/Icon'

// 지시한 작업 · 진행 중인 작업 > 작업 취소 — 작업 전체를 취소 요청한다. 제설 시작 전·후 모두 취소할 수 있다. 시작 후에는 차량에서 작업을 종료해야 제설 종료가 된다고 안내한다 (Small 400)
export default function CancelOrder({ vehicle, working = false, onClose, onConfirm }: { vehicle: string; working?: boolean; onClose: () => void; onConfirm: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  return createPortal(
    <div className="vmodal-dim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="vmodal addo" role="alertdialog" aria-modal="true" aria-label="작업 취소">
        <div className="vmodal__head">
          <b>작업 취소</b>
          <button onClick={onClose} aria-label="닫기"><Icon name="close" /></button>
        </div>
        <div className="addo__body">
          <p className="addo__ask">{vehicle}의 작업 전체를 취소할까요?</p>
          <p>{working ? '작업자에게 취소 내용이 전달됩니다. 취소해도 차량은 계속 운행 중일 수 있으며, 차량에서 작업을 종료해야 제설 종료로 처리됩니다.' : '취소하면 작업자에게도 취소 내용이 전달됩니다.'}</p>
        </div>
        <div className="addo__foot">
          <button className="btn btn--outline" onClick={onClose} autoFocus>닫기</button>
          <button className="btn btn--primary" onClick={onConfirm}>작업 취소</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
