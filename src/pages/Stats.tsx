import { useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BP, useMedia } from '../useMedia'
import { Dropdown } from '../components/Controls'
import DateRange from '../components/DateRange'
import { DEFAULT_FILTER, GRADES, GRADE_COLORS, GRADE_OPTIONS, HAZARD_TYPES, SIDO, dongOptions, doneRate, statsData } from '../data/stats'
import type { AreaStat, StatsData, StatsFilter } from '../data/stats'
import './stats.css'

// UI-002 통계 — STA-001 제설 작업 현황 / STA-002 위험요소 발생 통계 / STA-008 지역별 조치 실적 및 통계
const UNITS = ['일', '주', '월']

export default function Stats() {
  // 조회 조건(draft)과 조회 버튼으로 확정된 조건(applied)을 분리 — 하나의 조회 조건으로 화면 전체 갱신
  const [draft, setDraft] = useState(DEFAULT_FILTER)
  const [applied, setApplied] = useState(DEFAULT_FILTER)
  const [loading, setLoading] = useState(false)
  const data = useMemo(() => statsData(applied), [applied])
  const set = (patch: Partial<StatsFilter>) => setDraft((d) => ({ ...d, ...patch }))

  const run = (next: StatsFilter) => {
    setLoading(true)
    setTimeout(() => {
      setApplied(next)
      setLoading(false)
    }, 350)
  }

  return (
    <div className="page-scroll">
      <div className="stats">
        <h2 className="page-title">통계</h2>
        {/* 조회 조건 */}
        <section className="card filter">
          <div className="filter__row">
            <Field label="분석 기간">
              <DateRange from={draft.from} to={draft.to} onChange={(from, to) => set({ from, to })} />
            </Field>
            <Field label="집계 단위"><Pills value={draft.unit} onChange={(unit) => set({ unit })} /></Field>
            <Field label="행정시"><Dropdown value={draft.sido} options={SIDO} onChange={(sido) => set({ sido, dong: '읍면동 전체' })} width={150} /></Field>
            <Field label="읍면동"><Dropdown value={draft.dong} options={dongOptions(draft.sido)} onChange={(dong) => set({ dong })} width={150} /></Field>
            <Field label="위험 유형"><Dropdown value={draft.hazard} options={HAZARD_TYPES} onChange={(hazard) => set({ hazard })} width={150} /></Field>
            <Field label="위험 등급"><Dropdown value={draft.grade} options={GRADE_OPTIONS} onChange={(grade) => set({ grade })} width={150} /></Field>
          </div>
          <div className="filter__actions">
            <button className="btn btn--gray" disabled={loading} onClick={() => { setDraft(DEFAULT_FILTER); run(DEFAULT_FILTER) }}>초기화</button>
            <button className="btn btn--primary" disabled={loading} onClick={() => run(draft)}>{loading ? '조회 중' : '조회'}</button>
          </div>
        </section>

        <div className={`stats__body${loading ? ' is-loading' : ''}`}>
          {data.empty ? <p className="card stats__empty">선택한 기간에 제설·위험 발생 기록이 없습니다. 분석 기간을 다시 선택하세요.</p> : <>
          <section className="stats__sec">
            <h2 className="stats__title">제설 작업 현황{(data.hazard !== '전체' || !data.grade.startsWith('전체')) && <small>위험 유형·등급 조건은 위험요소 통계에만 적용됩니다.</small>}</h2>
            <KpiRow kpi={data.kpi} />
          </section>

          <section className="stats__sec">
            <h2 className="stats__title">위험요소 발생 통계</h2>
            <div className="stats__row stats__row--occ">
              <TrendCard data={data} unit={applied.unit} />
              <TypeGradeCard data={data} />
            </div>
          </section>

          <section className="stats__sec">
            <h2 className="stats__title">지역별 조치 실적 및 통계</h2>
            <div className="stats__row stats__row--act">
              <ActionCard labels={data.labels} action={data.action} unit={applied.unit} />
              <CityCard cities={data.cities} />
              <DongCard key={applied.sido} cities={data.cities} />
            </div>
          </section>
          </>}
        </div>
      </div>
    </div>
  )
}

