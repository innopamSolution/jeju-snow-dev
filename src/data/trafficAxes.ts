// 주요 교통량 축 (목업) — 「교통량축_목업_데이터정의_계산법_20261207.md」 기준
// 흐름: 교통 API 실시간 행(link_id) → axis_link_map(link_id ↔ 노선.shp id, weight) → 링크 값(3-1) → 축 값·상태(3-2·3-3)
//       → link_display(지도 선 색·굵기) · axis_status(툴팁) · hotspot(교통량 집중 교차점 상위 5)
// 실데이터 전이라 API 값은 md 5장 범위 안의 고정 난수다. link_id 는 표준노드링크 모양의 가짜 번호.
import { ALL_LINKS } from './geo'
import type { LonLat } from './geo'

// ── 1-3 축 정의 (근거 정리 문서 2-1 표, 2026-12-20) + 노선.shp 링크 ───────────
// 대상: 통제·통행 제한 이력이 있는 도로(통제 대상 · 체인 조건 간선)와 도심 간선. 노선.shp 노선명이 비어 있어 형상·연결성으로 판별
// 1100도로·5·16도로는 노선 전체가 아니라 경찰 통제 구간만:
//   1100도로 어승생삼거리(제1산록도로 접속, 39 북단) ~ 구탐라대사거리(210 남단, 중산간도로 접속)
//   5·16도로 첨단로입구삼거리(52 북단) ~ 서성로입구교차로(50 남단)
// 제1산록도로는 1100도로 39 링크를 같이 쓰므로 그 구간은 1100도로 축에만 둔다
// 추정(공간 매칭으로 교체 필요): 한창로(광평교차로 = 평화로 378·24 접속점), 애조로(평화로 서쪽 구간만 노선.shp에 있음), 노형로·연삼로·연북로·서광로·공항로
export type AxisGroup = '통제 대상' | '체인 조건 간선' | '도심'
type SampleKey = '광역' | '도심 동서' | '도심 남북'
interface AxisDef { id: string; name: string; group: AxisGroup; sample: SampleKey; basis: string; reason: string; dirs: [string, string]; links: number[] }
export const AXIS_DEFS: AxisDef[] = [
  // 통제 대상
  { id: 'AX01', name: '1100도로', group: '통제 대상', sample: '광역', basis: '지방도 1139 어승생삼거리~구탐라대사거리', reason: '7건 모두 통제 (1건은 소형만)', dirs: ['제주→서귀포', '서귀포→제주'], links: [39, 43, 44, 45, 46, 47, 48, 211, 210] },
  { id: 'AX02', name: '5·16도로', group: '통제 대상', sample: '광역', basis: '지방도 1131 첨단로입구~서성로입구', reason: '6건 통제, 1건 일부 구간 소형 체인', dirs: ['제주→서귀포', '서귀포→제주'], links: [52, 347, 51, 50] },
  { id: 'AX03', name: '비자림로', group: '통제 대상', sample: '광역', basis: '지방도 1112', reason: '전면 통제 3건, 소형 제한·체인 2건', dirs: ['봉개→평대', '평대→봉개'], links: [125, 126, 127, 348, 128, 129, 130, 352, 131, 104] },
  { id: 'AX04', name: '명림로', group: '통제 대상', sample: '광역', basis: 'road_name', reason: '전면 통제 1건, 소형 제한·체인 2건', dirs: ['번영로→비자림로', '비자림로→번영로'], links: [232, 231, 230, 229] },
  { id: 'AX05', name: '제1산록도로', group: '통제 대상', sample: '광역', basis: '지방도 1117', reason: '소형 제한·체인 이력', dirs: ['동→서', '서→동'], links: [40, 41, 38] },
  { id: 'AX06', name: '제2산록도로', group: '통제 대상', sample: '광역', basis: '지방도 1115', reason: '소형 제한·체인 이력', dirs: ['서→동', '동→서'], links: [382, 54, 55, 49] },
  { id: 'AX07', name: '첨단로', group: '통제 대상', sample: '광역', basis: 'road_name', reason: '소형 제한·체인 이력', dirs: ['남→북', '북→남'], links: [235] },
  { id: 'AX08', name: '서성로', group: '통제 대상', sample: '광역', basis: '지방도 1119', reason: '소형 제한·체인 이력', dirs: ['서귀포→성읍', '성읍→서귀포'], links: [160, 162, 163, 164, 165, 166, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177] },
  // 체인 조건 간선
  { id: 'AX11', name: '평화로', group: '체인 조건 간선', sample: '광역', basis: '지방도 1135', reason: '체인 2건, 5·16도로 통제 시 우회', dirs: ['제주→서귀포', '서귀포→제주'], links: [18, 387, 17, 383, 384, 16, 377, 376, 80, 79, 69] },
  { id: 'AX12', name: '번영로', group: '체인 조건 간선', sample: '광역', basis: '지방도 97', reason: '체인 3건', dirs: ['제주→표선', '표선→제주'], links: [240, 340, 339, 341, 342, 228, 227, 226, 132, 353, 133, 134, 135, 136, 137, 351, 138, 139, 140, 144, 143, 142, 141] },
  { id: 'AX13', name: '남조로', group: '체인 조건 간선', sample: '광역', basis: '지방도 1118', reason: '체인 3건', dirs: ['조천→남원', '남원→조천'], links: [123, 124, 355, 122, 354, 121, 349, 120, 119, 350, 371, 114, 113, 329] },
  { id: 'AX14', name: '한창로', group: '체인 조건 간선', sample: '광역', basis: '지방도 1116', reason: '체인 2건', dirs: ['한림→창천', '창천→한림'], links: [29, 28, 372, 27, 26, 25, 378, 24, 23] },
  { id: 'AX15', name: '애조로', group: '체인 조건 간선', sample: '광역', basis: 'road_name (평화로 서쪽)', reason: '체인 2건', dirs: ['애월→노형', '노형→애월'], links: [20, 37, 385] },
  // 도심 (전역 강설)
  { id: 'AX21', name: '노형로', group: '도심', sample: '도심 남북', basis: '1136 시내 구간', reason: '3년 연속 도내 최다 지점', dirs: ['남→북', '북→남'], links: [261, 258] },
  { id: 'AX22', name: '연삼로', group: '도심', sample: '도심 동서', basis: 'road_name', reason: '2026~27 우선 제설 대상', dirs: ['동→서', '서→동'], links: [262, 358, 280, 281, 301] },
  { id: 'AX23', name: '연북로', group: '도심', sample: '도심 동서', basis: 'road_name', reason: '2026~27 우선 제설 대상', dirs: ['동→서', '서→동'], links: [259, 282, 374, 283, 291, 343, 375, 234, 346, 233] },
  { id: 'AX24', name: '서광로', group: '도심', sample: '도심 동서', basis: 'road_name', reason: '2026~27 우선 제설 대상', dirs: ['동→서', '서→동'], links: [307, 244, 370] },
  { id: 'AX25', name: '공항로', group: '도심', sample: '도심 남북', basis: 'road_name (공항 진입)', reason: '2026~27 우선 제설 대상', dirs: ['공항 방향', '시내 방향'], links: [264, 265, 266] },
]

