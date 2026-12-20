import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useLocation, useOutletContext } from 'react-router-dom'
import Feature from 'ol/Feature.js'
import type { FeatureLike } from 'ol/Feature.js'
import type MapBrowserEvent from 'ol/MapBrowserEvent.js'
import type { Coordinate } from 'ol/coordinate.js'
import type { Pixel } from 'ol/pixel.js'
import type Polygon from 'ol/geom/Polygon.js'
import LineString from 'ol/geom/LineString.js'
import Point from 'ol/geom/Point.js'
import Draw from 'ol/interaction/Draw.js'
import type { DrawEvent } from 'ol/interaction/Draw.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { getArea, getLength } from 'ol/sphere.js'
import { boundingExtent } from 'ol/extent.js'
import { Stroke, Style, Fill, Circle as CircleStyle } from 'ol/style.js'
import Icon from '../components/Icon'
import { A } from '../assets'
import VehicleIcon, { JUR_COLORS, vehicleLabel, vehicleTypeColor } from '../components/VehicleIcon'
import { Checkbox, Radio } from '../components/Controls'
import type { LayoutContext } from '../components/Layout'
import { HAZARD_GRADE_STYLE, HAZARD_GRADES, HAZARD_LIST, VEHICLES, WORKING_MAP_IDS } from '../data/dashboard'
import { advanceVehicles, vehicleAt, vehicleFlip, vehicleHeading, vehicleTrail } from '../data/vehicleMotion'
import type { HazardItem } from '../data/dashboard'
import { hazardRowLines } from '../data/hazardRoute'
import { NO_VEHICLE_DATA } from '../data/demo'
import {
  CCTV_GEO, COUNT_COLORS, SURFACE_NONE, HAZARD_WIDTH, JEJU_CENTER, ROUTES, SURFACE_COLORS,
  ALL_LINKS, VEHICLES_GEO, WEATHER_GEO, admDongCenter, edgeMid, pointAlong, regionAtGeo,
} from '../data/geo'
import type { LonLat } from '../data/geo'
import { RISK_COLOR, ROUTE_SEGMENTS, SEGMENTS, STATE_COLOR, findSegment, segAt, segName, segWeather } from '../data/segments'
import { roadSensor } from '../data/roadSensor'
import { alertStore } from '../data/alerts'
import { REFREEZE_COLOR, refreezeMarks, warnSegCodes } from '../data/warnings'
import { useStore } from '../store'
import { AXIS_BY_ID, LINK_DISPLAY } from '../data/trafficAxes'
import { PRIORITY_CHIPS, PRIORITY_ROUTES, PRIORITY_TIER, PRIORITY_TIERS } from '../data/priorityRoutes'
import type { PriorityTier } from '../data/priorityRoutes'
import { HAS_VWORLD, createBaseLayers, createCadastralLayer } from '../map/basemap'
import { fromLonLat, toLonLat, useOlMap } from '../map/useOlMap'
import DashboardPanel from './dashboard/DashboardPanel'
import VehiclePanel from './dashboard/VehiclePanel'
import { CLIP_FLOAT_HOST } from './dashboard/WorkVideo'
import type { ClipView, OnClipView } from './dashboard/WorkVideo'
import type { OnWorkView, WorkView } from './dashboard/pastWork'
import { BP, useMedia } from '../useMedia'
import './dashboard.css'

// UI-SIRS-001-01 ~ 04 통합 관제 대시보드 — OpenLayers + K-Geo플랫폼(브이월드) 배경지도
const BASE_LAYERS = ['기상정보', '연속지적도', '주요 교통량 축', '제설 우선노선'] // 적설 감시 CCTV는 레이어 목록에서 숨김 (마커 코드는 남겨 둠)
const SECTION_LAYERS = ['상습 결빙 구간', '재결빙 주의 구간', '적설·결빙 위험구간']
const MODES = [
  { key: 'status', label: '제설 작업 상태' },
  { key: 'count', label: '제설 작업 횟수' },
  { key: 'surface', label: '노면 상태' },
]
// 기본망(상태 없는 노선)과 같은 회색 얇은 선 — 제설 작업 상태의 「미작업」도 이 선으로 그린다
const NETWORK_COLOR = 'rgba(142,150,163,0.75)'
const NETWORK_WIDTH = 1.9
const LEGENDS: Record<string, { title: string; items: [string | null, string][] }> = {
  status: { title: '구간', items: [[NETWORK_COLOR, '미작업'], ['#df7300', '제설 필요'], ['#ffb020', '진행'], ['#169c55', '완료']] }, // 재결빙 주의는 「구간 정보」 묶음으로 이동
  count: { title: '제설 횟수', items: [0, 1, 2, 3, 4, 5].map((n) => [n ? COUNT_COLORS[Math.min(n, 5)] : NETWORK_COLOR, n === 5 ? '5회 이상' : n ? `${n}회` : '미작업']) }, // 0회 = 미작업은 작업 상태의 미작업과 같은 회색 얇은 선
  surface: { title: '노면 상태', items: NO_VEHICLE_DATA ? [[SURFACE_NONE, '노면 정보 없음']] : Object.entries(SURFACE_COLORS).map(([k, c]) => [c, k]) },
}
const HAZARD_LAYER = '적설·결빙 위험구간'
const TRAFFIC_LAYER = '주요 교통량 축'
const PRIORITY_LAYER = '제설 우선노선'
const HAZARD_LEGEND = HAZARD_GRADES.map((g) => [g, HAZARD_GRADE_STYLE[g].line] as const)
const STATE_LINE: Record<string, string> = { 미작업: NETWORK_COLOR, '제설 필요': '#df7300', 진행중: '#ffb020', 완료: '#169c55' }
const PANEL_DESKTOP = 426
const mq = (q: string) => typeof window !== 'undefined' && window.matchMedia(q).matches
const segGeo = segAt

type Tool = 'distance' | 'area'
// 스타일 함수가 읽는 지도 상태
interface LiveState {
  mode: string
  selectedMapId: number | null
  tab: string
  segCode: string | null
}
type LineLayer = VectorLayer<VectorSource<Feature>>
interface MapLayers {
  base: ReturnType<typeof createBaseLayers>
  cadastral: ReturnType<typeof createCadastralLayer>
  network: LineLayer
  traffic: LineLayer
  routes: LineLayer
  priority: LineLayer
  hazards: LineLayer
  hazardPick: LineLayer // 위험구간 목록에서 고른 도로 구간
  refreezeHalo: LineLayer // 재결빙 주의 구간 — 등급색 헤일로 (본선 아래)
  refreezeLine: LineLayer // 재결빙 주의 구간 — 점선 중심선 · 양끝 흰 점 (본선 위)
  trails: LineLayer
  clip: LineLayer // 재생 중인 작업 영상의 촬영 구간
  work: LineLayer // 작업 이력에서 고른 작업의 경로
  measureLayer: LineLayer
}

