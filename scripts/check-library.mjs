// 배포 전 디자인 라이브러리 검수 — `npm run build` 앞에서 자동 실행된다. 하나라도 어긋나면 빌드가 멈춘다.
//   기준: design-library/library.json · 예외(지도 데이터 색): design-library/exceptions.json
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url))
const load = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'))
const lib = load('design-library/library.json')
const exc = load('design-library/exceptions.json')

const errors = []
const fail = (where, msg) => errors.push(`${where}  ${msg}`)
const norm = (h) => {
  const x = h.toLowerCase()
  return x.length === 4 ? `#${[...x.slice(1)].map((c) => c + c).join('')}` : x
}
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
// 주석은 글자 수를 지키며 지운다(줄 번호 유지)
const blank = (s) => s.replace(/[^\n]/g, ' ')
const strip = (s, css) => {
  const t = s.replace(/\/\*[\s\S]*?\*\//g, blank)
  return css ? t : t.replace(/(^|\s)\/\/.*$/gm, (m) => blank(m))
}

const files = walk(join(ROOT, 'src'))
  .filter((f) => /\.(css|tsx?)$/.test(f))
  .map((f) => {
    const raw = readFileSync(f, 'utf8')
    return { path: relative(ROOT, f).split(sep).join('/'), css: f.endsWith('.css'), text: strip(raw, f.endsWith('.css')) }
  })

/* 1. 색 — 라이브러리에 있는 색만. 예외는 파일별로 허용한다 */
const allowed = new Set([...Object.values(lib.colors), ...lib.sourceColors].map(norm))
const excOf = new Map()
const excUsed = new Set()
for (const e of exc.colors) {
  const s = excOf.get(e.file) ?? new Set()
  e.colors.forEach((c) => s.add(norm(c)))
  excOf.set(e.file, s)
}
const rgbSet = new Set([...allowed].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join()))
let colorCount = 0
for (const f of files) {
  f.text.split('\n').forEach((line, i) => {
    const at = `${f.path}:${i + 1}`
    for (const [m] of line.matchAll(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)) {
      colorCount++
      const h = norm(m).slice(0, 7)
      if (allowed.has(h)) continue
      if (excOf.get(f.path)?.has(h)) { excUsed.add(`${f.path} ${h}`); continue }
      fail(at, `라이브러리에 없는 색 ${m}`)
    }
    // 불투명한 rgb() 는 hex 와 같은 기준. 반투명은 그림자·겹침 표현이라 보지 않는다
    for (const m of line.matchAll(/\brgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)/g)) {
      if (m[4] !== undefined && !['1', '1.0', '100%'].includes(m[4])) continue
      colorCount++
      if (!rgbSet.has([m[1], m[2], m[3]].map(Number).join())) fail(at, `라이브러리에 없는 색 ${m[0]}`)
    }
  })
}
for (const [file, set] of excOf) for (const h of set) if (!excUsed.has(`${file} ${h}`)) fail('design-library/exceptions.json', `쓰지 않는 예외: ${file} ${h} (지워 주세요)`)

/* 2. 글자 크기 */
const sizes = new Set(lib.fontSizes)
let sizeCount = 0
for (const f of files) {
  f.text.split('\n').forEach((line, i) => {
    const decls = [...line.matchAll(/font-size:\s*([^;}]+)/g), ...line.matchAll(/fontSize:\s*([^,}]+)/g)]
    for (const [, v] of decls) {
      // `a > 20 ? 11 : 10` 같은 조건식은 결과값만 본다
      const value = v.includes('?') ? v.slice(v.indexOf('?')) : v
      for (const [, n, unit] of value.matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(px|rem|em|%)?/g)) {
        sizeCount++
        if (unit && unit !== 'px') fail(`${f.path}:${i + 1}`, `글자 크기는 px 로 씁니다: ${n}${unit}`)
        else if (!sizes.has(Number(n))) fail(`${f.path}:${i + 1}`, `라이브러리에 없는 글자 크기 ${n}px`)
      }
    }
  })
}

/* 3. 토큰 — :root 에 선언한 이름이 라이브러리와 같으면 값도 같아야 한다 */
const indexCss = files.find((f) => f.path === 'src/index.css').text
const vars = {}
for (const [, body] of indexCss.matchAll(/:root\s*{([^}]*)}/g)) for (const [, k, v] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[k] = v.trim()
const resolve = (v) => {
  let out = v
  for (let i = 0; i < 8 && out.includes('var('); i++) out = out.replace(/var\(--([\w-]+)(?:,[^()]*)?\)/g, (_, k) => vars[k] ?? `?${k}`)
  return out.replace(/#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])|#[0-9a-fA-F]{6}\b/g, norm).replace(/\s+/g, ' ').trim()
}
for (const [k, v] of Object.entries(lib.colors)) if (vars[k] && resolve(vars[k]) !== norm(v)) fail('src/index.css', `--${k} 는 ${v} 여야 합니다 (지금 ${resolve(vars[k])})`)

/* 4. 컴포넌트 — 공통 컴포넌트의 규격(높이·여백·라운드·색) */
const rules = []
for (const f of files.filter((x) => x.css)) {
  const text = f.text
  let i = 0
  while (i < text.length) {
    const open = text.indexOf('{', i)
    if (open < 0) break
    const sel = text.slice(i, open).trim()
    let d = 1
    let j = open + 1
    while (j < text.length && d) { if (text[j] === '{') d++; if (text[j] === '}') d--; j++ }
    if (!sel.startsWith('@')) {
      const decl = {}
      for (const part of text.slice(open + 1, j - 1).split(/;(?![^()]*\))/)) {
        const c = part.indexOf(':')
        if (c > 0) decl[part.slice(0, c).trim()] = part.slice(c + 1).trim()
      }
      for (const s of sel.split(/,(?![^()]*\))/)) rules.push({ sel: s.replace(/\s+/g, ' ').trim(), decl, file: f.path, line: text.slice(0, open).split('\n').length })
    }
    i = j
  }
}
for (const c of lib.components) {
  const hits = rules.filter((r) => r.sel === c.selector)
  if (!hits.length) { fail('컴포넌트', `${c.name}: ${c.selector} 규칙이 없습니다`); continue }
  for (const [prop, want] of Object.entries(c.rules)) {
    const last = hits.filter((r) => r.decl[prop] !== undefined).at(-1)
    const expected = resolve(want.replace(/\{([\w-]+)\}/g, (_, k) => lib.colors[k]))
    const got = last && resolve(last.decl[prop])
    if (got !== expected) fail(last ? `${last.file}:${last.line}` : hits[0].file, `${c.name} ${c.selector} — ${prop}: ${expected} 여야 합니다 (지금 ${got ?? '없음'})`)
  }
}

if (errors.length) {
  console.error(`\n디자인 라이브러리 검수 실패 — ${errors.length}건. 배포를 멈춥니다.\n`)
  errors.forEach((e) => console.error(`  ✗ ${e}`))
  console.error(`\n고치는 법: 라이브러리 색·크기로 바꿉니다. 기준은 design-library/library.json, 미리보기는 ${lib.library}\n`)
  process.exit(1)
}
console.log(`디자인 라이브러리 검수 통과 — 색 ${colorCount}곳 · 글자 크기 ${sizeCount}곳 · 컴포넌트 ${lib.components.length}종 (지도 데이터 예외 ${excUsed.size}색)`)