// ── 5장 목업 샘플 범위 · 평소 속도(TT₀ 대체) ───────────────────────────
const SAMPLE: Record<SampleKey | '기타', { tfvl: [number, number]; sped: [number, number]; usual: number }> = {
  광역: { tfvl: [1200, 2400], sped: [40, 70], usual: 60 },
  '도심 동서': { tfvl: [1800, 3000], sped: [18, 35], usual: 40 },
  '도심 남북': { tfvl: [1600, 3000], sped: [13, 30], usual: 35 },
  기타: { tfvl: [300, 1100], sped: [30, 45], usual: 45 },
}

// ── 3-3 상태 · 3-4 교통량 등급 ─────────────────────────────────────────
export type TrafficStatus = 0 | 1 | 2 | 9
export const STATUS_LABEL: Record<TrafficStatus, string> = { 0: '원활', 1: '서행', 2: '정체', 9: '정보 없음' }
export const STATUS_COLOR: Record<TrafficStatus, string> = { 0: '#16a34a', 1: '#f59e0b', 2: '#e11d48', 9: '#9aa3ae' }
export const statusOf = (r: number): TrafficStatus => (r < 1.2 ? 0 : r < 1.5 ? 1 : 2)
export const TFVL_CLASSES = [
  { cls: 1, label: '800 미만', min: 0, width: 1.5 },
  { cls: 2, label: '800~1,500', min: 800, width: 2.5 },
  { cls: 3, label: '1,500~2,200', min: 1500, width: 3.5 },
  { cls: 4, label: '2,200 이상', min: 2200, width: 5 },
]
export const HEAVY_TFVL = 2200 // 지도에 표기하는 교통량 많은 구간 (3-4 등급 4)
const tfvlClass = (v: number) => TFVL_CLASSES.reduce((c, t) => (v >= t.min ? t.cls : c), 1)
const worse = (a: TrafficStatus, b: TrafficStatus): TrafficStatus => (a === 9 ? b : b === 9 ? a : (Math.max(a, b) as TrafficStatus))

// ── 고정 난수 ──────────────────────────────────────────────────────────
const rnd = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000 }
const lerp = ([a, b]: [number, number], t: number) => a + (b - a) * Math.min(1, Math.max(0, t))
const pad = (n: number) => String(n).padStart(2, '0')
const NOW = new Date(Math.floor(Date.now() / 300_000) * 300_000) // 5분 단위 가공일시
export const UPDATED_AT = `${NOW.getFullYear()}-${pad(NOW.getMonth() + 1)}-${pad(NOW.getDate())} ${pad(NOW.getHours())}:${pad(NOW.getMinutes())}`
const PRCN_DT = UPDATED_AT.replace(/\D/g, '')