export default function Dashboard() {
  const { setToast } = useOutletContext<LayoutContext>()
  const location = useLocation()
  const [layers, setLayers] = useState(() => new Set(['기상정보', '연속지적도'])) // 교통량 축·우선노선·적설·결빙 예측은 켤 때 범례와 함께 표시
  const isMobile = useMedia(BP.mobile)
  const PANEL_W = isMobile ? 0 : PANEL_DESKTOP // 모바일은 하단 시트라 지도 가로를 가리지 않는다
  const [layerOpen, setLayerOpen] = useState(() => !mq(BP.mobile))
  const [mode, setMode] = useState('status')
  const modeRef = useRef(mode) // 지도 이벤트(pointermove)에서 현재 레이어를 읽기 위한 사본
  useEffect(() => { modeRef.current = mode }, [mode])
  const [hoverRoute, setHoverRoute] = useState<string | null>(null) // 제설 작업 횟수 — 마우스를 올린 노선
  const [basemap, setBasemap] = useState('normal')
  const [tab, setTab] = useState('dashboard')
  const [panelOpen, setPanelOpen] = useState(() => !mq(BP.narrow))
  const [routeTip, setRouteTip] = useState<{ text: string; x: number; y: number } | null>(null) // 교통량 축·우선노선 툴팁 { text, x, y }
  const [legendOpen, setLegendOpen] = useState(() => !mq(BP.mobile))
  const [segCode, setSegCode] = useState<string | null>(null) // 처음에는 구간 팝업을 열지 않는다
  // 알림 목록이 기준 — 위험 알림 카드에 나온 구간에만 대표 구간 마크를 찍는다
  const alerts = useStore(alertStore)
  const warnSegs = warnSegCodes(alerts)
  const rfMarks = refreezeMarks(alerts)
  const rfKey = [...rfMarks].map(([k, m]) => `${k}:${m.at}`).join('|')
  const [hazardSel, setHazardSel] = useState<string | null>(null) // 위험구간 목록에서 고른 행 (지도 띠 클릭과 공유)
  // 고른 위험구간의 구간 카드 위치 · 그 자리 노선 구간 코드 (제설 상태·위험요소·강수량을 가져온다)
  const [hazardAt, setHazardAt] = useState<{ at: LonLat; code: string | null } | null>(null)
  const [selected, setSelected] = useState<number | null>(null) // VEHICLES index
  const [sensorOpen, setSensorOpen] = useState(false) // 도로센서 정보 팝업
  const [sensorDrag, setSensorDrag] = useState({ x: 0, y: 0 }) // 팝업을 끌어 옮긴 거리
  const sensorDragStart = useRef<{ px: number; py: number; x: number; y: number } | null>(null)
  const [tool, setTool] = useState<Tool | null>(null) // 'distance' | 'area'
  const [measure, setMeasure] = useState<{ text: string; at: LonLat } | null>(null) // { text, at }
  const [clipView, setClipView] = useState<ClipView | null>(null) // 재생 중인 작업 영상의 촬영 구간
  const onClipView = useCallback<OnClipView>((v, key) => setClipView((cur) => v ?? (cur?.key === key ? null : cur)), [])
  const [workView, setWorkView] = useState<WorkView | null>(null) // 작업 이력에서 고른 작업 (경로 · 시작 · 종료 · 이벤트)
  const onWorkView = useCallback<OnWorkView>((v, key) => setWorkView((cur) => v ?? (cur?.key === key ? null : cur)), [])

  // 지도 상태를 스타일 함수에서 읽기 위한 ref
  const live = useRef<LiveState>({ mode, selectedMapId: null, tab, segCode: null })
  const selectedVehicle = selected != null ? VEHICLES[selected] : null
  const selectedMapId = selectedVehicle?.mapId ?? null
  live.current = { mode, selectedMapId, tab, segCode: tab === 'dashboard' ? segCode : null }

  const layerRefs = useRef({} as MapLayers) // 지도 생성(useOlMap effect) 때 layers() 에서 채운다
  const { elRef, mapRef, tick, pixelOf } = useOlMap({
    center: JEJU_CENTER,
    zoom: 10.3,
    layers: () => {
      const base = createBaseLayers()
      const cadastral = createCadastralLayer()
      // 실제 노선 링크 전체 (회색 기본망) — 우선노선·교통량 축보다 아래
      const network = new VectorLayer({ source: new VectorSource({ features: ALL_LINKS.map((l) => new Feature(new LineString(l.coords.map((c) => fromLonLat(c))))) }), style: NETWORK_STYLE })
      const routes = new VectorLayer({ source: new VectorSource(), style: (f) => routeStyle(f, live.current), updateWhileAnimating: true, updateWhileInteracting: true })
      // 주요 교통량 축: 근거 정리 2-1 표에서 구분이 「통제 대상」인 도로만, 한 가지 색·굵기의 반투명 보라 띠로 제설 작업·노면 노선 위에 겹친다
      const traffic = new VectorLayer({
        source: new VectorSource({
          features: LINK_DISPLAY.filter((d) => AXIS_BY_ID[d.axis_id].group === '통제 대상').map((d) => { const f = new Feature(new LineString(d.coords.map((c) => fromLonLat(c)))); f.setProperties({ axis: d.axis_id, tfvl: d.tfvl }); return f }),
        }),
        style: TRAFFIC_STYLE,
        visible: false,
        updateWhileAnimating: true,
        updateWhileInteracting: true,
      })
      // 제설 우선노선: 노선.shp 링크마다 feature 하나, 묶음(간선·산간·도심)별 색·굵기·점선
      const priority = new VectorLayer({
        source: new VectorSource({
          features: PRIORITY_ROUTES.flatMap((r) => r.lines.map((l) => { const f = new Feature(new LineString(l.map((c) => fromLonLat(c)))); f.set('tier', r.tier); return f })),
        }),
        style: (f) => PRIORITY_STYLE[f.get('tier') as PriorityTier],
        visible: false,
        updateWhileAnimating: true,
        updateWhileInteracting: true,
      })
      const hazards = new VectorLayer({ source: new VectorSource(), style: hazardStyle, updateWhileAnimating: true, updateWhileInteracting: true })
      // 레이어를 켜지 않아도 대응등급 색으로 강조 (켰을 때와 같은 선택 표기)
      const hazardPick = new VectorLayer({ source: new VectorSource(), style: (f) => HAZARD_PICK_STYLE[f.get('grade') as string] ?? HAZARD_PICK_STYLE.심각 })
      const trails = new VectorLayer({ source: new VectorSource(), style: (f) => trailStyle(f, live.current) })
      const refreezeHalo = new VectorLayer({ source: new VectorSource(), style: refreezeHaloStyle, visible: false, updateWhileAnimating: true, updateWhileInteracting: true })
      const refreezeLine = new VectorLayer({ source: new VectorSource(), style: refreezeLineStyle, visible: false, updateWhileAnimating: true, updateWhileInteracting: true })
      const clip = new VectorLayer({ source: new VectorSource(), style: CLIP_STYLE })
      const work = new VectorLayer({ source: new VectorSource(), style: (f) => (f.get('clip') ? WORK_CLIP_STYLE : f.get('snow') ? WORK_STYLE : WORK_MOVE_STYLE) })
      const measureLayer = new VectorLayer({
        source: new VectorSource(),
        style: new Style({ stroke: new Stroke({ color: '#312f82', width: 2.5, lineDash: [6, 4] }), fill: new Fill({ color: 'rgba(55,52,143,0.15)' }), image: new CircleStyle({ radius: 4, fill: new Fill({ color: '#fff' }), stroke: new Stroke({ color: '#312f82', width: 2 }) }) }),
      })
      // 노선 라인: 구간(실제 링크)마다 feature 하나
      ROUTES.forEach((r) =>
        r.edges.forEach((e, i) => {
          const f = new Feature(new LineString(e.map((c) => fromLonLat(c))))
          f.setProperties({ route: r.name, idx: i, code: ROUTE_SEGMENTS.find((e) => e.route === r.name && e.idx === i)!.code, state: r.states[i], count: r.counts[i], surface: r.surface[i] })
          routes.getSource()!.addFeature(f)
        }),
      )
      // 위험구간 띠: 우측 위험구간 목록(HAZARD_LIST)과 같은 데이터 — 목록 행마다 해당 도로 구간 링크
      HAZARD_LIST.forEach((g) => g.rows.forEach((row) => hazardRowLines(row.road, row.dong).forEach((l) => {
        const f = new Feature(new LineString(l.map((c) => fromLonLat(c))))
        f.setProperties({ hazard: row })
        hazards.getSource()!.addFeature(f)
      })))
      // 차량 진행 궤적: 지나온 경로를 잘게 나눠 차량 쪽으로 갈수록 진해지게 그린다
      VEHICLES_GEO.filter((v) => WORKING_MAP_IDS.has(v.id)).forEach((v) => {
        splitPath(vehicleTrail(v.id).map((c) => fromLonLat(c)), TRAIL_PARTS).forEach((seg, i, all) => {
          const f = new Feature(new LineString(seg))
          f.setProperties({ vehicle: v.id, part: i, fade: (i + 1) / all.length })
          trails.getSource()!.addFeature(f)
        })
      })
      layerRefs.current = { base, cadastral, network, traffic, routes, priority, hazards, hazardPick, refreezeHalo, refreezeLine, trails, clip, work, measureLayer }
      // 재결빙 헤일로는 본선(routes) 아래 → 작업 상태 색을 가리지 않는다. 점선 중심선·끝점은 위험구간 띠 위
      return [...base.normal, ...(base.satellite ?? []), ...(cadastral ? [cadastral] : []), network, refreezeHalo, routes, priority, traffic, hazards, hazardPick, refreezeLine, trails, work, clip, measureLayer]
    },
  })

  // 노선 구간 클릭 → 구간 정보 팝업, 위험구간 띠 클릭 → 목록에서 그 행 선택, 마우스를 올리면 포인터 커서
  useEffect(() => {
    const map = mapRef.current! // useOlMap 의 effect 가 먼저 실행돼 지도가 있다
    const { hazards, traffic, routes } = layerRefs.current
    const hitEdge = (pixel: Pixel) => map.forEachFeatureAtPixel(pixel, (f): string | undefined => f.get('code'), { layerFilter: (l) => l === routes, hitTolerance: 6 })
    const hitRoute = (pixel: Pixel) => map.forEachFeatureAtPixel(pixel, (f): string | undefined => f.get('route'), { layerFilter: (l) => l === routes, hitTolerance: 6 })
    const hit = (pixel: Pixel) => map.forEachFeatureAtPixel(pixel, (f): HazardItem | undefined => f.get('hazard'), { layerFilter: (l) => l === hazards, hitTolerance: 4 })
    const hitTraffic = (pixel: Pixel) => map.forEachFeatureAtPixel(pixel, (f): { name: string; tfvl: number } | undefined => ({ name: AXIS_BY_ID[f.get('axis') as string].axis_name, tfvl: f.get('tfvl') as number }), { layerFilter: (l) => l === traffic, hitTolerance: 2 })
    const onClick = (e: MapBrowserEvent) => {
      if (drawRef.current) return
      // 노선 구간 하나를 고르면 그 구간 정보 팝업
      // 위험구간 띠가 노선 위에 겹쳐 있으므로 띠를 먼저 본다
      const z = layerRefs.current.hazards.getVisible() && hit(e.pixel)
      if (z) { setTab('dashboard'); hazardRowRef.current(z, false, toLonLat(e.coordinate) as LonLat); return }
      if (NO_VEHICLE_DATA) return // 알림 없음 — 구간 정보 팝업도 없다
      const code = hitEdge(e.pixel)
      if (code) { setSegCode(code); setTab('dashboard'); return }
      const r = hitTraffic(e.pixel)
      const s = r && SEGMENTS.find((x) => x.road === r.name)
      if (s) { setSegCode(s.code); setTab('dashboard') }
    }
    const onMove = (e: MapBrowserEvent) => {
      if (e.dragging || drawRef.current) return
      const z = layerRefs.current.hazards.getVisible() && hit(e.pixel)
      const edge = !z && !NO_VEHICLE_DATA && hitEdge(e.pixel)
      const r = !edge && !z && hitTraffic(e.pixel)
      map.getTargetElement()!.style.cursor = edge || z || r ? 'pointer' : ''
      const tip = z ? `${z.road} · ${z.dong} · ${z.grade}` : r ? r.name : null
      setRouteTip(tip ? { text: tip, x: e.pixel[0], y: e.pixel[1] } : null)
      // 제설 작업 횟수 레이어 — 노선에 마우스를 올린 동안만 그 노선의 구간별 횟수 라벨을 보인다
      const rn = modeRef.current === 'count' && !z ? hitRoute(e.pixel) ?? null : null
      setHoverRoute((cur) => (cur === rn ? cur : rn))
    }
    map.on('singleclick', onClick)
    map.on('pointermove', onMove)
    return () => { map.un('singleclick', onClick); map.un('pointermove', onMove) }
  }, [mapRef])

  // 레이어 표시 상태 동기화
  useEffect(() => {
    const { base, cadastral, traffic, routes, priority, hazards, trails } = layerRefs.current
    base.normal.forEach((l) => l.setVisible(basemap === 'normal' || !base.satellite))
    base.satellite?.forEach((l) => l.setVisible(basemap === 'satellite'))
    cadastral?.setVisible(layers.has('연속지적도'))
    hazards.setVisible(layers.has(HAZARD_LAYER))
    traffic.setVisible(layers.has(TRAFFIC_LAYER))
    priority.setVisible(layers.has(PRIORITY_LAYER))
    routes.changed()
    trails.changed()
  }, [basemap, layers, tab, mode, selectedMapId, segCode])

  // 재결빙 주의 구간 — 알림이 바뀌면 구간 선을 다시 만든다. 위험구간 띠와 겹치면 헤일로를 22px로 넓힌다
  useEffect(() => {
    const { refreezeHalo, refreezeLine, hazards } = layerRefs.current
    const on = layers.has('재결빙 주의 구간') && !NO_VEHICLE_DATA
    const hazOn = layers.has(HAZARD_LAYER)
    refreezeHalo.setVisible(on)
    refreezeLine.setVisible(on)
    const hs = refreezeHalo.getSource()!
    const ls = refreezeLine.getSource()!
    hs.clear()
    ls.clear()
    if (!on) return
    const hazGeoms = hazOn ? hazards.getSource()!.getFeatures().map((f) => f.getGeometry()!) : []
    rfMarks.forEach((_m, code) => {
      const e = refreezeEdge(code)
      if (!e) return
      const coords = e.map((c) => fromLonLat(c))
      const line = new LineString(coords)
      const overlap = hazGeoms.some((g) => coords.some((c) => { const q = g.getClosestPoint(c); return Math.hypot(q[0] - c[0], q[1] - c[1]) < 40 }))
      const halo = new Feature(line)
      halo.set('wide', overlap)
      hs.addFeature(halo)
      const center = new Feature(line.clone())
      center.set('rf', true)
      ls.addFeature(center)
      ;[coords[0], coords[coords.length - 1]].forEach((c) => { const d = new Feature(new Point(c)); d.set('end', true); ls.addFeature(d) })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, rfKey])

  // 지도 가운데(우측 패널 제외) 좌표 → 행정구역 경로
  const size = mapRef.current?.getSize() ?? [1246, 919]
  const visibleCenterPx = [(size[0] - (panelOpen ? PANEL_W : 0)) / 2, size[1] / 2]
  const centerCoord = mapRef.current?.getCoordinateFromPixel(visibleCenterPx)
  const region = regionAtGeo(centerCoord ? toLonLat(centerCoord) : JEJU_CENTER)

  const flyTo = (lonlat: LonLat, zoom = 12.5) => {
    const view = mapRef.current?.getView()
    if (!view) return
    const res = view.getResolutionForZoom(zoom)
    const c = fromLonLat(lonlat)
    view.animate({ center: [c[0] + (panelOpen ? (PANEL_W / 2) * res : 0), c[1]], zoom, duration: 450 })
  }
  const fitTo = (coords: LonLat[], duration = 450, maxZoom = 13) => {
    mapRef.current?.getView().fit(boundingExtent(coords.map((c) => fromLonLat(c))), { padding: isMobile ? [70, 44, 70, 44] : [60, panelOpen ? PANEL_W + 60 : 80, 40, layerOpen ? 260 : 60], duration, maxZoom })
  }
  // 제주 전역 보기 — 처음 열 때와 '제설 작업 상태'로 돌아올 때
  const fitIsland = (duration?: number) => fitTo([...ROUTES.flatMap((r) => r.coords), ...WEATHER_GEO.map((w) => w.at)], duration)
  useEffect(() => {
    // 레이아웃이 확정된 뒤 지도 크기를 다시 재고 맞춘다
    const t = setTimeout(() => {
      mapRef.current?.updateSize()
      fitIsland(0)
    }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile])

  // 작업 영상 재생 중 — 촬영 구간을 강조하고 지도를 그 구간으로 옮긴다. 재생을 닫으면 원래 화면으로 돌아간다
  const clipKey = clipView?.key ?? null
  const savedView = useRef<{ center: Coordinate; zoom: number } | null>(null)
  useEffect(() => {
    const src = layerRefs.current.clip?.getSource()
    const view = mapRef.current?.getView()
    if (!src || !view) return
    src.clear()
    if (!clipView || clipView.path.length < 2) {
      if (savedView.current) view.animate({ ...savedView.current, duration: 450 })
      savedView.current = null
      return
    }
    src.addFeature(new Feature(new LineString(clipView.path.map((c) => fromLonLat(c)))))
    if (!savedView.current) savedView.current = { center: view.getCenter()!, zoom: view.getZoom()! }
    fitTo(clipView.path, 450, 15)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipKey])

  // 작업 이력에서 고른 작업 — 작업 경로를 그리고 그 경로로 지도를 옮긴다. 접으면 원래 화면으로 돌아간다
  const workKey = workView?.key ?? null
  const workSaved = useRef<{ center: Coordinate; zoom: number } | null>(null)
  useEffect(() => {
    const src = layerRefs.current.work?.getSource()
    const view = mapRef.current?.getView()
    if (!src || !view) return
    src.clear()
    if (!workView) {
      if (workSaved.current) view.animate({ ...workSaved.current, duration: 450 })
      workSaved.current = null
      return
    }
    const line = new Feature(new LineString(workView.path.map((c) => fromLonLat(c))))
    line.set('snow', workView.snow)
    src.addFeature(line)
    // 녹화 영상 촬영 구간 — 재생 전에도 어디서 찍었는지 보이게
    workView.clips.forEach((c) => {
      const f = new Feature(new LineString(c.path.map((p) => fromLonLat(p))))
      f.set('clip', true)
      src.addFeature(f)
    })
    if (!workSaved.current) workSaved.current = { center: view.getCenter()!, zoom: view.getZoom()! }
    fitTo(workView.path, 450, 14)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workKey])

  // 알림 선택 → 해당 구간으로 지도 이동 (UC-EVT-001 기본 흐름 4)
  const focus = location.state
  useEffect(() => {
    if (!focus?.focusSeg) return
    const s = findSegment(focus.focusSeg)
    if (!s) return
    setMode('status')
    setTab('dashboard')
    setSelected(null)
    setSegCode(s.code)
    setTimeout(() => flyTo(segGeo(s), 12.5), 60)
    setToast(`${segName(s)} 구간으로 이동했습니다.`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.nonce])

  // 위험구간 목록 행(또는 지도의 띠) 선택 → 해당 도로 구간을 강조하며 그 구간으로 이동 (레이어는 켜지 않는다)
  // 지도에서 띠를 누른 경우(move=false)는 지도를 움직이지 않고 목록에서 그 행만 선택한다. 목록에서 같은 행을 다시 누르면 해제
  const showHazardRow = (row: HazardItem, move = true, clickAt?: LonLat) => {
    const src = layerRefs.current.hazardPick.getSource()!
    src.clear()
    // 목록에서 이미 고른 행을 한 번 더 누르면 선택 해제
    if (move && row.id === hazardSel) { setHazardSel(null); return }
    const lines = hazardRowLines(row.road, row.dong)
    setHazardSel(row.id)
    setSegCode(null)
    lines.forEach((l) => { const f = new Feature(new LineString(l.map((c) => fromLonLat(c)))); f.set('grade', row.grade); src.addFeature(f) })
    // 구간 카드(Figma 760:17147) 자리 — 지도에서 누른 곳, 목록에서 골랐으면 가장 긴 링크의 가운데
    const longest = lines.reduce<LonLat[] | null>((b, l) => (!b || l.length > b.length ? l : b), null)
    const at = clickAt ?? (longest ? longest[Math.floor(longest.length / 2)] : admDongCenter(row.dong))
    const near = at && layerRefs.current.routes.getSource()!.getClosestFeatureToCoordinate(fromLonLat(at))
    setHazardAt(at ? { at, code: (near?.get('code') as string | undefined) ?? null } : null)
    if (!move) return
    if (isMobile) setPanelOpen(false)
    if (!lines.length) {
      const at = admDongCenter(row.dong)
      if (at) flyTo(at, 13.5)
      return
    }
    fitTo(lines.flat(), 450, 14.5)
  }
  const hazardRowRef = useRef(showHazardRow)
  hazardRowRef.current = showHazardRow
  // 노선 구간 팝업을 열면 위험구간 선택(강조·구간 카드)은 닫는다 — 카드는 한 번에 하나
  useEffect(() => {
    if (!segCode) return
    layerRefs.current.hazardPick.getSource()!.clear()
    setHazardSel(null)
  }, [segCode])
  // 대시보드 탭을 벗어나면 목록이 사라지므로 선택·강조를 지운다
  useEffect(() => {
    if (tab === 'dashboard') return
    layerRefs.current.hazardPick.getSource()!.clear()
    setHazardSel(null)
  }, [tab])

  const toggleLayer = (name: string) => {
    if (name === '연속지적도' && !HAS_VWORLD && !layers.has(name)) setToast('연속지적도는 브이월드 인증키를 설정하면 표출됩니다.')
    if (NO_VEHICLE_DATA && (name === '재결빙 주의 구간' || name === HAZARD_LAYER) && !layers.has(name)) setToast('AI 분석 결과가 없어 표시할 구간이 없습니다.')
    setLayers((s) => {
      const n = new Set(s)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      return n
    })
  }

  // 제설 작업 레이어(택1) — 선택에 따라 전체 노선의 색상·범례를 제설 작업 상태 / 작업 횟수 / 노면 상태로 바꾼다
  const changeMode = (m: string) => {
    setMode(m)
    if (NO_VEHICLE_DATA && m === 'surface') setToast('차량 노면 센서 데이터가 없어 노면 상태를 도출할 수 없습니다.')
    if (NO_VEHICLE_DATA && m === 'count') setToast('제설 차량 작업 기록이 없어 모든 구간이 미작업입니다.')
  }
  const zoom = (d: number) => {
    const v = mapRef.current?.getView()
    v?.animate({ zoom: v.getZoom()! + d, duration: 250 })
  }

  // 거리·면적 재기 — ol/sphere 로 실제 측지 거리·면적 계산
  const drawRef = useRef<Draw | null>(null)
  const stopMeasure = () => {
    if (drawRef.current) mapRef.current?.removeInteraction(drawRef.current)
    drawRef.current = null
    layerRefs.current.measureLayer?.getSource()!.clear()
    setTool(null)
    setMeasure(null)
  }
  const startTool = (t: Tool) => {
    const map = mapRef.current!
    const was = tool
    stopMeasure()
    if (was === t) return
    const draw = new Draw({ source: layerRefs.current.measureLayer.getSource()!, type: t === 'distance' ? 'LineString' : 'Polygon' })
    draw.on('drawstart', () => { layerRefs.current.measureLayer.getSource()!.clear(); setMeasure(null) })
    draw.on('drawend', (e: DrawEvent) => {
      const g = e.feature.getGeometry()! // 그린 도형은 항상 있다 (거리: LineString, 면적: Polygon)
      const text = t === 'distance' ? fmtLength(getLength(g)) : fmtArea(getArea(g))
      const at = toLonLat(t === 'distance' ? (g as LineString).getLastCoordinate() : (g as Polygon).getInteriorPoint().getCoordinates())
      setMeasure({ text: `${t === 'distance' ? '총 거리' : '면적'} ${text}`, at })
    })
    map.addInteraction(draw)
    drawRef.current = draw
    setTool(t)
    setToast(t === 'distance' ? '지도를 클릭해 지점을 찍고, 더블클릭으로 끝내세요. (Esc: 종료)' : '지도를 클릭해 영역을 그리고, 더블클릭으로 끝내세요. (Esc: 종료)')
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && stopMeasure()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // UC-GIS-005: 차량 선택 시 위치·궤적 표출
  // 지도에 있는 차량을 고르면 노면 상태 레이어로 바꾸고 도로센서 정보 팝업을 띄운다 (UI-001-03-01)
  // 이미 선택한 차량을 한 번 더 고르면 선택을 해제한다 (팝업도 닫음)
  const selectVehicle = (idx: number) => {
    if (idx === selected) {
      setSelected(null)
      setSensorOpen(false)
      return
    }
    setSelected(idx)
    const g = VEHICLES_GEO.find((x) => x.id === VEHICLES[idx]?.mapId)
    if (!g) return
    setMode('surface')
    setSensorOpen(true)
    setSensorDrag({ x: 0, y: 0 })
    flyTo(vehicleAt(g.id), Math.max(mapRef.current?.getView().getZoom() ?? 11, 11.5))
  }
  const selectMapVehicle = (mapId: number) => {
    const idx = VEHICLES.findIndex((v) => v.mapId === mapId)
    if (idx < 0) return setToast(`${mapId}호 차량은 단말 미등록 차량입니다 (목업).`)
    setTab('vehicles')
    if (!isMobile) setPanelOpen(true)
    selectVehicle(idx)
  }

  const island = true // 모든 제설 작업 레이어가 전체 노선 지도 위에서 동작
  const showEdgeLabels = mode === 'count' && !!hoverRoute // 노선에 마우스를 올렸을 때만 그 노선의 구간별 작업 횟수 라벨 (노면 상태는 색상 범례만)
  const showLayer = (l: string) => layers.has(l)
  const showRefreeze = showLayer('재결빙 주의 구간') && !NO_VEHICLE_DATA
  const legend = LEGENDS[mode]
  const seg = findSegment(segCode)
  const hazardRow = hazardSel ? HAZARD_LIST.flatMap((g) => g.rows).find((r) => r.id === hazardSel) ?? null : null
  const hazardSeg = hazardAt && findSegment(hazardAt.code)
  const vehiclesShown = VEHICLES_GEO.filter((v) => WORKING_MAP_IDS.has(v.id)) // 제설 중인 차량만
  void tick // 지도 이동 시 다시 그리기

  const px = (lonlat: LonLat): Pixel => pixelOf(lonlat) ?? [-999, -999]
  const segPx = seg && px(segGeo(seg))
  const hazardPx = hazardRow && hazardAt && !seg ? px(hazardAt.at) : null
  const selGeo = vehiclesShown.find((v) => v.id === selectedMapId)
  const selPx = selGeo && px(vehicleAt(selGeo.id))

  // 차량 마커 위치·방향 — 지금 이동 위치 기준. 화면을 그릴 때와 아래 이동 루프가 함께 쓴다
  // left/top 은 픽셀 단위로 끊겨 보여 transform 으로 옮긴다
  const vehicleTransform = (id: number) => {
    const view = mapRef.current?.getView()
    const p = px(vehicleAt(id))
    const [from, to] = vehicleHeading(id, HEADING_PX * kmPerPx(view?.getResolution()))
    const a = px(from)
    const b = px(to)
    const rot = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
    const scale = Math.min(1.4, Math.max(0.75, 0.75 + ((view?.getZoom() ?? 10.3) - 10) * 0.12))
    // 왼쪽으로 향하면 위아래를 뒤집어 차량이 거꾸로 보이지 않게 (Figma 측면뷰 마커)
    return `translate(${p[0]}px, ${p[1]}px) translate(-50%, -50%) rotate(${rot}deg) scale(${scale}, ${scale * vehicleFlip(id, rot)})`
  }
  const selTransform = selPx ? `translate(${selPx[0]}px, ${selPx[1]}px)` : undefined

  // 진행중 구간의 차량 이동 (vehicleMotion) — 마커는 매 프레임 DOM 만 옮기고(화면 전체를 다시 그리지 않는다), 궤적은 0.5초마다 따라온다
  const vehEls = useRef(new Map<number, HTMLButtonElement>())
  const ringEl = useRef<HTMLSpanElement>(null)
  const labelEl = useRef<HTMLSpanElement>(null)
  const moveVehicles = () => {
    vehEls.current.forEach((el, id) => { el.style.transform = vehicleTransform(id) })
    if (selectedMapId == null) return
    const p = px(vehicleAt(selectedMapId))
    ;[ringEl.current, labelEl.current].forEach((el) => { if (el) el.style.transform = `translate(${p[0]}px, ${p[1]}px)` })
  }
  const moveRef = useRef(moveVehicles)
  moveRef.current = moveVehicles
  useEffect(() => {
    if (!WORKING_MAP_IDS.size) return
    // '동작 줄이기'를 켠 사용자에게는 부드러운 이동 대신 1초마다 위치만 갱신한다
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
    let raf = 0
    let last = performance.now()
    let trailAt = last
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (calm.matches && now - last < 1000) return
      // 다른 창에 있다 돌아와도 차량이 건너뛰지 않게 한 번에 가는 시간을 제한
      advanceVehicles(Math.min((now - last) / 1000, calm.matches ? 1 : 0.1), kmPerPx(mapRef.current?.getView().getResolution()))
      last = now
      moveRef.current()
      if (now - trailAt < 500) return
      trailAt = now
      const parts = new Map([...WORKING_MAP_IDS].map((id) => [id, splitPath(vehicleTrail(id).map((c) => fromLonLat(c)), TRAIL_PARTS)]))
      layerRefs.current.trails.getSource()!.getFeatures().forEach((f) => (f.getGeometry() as LineString).setCoordinates(parts.get(f.get('vehicle'))![f.get('part')]))
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [mapRef])

  return (
    <div className={`dash${panelOpen ? '' : ' panel-closed'}${tool ? ' measuring' : ''}`}>
      {/* ── 지도 (OpenLayers) ───────────────────────── */}
      <div ref={elRef} className={`olmap${basemap === 'satellite' && !HAS_VWORLD ? ' satellite-sim' : ''}`} />
      <div className="map-overlays">
        {/* 제설 우선노선 노선명 칩 — 점 색 = 묶음 (간선·산간·도심) */}
        {island && showLayer(PRIORITY_LAYER) &&
          PRIORITY_CHIPS.map((c) => { const p = px(c.at); return (
            <span key={`pc-${c.label}`} className={`priority-chip${c.above ? ' above' : ''}`} style={{ left: p[0], top: p[1] }} title={`${c.label} · ${PRIORITY_TIER[c.tier].label}`}>
              <i style={{ background: PRIORITY_TIER[c.tier].color }} />{c.label}
            </span>
          ) })}
        {routeTip && <span className="route-tip" style={{ left: routeTip.x, top: routeTip.y }}>{routeTip.text}</span>}
        {/* 데이터 없음(/empty) 시연 — 차량 데이터가 없을 때 지도 위 안내 */}
        {tab === 'vehicles' && VEHICLES.length === 0 && <span className="map-empty"><i />표시할 제설 차량이 없습니다 · 차량 단말 수신 대기 중</span>}
        {island && showLayer('적설 감시 CCTV') &&
          CCTV_GEO.map((c) => { const p = px(c.at); return (
            <button key={c.id} className="cctv" style={{ left: p[0] - 12, top: p[1] - 12 }} onClick={() => setToast(`적설 감시 CCTV #${c.id} 영상 연결 (목업)`)} title={`적설 감시 CCTV #${c.id}`}>
              <img src={A.icCctv} alt="" />
            </button>
          ) })}
        {/* 대표 구간 마크 — 위험 알림 카드(재결빙 위험 · 작업 누락 의심)에 나온 구간만. 누르면 구간 팝업(알림 목록은 열지 않는다)
            상습 결빙 구간 레이어를 켜면 알림 없는 상습 구간도 위치만 표시한다(누를 수 없음) */}
        {SEGMENTS.filter((s) => (warnSegs.has(s.code) || (s.habitual && showLayer('상습 결빙 구간')))).map((s) => {
          const p = px(segGeo(s))
          const linked = warnSegs.has(s.code)
          return (
            <button
              key={s.code}
              className={`seg-dot${segCode === s.code && tab === 'dashboard' ? ' on' : ''}`}
              style={{ left: p[0], top: p[1], '--c': STATE_COLOR[s.state] } as CSSProperties}
              disabled={!linked}
              onClick={() => { setSegCode(s.code); setTab('dashboard') }}
              title={`${segName(s)} · ${s.state}`}
              aria-label={segName(s)}
            >
              {showLayer('상습 결빙 구간') && s.habitual && <em className="mk-tag habitual">상습</em>}
            </button>
          )
        })}
        {showEdgeLabels && ROUTES.filter((r) => r.name === hoverRoute).flatMap((r) => r.edges.map((e, i) => {
          const p = px(edgeMid(e))
          const n = r.counts[i]
          const color = n ? COUNT_COLORS[Math.min(n, 5)] : '#8e96a3'
          return (
            <span key={`${r.name}-${i}`} className="count-label" style={{ left: p[0] + 10, top: p[1] - 9, color, borderColor: color }} title={`${r.name} ${i + 1}구간 · 제설 ${n}회`}>
              {n ? `${n}회` : '미작업'}
            </span>
          )
        }))}
        {selPx && tab === 'vehicles' && island && <span className="veh-ring" ref={ringEl} style={{ transform: selTransform }} />}
        {vehiclesShown.map((v) => (
          <button
            key={v.id}
            ref={(el) => { if (el) vehEls.current.set(v.id, el); else vehEls.current.delete(v.id) }}
            className="veh"
            style={{ transform: vehicleTransform(v.id) }}
            onClick={() => selectMapVehicle(v.id)}
            title={`${v.id}호 · ${v.type} · ${v.road}`}
          >
            <VehicleIcon type={v.type} color={vehicleTypeColor(v.type)} />
          </button>
        ))}
        {workView && (() => {
          const s = px(workView.path[0])
          const e = px(workView.path[workView.path.length - 1])
          return (
            <>
              <span className="work-end" style={{ left: e[0], top: e[1] }} />
              <span className="work-tag work-tag--end" style={{ left: e[0], top: e[1] }}><b>종료</b>{workView.end.at}</span>
              <span className="work-start" style={{ left: s[0], top: s[1] }} />
              <span className="work-tag work-tag--start" style={{ left: s[0], top: s[1] }}><b>시작</b>{workView.start.at}</span>
              {workView.clips.map((c) => { const p = px(pointAlong(c.path, 0.5)); return (
                <button key={c.id} type="button" className="work-clip" style={{ left: p[0], top: p[1] }} onClick={() => workView.onPlay(c.id)} aria-label={`${c.at} 영상 재생`}>
                  <img src={A.icPlayWhite} alt="" />영상 {c.at}
                </button>
              ) })}
              {workView.marks.map((m) => { const p = px(m.pos); return (
                <span key={m.id} className={`work-ev ev-${m.code}`} style={{ left: p[0], top: p[1] }} title={`${m.code} 신고 ${m.at}`}>
                  {m.code}<small>{m.at}</small>
                </span>
              ) })}
            </>
          )
        })()}
        {clipView && clipView.path.length > 1 && (() => {
          const s = px(clipView.path[0])
          const p = px(pointAlong(clipView.path, clipView.pos))
          return (
            <>
              <span className="clip-start" style={{ left: s[0], top: s[1] }} />
              <span className="clip-pos" style={{ left: p[0], top: p[1] }} />
              <span className="clip-label" style={{ left: p[0], top: p[1] }}><img src={A.icPlayWhite} alt="" />재생 중인 영상 구간</span>
            </>
          )
        })()}
        {selPx && tab === 'vehicles' && island && (
          <span className="veh-label" ref={labelEl} style={{ transform: selTransform }}>
            <i style={{ background: JUR_COLORS[selectedVehicle!.jur] ?? JUR_COLORS.도청 }} />
            {vehicleLabel(selectedVehicle!)}
          </span>
        )}
        {island && showLayer('기상정보') &&
          WEATHER_GEO.map((w) => { const p = px(w.at); return (
            <span key={w.name} className="wx" style={{ left: p[0], top: p[1], transform: 'translate(-50%, -50%)' }}>
              <img src={w.icon} alt="" />
              <span>{w.name}</span>
              <b className={w.temp < 0 ? 'cold' : ''}>{w.temp.toFixed(1)}°</b>
            </span>
          ) })}
        {measure && (() => { const p = px(measure.at); return (
          <span className="measure-label" style={{ left: p[0] + 10, top: p[1] - 30 }}>
            {measure.text}
            <button onClick={stopMeasure} aria-label="측정 종료">×</button>
          </span>
        ) })()}
      </div>


      {/* ── 지도 위 고정 UI ───────────────────────── */}
      <section className={`layer-panel${layerOpen ? '' : ' closed'}`}>
        <button className="layer-panel__title" onClick={() => setLayerOpen((o) => !o)} aria-expanded={layerOpen}>
          <span>레이어 설정</span>
          <img src={A.icUp18} alt="" className="chev" />
        </button>
        {layerOpen && (
          <div className="layer-panel__body">
            <div className="layer-group">
              <p>기본 레이어</p>
              {BASE_LAYERS.map((l) => (
                <button key={l} onClick={() => toggleLayer(l)} aria-pressed={layers.has(l)} title={l === '연속지적도' ? (HAS_VWORLD ? '확대 시 표출' : '브이월드 인증키 필요') : undefined}>
                  <Checkbox checked={layers.has(l)} />
                  {l}
                </button>
              ))}
            </div>
            <div className="layer-group">
              <p>적설·결빙 예측</p>
              {SECTION_LAYERS.map((l) => (
                <button key={l} onClick={() => toggleLayer(l)} aria-pressed={layers.has(l)}>
                  <Checkbox checked={layers.has(l)} />
                  {l}
                </button>
              ))}
            </div>
            <div className="layer-group">
              <p>제설 작업·노면</p>
              {MODES.map((m) => (
                <button key={m.key} onClick={() => changeMode(m.key)} aria-pressed={mode === m.key}>
                  <Radio checked={mode === m.key} />
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="breadcrumb" style={{ left: visibleCenterPx[0] }}>
        <img src={A.icPin} alt="" />
        <span>제주특별자치도</span>
        <img src={A.icChevronRight} alt="" />
        <span>{region.city}</span>
        <img src={A.icChevronRight} alt="" />
        <b>{region.name}</b>
      </div>

      <div className="map-tools">
        <div className="map-tools__base">
          <button className={`thumb${basemap === 'normal' ? ' on' : ''}`} onClick={() => setBasemap('normal')}>
            <img src={A.thumbMap} alt="" />
            <span>일반지도</span>
          </button>
          <button className={`thumb${basemap === 'satellite' ? ' on' : ''}`} onClick={() => { setBasemap('satellite'); if (!HAS_VWORLD) setToast('위성지도는 브이월드 인증키 설정 후 제공됩니다. (임시: 음영 처리)') }}>
            <img src={A.thumbSatellite} alt="" />
            <span>위성지도</span>
          </button>
        </div>
        <div className="map-tools__group">
          <ToolButton icon={A.icZoomIn} tip="확대" onClick={() => zoom(1)} />
          <ToolButton icon={A.icZoomOut} tip="축소" onClick={() => zoom(-1)} />
        </div>
        <div className="map-tools__group">
          <ToolButton icon={A.icDistance} tip="거리재기" on={tool === 'distance'} onClick={() => startTool('distance')} />
          <ToolButton icon={A.icArea} tip="면적재기" on={tool === 'area'} onClick={() => startTool('area')} />
        </div>
      </div>

      {/* 구간 정보 말풍선 (UC-GIS-009 기본 흐름 3) */}
      {seg && segPx && tab === 'dashboard' && !NO_VEHICLE_DATA && (
        <div className="seg-pop" style={{ left: segPx[0], top: segPx[1] }}>
          <span className="seg-pop__icon">
            <img src={A.icObserve} alt="" />
          </span>
          <dl>
            <dt>구간</dt>
            <dd><b>{segName(seg)}</b></dd>
            <dt>제설 상태</dt>
            <dd><b style={{ color: STATE_COLOR[seg.state] }}>{seg.state === '진행중' ? '진행' : seg.state}</b></dd>
            <dt>재결빙 위험</dt>
            <dd><b style={{ color: RISK_COLOR[seg.risk] }}>{seg.risk}</b></dd>
            <dt>예측요소</dt>
            <dd><b className="seg-pop__hazard">{seg.hazard}</b></dd>
            {(() => { const w = segWeather(seg); return (
              <>
                <dt>기상현황</dt>
                <dd className="seg-pop__wx">{w.temp.toFixed(1)}℃ · {w.sky} · 습도 {w.hum}%</dd>
                <dt>강수·적설량</dt>
                <dd className="seg-pop__wx">강수량 {w.rain}mm<br />신적설 {w.snow}cm</dd>
              </>
            ) })()}
          </dl>
          <button className="seg-pop__close" onClick={() => setSegCode(null)} aria-label="닫기"><Icon name="close" /></button>
          {/* 재결빙 위험 구간이면 판정 근거(노면온도 · 제설제 잔류)를 함께 표시 */}
          {seg.refreeze && (
            <div className="seg-pop__refreeze">
              <b>재결빙 위험 구간</b>
              <p>
                <span>노면온도 <em className="cold">{seg.roadTemp}</em> ℃</span>
                <span>제설제 잔류 <em className="hot">{seg.residue}</em> %</span>
              </p>
            </div>
          )}
        </div>
      )}

      {/* 위험구간 구간 카드 (Figma 760:17147) — 위험구간 목록 행이나 지도 띠를 고르면 그 자리에 연다
          판정 근거인 노면온도 · 제설제 잔류는 아래 상자, 기온·습도는 기상현황 줄에 */}
      {hazardRow && hazardPx && tab === 'dashboard' && (() => {
        const w = hazardSeg ? segWeather(hazardSeg) : null
        const state = hazardSeg?.state
        return (
          <div className="seg-pop" style={{ left: hazardPx[0], top: hazardPx[1] }}>
            <span className="seg-pop__icon">
              <img src={A.icObserve} alt="" />
            </span>
            <dl>
              <dt>구간</dt>
              <dd><b>{hazardRow.road} · {hazardRow.dong}</b></dd>
              <dt>제설 상태</dt>
              <dd>{state ? <b style={{ color: STATE_COLOR[state] }}>{state === '진행중' ? '진행' : state}</b> : '-'}</dd>
              <dt>재결빙 위험</dt>
              <dd><b style={{ color: RISK_COLOR[hazardRow.grade] }}>{hazardRow.grade}</b></dd>
              <dt>위험요소</dt>
              <dd><b className="seg-pop__hazard">{hazardSeg?.hazard ?? '-'}</b></dd>
              <dt>기상현황</dt>
              <dd className="seg-pop__wx">{hazardRow.air.toFixed(1)}℃ · {hazardRow.sky}{w ? ` · 습도 ${w.hum}%` : ''}</dd>
              {w && (
                <>
                  <dt>강수·적설량</dt>
                  <dd className="seg-pop__wx">강수량 {w.rain}mm<br />신적설 {w.snow}cm</dd>
                </>
              )}
            </dl>
            <button className="seg-pop__close" onClick={() => { layerRefs.current.hazardPick.getSource()!.clear(); setHazardSel(null) }} aria-label="닫기"><Icon name="close" /></button>
            <div className="seg-pop__refreeze">
              <b>재결빙 위험 구간</b>
              <p>
                <span>노면온도 <em className="cold">{hazardRow.surface.toFixed(1)}</em> ℃</span>
                <span>제설제 잔류 <em className="hot">{hazardRow.salt}</em> %</span>
              </p>
            </div>
          </div>
        )
      })()}

      {/* 도로센서 정보 팝업 — 선택 차량의 노면센서 측정값 (UI-001-03-01). 제설 작업·노면 레이어를 바꿔도 닫기 전까지 유지 */}
      {sensorOpen && selGeo && tab === 'vehicles' && (() => {
        const r = roadSensor({ ...selGeo, at: vehicleAt(selGeo.id) }) // 이동 중인 지금 위치 기준
        const sc = SURFACE_COLORS[r.surface]
        // 우측 패널 바로 옆에 띄우고, 머리글을 끌어 옮길 수 있다
        return (
          <div className="sensor-pop" style={{ transform: `translate(${sensorDrag.x}px, ${sensorDrag.y}px)` }}>
            <div
              className="sensor-pop__head"
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return
                e.currentTarget.setPointerCapture(e.pointerId)
                sensorDragStart.current = { px: e.clientX, py: e.clientY, ...sensorDrag }
              }}
              onPointerMove={(e) => {
                const d = sensorDragStart.current
                if (d) setSensorDrag({ x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py })
              }}
              onPointerUp={() => { sensorDragStart.current = null }}
              onPointerCancel={() => { sensorDragStart.current = null }}
            >
              <div>
                {/* 타이틀 = 차량 정보 (차종 + 명칭·차량번호) */}
                <b>{selectedVehicle ? vehicleLabel(selectedVehicle) : `제설 ${selGeo.id}호차`}</b>
                <p>노면센서 · {r.device}</p>
              </div>
              <button className="sensor-pop__close" onClick={() => setSensorOpen(false)} aria-label="닫기"><Icon name="close" /></button>
            </div>
            <dl>
              <dt>측정시각</dt><dd>{r.measuredAt}</dd>
              <dt>위치</dt><dd>{r.location}</dd>
              <dt>위도 / 경도</dt><dd>{r.lat.toFixed(4)} / {r.lon.toFixed(4)}</dd>
              <dt>도로상태</dt><dd><span className="sensor-pop__badge" style={{ color: sc, background: `${sc}1f` }}>{r.surface}</span></dd>
              <dt>수막 두께</dt><dd>{r.water.toFixed(2)} mm</dd>
              <dt>결빙 두께</dt><dd className={r.ice > 0 ? 'warn' : ''}>{r.ice.toFixed(2)} mm</dd>
              <dt>적설 두께</dt><dd className={r.snow > 0 ? 'warn' : ''}>{r.snow.toFixed(1)} mm</dd>
              <dt>노면온도</dt><dd className={r.roadTemp < 0 ? 'warn' : ''}>{r.roadTemp.toFixed(1)} °C</dd>
              <dt>대기온도</dt><dd>{r.airTemp.toFixed(1)} °C</dd>
              <dt>샘플 수</dt><dd>{r.samples} 건</dd>
            </dl>
          </div>
        )
      })()}

      {/* 작업 영상 미니 플레이어 자리 (진행 중인 작업·작업 이력에서 연다) */}
      <div id={CLIP_FLOAT_HOST} className="clip-float-host" />
      <div className={`legend${legendOpen ? '' : ' closed'}`}>
        <button className="legend__head" onClick={() => setLegendOpen((o) => !o)} aria-expanded={legendOpen}>
          <b>범례</b>
          <img src={A.icChevronUp} alt="" />
        </button>
        {legendOpen && (
          <div className="legend__body">
            <p>{legend.title}</p>
            {legend.items.map(([c, l]) => (
              <span key={l}>
                {c ? <i className={c === NETWORK_COLOR ? 'legend__thin' : undefined} style={{ background: c }} /> : <img src={A.icLegendRefreeze} alt="" />}
                {l}
              </span>
            ))}
            {/* 구간 정보 묶음 — 재결빙 주의 구간 · 주요 교통량 축 (레이어 이름 그대로) */}
            {(showRefreeze || showLayer(TRAFFIC_LAYER)) && <p>구간 정보</p>}
            {showRefreeze && <span className="legend__refreeze"><i style={{ '--c': REFREEZE_COLOR } as CSSProperties} />재결빙 주의 구간</span>}
            {showLayer(TRAFFIC_LAYER) && <span className="legend__traffic"><i />주요 교통량 축</span>}
            {showLayer(PRIORITY_LAYER) && (
              <>
                <p>제설 우선노선</p>
                {PRIORITY_TIERS.map((t) => (
                  <span key={t.key} className="legend__priority">
                    <svg width="14" height="4" aria-hidden><line x1="0" y1="2" x2="14" y2="2" stroke={t.color} strokeWidth="4" strokeDasharray={t.dash ? '3 2' : undefined} /></svg>
                    {t.label}
                  </span>
                ))}
              </>
            )}
            {showLayer(HAZARD_LAYER) && <p>위험구간</p>}
            {showLayer(HAZARD_LAYER) && HAZARD_LEGEND.map(([l, c]) => (
              <span key={l} className="legend__hazard"><i style={{ background: c }} />{l}</span>
            ))}
          </div>
        )}
      </div>

      {/* ── 우측 패널 ─────────────────────────────── */}
      <aside className="side-panel">
        <button className="side-panel__fold" onClick={() => setPanelOpen((o) => !o)} aria-label={panelOpen ? '패널 접기' : '패널 펼치기'} aria-expanded={panelOpen}>
          <img src={panelOpen ? A.icPanelRight : A.icPanelLeft} alt="" />
          <span className="side-panel__fold-label">{panelOpen ? '현황 닫기' : tab === 'vehicles' ? '제설 차량 현황' : '종합 현황'}</span>
        </button>
        <div className="side-panel__inner">
          <div className="tabs-line" role="tablist">
            <button role="tab" aria-selected={tab === 'dashboard'} className={tab === 'dashboard' ? 'on' : ''} onClick={() => setTab('dashboard')}>
              <span>대시보드</span>
              <i />
            </button>
            <button role="tab" aria-selected={tab === 'vehicles'} className={tab === 'vehicles' ? 'on' : ''} onClick={() => setTab('vehicles')}>
              <span>제설 차량 현황</span>
              <i />
            </button>
          </div>
          {tab === 'dashboard' ? (
            <DashboardPanel
              hazardSel={hazardSel}
              onShowPlace={showHazardRow}
            />
          ) : (
            <VehiclePanel selected={selected} onClipView={onClipView} onWorkView={onWorkView} onSelect={(i) => { if (isMobile) setPanelOpen(false); selectVehicle(i) }} />
          )}
        </div>
      </aside>
    </div>
  )
}

// 작업 영상 촬영 구간 — 브랜드색 강조선 (흰 테두리 + 옅은 후광)
const CLIP_STYLE = [
  new Style({ stroke: new Stroke({ color: 'rgba(55,52,143,0.28)', width: 18, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: '#fff', width: 10, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: '#37348f', width: 6, lineCap: 'round', lineJoin: 'round' }) }),
]

// 작업 이력에서 고른 작업의 경로 — 끝난 제설은 '제설 작업 상태' 레이어의 완료색(초록), 이동만 한 운행은 회색 (흰 테두리)
const WORK_STYLE = [
  new Style({ stroke: new Stroke({ color: '#fff', width: 11, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: STATE_LINE.완료, width: 6, lineCap: 'round', lineJoin: 'round' }) }),
]
// 작업 경로 위 녹화 영상 촬영 구간 — 브랜드색 (재생하면 CLIP_STYLE 로 더 강하게 강조)
const WORK_CLIP_STYLE = [
  new Style({ stroke: new Stroke({ color: '#fff', width: 12, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: '#6f6bcd', width: 6, lineCap: 'round', lineJoin: 'round' }) }),
]
const WORK_MOVE_STYLE = [
  new Style({ stroke: new Stroke({ color: '#fff', width: 11, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: '#8e96a3', width: 6, lineCap: 'round', lineJoin: 'round', lineDash: [10, 8] }) }),
]

// 노선 스타일 — 제설 작업 상태 / 작업 횟수 / 노면 상태
function routeStyle(f: FeatureLike, { mode, segCode }: LiveState) {
  const color = mode === 'status' ? STATE_LINE[f.get('state')] : mode === 'count' ? (f.get('count') ? COUNT_COLORS[Math.min(f.get('count'), 5)] : NETWORK_COLOR) : SURFACE_COLORS[f.get('surface')] ?? SURFACE_NONE
  // 선택한 구간은 네이비 테두리로 강조
  const sel = f.get('code') === segCode
  // 미작업(작업 상태 「미작업」 · 작업 횟수 0회)은 기본망과 같은 회색 얇은 선 (흰 테두리 없음). 선택하면 다른 구간처럼 강조한다
  if (!sel && ((mode === 'status' && f.get('state') === '미작업') || (mode === 'count' && !f.get('count')))) return NETWORK_STYLE
  return [
    new Style({ stroke: new Stroke({ color: sel ? '#07154d' : 'rgba(255,255,255,0.9)', width: sel ? 11 : 8, lineCap: 'round' }), zIndex: sel ? 2 : 0 }),
    new Style({ stroke: new Stroke({ color, width: sel ? 6 : 5, lineCap: 'round' }), zIndex: sel ? 3 : 1 }),
  ]
}

// 실제 노선 링크 기본망 (Figma 'base bg link' · 전체 링크 387)
const NETWORK_STYLE = new Style({ stroke: new Stroke({ color: NETWORK_COLOR, width: NETWORK_WIDTH, lineCap: 'round', lineJoin: 'round' }) })

// 주요 교통량 축 — 반투명 보라 띠 (다른 레이어 색과 겹치지 않는 색, 노선 위에 겹쳐도 아래 색이 비치게)
const TRAFFIC_STYLE = new Style({ stroke: new Stroke({ color: 'rgba(109,40,217,0.4)', width: 14, lineCap: 'round', lineJoin: 'round' }) })

// 제설 우선노선 — 흰 외곽선 위에 묶음 색 (간선 7px · 산간 5px · 도심 3.5px 점선)
const PRIORITY_STYLE = Object.fromEntries(PRIORITY_TIERS.map((t) => [t.key, [
  new Style({ stroke: new Stroke({ color: '#fff', width: t.width + 3, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: t.color, width: t.width, lineCap: t.dash ? 'butt' : 'round', lineJoin: 'round', lineDash: t.dash }) }),
]])) as Record<PriorityTier, Style[]>

const hexA = (hex: string, a: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`
// 위험구간 목록에서 고른 도로 — 대응등급 색 후광 + 흰 테두리 + 진한 선
const HAZARD_PICK_STYLE = Object.fromEntries(HAZARD_GRADES.map((k) => [k, HAZARD_GRADE_STYLE[k].line] as const).map(([k, c]) => [k, [
  new Style({ stroke: new Stroke({ color: hexA(c, 0.28), width: 20, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: '#fff', width: 9, lineCap: 'round', lineJoin: 'round' }) }),
  new Style({ stroke: new Stroke({ color: c, width: 5, lineCap: 'round', lineJoin: 'round' }) }),
]])) as Record<string, Style[]>

// 적설·결빙 위험구간 — 색 = 제설 대응등급(심각·경계·주의), 굵기는 등급과 무관하게 같다, 60% 투명도로 도로 라인 위에 겹침
// 같은 도로에 여러 행이 겹치면 높은 등급이 위로 오게 zIndex
const HAZARD_STYLE: Record<string, Style> = Object.fromEntries(HAZARD_GRADES.map((g, i) => [g,
  new Style({ stroke: new Stroke({ color: hexA(HAZARD_GRADE_STYLE[g].line, 0.6), width: HAZARD_WIDTH[g], lineCap: 'round', lineJoin: 'round' }), zIndex: HAZARD_GRADES.length - i })]))
function hazardStyle(f: FeatureLike) {
  const z: HazardItem = f.get('hazard')
  return HAZARD_STYLE[z.grade]
}

// 재결빙 주의 구간 (GIS-009 확정안 + 12/15 보완)
//   헤일로: 등급색 38% · 18px, 본선 아래. 위험구간 띠와 겹치면 22px로 넓혀 바깥 글로우처럼
//   중심선: 등급색 2px 점선, 양끝 흰 점
function refreezeEdge(code: string): LonLat[] | null {
  const e = ROUTE_SEGMENTS.find((x) => x.code === code)
  return (e && ROUTES.find((r) => r.name === e.route)?.edges[e.idx]) ?? null
}
const rfHalo = (w: number) => new Style({ stroke: new Stroke({ color: hexA(REFREEZE_COLOR, 0.38), width: w, lineCap: 'round', lineJoin: 'round' }) })
const RF_HALO = { normal: rfHalo(18), wide: rfHalo(22) }
const RF_LINE = new Style({ stroke: new Stroke({ color: REFREEZE_COLOR, width: 2, lineCap: 'butt', lineDash: [5, 4] }) })
const RF_END = new Style({ image: new CircleStyle({ radius: 3.5, fill: new Fill({ color: '#fff' }), stroke: new Stroke({ color: REFREEZE_COLOR, width: 1.5 }) }) })
const refreezeHaloStyle = (f: FeatureLike) => (f.get('wide') ? RF_HALO.wide : RF_HALO.normal)
const refreezeLineStyle = (f: FeatureLike) => (f.get('end') ? RF_END : RF_LINE)

// 차량 이동 표시
const TRAIL_PARTS = 12 // 궤적을 나눠 점점 진하게 그리는 조각 수
const HEADING_PX = 14 // 진행 방향을 재는 앞뒤 거리(화면 픽셀)
// 웹 메르카토르 해상도(m/px) → 제주 위도의 실제 km/px
const kmPerPx = (resolution = 124) => (resolution * Math.cos((JEJU_CENTER[1] * Math.PI) / 180)) / 1000

// 차량 진행 궤적 — 차량 쪽으로 갈수록 진한 꼬리선, 선택 차량은 브랜드색으로 강조 (UI-SIRS-001-01·04)
function trailStyle(f: FeatureLike, { selectedMapId }: LiveState) {
  const t = f.get('fade')
  const on = f.get('vehicle') === selectedMapId
  const dim = selectedMapId && !on
  const alpha = (dim ? 0.25 : 0.9) * (0.1 + 0.9 * t)
  return new Style({ stroke: new Stroke({ color: on ? `rgba(55,52,143,${0.2 + 0.8 * t})` : `rgba(31,33,64,${alpha})`, width: on ? 6 : 5, lineCap: 'round' }) })
}

// 경로(투영 좌표)를 길이 기준 n 조각으로 나눈다
function splitPath(pts: Coordinate[], n: number) {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]))
  const total = lens.reduce((a, b) => a + b, 0)
  const at = (d: number) => {
    let i = 0
    while (i < lens.length - 1 && d > lens[i]) d -= lens[i++]
    const k = lens[i] ? Math.min(1, d / lens[i]) : 0
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]
  }
  return Array.from({ length: n }, (_, j) => {
    const a = (total * j) / n
    const b = (total * (j + 1)) / n
    let acc = 0
    const mid = pts.slice(1, -1).filter((_, i) => { acc += lens[i]; return acc > a && acc < b })
    return [at(a), ...mid, at(b)]
  })
}

const fmtLength = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`)
const fmtArea = (m2: number) => (m2 >= 1e6 ? `${(m2 / 1e6).toFixed(2)} km²` : `${Math.round(m2).toLocaleString()} m²`)

function ToolButton({ icon, tip, onClick, on }: { icon: string; tip: string; onClick: () => void; on?: boolean }) {
  return (
    <button className={`tool${on ? ' on' : ''}`} onClick={onClick} aria-label={tip} aria-pressed={on}>
      <img src={icon} alt="" />
      <span className="tool__tip">
        {tip}
        <img src={A.icTooltipTip} alt="" />
      </span>
    </button>
  )
}
