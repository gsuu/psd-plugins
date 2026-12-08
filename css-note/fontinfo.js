// 폰트 정보: 구역·스타일·배치를 계산하는 순수 함수 (포토샵 API 없음)
import { isMemoGroup, FONT_INFO_RE, contentWidth } from '../shared/contract.js';
import { formatLayer, textLines } from './layercss.js';

export const GROUP_RE = FONT_INFO_RE;
// 우리 그룹 이름은 늘 '# 폰트 정보' (F46: 원래 크기는 문서 XMP에, 안 되면 그룹 안 숨긴 레이어 이름에)
export const GROUP_NAME = '# 폰트 정보';
export const groupName = () => GROUP_NAME;
// 예전 이름 '# 폰트 정보 (원래 크기 W×H)'(F45까지)에서 원래 크기 읽기
export function originalSize(name) {
  const m = GROUP_RE.exec(name || '');
  return m && m[1] != null ? { width: +m[1], height: +m[2] } : null;
}
export const isInfoGroup = l => !!l && l.kind === 'group' && GROUP_RE.test(l.name || '');

// 대칭 반올림(부호 무관), 끝의 0 없앰, -0은 0
const rnd = (v, d) => {
  const f = 10 ** d;
  const r = (v < 0 ? -1 : 1) * Math.round(Math.abs(v) * f + 1e-9) / f;
  return String(r === 0 ? 0 : r);
};
const num = v => rnd(v, 1);

// 패밀리·스타일 이름 (못 찾으면 PostScript 이름을 마지막 '-'에서 나눔, F13)
export function fontParts(raw) {
  const ok = raw.family && raw.style;
  const split = ok ? null : /^(.+)-([^-]+)$/.exec(raw.fontName || '');
  return { ok, split, family: ok ? raw.family : split ? split[1] : raw.fontName || '', styleName: ok ? raw.style : split ? split[2] : raw.fontName || '' };
}

// 굵기 표 (F54 "굵기 이름 → 숫자 매핑"): 대표 줄 아홉 + 별칭(공백·'-' 없앤 소문자). 숫자는 패널 "굵기 설정"에서 바꿈
export const WEIGHT_ROWS = [
  { key: 'thin', label: 'Thin', aliases: ['thin'] },
  { key: 'extralight', label: 'ExtraLight', aliases: ['extralight', 'ultralight'] },
  { key: 'light', label: 'Light', aliases: ['light'] },
  { key: 'regular', label: 'Regular', aliases: ['regular', 'normal', 'book', ''] },
  { key: 'medium', label: 'Medium', aliases: ['medium'] },
  { key: 'semibold', label: 'SemiBold', aliases: ['semibold', 'demibold'] },
  { key: 'bold', label: 'Bold', aliases: ['bold'] },
  { key: 'extrabold', label: 'ExtraBold', aliases: ['extrabold', 'ultrabold', 'heavy'] },
  { key: 'black', label: 'Black', aliases: ['black'] },
];
export const DEFAULT_WEIGHTS = Object.freeze({ thin: 100, extralight: 200, light: 300, regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 });
const ROW_OF = new Map(WEIGHT_ROWS.flatMap(r => r.aliases.map(a => [a, r.key])));
const okWeight = v => { const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? +v : v; return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null; };
// 저장된 값 → 표 전체 (1~1000 정수만, 아니면 기본값)
export function cleanWeights(w) {
  const out = { ...DEFAULT_WEIGHTS };
  if (w && typeof w === 'object') for (const k of Object.keys(out)) { const n = okWeight(w[k]); if (n != null) out[k] = n; }
  return out;
}
// 한 줄 바꾸기: 잘못된 값(빈칸·소수·범위 밖·모르는 줄)이면 전 표 그대로
export function setWeight(w, key, input) {
  const n = okWeight(typeof input === 'number' ? input : String(input ?? ''));
  if (n == null || !(key in DEFAULT_WEIGHTS)) return w;
  return { ...w, [key]: n };
}
// 스타일 이름 → 굵기 숫자 (Italic·Oblique는 떼고 봄). 표에 없으면 null. weights = 굵기 표 (없으면 기본)
export function weightOf(style, weights = null) {
  const k = String(style || '').toLowerCase().replace(/[\s-]+/g, '').replace(/(italic|oblique)$/, '');
  const row = ROW_OF.get(k);
  if (!row) return null;
  return okWeight(weights?.[row]) ?? DEFAULT_WEIGHTS[row];
}

