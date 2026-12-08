// 레이어 속성 → CSS (F48·F49). 순수 함수 (포토샵 API 없음)
// 읽는 것(읽기만): layerEffects(그림자·오버레이·획), adjustment(채우기 레이어의 단색·그라디언트), 불투명도·채우기 불투명도·혼합 모드(DOM 값),
// 문서의 전체 조명 각도(globalAngle). 키가 없거나 모양이 다르면 그 속성 줄만 없음 (오류 없이)
// 표준 CSS만 (F49 "웹표준 속성으로"): 벤더 접두어 없음. 표준 속성이 없는 것은 주석 한 줄
// 모든 px 값은 폰트처럼 ÷ 배율, 반올림 규칙도 같음. 기본값(0·1·normal·왼쪽 정렬)은 줄을 안 씀
import { toPx } from './textkey.js';
import { colorOf, pct, frameStroke, rnd, cssColor, len, formatBox } from './shapekey.js';

const isObj = v => !!v && typeof v === 'object';
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ok = r => isObj(r) && r._obj !== 'error';
const enumOf = v => (typeof v === 'string' ? v : isObj(v) && typeof v._value === 'string' ? v._value : null);
const angleOf = v => (isObj(v) ? num(v._value) : num(v));
// 켜져 있는 효과만 (enabled·present가 false가 아니면)
const on = f => isObj(f) && f.enabled !== false && f.present !== false;
// 효과 목록: …Multi 배열이 있으면 그것만 (단일 키는 그 첫 번째와 같음), 없으면 단일 키
const listOf = (le, key) => (Array.isArray(le[`${key}Multi`]) ? le[`${key}Multi`] : [le[key]]).filter(on);

// 불투명도: DOM 값(0~100 숫자) 또는 퍼센트 객체 { _unit: 'percentUnit', _value }. 못 읽으면 null
const pctOf = v => { const n = pct(v); return n == null || n < 0 || n > 100 ? null : n; };

// 포토샵 각도 → CSS 각도 (그라디언트).
// 포토샵: 0° = 왼쪽→오른쪽, 반시계로 커짐(90° = 아래→위). CSS: 0deg = 아래→위(to top), 시계로 커짐(90deg = to right).
// 그래서 css = 90 − ps (0~360으로 맞춤). 반전(reverse)이면 방향이 반대라 +180
export function cssAngle(ps, reverse = false) {
  const v = (((90 - ps + (reverse ? 180 : 0)) % 360) + 360) % 360;
  return Math.round(v * 10) / 10;
}

// 그라디언트 { form, angle, reverse, stops: [{ color, pos(0~100), alpha(0~1) }] }. 색을 못 읽는 정지점이 있으면 null
function gradientOf(src) {
  const g = src?.gradient;
  if (!isObj(g) || !Array.isArray(g.colors) || g.colors.length < 2) return null;
  const pos = s => (num(s?.location) ?? 0) / 4096 * 100; // 위치는 0~4096
  const stops = g.colors.map(s => ({ color: colorOf(s?.color), pos: pos(s) }));
  if (stops.some(s => !s.color)) return null;
  stops.sort((a, b) => a.pos - b.pos);
  // 투명도 정지점 → 그 위치의 알파 (사이는 직선 보간, 중간점은 무시)
  const ts = (Array.isArray(g.transparency) ? g.transparency : []).map(t => ({ pos: pos(t), a: pctOf(t?.opacity) })).filter(t => t.a != null).sort((a, b) => a.pos - b.pos);
  const alphaAt = p => {
    if (!ts.length) return 1;
    if (p <= ts[0].pos) return ts[0].a / 100;
    const last = ts[ts.length - 1];
    if (p >= last.pos) return last.a / 100;
    const i = ts.findIndex(t => t.pos >= p);
    const a = ts[i - 1], b = ts[i];
    return (a.a + (b.a - a.a) * ((p - a.pos) / (b.pos - a.pos || 1))) / 100;
  };
  stops.forEach(s => { s.alpha = alphaAt(s.pos); });
  return { form: enumOf(src.type) || 'linear', angle: angleOf(src.angle) ?? 90, reverse: src.reverse === true, stops };
}

// 채우기 레이어 내용(adjustment) → { type: 'solid', color } | { type: 'gradient', ... } | null (패턴 등)
function fillOf(adj) {
  if (!ok(adj)) return null;
  const list = Array.isArray(adj.adjustment) ? adj.adjustment : Array.isArray(adj) ? adj : [adj];
  for (const a of list) {
    if (!isObj(a)) continue;
    if (a._obj === 'solidColorLayer' || (a._obj == null && a.color)) { const c = colorOf(a.color); if (c) return { type: 'solid', color: c, alpha: 1 }; }
    if (a._obj === 'gradientLayer' || (a._obj == null && a.gradient)) { const g = gradientOf(a); if (g) return { type: 'gradient', ...g, alpha: 1 }; }
  }
  return null;
}