interface KpiProps {
  label: string
  value: string | number
  unit: string
  sub: ReactNode
  bar?: [number, string][]
}
function Kpi({ label, value, unit, sub, bar }: KpiProps) {
  return (
    <div className="kpi">
      <div className="kpi__top">
        <span className="kpi__label">{label}</span>
        <div className="kpi__value"><b>{value}</b><small>{unit}</small></div>
        {bar && (
          <div className="kpi__bar">
            {bar.map(([w, c], i) => <i key={i} style={{ flex: w, background: c }} />)}
          </div>
        )}
      </div>
      <p className="kpi__sub">{sub}</p>
    </div>
  )
}

// STA-001 제설 작업 현황 — 제설 필요 발생 · 제설 완료율 · 제설 완료 평균 시간
function KpiRow({ kpi }: { kpi: StatsData['kpi'] }) {
  const up = Number(kpi.prevDelta) >= 0
  const rate = kpi.need ? (kpi.done / kpi.need) * 100 : 0
  return (
    <div className="kpi-row">
      <Kpi label="제설 필요 발생" value={kpi.need.toLocaleString()} unit="건" sub={!kpi.need ? '이전 기간 대비 -' : <>이전 기간 대비 <span className={up ? 'up' : 'down'}>{up ? '▲' : '▼'} {Math.abs(Number(kpi.prevDelta))}%</span></>} />
      <Kpi label="제설 완료율" value={doneRate(kpi, 1)} unit="%" bar={[[rate, '#169c55'], [100 - rate, '#f2f4f7']]} sub={`완료 ${kpi.done.toLocaleString()} / 필요 ${kpi.need.toLocaleString()}건`} />
      <Kpi label="제설 완료 평균 시간" value={kpi.done ? `${kpi.avg.h}시간 ${kpi.avg.m}` : '-'} unit={kpi.done ? '분' : ''} sub="제설 필요 발생 → 제설 완료(운행 종료)" />
    </div>
  )
}

function Legend({ items, square }: { items: [name: string, color: string, dim?: boolean][]; square?: boolean }) {
  return (
    <div className={`legend-inline${square ? ' legend-inline--sq' : ''}`}>
      {items.map(([name, color, dim]) => <span key={name} style={{ opacity: dim ? 0.3 : 1 }}><i style={{ background: color }} />{name}</span>)}
    </div>
  )
}

const niceTop = (max: number, step: number) => Math.max(step, Math.ceil(max / step) * step)

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <small>{label}</small>
      {children}
    </div>
  )
}

function Pills({ value, onChange }: { value: string; onChange: (unit: string) => void }) {
  return (
    <div className="pill-tabs pills" role="radiogroup">
      {UNITS.map((u) => (
        <button key={u} role="radio" aria-checked={value === u} className={`pill${value === u ? ' on' : ''}`} onClick={() => onChange(u)}>{u}</button>
      ))}
    </div>
  )
}

