// 제설 우선노선 — 제주도 2026~27 도로 제설대책(11.13 발표) 기준 3묶음, 형상은 노선.shp 링크 id
// 공식 발표에 1·2·3순위 번호가 없어 「간선 / 산간 / 도심」 묶음으로 표기한다 (Figma 1148:12663)
// 링크 매핑: 노선.shp 노선명 필드가 비어 있어 형상·연결성으로 판별. 도심 5개 노선은 추정 → 도로관리과 확인 필요
import { ALL_LINKS } from './geo'
import type { LonLat } from './geo'

export type PriorityTier = 'arterial' | 'mountain' | 'urban'
export const PRIORITY_TIERS: { key: PriorityTier; label: string; desc: string; color: string; width: number; dash?: number[] }[] = [
  { key: 'arterial', label: '간선도로 최우선', desc: '평화로 · 번영로 · 남조로 (산간 강설 시)', color: '#1D2B7A', width: 7 },
  { key: 'mountain', label: '산간도로 신속 정비', desc: '5·16도로 · 1100도로', color: '#5B6FE8', width: 5 },
  { key: 'urban', label: '도심·공항·항만 중점', desc: '연삼로 · 연북로 · 서광로 · 공항·항만 진입 (전역 강설 시)', color: '#1D2B7A', width: 3.5, dash: [6, 5] },
]
export const PRIORITY_TIER = Object.fromEntries(PRIORITY_TIERS.map((t) => [t.key, t])) as Record<PriorityTier, (typeof PRIORITY_TIERS)[number]>

const DEFS: { name: string; tier: PriorityTier; links: number[] }[] = [
  { name: '평화로', tier: 'arterial', links: [18, 387, 17, 383, 384, 16, 377, 376, 80, 79, 69] },
  { name: '번영로', tier: 'arterial', links: [240, 340, 339, 341, 342, 228, 227, 226, 132, 353, 133, 134, 135, 136, 137, 351, 138, 139, 140, 144, 143, 142, 141] },
  { name: '남조로', tier: 'arterial', links: [123, 124, 355, 122, 354, 121, 349, 120, 119, 350, 371, 114, 113, 329] },
  { name: '5·16도로', tier: 'mountain', links: [279, 386, 290, 237, 344, 236, 345, 52, 347, 125, 126, 51, 50, 365, 186, 187, 192, 193] },
  { name: '1100도로', tier: 'mountain', links: [359, 258, 300, 184, 183, 182, 180, 39, 43, 44, 45, 46, 47, 48, 211, 210, 197] },
  { name: '연삼로', tier: 'urban', links: [262, 358, 280, 281, 301] },
  { name: '연북로', tier: 'urban', links: [259, 282, 374, 283, 291, 343, 375, 234, 346, 233] },
  { name: '서광로', tier: 'urban', links: [307, 244, 370] },
  { name: '공항 진입로', tier: 'urban', links: [264, 265, 266] },
  { name: '항만 진입로', tier: 'urban', links: [270, 302] },
]

const LINK = new Map(ALL_LINKS.map((l) => [l.id, l.coords]))
export interface PriorityRoute { name: string; tier: PriorityTier; links: number[]; lines: LonLat[][] }
export const PRIORITY_ROUTES: PriorityRoute[] = DEFS.map((d) => ({
  name: d.name,
  tier: d.tier,
  links: d.links,
  lines: d.links.map((id) => LINK.get(id)).filter((c): c is LonLat[] => !!c),
}))

// 노선명 칩 — 간선·산간은 노선마다, 도심 5개는 북쪽 끝 위에 칩 하나로 묶는다
const mid = (r: PriorityRoute) => { const l = r.lines[Math.floor(r.lines.length / 2)]; return l[Math.floor(l.length / 2)] }
const urbanTop = PRIORITY_ROUTES.filter((r) => r.tier === 'urban').flatMap((r) => r.lines.flat()).reduce((a, b) => (b[1] > a[1] ? b : a))
export const PRIORITY_CHIPS: { label: string; tier: PriorityTier; at: LonLat; above?: boolean }[] = [
  ...PRIORITY_ROUTES.filter((r) => r.tier !== 'urban').map((r) => ({ label: r.name, tier: r.tier, at: mid(r) })),
  { label: '도심 주요도로 · 공항·항만 진입로', tier: 'urban', at: urbanTop, above: true },
]
