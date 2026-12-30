import { useEffect, useMemo, useState, useRef } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Dropdown, EmptyState, SearchField } from '../../components/Controls'
import Icon from '../../components/Icon'
import type { LayoutContext } from '../../components/Layout'
import { JURISDICTIONS, VEHICLES, VEHICLE_STATUS } from '../../data/dashboard'
import VehicleHistory from './VehicleHistory'
import WorkOrder from './WorkOrder'
import type { WorkOrderData } from './WorkOrder'
import { sampleAddOrders } from './AddOrder'
import { needsEndCheck } from './currentWorks'
import type { AddOrderItem } from './AddOrder'
import type { OnClipView } from './WorkVideo'
import type { OnWorkView } from './pastWork'

// UI-SIRS-001-04 대시보드 – 제설 차량 현황
const TYPES = ['전체', '유니목', '임차', '덤프', '다목적']
const STATUS_SPLIT: { key: string | null; label: string; color: string }[] = [
  { key: null, label: '전체', color: '#222' },
  { key: 'working', label: '제설 중', color: VEHICLE_STATUS.working.color },
  { key: 'standby', label: '대기', color: VEHICLE_STATUS.standby.color },
  { key: 'done', label: '종료', color: VEHICLE_STATUS.done.color },
]
const STATUS_ORDER: Record<string, number> = { working: 0, standby: 1, done: 2 }

