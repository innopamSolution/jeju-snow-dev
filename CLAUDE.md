# 작업 규칙

## 배포 전 디자인 라이브러리 검수 (필수)
`main` 에 올리면 바로 배포된다. 올리기 전에 반드시 `npm run build` 를 통과시킨다.

- `npm run build` 는 맨 앞에서 `npm run check:library` 를 돌린다. 어긋나면 빌드가 멈추고 배포되지 않는다.
- 기준: `design-library/library.json` (미리보기: https://claude.ai/artifact/ACPdfnnM1VeFXCaa5CFc2D, Figma 「포트홀」 › designSystem)
- 검사 항목: 색 · 글자 크기 · `:root` 토큰 값 · 공통 컴포넌트 규격(높이·여백·라운드·색)
- 걸리면 **화면을 라이브러리에 맞춘다**. 검사를 끄거나 `library.json` 을 화면에 맞춰 고치지 않는다.
- `design-library/exceptions.json` 은 지도 데이터 범주색만. 새로 올릴 때는 이유를 적고 사용자에게 먼저 확인한다.
- 라이브러리를 바꿀 때는 원본(제주도_가이드 및 정적 퍼블리싱) → 라이브러리 → Figma → `library.json` 을 함께 고친다.
- 자동 검사는 간격·정렬·말줄임, 반투명 색, 새로 만든 컴포넌트의 모양은 보지 못한다. 바꾼 화면은 눈으로도 확인한다.
