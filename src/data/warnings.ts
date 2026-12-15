// 위험 알림 카드 — 알림 목록이 기준이다
//   재결빙 위험   = 재결빙 위험 구간 알림(refreeze)
//   작업 누락 의심 = 미조치 알림
// 카드의 구간 수·최우선/최장 문구, 지도 대표 구간 마크는 모두 여기서 알림 목록으로 계산한다
import type { AlertItem } from './alerts'
import { SEGMENTS } from './segments'

export const isRefreezeAlert = (a: AlertItem) => !!a.refreeze
export const isMissingAlert = (a: AlertItem) => a.type === '미조치'
export const isWarnAlert = (a: AlertItem) => isRefreezeAlert(a) || isMissingAlert(a)

const RISK_RANK: Record<string, number> = { 심각: 0, 경계: 1, 주의: 2, 관심: 3 }
const segOf = (code: string) => SEGMENTS.find((s) => s.code === code)
const uniqSegs = (list: AlertItem[]) => [...new Set(list.map((a) => a.seg))]
// 재결빙 예상 시각 ('재결빙 위험 · 10:40 예상')
const predictAt = (a: AlertItem) => a.title.match(/(\d{1,2}:\d{2})\s*예상/)?.[1]
// 미조치 경과 시간 ('장기 미조치 6시간 경과', '위험 발생 후 3h')
const hoursOf = (a: AlertItem) => Number(`${a.title} ${a.desc}`.match(/(\d+)\s*(?:시간|h)/)?.[1] ?? 0)

export interface WarnCard {
  segs: string[] // 알림이 걸린 구간 코드 (중복 제거)
  top: string // 최우선(재결빙) / 최장(작업 누락) 문구
}
export interface WarnCards {
  refreeze: WarnCard
  missing: WarnCard
}

export function warnCards(alerts: AlertItem[], jur = '전체'): WarnCards {
  const inJur = alerts.filter((a) => jur === '전체' || segOf(a.seg)?.jur === jur)
  const rf = inJur.filter(isRefreezeAlert)
  const ms = inJur.filter(isMissingAlert)
  // 최우선: 구간 위험 등급이 높은 순 → 재결빙 예상 시각이 이른 순
  const rTop = [...rf].sort((a, b) => (RISK_RANK[segOf(a.seg)?.risk ?? ''] ?? 9) - (RISK_RANK[segOf(b.seg)?.risk ?? ''] ?? 9) || (predictAt(a) ?? '99').localeCompare(predictAt(b) ?? '99'))[0]
  // 최장: 미조치 경과 시간이 긴 순 → 먼저 들어온 알림 순
  const mTop = [...ms].sort((a, b) => hoursOf(b) - hoursOf(a) || a.time.localeCompare(b.time))[0]
  const rs = rTop && segOf(rTop.seg)
  const mseg = mTop && segOf(mTop.seg)
  const rAt = rTop && predictAt(rTop)
  return {
    refreeze: { segs: uniqSegs(rf), top: rTop ? `${rs ? `${rs.code} ${rs.road}` : rTop.seg} · ${rAt ? `${rAt} 재결빙 예상` : rTop.title}` : '' },
    missing: { segs: uniqSegs(ms), top: mTop ? `${mseg ? `${mseg.road} ${mseg.place}` : mTop.seg} · ${mTop.title}` : '' },
  }
}

// 지도 대표 구간 마크를 찍을 구간 — 위험 알림 카드에 나온 구간만
export const warnSegCodes = (alerts: AlertItem[]) => new Set(alerts.filter(isWarnAlert).map((a) => a.seg))
export const refreezeSegCodes = (alerts: AlertItem[]) => new Set(alerts.filter(isRefreezeAlert).map((a) => a.seg))

// 재결빙 주의 구간 레이어 (Figma 912:18766) — 구간별 예상 재결빙 시각 · 남은 분. 등급 구분 없이 한 색
//   기준 시각은 목업 고정값 (Figma 시안 K-12 10:40 → 65분)
export const REFREEZE_NOW = '09:35'
export const REFREEZE_COLOR = '#F93C65'
export interface RefreezeMark { at: string | null; min: number | null }
const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m }
export function refreezeMarks(alerts: AlertItem[]): Map<string, RefreezeMark> {
  const out = new Map<string, RefreezeMark>()
  alerts.filter(isRefreezeAlert).forEach((a) => {
    const at = predictAt(a) ?? null
    const min = at ? Math.max(0, toMin(at) - toMin(REFREEZE_NOW)) : null // 시각 없음 = 이미 발생
    const cur = out.get(a.seg)
    // 같은 구간 알림이 여럿이면 더 급한 쪽 (발생 > 이른 시각)
    if (cur && (cur.min === null || (min !== null && min >= cur.min))) return
    out.set(a.seg, { at, min })
  })
  return out
}