// 위험요소 발생 추이 — 심각·경계·주의 라인 (가로 폭에 맞춰 늘어남)
function TrendCard({ data, unit }: { data: StatsData; unit: string }) {
  const VW = 1000
  const H = 174
  const { labels, series, shown } = data
  const maxVal = Math.max(...shown.flatMap((g) => series[g]), 1)
  const top = niceTop(maxVal, unit === '일' ? 20 : 100)
  const n = labels.length
  const xp = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100) // %
  const y = (v: number) => H - (v / top) * H
  const ticks = [4, 3, 2, 1, 0].map((k) => (top / 4) * k)
  const [hover, setHover] = useState<number | null>(null)
  const plotRef = useRef<HTMLDivElement>(null)
  const narrow = useMedia(BP.mobile)
  const step = Math.max(1, Math.ceil(n / (narrow ? 5 : 10)))
  return (
    <section className="card chart-card">
      <div className="chart-card__head">
        <div>
          <h3>위험요소 발생 추이 {data.hazard !== '전체' && <small className="trend__tag">{data.hazard}</small>}</h3>
          <p className="card__sub">{unit} 단위 · AI 위험등급별 발생 건수</p>
        </div>
        <Legend items={GRADES.map((g) => [g, GRADE_COLORS[g], !shown.includes(g)])} />
      </div>
      <div className="trend__chart">
        <div className="trend__y">
          {ticks.map((t, i) => <small key={i} style={{ top: (i * H) / 4 }}>{Math.round(t)}</small>)}
        </div>
        <div
          className="trend__plot"
          ref={plotRef}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = plotRef.current!.getBoundingClientRect() // 이벤트가 난 그 요소
            setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))))
          }}
        >
          {ticks.map((_, i) => <i key={i} className={`trend__grid${i === 4 ? ' base' : ''}`} style={{ top: (i * H) / 4 }} />)}
          <svg className="trend__svg" viewBox={`0 0 ${VW} ${H}`} preserveAspectRatio="none">
            {shown.map((g) => (
              <polyline key={g} fill="none" stroke={GRADE_COLORS[g]} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" points={series[g].map((v, i) => `${(xp(i) / 100) * VW},${y(v)}`).join(' ')} />
            ))}
            {hover != null && <line x1={(xp(hover) / 100) * VW} x2={(xp(hover) / 100) * VW} y1="0" y2={H} stroke="#d0d5dd" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
          </svg>
          {(hover != null || n === 1) && shown.map((g) => <span key={g} className="trend__dot" style={{ left: `${xp(hover ?? 0)}%`, top: y(series[g][hover ?? 0]), borderColor: GRADE_COLORS[g] }} />)}
          {labels.map((l, i) => (i % step === 0 ? <small key={i} className="xlab" style={{ left: `${xp(i)}%`, top: H + 6 }}>{l}</small> : null))}
          {hover != null && (
            <div className={`chart-tip${xp(hover) > 70 ? ' left' : ''}`} style={{ left: `${xp(hover)}%`, top: 0 }}>
              <b>{labels[hover]}</b>
              {shown.map((g) => <span key={g}><i style={{ background: GRADE_COLORS[g] }} />{g} {Math.round(series[g][hover])}건</span>)}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

// 유형·등급별 발생 — 기간 누적, 관심 등급 제외 (가로 누적 막대)
function TypeGradeCard({ data }: { data: StatsData }) {
  const { types, shown, hazard } = data
  const totals = types.map((t) => shown.reduce((s, g) => s + t[g], 0))
  const top = niceTop(Math.max(...totals, 1) * 1.15, 100)
  const tick = top > 600 ? 200 : 100
  const ticks = Array.from({ length: Math.floor(top / tick) + 1 }, (_, i) => i * tick)
  return (
    <section className="card chart-card">
      <div className="chart-card__head">
        <div>
          <h3>유형·등급별 발생</h3>
          <p className="card__sub">기간 누적 · 관심 등급 제외</p>
        </div>
        <Legend square items={GRADES.map((g) => [g, GRADE_COLORS[g], !shown.includes(g)])} />
      </div>
      <div className="hbar">
        <div className="hbar__labels">
          {types.map((t) => <span key={t.type} style={{ opacity: hazard !== '전체' && hazard !== t.type ? 0.3 : 1 }}>{t.type}</span>)}
        </div>
        <div className="hbar__plot">
          {ticks.map((t, i) => (
            <i key={t} className={`hbar__grid${i === 0 ? ' base' : ''}`} style={{ left: `calc((100% - 36px) * ${t / top})` }}><small>{t}</small></i>
          ))}
          {types.map((t, i) => (
            <div key={t.type} className="hbar__row" style={{ opacity: hazard !== '전체' && hazard !== t.type ? 0.3 : 1 }}>
              <span className="hbar__bar" style={{ width: `${(totals[i] / top) * 100}%` }}>
                {shown.map((g) => <i key={g} style={{ flex: t[g], background: GRADE_COLORS[g] }} title={`${t.type} · ${g} ${t[g]}건`} />)}
              </span>
              <b>{totals[i]}</b>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// 일별 조치 실적 — 조치 완료 / 미완료 누적 막대
function ActionCard({ labels, action, unit }: { labels: string[]; action: StatsData['action']; unit: string }) {
  const top = niceTop(Math.max(...action.map((a) => a.done + a.undone), 1), unit === '일' ? 30 : 300)
  const n = labels.length
  const step = Math.max(1, Math.ceil(n / 8))
  return (
    <section className="card chart-card">
      <div className="chart-card__head">
        <h3>{unit}별 위험요소 조치 실적</h3>
        <Legend square items={[['조치 완료', '#169c55'], ['미완료', '#d0d5dd']]} />
      </div>
      <div className="vbar">
        <div className="vbar__y">
          {[3, 2, 1, 0].map((k) => <small key={k}>{Math.round((top / 3) * k)}</small>)}
        </div>
        <div className="vbar__plot" style={{ gap: n > 62 ? 0 : 2 }}>
          {[0, 1, 2, 3].map((i) => <i key={i} className={`vbar__grid${i === 3 ? ' base' : ''}`} style={{ top: `${(i / 3) * 100}%` }} />)}
          {action.map((a, i) => (
            <div key={i} className="vbar__col" title={`${labels[i]} · 조치 완료 ${a.done}건 · 미완료 ${a.undone}건`}>
              <span style={{ height: `${((a.done + a.undone) / top) * 100}%` }}>
                {a.undone > 0 && <i style={{ flex: a.undone, background: '#d0d5dd' }} />}
                <i style={{ flex: a.done, background: '#169c55' }} />
              </span>
              {i % step === 0 && <small>{labels[i]}</small>}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

// STA-008 행정시별 통계 — 제설 현황을 먼저, 도로 위험 발생 빈도를 아래에 보조로 표시
const OCC = 'var(--p400)'
const DONE = '#169c55'
const UNDONE = '#d0d5dd'
function CityCard({ cities }: { cities: AreaStat[] }) {
  const maxOcc = Math.max(...cities.map((c) => c.occ), 1)
  const maxNeed = Math.max(...cities.map((c) => c.need), 1)
  return (
    <section className="card chart-card">
      <div className="chart-card__head"><h3>행정시별 통계</h3></div>
      <div className="city">
        <div className="city__block">
          <div className="city__head"><b>제설 현황</b><Legend square items={[['완료', DONE], ['미완료', UNDONE]]} /></div>
          {cities.map((c) => (
            <div key={c.name} className="city__row">
              <span>{c.name}</span>
              <div className="city__track"><AreaBar parts={[[c.done, DONE], [c.need - c.done, UNDONE]]} max={maxNeed} /></div>
              <p><b>{rateText(c)}</b><small>{c.done.toLocaleString()} / {c.need.toLocaleString()}건</small></p>
            </div>
          ))}
        </div>
        <div className="city__block">
          <div className="city__head"><b>도로 위험 발생 빈도</b></div>
          {cities.map((c) => (
            <div key={c.name} className="city__row">
              <span>{c.name}</span>
              <div className="city__track"><AreaBar parts={[[c.occ, OCC]]} max={maxOcc} /></div>
              <p><b>{c.occ.toLocaleString()}건</b></p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

const rateText = (x: AreaStat) => (x.need ? `${doneRate(x)}%` : '-')

function AreaBar({ parts, max }: { parts: [number, string][]; max: number }) {
  return (
    <span className="area-bar" style={{ width: `${(parts.reduce((s, [v]) => s + v, 0) / max) * 100}%` }}>
      {parts.map(([v, color], i) => v > 0 && <i key={i} style={{ flex: v, background: color }} />)}
    </span>
  )
}

// STA-008 읍면동별 통계 — 행정시를 골라 소속 읍면동을 제설 필요가 많은 순으로 표시
function DongCard({ cities }: { cities: StatsData['cities'] }) {
  const [name, setName] = useState(cities[0].name)
  const city = cities.find((c) => c.name === name) ?? cities[0]
  const rows = useMemo(() => [...city.rows].sort((a, b) => b.need - a.need || b.occ - a.occ), [city])
  const all = cities.flatMap((c) => c.rows) // 행정시를 바꿔도 막대 눈금은 같게
  const maxOcc = Math.max(...all.map((d) => d.occ), 1)
  const maxNeed = Math.max(...all.map((d) => d.need), 1)
  return (
    <section className="card chart-card">
      <div className="chart-card__head">
        <h3>읍면동별 통계 {cities.length === 1 && <span className="accent">· {city.name}</span>}</h3>
        {cities.length > 1 && (
          <div className="pill-tabs dong-tabs" role="radiogroup" aria-label="행정시">
            {cities.map((c) => <button key={c.name} role="radio" aria-checked={c === city} className={`pill${c === city ? ' on' : ''}`} onClick={() => setName(c.name)}>{c.name}</button>)}
          </div>
        )}
      </div>
      <div className="tbl-wrap" key={city.name} tabIndex={0}>
        <table className="dong">
          <thead>
            <tr><th>읍면동</th><th colSpan={2}>제설 현황 (완료 / 필요)</th><th>제설 완료율</th><th colSpan={2}>도로 위험 발생 빈도</th></tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.name}>
                <th scope="row">{d.name}</th>
                <td className="dong__bar"><AreaBar parts={[[d.done, DONE], [d.need - d.done, UNDONE]]} max={maxNeed} /></td>
                <td>{d.done} / {d.need}건</td>
                <td><b>{rateText(d)}</b></td>
                <td className="dong__bar dong__bar--sub"><AreaBar parts={[[d.occ, OCC]]} max={maxOcc} /></td>
                <td>{d.occ}건</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