// 색상 오버레이(solidFill) / 그라디언트 오버레이(gradientFill). 색상 오버레이가 위라 먼저
function overlayOf(le) {
  const s = listOf(le, 'solidFill')[0];
  if (s) { const c = colorOf(s.color); if (c) return { type: 'solid', color: c, alpha: (pctOf(s.opacity) ?? 100) / 100 }; }
  const g = listOf(le, 'gradientFill')[0];
  if (g) { const v = gradientOf(g); if (v) return { type: 'gradient', ...v, alpha: (pctOf(g.opacity) ?? 100) / 100 }; }
  return null;
}

// 그림자: 빛 각도 a, 거리 d → 그림자는 빛 반대쪽: x = −cos(a)·d, y = sin(a)·d (포토샵 y는 아래로 +).
// blur = 크기(blur 키), spread = 경계 감소(chokeMatte %) × 크기 / 100. 색 + 효과 불투명도
function shadowsOf(le, globalAngle, resolution) {
  const out = [];
  for (const [key, inset] of [['dropShadow', false], ['innerShadow', true]]) {
    for (const f of listOf(le, key)) {
      const color = colorOf(f.color);
      if (!color) continue;
      const a = (f.useGlobalAngle === true && globalAngle != null ? globalAngle : angleOf(f.localLightingAngle) ?? globalAngle ?? 120) * Math.PI / 180;
      const d = toPx(f.distance, resolution) ?? 0;
      const blur = toPx(f.blur, resolution) ?? 0;
      const choke = pct(f.chokeMatte) ?? 0;
      out.push({ inset, x: -Math.cos(a) * d, y: Math.sin(a) * d, blur, spread: blur * choke / 100, color, opacity: pctOf(f.opacity) ?? 100 });
    }
  }
  return out;
}

// 문서 전체 조명 각도: 숫자, 각도 객체, 또는 get 결과 { globalAngle: … } / { globalLightingAngle: … }
const globalOf = g => {
  if (!isObj(g)) return num(g);
  if (g._obj === 'error') return null;
  return angleOf(g.globalLightingAngle) ?? num(g._value) ?? (g.globalAngle != null ? globalOf(g.globalAngle) : null);
};

// 읽은 값 → 속성 (배율 전 px). descriptors = { effects, adjustment, opacity, fillOpacity, mode, globalAngle }
export function layerProps(d, resolution = 72) {
  const { effects = null, adjustment = null, opacity = null, fillOpacity = null, mode = null, globalAngle = null } = isObj(d) ? d : {};
  const raw = ok(effects) ? (isObj(effects.layerEffects) ? effects.layerEffects : effects) : null;
  const le = isObj(raw) && raw.masterFXSwitch !== false ? raw : null;
  const ga = globalOf(globalAngle);
  let textStroke = null;
  try { textStroke = le ? frameStroke(le, resolution) : null; } catch { textStroke = null; }
  return {
    opacity: pctOf(opacity), fillOpacity: pctOf(fillOpacity), blend: enumOf(mode),
    fill: fillOf(adjustment), overlay: le ? overlayOf(le) : null,
    shadows: le ? shadowsOf(le, ga, resolution) : [], textStroke,
  };
}

