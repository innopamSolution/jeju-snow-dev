// 목업 시연 스위치 — 주소로 고른다
//   /jeju-snow-dev/        데이터 있음 (기본)
//   /jeju-snow-dev/empty   「제설 차량 데이터 없음」 상태 (하위 화면도 /jeju-snow-dev/empty/stats 처럼 이어진다)
// 차량이 없으면 차량에서 나오는 값이 모두 빈다:
//   제설 현황의 진행 중(미작업·제설 필요·완료는 작업 기준이라 그대로) · 알림 · 제설 작업 횟수 · 노면 상태(차량 센서)
//   · AI 분석 결과(재결빙 주의 · 적설·결빙 위험구간)
// 모바일 진입점(mobile.html, HashRouter)은 경로를 쓸 수 없어 mobile.html?empty 로 표시한다
const BASE = import.meta.env.BASE_URL // '/jeju-snow-dev/'
const path = window.location.pathname
const onEmptyPath = path === `${BASE}empty` || path.startsWith(`${BASE}empty/`)
const onMobileEmpty = path.endsWith('/mobile.html') && new URLSearchParams(window.location.search).has('empty')

export const NO_VEHICLE_DATA = onEmptyPath || onMobileEmpty
// PC 라우터 basename — 데이터 없음 모드면 /jeju-snow-dev/empty
export const ROUTER_BASE = onEmptyPath ? `${BASE}empty` : BASE
