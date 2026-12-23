import { useState } from 'react'
import { Radio } from '../../components/Controls'
import Icon from '../../components/Icon'
import type { Vehicle } from '../../data/dashboard'

// UI-001-04-03 제설 작업 지시 — 작업 유형 · 우선순위 · 전달 메모 (12/23 대상 구간 선택 삭제)
// 노선 구간 표시명 = [이름, 길이(km)] — 작업 이력·진행 중 작업 카드에서 씀
export const SECTIONS: Record<string, [name: string, km: number]> = {
  '1100도로': ['1100도로 ~ 성판악 (K-12)', 6.8],
  평화로: ['평화로 ~ 어승생 (P-2)', 5.2],
  '5·16도로': ['5·16도로 ~ 숲터널 (K-16-2)', 12.0],
  번영로: ['번영로 ~ 봉개 (B-3)', 7.4],
  산록도로: ['산록도로 ~ 관음사 (S-5)', 9.1],
  비자림로: ['비자림로 ~ 교래 (J-4)', 8.3],
  남조로: ['남조로 ~ 수망 (N-2)', 10.6],
}
const MEMO_MAX = 200

export interface WorkOrderData {
  kind: string
  priority: string
  memo: string
  at: string // 지시 시각 HH:MM:SS
}

interface WorkOrderProps {
  vehicle: Vehicle
  onCancel: () => void
  onSend: (order: WorkOrderData) => void
}
export default function WorkOrder({ vehicle, onCancel, onSend }: WorkOrderProps) {
  const [kind, setKind] = useState('제설')
  const [priority, setPriority] = useState('긴급')
  const [memo, setMemo] = useState('')

  const send = () =>
    onSend({
      kind,
      priority,
      memo: memo.trim(),
      at: new Date().toTimeString().slice(0, 8),
    })

  return (
    <div className="wo">
      <div className="vh__head">
        <button className="vh__back" onClick={onCancel} aria-label="차량 현황으로">
          <Icon name="chevron-left" />
        </button>
        <b>작업 지시</b>
        <span style={{ flex: 1 }} />
        <b>{vehicle.name}</b>
        <span className="vh__type">{vehicle.type}</span>
      </div>

      <div className="wo__body">
        <section className="wo__sec">
          <p className="section-title">작업 내용</p>
          {([['작업 유형', ['제설', '순찰'], kind, setKind], ['우선순위', ['긴급', '일반'], priority, setPriority]] as const).map(([label, opts, val, set]) => (
            <div key={label} className="wo__row" role="radiogroup" aria-label={label}>
              <span>{label}</span>
              {opts.map((o) => (
                <label key={o} className="wo__radio">
                  <input type="radio" className="sr-only" name={label} checked={val === o} onChange={() => set(o)} />
                  <Radio checked={val === o} />
                  {o}
                </label>
              ))}
            </div>
          ))}
        </section>

        <section className="wo__sec">
          <p className="section-title">전달 메모 <small>선택</small></p>
          <label className="textarea-wrap">
            <textarea
              className="textarea"
              value={memo}
              maxLength={MEMO_MAX}
              placeholder="작업자에게 전달할 내용을 입력하세요."
              onChange={(e) => setMemo(e.target.value)}
              aria-label="전달 메모"
            />
            <small>{memo.length} / {MEMO_MAX}</small>
          </label>
        </section>

        <ul className="wo__note"><li>제설 작업 모바일로 작업 지시가 자동 전달됩니다.</li></ul>
      </div>

      <div className="wo__foot">
        <button className="btn btn--outline" onClick={onCancel}>취소</button>
        <button className="btn btn--primary" onClick={send}>지시 발송</button>
      </div>
    </div>
  )
}