const LINK = new Map(ALL_LINKS.map((l) => [l.id, l]))

// ── 1-1 교통 API 실시간 행 · 1-4 axis_link_map ─────────────────────────
export interface TrafficApiRow { link_id: string; prcn_dt: string; tfvl: number; sped: number; ocpy_rate: number; trvl_hh: number }
export interface AxisLinkMap { axis_id: string; dir: number; link_id: string; shp_id: number; weight: number; seq: number }
export const API_ROWS: TrafficApiRow[] = []
export const AXIS_LINK_MAP: AxisLinkMap[] = []

AXIS_DEFS.forEach((a) => {
  const smp = SAMPLE[a.sample]
  const busy = rnd(a.id) // 축마다 붐비는 정도
  a.links.forEach((shp, seq) => {
    const len = LINK.get(shp)!.len
    // 노선.shp 링크 하나를 표준노드링크 1~2개가 덮는다 (긴 링크는 둘로). 몇 개는 매칭이 약해 coverage < 0.5
    const weak = a.links.length >= 8 && rnd(`weak${shp}`) < 0.05 // 짧은 축은 한 링크만 빠져도 30% 넘으므로 제외
    const parts = weak ? [0.4] : len > 1500 ? [0.55, 0.45] : [1]
    ;[0, 1].forEach((dir) => {
      parts.forEach((w, k) => {
        const link_id = `4${String(shp).padStart(5, '0')}${k}${dir + 1}00`
        const t = busy * 0.75 + rnd(`${link_id}s`) * 0.35 + (dir ? 0.08 : 0)
        const sped = Math.round(lerp(smp.sped, 1 - t))
        const tfvl = Math.round(lerp(smp.tfvl, 0.35 * t + 0.65 * rnd(`${link_id}v`)) / 10) * 10
        API_ROWS.push({ link_id, prcn_dt: PRCN_DT, tfvl, sped, ocpy_rate: Math.round(8 + 40 * t), trvl_hh: Math.round(((len * w) / 1000 / sped) * 3600) })
        AXIS_LINK_MAP.push({ axis_id: a.id, dir, link_id, shp_id: shp, weight: w, seq })
      })
    })
  })
})
const API = new Map(API_ROWS.map((r) => [r.link_id, r]))

// ── 3-1 링크 값 (shp 링크 s · 방향) ────────────────────────────────────
interface LinkDirValue { tfvl: number; sped: number; tt: number; coverage: number }
const linkValue = (axis: string, shp: number, dir: number): LinkDirValue => {
  const m = AXIS_LINK_MAP.filter((x) => x.axis_id === axis && x.shp_id === shp && x.dir === dir)
  const sw = m.reduce((s, x) => s + x.weight, 0)
  const tfvl = m.reduce((s, x) => s + x.weight * API.get(x.link_id)!.tfvl, 0) / sw // 가중평균
  const sped = sw / m.reduce((s, x) => s + x.weight / API.get(x.link_id)!.sped, 0) // 조화평균
  const len = LINK.get(shp)!.len
  return { tfvl, sped, tt: len / 1000 / sped * 60, coverage: sw }
}

// ── 3-2 · 3-3 축 값 / 4장 출력 ─────────────────────────────────────────
export interface AxisDirStatus { dir: string; status: TrafficStatus; avg_speed: number; tfvl: number; travel_min: number; delay_min: number }
export interface AxisStatus { axis_id: string; axis_name: string; group: AxisGroup; basis: string; reason: string; status: TrafficStatus; dirs: AxisDirStatus[]; coverage: number; updated_at: string }
export interface LinkDisplay { shp_id: number; axis_id: string; status: TrafficStatus; tfvl_class: number; tfvl: number; coords: LonLat[] }
export const AXIS_STATUS: AxisStatus[] = []
export const LINK_DISPLAY: LinkDisplay[] = []
const linkTfvl = new Map<number, number>() // 교차점 계산용 (양방향 평균)