// raw 스타일 → 카드 글자 = 퍼블리셔가 그대로 복사하는 CSS (F32). 2배 시안(scale 2)은 절반 값
//   font-size: {px}px;
//   font-weight: {숫자}; /* {스타일} */   (폰트가 여럿이면 /* {패밀리} {스타일} */, F21. 숫자를 모르면 이름 그대로)
//   line-height: {배율};                   (1.5처럼, F34. 자동 행간이면 줄 자체를 안 씀, F36)
//   letter-spacing: {em}em;                (자간 0이면 줄 자체를 안 씀, F31)
//   color: #RRGGBB;                        (F38, 색을 못 읽으면 줄을 안 씀. 색이 다르면 다른 카드)
//   그다음 레이어 속성 (F48, layercss.textLines): text-align / text-shadow / opacity (글자 획은 안 씀, F53)
//   layer = 그 글자 레이어의 속성(layerProps), raw.align = 문단 정렬
export function formatStyle(raw, scale = 1, { withFamily = false, layer = null, weights = null } = {}) {
  const sc = scale || 1;
  const size = raw.sizePx / sc;
  const { ok, split, family, styleName } = fontParts(raw);
  const w = ok || split ? weightOf(styleName, weights) : null;
  const name = withFamily ? `${family} ${styleName}` : styleName;
  const auto = raw.leadingPx == null;
  const ratio = auto ? (raw.autoLeadingPct ?? 120) / 100 : raw.leadingPx / raw.sizePx;
  const em = rnd((raw.tracking ?? 0) / 1000, 3);
  const lines = [
    `font-size: ${num(size)}px;`,
    w == null ? `font-weight: ${styleName};${withFamily ? ` /* ${name} */` : ''}` : `font-weight: ${w}; /* ${name} */`,
    ...(auto ? [] : [`line-height: ${rnd(ratio, 2)};`]), // 배율로 (1.5), F34. 자동 행간이면 줄 자체를 안 씀 (F36)
    ...(em === '0' ? [] : [`letter-spacing: ${em}em;`]),
    ...(hexOf(raw.color) ? [`color: ${hexOf(raw.color)};`] : []),
    ...textLines(layer, { align: raw.align, scale: sc }),
  ];
  return lower({ key: lines.join('\n'), lines, text: lines.join('\n') });
}
// 카드 글자는 전부 소문자 (F43): 색상값·주석까지
export const lower = f => f && ({ ...f, key: f.key.toLowerCase(), lines: f.lines.map(l => l.toLowerCase()), text: f.text.toLowerCase() });

// 색 → #RRGGBB (대문자, 0~255로 반올림). 못 읽으면 null
const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const hexOf = c => (c && [c.r, c.g, c.b].every(v => typeof v === 'number' && Number.isFinite(v)) ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toLowerCase() : null);

const union = rs => rs.reduce((a, r) => ({ left: Math.min(a.left, r.left), top: Math.min(a.top, r.top), right: Math.max(a.right, r.right), bottom: Math.max(a.bottom, r.bottom) }));