// ───────── 글자로 ─────────
const BLEND = { multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', colordodge: 'color-dodge', colorburn: 'color-burn',
  hardlight: 'hard-light', softlight: 'soft-light', difference: 'difference', exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity' };
const NO_BLEND = new Set(['normal', 'passthrough']);
function blendLine(b) {
  if (!b) return null;
  const k = b.toLowerCase().replace(/[\s_-]+/g, '');
  if (NO_BLEND.has(k)) return null;
  return BLEND[k] ? `mix-blend-mode: ${BLEND[k]};` : `/* 혼합 모드 ${k} — 표준 css 없음 */`;
}
const opacityLine = v => (v == null || rnd(v, 2) === '1' ? null : `opacity: ${rnd(v, 2)};`);
const mul = (...ps) => (ps.every(p => p == null) ? null : ps.reduce((a, p) => a * (p == null ? 1 : p / 100), 1));
const shadowText = (s, sc, spread) => {
  const parts = [len(s.x / sc), len(s.y / sc), len(s.blur / sc)];
  if (spread && len(s.spread / sc) !== '0') parts.push(len(s.spread / sc));
  return `${s.inset ? 'inset ' : ''}${parts.join(' ')} ${cssColor(s.color, s.opacity)}`;
};

// 배경 줄: fillAlpha = 채우기 불투명도(0~1) — 배경 색·정지점 알파에 곱함
function backgroundLine(fill, overlay, fillAlpha) {
  let bg = fill;
  if (overlay) {
    // 색상 오버레이가 불투명도 < 100이면 단색 채우기 위에 섞은 색 (보통 모드), 아니면 오버레이 그대로
    if (overlay.type === 'solid' && overlay.alpha < 1 && fill?.type === 'solid') {
      const o = overlay.alpha, mix = k => overlay.color[k] * o + fill.color[k] * (1 - o);
      bg = { type: 'solid', color: { r: mix('r'), g: mix('g'), b: mix('b') }, alpha: 1 };
    } else bg = overlay;
  }
  if (!bg) return null;
  const a = (bg.alpha ?? 1) * fillAlpha;
  if (bg.type === 'solid') return `background-color: ${cssColor(bg.color, a * 100)};`;
  const stops = (bg.reverse && bg.form !== 'linear' ? bg.stops.map(s => ({ ...s, pos: 100 - s.pos })).reverse() : bg.stops)
    .map(s => `${cssColor(s.color, s.alpha * a * 100)} ${rnd(s.pos, 1)}%`).join(', ');
  if (bg.form === 'linear') return `background: linear-gradient(${rnd(cssAngle(bg.angle, bg.reverse), 1)}deg, ${stops});`;
  if (bg.form === 'radial') return `background: radial-gradient(circle, ${stops});`;
  return `/* 그라디언트 ${String(bg.form).toLowerCase()} — 표준 css 없음 */`;
}

// 모양(shape)·이미지(pixel) 레이어 → { lines }. 줄 순서:
//   width / height (boundsNoEffects) / background-color|background (모양만) / border / border-radius (F37) / box-shadow / opacity / mix-blend-mode
// opacity: 모양은 배경을 적었으면 채우기 불투명도가 배경 rgba에 들어가므로 레이어 불투명도만 (두 번 곱하지 않음),
//          그 밖(이미지, 배경을 못 읽은 모양)은 레이어 × 채우기
export function formatLayer(kind, props, { bounds = null, scale = 1, box = null } = {}) {
  const sc = scale || 1;
  const p = props || {};
  const lines = [];
  if (bounds) {
    const w = bounds.right - bounds.left, h = bounds.bottom - bounds.top;
    if (!(w > 0 && h > 0)) return { lines: [], text: '', key: '' };
    lines.push(`width: ${len(w / sc)};`, `height: ${len(h / sc)};`);
  }
  let bgLine = null;
  if (kind === 'shape') bgLine = backgroundLine(p.fill || null, p.overlay || null, (p.fillOpacity ?? 100) / 100);
  if (bgLine) lines.push(bgLine);
  const b = box ? formatBox(box, sc) : null;
  if (b) lines.push(...b.lines);
  if (p.shadows?.length) lines.push(`box-shadow: ${p.shadows.map(s => shadowText(s, sc, true)).join(', ')};`);
  const op = opacityLine(kind === 'shape' && bgLine && !bgLine.startsWith('/*') ? mul(p.opacity) : mul(p.opacity, p.fillOpacity));
  if (op) lines.push(op);
  const bl = blendLine(p.blend);
  if (bl) lines.push(bl);
  const text = lines.join('\n');
  return { lines, text, key: text };
}

// 포토샵 문단 정렬 → CSS text-align 값 (왼쪽·모름은 null = 줄 없음)
export function alignOf(v) {
  const k = enumOf(v);
  if (k === 'center' || k === 'right') return k;
  if (k && /^justify/.test(k)) return 'justify';
  return null;
}

// 글자 레이어 추가 줄 (기존 font-size … color 다음, 이 순서):
//   text-align (가운데·오른쪽·양쪽만) / text-shadow (드롭 섀도만, spread 없음) /
//   글자 획(레이어 스타일 획)은 표준 CSS가 없어 주석 (F49) / opacity (레이어 × 채우기)
export function textLines(props, { align = null, scale = 1 } = {}) {
  const sc = scale || 1;
  const p = props || {};
  const lines = [];
  const a = alignOf(align);
  if (a) lines.push(`text-align: ${a};`);
  const drops = (p.shadows || []).filter(s => !s.inset);
  if (drops.length) lines.push(`text-shadow: ${drops.map(s => shadowText(s, sc, false)).join(', ')};`);
  if (p.textStroke) lines.push(`/* 글자 테두리 ${len(p.textStroke.widthPx / sc)} ${cssColor(p.textStroke.color, p.textStroke.opacity ?? 100)} — 표준 css 없음 */`);
  const op = opacityLine(mul(p.opacity, p.fillOpacity));
  if (op) lines.push(op);
  return lines.map(l => l.toLowerCase());
}

// 한 번에: 읽은 값(+상자, 배율) → { lines } (모양·이미지). 글자는 textLines
export function layerCss({ kind = 'shape', descriptors = null, bounds = null, scale = 1, box = null, resolution = 72 } = {}) {
  const f = formatLayer(kind, layerProps(descriptors, resolution), { bounds, scale, box });
  const lines = f.lines.map(l => l.toLowerCase());
  return { lines, text: lines.join('\n'), key: lines.join('\n') };
}
