// 위험구간 목록 행 → 지도에 강조할 도로 구간 (링크 좌표)
// 노선.shp 링크에는 도로명이 없어, 이름을 아는 노선(ROUTES·제설 우선노선)은 그 노선의 링크 중 해당 행정동 구간을,
// 모르는 도로는 해당 행정동 링크 중 도로명으로 하나 고르고 끝이 이어진 링크를 붙인다 (목업 위치)
import { ALL_LINKS, ROUTES, admDongCenter, distKm } from './geo'
import type { LonLat } from './geo'
import { PRIORITY_ROUTES } from './priorityRoutes'

type Link = (typeof ALL_LINKS)[number]
const LINK = new Map(ALL_LINKS.map((l) => [l.id, l]))
const ALIAS: Record<string, string> = { '1100로': '1100도로', '516로': '5·16도로' }
const NAMED = new Set([...ROUTES.flatMap((r) => r.links), ...PRIORITY_ROUTES.flatMap((r) => r.links)])
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7)
const inDong = (l: Link, dong: string) => l.dong.endsWith(` ${dong}`)
const linkDist = (l: Link, p: LonLat) => Math.min(...l.coords.map((q) => distKm(q, p)))
const nearest = (ls: Link[], p: LonLat, n: number) => [...ls].sort((a, b) => linkDist(a, p) - linkDist(b, p)).slice(0, n)
const same = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4
const touches = (a: Link, b: Link) => [a.coords[0], a.coords.at(-1)!].some((p) => same(p, b.coords[0]) || same(p, b.coords.at(-1)!))

export function hazardRowLines(road: string, dong: string): LonLat[][] {
  const name = ALIAS[road] ?? road
  const center = admDongCenter(dong)
  const ids = ROUTES.find((r) => r.name === name)?.links ?? PRIORITY_ROUTES.find((r) => r.name === name)?.links
  if (ids) {
    const ls = ids.map((id) => LINK.get(id)).filter((l): l is Link => !!l)
    const here = ls.filter((l) => inDong(l, dong))
    if (here.length) return here.map((l) => l.coords)
    if (center) return nearest(ls, center, 2).map((l) => l.coords)
  }
  const inside = ALL_LINKS.filter((l) => inDong(l, dong))
  const unnamed = inside.filter((l) => !NAMED.has(l.id))
  const pool = unnamed.length ? unnamed : inside.length ? inside : center ? nearest(ALL_LINKS, center, 6) : []
  if (!pool.length) return []
  const base = pool[hash(road) % pool.length]
  const next = pool.filter((l) => l !== base && touches(l, base)).slice(0, 2)
  return [base, ...next].map((l) => l.coords)
}
