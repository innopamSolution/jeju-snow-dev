import { useEffect, useRef, useState } from 'react'
import { CalendarField, fmtDate } from './Controls'
import Icon from './Icon'

// 기간 선택 — 한 칸에 「시작일 ~ 종료일」을 보여 주고, 누르면 시작일·종료일을 고르는 창을 연다 (통계 · 융합 분석 공용)
export type RangeError = { field: 'from' | 'to' | 'both'; message: string }
// 기본 검수 (통계 화면 기존 규칙)
function defaultRangeCheck(f: string, t: string): RangeError | null {
  if (!f || !t) return { field: !f && !t ? 'both' : !f ? 'from' : 'to', message: '시작일과 종료일을 모두 선택하세요.' }
  if (f > t) return { field: 'to', message: '시작일이 종료일보다 늦습니다.' }
  if ((new Date(t).getTime() - new Date(f).getTime()) / 86400000 > 366) return { field: 'both', message: '분석 기간은 최대 1년입니다.' }
  return null
}
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
// 최근 N년 — 오늘을 종료일로 하는 꼭 N년 (예: 오늘 2026-12-24 → 1년 = 2025-12-25 ~ 2026-12-24)
function lastYears(n: number): [string, string] {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return [iso(new Date(next.getFullYear() - n, next.getMonth(), next.getDate())), iso(now)]
}
interface DateRangeProps {
  from: string
  to: string
  onChange: (from: string, to: string) => void
  validate?: (from: string, to: string) => RangeError | null
  live?: boolean // true: 고르는 즉시 검수해 오류 칸을 빨갛게 하고 [적용]을 막는다. false: [적용]을 누를 때 검수
  presets?: number[] // 「최근 N일」 단추. 빈 배열이면 없음
  yearPresets?: number[] // 「최근 N년」 단추 — 종료일도 오늘로 바꾼다
  note?: string // 창 아래 안내 한 줄
  width?: number | string
}
export default function DateRange({ from, to, onChange, validate = defaultRangeCheck, live = false, presets = [7, 30, 90], yearPresets = [], note, width = 290 }: DateRangeProps) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(from)
  const [t, setT] = useState(to)
  const [shown, setShown] = useState<RangeError | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const err = live ? validate(f, t) : shown
  const apply = () => {
    const e = validate(f, t)
    if (e) return setShown(e)
    onChange(f, t)
    setOpen(false)
  }
  const preset = (n: number) => {
    const end = new Date(t || to)
    const start = new Date(end)
    start.setDate(start.getDate() - n + 1)
    setF(start.toISOString().slice(0, 10))
    setShown(null)
  }
  return (
    <div className="daterange" ref={ref}>
      <button type="button" className="calendar" style={{ width }} aria-expanded={open} onClick={() => { setF(from); setT(to); setShown(null); setOpen((o) => !o) }}>
        <span>{fmtDate(from)} ~ {fmtDate(to)}</span>
        <Icon name="calendar" />
      </button>
      {open && (
        <div className="daterange__pop" role="dialog" aria-label="기간 선택">
          <div className="daterange__inputs">
            <CalendarField value={f} onChange={(v) => { setF(v); setShown(null) }} label="시작일" width={150} invalid={err?.field === 'from' || err?.field === 'both'} />
            <span>~</span>
            <CalendarField value={t} onChange={(v) => { setT(v); setShown(null) }} label="종료일" width={150} invalid={err?.field === 'to' || err?.field === 'both'} />
          </div>
          {presets.length > 0 && (
            <div className="label-tabs label-tabs--sm daterange__presets">
              {presets.map((n) => (
                <button key={n} type="button" onClick={() => preset(n)}>최근 {n}일</button>
              ))}
            </div>
          )}
          {yearPresets.length > 0 && (
            <div className="label-tabs label-tabs--sm daterange__presets">
              {yearPresets.map((n) => {
                const [yf, yt] = lastYears(n)
                const on = f === yf && t === yt
                return <button key={n} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => { setF(yf); setT(yt); setShown(null) }}>최근 {n}년</button>
              })}
            </div>
          )}
          {err ? <p className="daterange__err" role="alert">⚠ {err.message}</p> : note && <p className="daterange__note">{note}</p>}
          <div className="daterange__actions">
            <button type="button" className="btn btn--sm btn--outline" onClick={() => setOpen(false)}>취소</button>
            <button type="button" className="btn btn--sm btn--primary" disabled={live && !!err} onClick={apply}>적용</button>
          </div>
        </div>
      )}
    </div>
  )
}