// 글자 내용이 없으면 레이어 이름
// props = 글자 레이어 속성 (F48: 그림자·획·불투명도), 없으면 undefined
const textOf = l => ({ id: l.id, name: l.name, contents: l.contents ?? l.name, rect: l.bounds, styles: l.styles || [], props: l.props || undefined });
// 모양·이미지 레이어(F48) / 테두리·모서리 박스(F37): 글자와 같은 목록에 넣음 (styles 없음).
// css = { kind: 'shape'|'pixel', props } (읽은 레이어 속성), box = 테두리·모서리. 둘 다 없거나 배경 레이어·상자 없는 것은 뺌
const boxOf = l => ({ id: l.id, name: l.name, contents: l.name, rect: l.bounds, styles: [], box: l.box || null, css: l.css || null });
const isBox = l => l.kind !== 'text' && l.kind !== 'group' && !!(l.box || l.css) && !l.background && !!l.bounds;
// F51: 그룹 안 이미지(픽셀·스마트 오브젝트)는 width·height 말고 적을 게 있을 때만(그림자·opacity·혼합 모드·테두리·주석).
// 도형과 box만 있는 항목(F37)은 늘 둠. 직접 선택한 이미지는 이 검사를 안 거침 (sectionsOfSelection)
const worthInGroup = l => l.css?.kind !== 'pixel' || formatLayer('pixel', l.css.props, { bounds: null, scale: 1, box: l.box || null }).lines.length > 0;
// ───────── 정보 종류 (F52) ─────────
// 패널 체크 "폰트 정보"(font) / "박스 정보"(box) / "세부 정보"(detail). 줄 → 종류: 주석 줄은 detail, 아니면 속성 이름으로
const FONT_PROPS = new Set(['font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'text-align']);
const BOX_PROPS = new Set(['width', 'height', 'background-color', 'background', 'border', 'border-radius']);
export function lineCategory(line) {
  const l = String(line || '').trim();
  if (l.startsWith('/*')) return 'detail';
  const prop = l.split(':')[0].trim().toLowerCase();
  return FONT_PROPS.has(prop) ? 'font' : BOX_PROPS.has(prop) ? 'box' : 'detail';
}
export const INCLUDE_ALL = { font: true, box: true, detail: true };
// 카드 글자 f에서 켠 종류의 줄만. 남는 줄이 없으면 null (카드·연결선 없음)
export function filterCard(f, include) {
  if (!f) return null;
  const inc = { ...INCLUDE_ALL, ...(include || {}) };
  const lines = f.lines.filter(l => inc[lineCategory(l)] !== false);
  if (!lines.length) return null;
  const text = lines.join('\n');
  return { key: text, lines, text };
}
const isSize = l => /^(width|height):/.test(l);
// 계획 안 항목이 레이어 카드(글자 아님)인지
const isLayerItem = t => !!(t.box || t.css);
// 레이어 카드 글자 (F48): css가 있으면 width·height부터 전부, box만 있으면 F37 줄만
export const layerCard = (t, scale) => {
  const f = formatLayer(t.css?.kind || 'shape', t.css?.props || null, { bounds: t.css ? t.rect : null, scale, box: t.box || null });
  return f.lines.length ? lower(f) : null;
};

function collect(list, out) {
  for (const l of list) {
    if (!l.visible) continue;
    if (l.kind === 'group') {
      if (isMemoGroup(l.name) || isInfoGroup(l)) continue;
      collect(l.children || [], out);
    } else if (l.kind === 'text') out.push(textOf(l));
    else if (isBox(l) && worthInGroup(l)) out.push({ ...boxOf(l), grouped: true }); // grouped: F52 거른 뒤 F51 다시 봄
  }
}

// 구역: 맨 위 그룹들(toggleBase 규칙). 그룹 밖 맨 위 글자는 "기타"
export function sectionsOf(tree) {
  const top = tree || [];
  const cand = top.filter(l => !isInfoGroup(l) && (l.kind === 'group' || l.kind === 'text'));
  const w = cand.length === 1 ? cand[0] : null;
  const list = w && w.kind === 'group' && w.visible && w.children?.length && !isMemoGroup(w.name) ? w.children : top;
  const sections = [];
  const loose = [];
  for (const l of list) {
    if (!l.visible) continue;
    if (l.kind === 'group') {
      if (isMemoGroup(l.name) || isInfoGroup(l)) continue;
      const texts = [];
      collect(l.children || [], texts);
      if (texts.length) sections.push({ name: l.name, rect: l.bounds, texts });
    } else if (l.kind === 'text') loose.push(textOf(l));
    else if (isBox(l)) loose.push(boxOf(l));
  }
  if (loose.length) sections.push({ name: '기타', rect: union(loose.map(t => t.rect)), texts: loose, loose: true });
  return sections;
}

// ───────── 선택한 레이어만 (F42) ─────────
// 우리 그룹 안 하위 그룹 = 선택한 레이어 하나: 이름 "{레이어 이름} ·#{레이어 id}" (저장·다시 열어도 남도록 이름에 id)
export const subGroupName = (name, id) => (id == null ? String(name ?? '') : `${name ?? ''} ·#${id}`);
export function subGroupId(name) {
  const m = / ·#(\d+)$/.exec(name || '');
  return m ? +m[1] : null;
}
// 선택 → 구역: 선택한 레이어마다 구역 하나(이름 = 그 레이어 이름, sourceId = 그 레이어 id), 레이어 패널 순서(위→아래).
//  글자 레이어 → 그 글자, 그룹 → 안의 보이는 글자·도형·이미지(F51: 이미지는 width·height 말고 적을 게 있을 때만, 안쪽 메모 그룹은 뺌),
//  도형·이미지·테두리 박스 → 그 레이어 (직접 선택한 이미지는 늘 카드).
//  숨김(자기나 위 그룹), 우리 그룹과 그 안, 이미 선택한 그룹 안에서 또 선택한 것(중복)은 뺌. 글자·박스가 없으면 구역 없음
export function sectionsOfSelection(tree, ids) {
  const want = new Set(ids || []);
  const out = [];
  const visit = (list, shown, inPicked) => {
    for (const l of list || []) {
      if (isInfoGroup(l)) continue;
      const vis = shown && !!l.visible;
      const picked = want.has(l.id) && !inPicked;
      if (picked && vis) {
        const texts = [];
        if (l.kind === 'group') collect(l.children || [], texts);
        else if (l.kind === 'text') texts.push(textOf(l));
        else if (isBox(l)) texts.push(boxOf(l));
        const rects = texts.map(t => t.rect).filter(Boolean);
        if (texts.length) out.push({ name: l.name, rect: l.bounds || union(rects), texts, sourceId: l.id });
      }
      if (l.kind === 'group') visit(l.children, vis, inPicked || picked);
    }
  };
  visit(tree, true, false);
  return out;
}

const COL_GAP = 40, BOTTOM = 40;

// 반환 좌표는 모두 문서 px. 블록 = 구역, 블록 안 parts = 카드 하나씩 (x,y,width,height = 카드 상자, textX·textY = 글자 위치)
// connectors: 카드마다 하나 (line = [x,y] 점들, 길이 0인 구간 제외, dot = 글자 쪽 점), lineWidth = 1×배율
// 크기·간격은 글자 크기에 비례(k = size/14). styleCount = 문서 전체의 서로 다른 글자 스타일 수, layerCount = 서로 다른 레이어 카드 수 (F48: 모양·이미지·테두리)
export function planFontInfo(sections, opts) {
  // 시안 오른쪽 끝(designRight)부터 시작하는 글자는 디자이너 메모 글자: 빼고 (배치 때 피해야 할 것(occupied)에는 남음)
  // 안전장치(F20): 한 구역에 왼쪽 글자와 오른쪽 글자가 섞이면(2단 그리드, PC 반폭 배너 등) 아무것도 안 뺌.
  // 아니면 기타(그룹 밖) 글자와, 글자가 모두 오른쪽인 구역만 뺌
  // 박스(F37): 섞였는지는 글자로만 판단. 안 섞였으면 메모 영역의 박스는 모두 뺌. 캔버스 절반 이상을 덮는 박스(바탕)도 뺌
  const area = (opts.canvasW || 0) * (opts.canvasH || 0);
  const big = t => isLayerItem(t) && area > 0 && (t.rect.right - t.rect.left) * (t.rect.bottom - t.rect.top) >= area * 0.5;
  sections = sections.map(s => (s.texts.some(big) ? { ...s, texts: s.texts.filter(t => !big(t)) } : s)).filter(s => s.texts.length);
  const dr = opts.designRight;
  if (dr != null) {
    const right = t => t.rect.left >= dr;
    const words = s => s.texts.filter(t => !isLayerItem(t));
    // 섞였으면 아무것도 안 빼지만, 시안 폭(글자 크기)과 배치 시작점은 designRight 그대로 (캐러셀 2번째 장처럼 옆에 놓인 시안)
    if (sections.some(s => !s.loose && words(s).some(right) && !words(s).every(right))) { /* 그대로 둠 */ }
    else sections = sections.map(s => (s.loose || s.texts.every(right) ? { ...s, texts: s.texts.filter(t => !right(t)) } : { ...s, texts: s.texts.filter(t => !(isLayerItem(t) && right(t))) })).filter(s => s.texts.length);
  }
  return planCards(sections, opts);
}


// ───────── 카드 ─────────
// 흰 카드 안에 진한 회색 글자, 회색 점선 연결선 (F26, 2026-12-08부터 이 형식만)
const DARK = { r: 34, g: 34, b: 34 }, WHITE = { r: 255, g: 255, b: 255 }, GRAY = { r: 153, g: 153, b: 153 };
// 카드 테두리(F33): 흰 바탕에서도 보이게 회색 실선 1×배율
const BORDER = { r: 204, g: 204, b: 204 };
export const CARD_TEXT_COLOR = DARK;

// 시안 오른쪽 끝: PSD Diff contentWidth와 같은 규칙 (tree 모양을 맞춰서 그대로 씀). 없으면 null
export function designRightOf(tree, width) {
  const conv = l => ({ name: l.name, hidden: !l.visible, left: l.bounds?.left, right: l.bounds?.right,
    children: l.kind === 'group' ? (isInfoGroup(l) ? [] : (l.children || []).map(conv)) : undefined });
  return contentWidth({ width, children: (tree || []).map(conv) });
}

// 메모 영역(designRight 오른쪽)에서 피해야 할 것: 보이는 레이어(그룹 안까지, 우리 그룹 제외)를 designRight에서 자른 상자.
// 메모 영역 면적의 50% 이상을 덮는 바탕 레이어와 배경 레이어는 뺌
export function occupiedOf(tree, designRight, canvasW, canvasH) {
  const area = Math.max(0, canvasW - designRight) * Math.max(0, canvasH);
  const out = [];
  const walk = list => {
    for (const l of list || []) {
      if (!l.visible || isInfoGroup(l) || l.background) continue; // 배경 레이어는 캔버스와 같이 늘어나는 바탕
      if (l.kind === 'group') { walk(l.children); continue; }
      const b = l.bounds;
      if (!b || b.right <= designRight || b.bottom <= b.top) continue;
      const iw = Math.min(b.right, canvasW) - Math.max(b.left, designRight), ih = Math.min(b.bottom, canvasH) - Math.max(b.top, 0);
      if (area > 0 && iw > 0 && ih > 0 && iw * ih >= area * 0.5) continue;
      out.push({ left: Math.max(b.left, designRight), top: b.top, right: b.right, bottom: b.bottom, text: l.kind === 'text' });
    }
  };
  walk(tree);
  return out;
}

const FAR = 150, CLUSTER = 300;
// 글자 폭 어림: 영문·숫자 0.7(굵은 글씨라 넉넉히), 그 밖(한글 등) 1 × 글자 크기
const textWidth = (line, size) => [...line].reduce((w, ch) => w + (ch.charCodeAt(0) < 0x2e80 ? 0.7 : 1), 0) * size;

// 블록 = 구역. 블록 안 parts = 카드: CSS 줄들(F32) + 사방 16k. roles는 줄마다 역할, layerIds는 가리키는 글자 레이어
// 위치: 카드마다 따로, 그 덩어리 첫 글자 위쪽부터 빈 곳(메모 글자·앞에서 놓은 카드와 안 겹침). 문서 전체에서 위쪽 것부터
// 블록의 x·y·폭·높이는 카드를 합친 상자, lines·text·roles는 카드 글자를 빈 줄로 이은 것
// 연결선: 카드마다 꼭 하나(가까워도) — 그 카드 첫 글자 → 카드 왼쪽 끝, 첫 내용 줄 높이. 대지 문서(connectors: false)는 없음
// taken: 이미 있는 우리 카드 상자들 (F42 쌓아 가기) — 늘 피함 (메모 글자처럼 겹쳐도 되는 것 아님)
function planCards(sections, { include = null, weights = null, canvasW, canvasH, contentRight, designRight = null, occupied = [], taken: before = [], designWidth, scale = 1, connectors: drawConnectors = true }) {
  const right = Math.min(designRight ?? contentRight ?? canvasW, canvasW);
  const size = Math.round(14 * Math.max(1, (designRight ?? designWidth ?? canvasW) / 1000)) * scale; // 글자 크기는 시안 폭 기준
  const lineHeight = size * 1.5;
  const k = size / 14;
  const gap = 24 * k;
  const colX = right + COL_GAP * k;
  const gx = colX - 20 * k;
  const pad = 16 * k;
  const blocks = [];
  const all = new Set(); // 글자 스타일 key
  const layers = new Set(); // 레이어 카드 key (F48: 모양·이미지, F37 테두리)
  const taken = [...before];
  // x0: 시작 열, maxRight: 이 오른쪽은 넘지 않음 (넘침 영역은 끝 없음 → 그 높이에서 오른쪽으로 계속)
  const findSpot = (w, h, y0, x0 = colX, maxRight = canvasW, avoidMemo = true) => {
    // 설명은 레이어를 끄면 되므로 이미지·도형과는 겹쳐도 됨: 메모 글자(text)와 다른 설명만 피함
    const hits = (x, y) => [...(avoidMemo ? occupied.filter(o => o.text !== false) : []), ...taken].filter(o => o.left < x + w + gap && o.right + gap > x && o.top < y + h + gap && o.bottom + gap > y);
    let y = y0;
    for (let n = 0; n < 2000; n++) {
      let x = x0, below = Infinity;
      for (let m = 0; m < 200; m++) {
        const hs = hits(x, y);
        if (!hs.length) return { x, y };
        below = Math.min(below, ...hs.map(o => o.bottom));
        const nx = Math.max(...hs.map(o => o.right)) + gap;
        if (nx + w > maxRight) break; // 오른쪽엔 더 자리 없음
        x = nx;
      }
      y = below + gap;
    }
    return { x: x0, y };
  };
  // 일직선 연결선 (F55): 카드가 글자 가운데 높이(mid)를 덮게 (모서리 pad만큼 안쪽) 놓아서 연결선이 가로 한 줄이 되게.
  //  그 높이 범위 안에서 위·아래로 비켜 보고, 안 되면 오른쪽으로. 연결선이 다른 카드를 지나가면 안 됨. 못 찾으면 null
  const midOf = part => { const r = srcOf.get(part)[0].rect; return (r.top + r.bottom) / 2; };
  const findStraight = (w, h, mid, y0, x0 = colX, maxRight = canvasW, avoidMemo = true) => {
    const lo = Math.max(0, mid - h + pad), hi = Math.min(mid - pad, canvasH - h);
    if (lo > hi) return null;
    const pool = [...(avoidMemo ? occupied.filter(o => o.text !== false) : []), ...taken];
    const overlaps = (o, x, y) => o.left < x + w + gap && o.right + gap > x && o.top < y + h + gap && o.bottom + gap > y;
    const lineHit = x => taken.some(o => o.left < x && o.right > gx && o.top <= mid && o.bottom >= mid);
    let x = x0;
    for (let m = 0; m < 200; m++) {
      if (lineHit(x)) return null; // 더 오른쪽도 같은 카드를 지나감
      const near = pool.filter(o => o.left < x + w + gap && o.right + gap > x);
      // 되도록 연결선이 카드 첫 줄 높이로 들어가게 (pref), 안 되면 그 근처로 비킴
      const pref = Math.min(hi, Math.max(lo, mid - pad - lineHeight / 2));
      const ys = [pref, ...near.flatMap(o => [o.bottom + gap, o.top - gap - h])]
        .filter(y => y >= lo && y <= hi).sort((a, b) => Math.abs(a - pref) - Math.abs(b - pref));
      for (const y of ys) if (!pool.some(o => overlaps(o, x, y))) return { x, y };
      const rights = near.filter(o => o.top < hi + h + gap && o.bottom + gap > lo).map(o => o.right + gap).filter(v => v > x);
      if (!rights.length) return null;
      x = Math.min(...rights);
      if (x + w > maxRight) return null;
    }
    return null;
  };
  // 넘침 영역(F28): 원래 캔버스 오른쪽 + 40k부터. 캔버스 폭을 작게(F39): 한 열(폭 = 가장 넓은 카드)에 위에서부터 아래로 쌓음.
  // 카드는 y0 순서로 오므로 그 열 안에서 y0부터 빈 곳(앞 카드 아래). 캔버스 높이는 안 늘림: 바닥까지 차면 다음 열.
  // 열 50개가 다 차면 어쩔 수 없이 첫 열 아래로 (높이가 늘어남)
  const overflowX = canvasW + COL_GAP * k;
  const overflowSpot = (w, h, y0) => {
    const colW = Math.max(w, ...pending.map(q => q.part.width));
    let first = null;
    for (let i = 0; i < 50; i++) {
      const x0 = overflowX + i * (colW + gap);
      const at = findSpot(w, h, y0, x0, x0 + colW);
      if (at.y + h <= canvasH) return at;
      first = first || at;
    }
    return first;
  };
  const families = new Set(sections.flatMap(s => s.texts.flatMap(t => t.styles.map(r => fontParts(r).family))));
  const withFamily = families.size > 1;
  const ordered = sections.map((s, i) => [s, i]).sort((a, b) => a[0].rect.top - b[0].rect.top || a[1] - b[1]).map(x => x[0]);
  const pending = []; // { part, y0, order }
  const srcOf = new Map(); // part → 덩어리 글자들 (연결선 계산용, 계획 밖으로 안 나감)
  for (const s of ordered) {
    const groups = new Map(); // key → { f, texts }
    const texts = [...s.texts].sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    for (const t of texts) {
      // 글자: 스타일마다, 박스: 테두리·모서리 CSS 하나 (F37). 같은 CSS면 같은 카드 (덩어리 규칙도 같음)
      // 글자는 레이어 속성(정렬·그림자·불투명도, F48)까지 같아야 같은 카드
      const item = isLayerItem(t);
      // F52: 켠 종류의 줄만 남기고 나서 묶음 (거른 CSS가 같으면 한 카드). 다 걸러지면 카드 없음
      // 그룹 안 이미지(F51)는 거른 뒤에도 width·height 말고 남는 줄이 있어야 카드
      let fs = (item ? [layerCard(t, scale)] : t.styles.map(raw => formatStyle(raw, scale, { withFamily, layer: t.props, weights }))).map(f => filterCard(f, include)).filter(Boolean);
      if (item && t.grouped && t.css?.kind === 'pixel') fs = fs.filter(f => f.lines.some(l => !isSize(l)));
      for (const f of fs) {
        if (!groups.has(f.key)) groups.set(f.key, { f, texts: [] });
        const g = groups.get(f.key);
        if (!g.texts.includes(t)) g.texts.push(t);
        (item ? layers : all).add(f.key);
      }
    }
    if (!groups.size) continue;
    const block = { name: s.name, ...(s.sourceId != null ? { sourceId: s.sourceId } : {}), parts: [], connectors: [] };
    // F27: 한 스타일의 글자가 멀리 흩어져 있으면 덩어리로 나눔 — 덩어리 첫 글자 위쪽에서 300×배율 넘게 내려가면 새 덩어리
    const clusters = [];
    for (const g of groups.values()) {
      let cur = null;
      for (const t of g.texts) {
        if (!cur || t.rect.top - cur.texts[0].rect.top > CLUSTER * scale) clusters.push(cur = { f: g.f, texts: [] });
        cur.texts.push(t);
      }
    }
    for (const g of clusters) {
      // 카드 글자는 CSS 줄만 (글자 내용·외 n곳 없음, F31·F32). layerIds = 이 카드가 가리키는 글자 레이어들
      const lines = g.f.lines;
      const roles = lines.map(() => ({ role: 'style', key: g.f.key }));
      const part = { x: 0, y: 0, width: Math.ceil(Math.max(...lines.map(l => textWidth(l, size)))) + 2 * pad, height: lines.length * lineHeight + 2 * pad, lines, roles, text: lines.join('\n'), layerIds: g.texts.map(t => t.id) };
      srcOf.set(part, g.texts);
      block.parts.push(part);
      pending.push({ part, y0: Math.max(0, g.texts[0].rect.top), order: pending.length });
    }
    blocks.push(block);
  }
  // 빈 곳 찾기: 문서 전체에서 위쪽 설명부터(같으면 구역 순서, 그다음 스타일 순서), 그 스타일 첫 글자 위쪽 높이에서 왼쪽 열부터 오른쪽으로 →
  // 캔버스 안에 들어가는 빈 곳이 없으면 걸린 것 중 가장 먼저 끝나는 것 아래로 내려가서 다시
  // (피해야 할 것 = 메모 영역의 기존 레이어 + 앞에서 놓은 설명)
  for (const { part, y0 } of pending.sort((a, b) => a.y0 - b.y0 || a.order - b.order)) {
    // F55: 먼저 일직선 자리 (메모 글자 피해서). 메모 영역이 카드보다 좁으면 넘침 영역에서. 없으면 예전처럼 (꺾인 선)
    if (drawConnectors) {
      const at = colX + part.width <= canvasW
        ? findStraight(part.width, part.height, midOf(part), y0)
        : findStraight(part.width, part.height, midOf(part), y0, overflowX, Infinity, false);
      if (at) {
        Object.assign(part, { x: at.x, y: at.y, textX: at.x + pad, textY: at.y + pad });
        taken.push({ left: at.x, top: at.y, right: at.x + part.width, bottom: at.y + part.height });
        continue;
      }
    }
    let { x, y } = findSpot(part.width, part.height, y0);
    // F28: 글자에서 FAR×배율보다 더 아래로 밀리면 넘침 영역에, 그 높이 그대로 (오른쪽으로 비켜 감)
    // 멀리 밀리면: 메모 글자와 겹쳐도 글자 옆에 (레이어를 끄면 되니까). 다른 설명과만 안 겹침
    // F55: 그때도 일직선이 되면 메모 글자와 겹쳐도 일직선 자리
    if (y - y0 > FAR * scale) ({ x, y } = (drawConnectors && findStraight(part.width, part.height, midOf(part), y0, colX, canvasW, false)) || findSpot(part.width, part.height, y0, colX, canvasW, false));
    // F41: 캔버스는 되도록 안 늘림 (큰 PSD에서 무거움). 메모 영역 폭에 카드가 들어가면 캔버스 안에만 둠:
    //   더 멀리 밀려도 연결선으로 잇고, 바닥을 넘으면 그 글자 높이(바닥에 맞춰)에 겹쳐 둠 (레이어를 끄면 되니까)
    // 메모 영역이 카드보다 좁을 때만(메모 공간 없는 시안) 예전처럼 넘침 영역(캔버스 오른쪽)
    if (colX + part.width > canvasW) ({ x, y } = overflowSpot(part.width, part.height, y0));
    else if (y + part.height > canvasH) { x = colX; y = Math.max(0, Math.min(y0, canvasH - part.height)); }
    Object.assign(part, { x, y, textX: x + pad, textY: y + pad });
    taken.push({ left: x, top: y, right: x + part.width, bottom: y + part.height });
  }
  for (const b of blocks) {
    for (const p of b.parts) {
      if (!drawConnectors) break; // 대지 문서: 연결선이 대지와 겹치면 포토샵이 대지 안으로 넣어 버림 → 안 그림
      const t = srcOf.get(p)[0];
      const ty = p.y + pad + lineHeight / 2;
      const mid = (t.rect.top + t.rect.bottom) / 2;
      const x0 = Math.min(t.rect.right, gx); // 캔버스 밖까지 나간 레이어도 거꾸로 가지 않게 시작 x는 gutter를 넘지 않음
      // 가볍게 (F47): 점 없이 1~2구간. 카드 높이 안이면 가로 한 줄로 카드 왼쪽까지,
      // 아니면 가로로 카드 쪽(카드 왼쪽 + 24k)까지 간 뒤 세로로 카드 위·아래 끝까지
      const top = p.y, bottom = p.y + p.height;
      const cx = p.x + 24 * k;
      const line = (mid >= top && mid <= bottom ? [[x0, mid], [p.x, mid]] : [[x0, mid], [cx, mid], [cx, mid < top ? top : bottom]])
        .filter((pt, i, a) => !i || pt[0] !== a[i - 1][0] || pt[1] !== a[i - 1][1]);
      b.connectors.push({ layerId: t.id, n: b.connectors.length + 1, line, dot: null, ty });
    }
    const left = Math.min(...b.parts.map(p => p.x)), top = Math.min(...b.parts.map(p => p.y));
    b.x = left; b.y = top;
    b.width = Math.max(...b.parts.map(p => p.x + p.width)) - left;
    b.height = Math.max(...b.parts.map(p => p.y + p.height)) - top;
    b.lines = b.parts.flatMap((p, i) => (i ? ['', ...p.lines] : p.lines));
    b.roles = b.parts.flatMap((p, i) => (i ? [{ role: 'blank' }, ...p.roles] : p.roles));
    b.text = b.lines.join('\n');
  }
  // 캔버스: 모든 설명을 합친 상자 기준
  const maxR = Math.max(0, ...blocks.flatMap(b => b.parts.map(p => p.x + p.width)));
  const maxB = Math.max(0, ...blocks.flatMap(b => b.parts.map(p => p.y + p.height)));
  return {
    canvas: { width: maxR > canvasW ? Math.ceil(maxR + COL_GAP * k) : canvasW, height: maxB > canvasH ? Math.ceil(maxB + BOTTOM * k) : canvasH },
    blocks, size, lineHeight, width: Math.max(0, ...blocks.map(b => b.width)), lineWidth: scale, styleCount: all.size, layerCount: layers.size, sectionCount: blocks.length,
    format: 'card', color: DARK, pad, radius: 12 * k, cardColor: WHITE, lineColor: GRAY, dash: { dash: 4 * k, gap: 4 * k },
    border: { color: BORDER, width: scale },
  };
}