AXIS_DEFS.forEach((a) => {
  const usual = SAMPLE[a.sample].usual
  const totalLen = a.links.reduce((s, id) => s + LINK.get(id)!.len, 0)
  const vals = [0, 1].map((dir) => a.links.map((shp) => ({ shp, len: LINK.get(shp)!.len, v: linkValue(a.id, shp, dir) })))
  // coverage 0.5 미만 링크는 정보 없음, 축 길이의 30% 이상이 정보 없음이면 축도 정보 없음
  const okLen = vals[0].filter((x) => x.v.coverage >= 0.5).reduce((s, x) => s + x.len, 0)
  const coverage = totalLen ? okLen / totalLen : 0
  const dirs = vals.map((rows, dir): AxisDirStatus => {
    const ok = rows.filter((x) => x.v.coverage >= 0.5)
    const L = ok.reduce((s, x) => s + x.len, 0) / 1000
    const TT = ok.reduce((s, x) => s + x.v.tt, 0)
    const TT0 = (L / usual) * 60
    const missing = !totalLen || 1 - coverage >= 0.3
    return {
      dir: a.dirs[dir],
      status: missing ? 9 : statusOf(TT / TT0),
      avg_speed: TT ? Math.round(L / (TT / 60)) : 0,
      tfvl: L ? Math.round(ok.reduce((s, x) => s + x.v.tfvl * x.len, 0) / 1000 / L / 10) * 10 : 0, // 길이 가중, 합산 금지
      travel_min: +TT.toFixed(1),
      delay_min: +(TT - TT0).toFixed(1),
    }
  })
  AXIS_STATUS.push({ axis_id: a.id, axis_name: a.name, group: a.group, basis: a.basis, reason: a.reason, status: worse(dirs[0].status, dirs[1].status), dirs, coverage: +coverage.toFixed(2), updated_at: UPDATED_AT })
  a.links.forEach((shp, i) => {
    const [d0, d1] = [vals[0][i].v, vals[1][i].v]
    const weak = d0.coverage < 0.5
    const st = weak ? 9 : worse(statusOf(usual / d0.sped), statusOf(usual / d1.sped)) // 지도는 나쁜 쪽 방향
    LINK_DISPLAY.push({ shp_id: shp, axis_id: a.id, status: st, tfvl_class: weak ? 1 : tfvlClass(Math.max(d0.tfvl, d1.tfvl)), tfvl: weak ? 0 : Math.round(Math.max(d0.tfvl, d1.tfvl) / 10) * 10, coords: LINK.get(shp)!.coords })
    linkTfvl.set(shp, (d0.tfvl + d1.tfvl) / 2)
  })
})
export const AXIS_BY_ID = Object.fromEntries(AXIS_STATUS.map((s) => [s.axis_id, s])) as Record<string, AxisStatus>

// 축 라벨 위치 — 축 가운데 링크의 가운데 점
export const AXIS_LABELS = AXIS_DEFS.filter((a) => a.links.length).map((a) => {
  const c = LINK.get(a.links[Math.floor(a.links.length / 2)])!.coords
  return { axis_id: a.id, at: c[Math.floor(c.length / 2)] }
})

// ── 3-5 교통량 집중 교차점 (상위 5) ────────────────────────────────────
// 노드 = 링크 끝점(10m 이내 병합), 축 링크가 지나고 접속 링크 3개 이상. 교통량 = 접속 링크 교통량 합
export interface Hotspot { rank: number; name: string; at: LonLat; tfvl_sum: number; axis_cnt: number }
const KM = [92.9, 111.0]
const near = (a: number[], b: number[]) => Math.hypot((a[0] - b[0]) * KM[0], (a[1] - b[1]) * KM[1]) < 0.01
const axisOf = new Map(AXIS_DEFS.flatMap((a) => a.links.map((id) => [id, a.id] as const)))
const nodes: { at: LonLat; links: number[] }[] = []
ALL_LINKS.forEach((l) => [l.coords[0], l.coords[l.coords.length - 1]].forEach((p) => {
  const n = nodes.find((x) => near(x.at, p))
  if (n) { if (!n.links.includes(l.id)) n.links.push(l.id) } else nodes.push({ at: p, links: [l.id] })
}))
export const HOTSPOTS: Hotspot[] = nodes
  .filter((n) => n.links.length >= 3 && n.links.some((id) => axisOf.has(id)))
  .map((n) => {
    const sum = n.links.reduce((s, id) => s + (linkTfvl.get(id) ?? lerp(SAMPLE.기타.tfvl, rnd(`etc${id}`))), 0)
    const axes = new Set(n.links.flatMap((id) => (axisOf.has(id) ? [axisOf.get(id)!] : [])))
    // 교차점 이름이 없어 만나는 축 이름으로 부른다 (축 하나면 행정동)
    const dong = LINK.get(n.links.find((id) => axisOf.has(id))!)!.dong.split(' ').pop()!
    const names = [...axes].map((id) => AXIS_DEFS.find((d) => d.id === id)!.name)
    return { rank: 0, name: names.length > 1 ? `${names.join('×')} 교차` : `${dong} ${names[0]}`, at: n.at, tfvl_sum: Math.round(sum / 10) * 10, axis_cnt: axes.size }
  })
  .sort((a, b) => b.tfvl_sum - a.tfvl_sum)
  .slice(0, 5)
  .map((h, i) => ({ ...h, rank: i + 1 }))
