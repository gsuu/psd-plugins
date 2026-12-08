// 테두리·모서리 (F37): batchPlay로 읽은 레이어 정보 → 박스 값 → CSS. 순수 함수 (포토샵 API 없음)
// 읽는 것: AGMStrokeStyleInfo(모양 레이어 획), keyOriginType(라이브 모양의 모서리), layerEffects.frameFX(레이어 스타일 획)
// 키가 없거나 모양이 다르면 null (오류 없이 건너뜀)
import { toPx } from './textkey.js';

const isObj = v => !!v && typeof v === 'object';
const num0 = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// RGBColor(초록은 grain) / 회색(gray %). 그 밖은 null
export function colorOf(c) {
  if (!isObj(c)) return null;
  if (typeof c.red === 'number') return { r: c.red, g: c.grain ?? c.green ?? 0, b: c.blue ?? 0 };
  if (typeof c.gray === 'number') { const v = 255 * (1 - c.gray / 100); return { r: v, g: v, b: v }; }
  return null;
}
export const pct = v => (isObj(v) ? num0(v._value) : num0(v));

// 모양 레이어 획: 켜져 있고 굵기·색이 있을 때만
function shapeStroke(st, resolution) {
  if (!isObj(st) || st.strokeEnabled !== true) return null;
  const width = toPx(st.strokeStyleLineWidth, resolution);
  const color = colorOf(st.strokeStyleContent?.color);
  if (!(width > 0) || !color) return null;
  const dashed = Array.isArray(st.strokeStyleLineDashSet) && st.strokeStyleLineDashSet.length > 0;
  return { widthPx: width, color, opacity: pct(st.strokeStyleOpacity) ?? 100, dashed, from: 'shape' };
}

// 레이어 스타일 획(frameFX): 효과 전체가 켜져 있고(masterFXSwitch), 그 획이 켜져 있고, 단색일 때만
export function frameStroke(effects, resolution) {
  const le = isObj(effects?.layerEffects) ? effects.layerEffects : effects;
  if (!isObj(le) || le.masterFXSwitch === false) return null;
  const list = [le.frameFX, ...(Array.isArray(le.frameFXMulti) ? le.frameFXMulti : [])].filter(isObj);
  const fx = list.find(f => f.enabled !== false && f.present !== false);
  if (!fx) return null;
  const paint = fx.paintType?._value;
  if (paint && paint !== 'solidColor') return null; // 그라디언트·패턴 획은 CSS 한 줄로 못 씀
  const width = toPx(fx.size, resolution);
  const color = colorOf(fx.color);
  if (!(width > 0) || !color) return null;
  return { widthPx: width, color, opacity: pct(fx.opacity) ?? 100, dashed: false, from: 'frameFX' };
}

// 모서리 [왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래] px. keyOriginType 목록에서 둥근 사각형 반지름을 찾음
function radiiOf(origin, resolution) {
  const list = Array.isArray(origin?.keyOriginType) ? origin.keyOriginType : Array.isArray(origin) ? origin : isObj(origin) ? [origin] : [];
  for (const o of list) {
    const r = o?.keyOriginRRectRadii;
    if (!isObj(r)) continue;
    const v = [r.topLeft, r.topRight, r.bottomRight, r.bottomLeft].map(x => (x == null ? 0 : toPx(x, resolution)));
    if (v.some(x => x == null)) return null;
    return v.some(x => x > 0) ? v : null;
  }
  return null;
}

// { stroke, origin, effects } (batchPlay get 결과 그대로) → { border, radii } 또는 null. 획은 모양 획이 먼저
export function boxFromDescriptors(d, resolution = 72) {
  try {
    const { stroke = null, origin = null, effects = null } = d || {};
    const border = shapeStroke(stroke?.AGMStrokeStyleInfo ?? stroke, resolution) || frameStroke(effects, resolution);
    const radii = radiiOf(origin, resolution);
    return border || radii ? { border, radii } : null;
  } catch { return null; }
}

// 대칭 반올림, 끝의 0 없앰 (폰트와 같은 규칙)
export const rnd = (v, d) => {
  const f = 10 ** d;
  const r = (v < 0 ? -1 : 1) * Math.round(Math.abs(v) * f + 1e-9) / f;
  return String(r === 0 ? 0 : r);
};
const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const cssColor = (c, op) => (op < 100
  ? `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${rnd(op / 100, 2)})`
  : `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toLowerCase());
export const len = v => (rnd(v, 1) === '0' ? '0' : `${rnd(v, 1)}px`);

// 박스 → 카드 글자 (CSS). 2배 시안(scale 2)은 절반 값
//   border: {px}px solid|dashed #RRGGBB;   (투명도가 있으면 rgba)
//   border-radius: {px}px;                  (네 모서리가 다르면 왼쪽 위 오른쪽 위 오른쪽 아래 왼쪽 아래)
export function formatBox(box, scale = 1) {
  const sc = scale || 1;
  const lines = [];
  if (box?.border) {
    const b = box.border;
    lines.push(`border: ${len(b.widthPx / sc)} ${b.dashed ? 'dashed' : 'solid'} ${cssColor(b.color, b.opacity ?? 100)};`);
  }
  if (box?.radii) {
    const v = box.radii.map(x => len(x / sc));
    if (v.some(x => x !== '0')) lines.push(`border-radius: ${v.every(x => x === v[0]) ? v[0] : v.join(' ')};`);
  }
  return lines.length ? { key: lines.join('\n'), lines, text: lines.join('\n') } : null;
}