export default function VehiclePanel({ selected, onSelect, onClipView, onWorkView }: { selected: number | null; onSelect: (i: number) => void; onClipView?: OnClipView; onWorkView?: OnWorkView }) {
  const [jur, setJur] = useState('전체')
  const [type, setType] = useState('전체')
  const [status, setStatus] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [history, setHistory] = useState<number | null>(null) // 현재 작업 또는 작업 이력을 보는 차량 번호
  const [mode, setMode] = useState<'work' | 'history'>('work') // 상태 버튼 → 현재 작업, 이력 버튼 → 작업 이력
  const [ordering, setOrdering] = useState(false) // 작업 지시 양식
  const [orders, setOrders] = useState<Record<string, WorkOrderData>>({}) // 보낸 작업 지시 (목업)
  const [addOrders, setAddOrders] = useState<Record<string, AddOrderItem[]>>(sampleAddOrders) // 차량별 추가 지시, 최근 순 (목업)
  const [canceled, setCanceled] = useState<Record<string, boolean>>({}) // 제설 시작 후 지시를 취소한 차량 (목업)
  const addSeq = useRef(0)
  const { setToast } = useOutletContext<Partial<LayoutContext> | undefined>() ?? {}
  const keepView = useRef(false) // 목록의 상태·이력 버튼으로 고른 차량이면 화면을 유지
  useEffect(() => {
    if (keepView.current) {
      keepView.current = false
      return
    }
    setHistory(null) // 지도에서 다른 차량을 고르면 목록으로
    setOrdering(false)
  }, [selected])
  const openView = (i: number, m: 'work' | 'history') => {
    // onSelect 는 같은 차량을 다시 누르면 선택을 푸는 토글 — 다른 차량일 때만 부른다
    if (selected !== i) {
      keepView.current = true
      onSelect(i)
    }
    setMode(m)
    setOrdering(false)
    setHistory(i)
  }

  const inJur = useMemo(() => VEHICLES.map((v, i) => ({ ...v, i })).filter((v) => jur === '전체' || v.jur === jur), [jur])
  const list = useMemo(
    () =>
      inJur
        .filter(
          (v) =>
            (type === '전체' || v.type === type) &&
            (!status || v.status === status) &&
            (!query.trim() || v.name.includes(query.trim()) || v.info.includes(query.trim())),
        )
        .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]),
    [inJur, type, status, query],
  )

  if (history != null) {
    const vh = VEHICLES[history]
    if (ordering)
      return (
        <WorkOrder
          vehicle={vh}
          onCancel={() => setOrdering(false)}
          onSend={(o) => {
            setOrders((m) => ({ ...m, [vh.name]: o }))
            setOrdering(false)
            setToast?.(`${vh.name}에 작업 지시를 보냈습니다. 제설 작업 모바일로 전달됩니다 (목업).`)
          }}
        />
      )
    return (
      <VehicleHistory
        key={vh.name}
        vehicle={vh}
        mode={mode}
        order={orders[vh.name]}
        canceled={!!canceled[vh.name]}
        addOrders={addOrders[vh.name] ?? []}
        onClipView={onClipView}
        onWorkView={onWorkView}
        onBack={() => setHistory(null)}
        onOrder={() => setOrdering(true)}
        onCancelOrder={() => {
          if (vh.status === 'working') setCanceled((m) => ({ ...m, [vh.name]: true }))
          else setOrders(({ [vh.name]: _, ...rest }) => rest)
          setToast?.(`${vh.name}에 작업 취소를 요청했습니다 (목업).`)
        }}
        onAddOrder={(text) => {
          const id = ++addSeq.current
          setAddOrders((m) => ({ ...m, [vh.name]: [{ id, text, status: '전송중' }, ...(m[vh.name] ?? [])] }))
          // 목업: 상태는 전송중에 머문다 — 실제로는 차량 단말 응답으로 바뀐다
          setToast?.(`${vh.name}에 추가 지시를 보냈습니다 (목업).`)
        }}
      />
    )
  }

  return (
    <div className="vp">
      <div className="dp__head">
        <p className="section-title">차량 운행 현황</p>
        <Dropdown value={jur} options={JURISDICTIONS} onChange={setJur} width={110} size="sm" />
      </div>
      <div className="stat-split">
        {STATUS_SPLIT.map((s) => (
          <button key={s.label} className={status === s.key && s.key ? 'on' : ''} onClick={() => setStatus(s.key)} aria-pressed={status === s.key}>
            <p><i style={{ background: s.color }} />{s.label}</p>
            <p><b>{s.key ? inJur.filter((v) => v.status === s.key).length : inJur.length}</b><small>대</small></p>
          </button>
        ))}
      </div>

      <hr />
      <div className="vp__list-sec">
        <p className="section-title">차량 목록</p>
        <SearchField size="sm" placeholder="차량번호 · 호차 검색" value={query} onChange={setQuery} />
        {/* 차종 필터 — 디자인 가이드 Chips (component library Status/Icon Tab) */}
        <div className="chips type-chips" role="group" aria-label="차종 필터">
          {TYPES.map((t) => (
            <button key={t} type="button" className={type === t ? 'on' : ''} onClick={() => setType(t)} aria-pressed={type === t}>
              <span>{t}</span>
              <strong>{t === '전체' ? inJur.length : inJur.filter((v) => v.type === t).length}</strong>
            </button>
          ))}
        </div>
        <div className="vlist-head">
          <span style={{ width: 46, textAlign: 'center' }}>차종</span>
          <span style={{ flex: 1 }}>차량 · 운행 정보</span>
          <span className="vlist-head__st">상태</span>
          <span className="vlist-head__hist">이력</span>
        </div>
        <div className="vlist">
          {list.map((v) => {
            const st = VEHICLE_STATUS[v.status]
            const isSel = selected === v.i
            const endCheck = needsEndCheck(v)
            return (
              <div key={v.i} className={`vrow${isSel ? ' sel' : ''}`} onClick={() => onSelect(v.i)}>
                <span className="pbadge tone-etc vrow__type">{v.type}</span>
                <span className="vrow__info">
                  <b>{v.name}{v.sensor && <i className="vrow__sensor" title="노면·염분 센서 부착" aria-label="노면·염분 센서 부착" />}</b>
                  <small style={{ color: v.delayed || endCheck ? '#dc7200' : undefined }}>{v.info}{endCheck && ' · 종료 확인 필요'}</small>
                </span>
                {/* 상태 버튼 — Figma Button/Status Pill (Text Pill 규격 + Dot Grade 색) → 현재 작업 조회 */}
                <button
                  type="button"
                  className={`spill grade--${st.tone}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    openView(v.i, 'work')
                  }}
                  aria-label={`${v.name} ${st.label} · 현재 작업 보기`}
                >
                  {st.label}
                  <Icon name="chevron-right" size={12} />
                </button>
                {/* 이력 버튼 — 지난 작업 목록만 */}
                <button
                  type="button"
                  className="vrow__hist"
                  title="작업 이력"
                  onClick={(e) => {
                    e.stopPropagation()
                    openView(v.i, 'history')
                  }}
                  aria-label={`${v.name} 작업 이력 보기`}
                >
                  <Icon name="clock" size={16} />
                </button>
              </div>
            )
          })}
          {VEHICLES.length === 0 ? (
            <EmptyState title="제설 차량 데이터 없음" message="차량 단말(GPS) 수신 데이터가 없습니다. 차량이 운행을 시작하면 목록과 지도에 표시됩니다." />
          ) : list.length === 0 && <EmptyState message="조건에 맞는 차량이 없습니다." />}
        </div>
      </div>
    </div>
  )
}
