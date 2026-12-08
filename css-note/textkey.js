// 문서 읽기용 순수 함수: batchPlay textKey 설명 → fontinfo.js의 raw 스타일, 메모 열 기준 (포토샵 API 없음)
import { isInfoGroup } from './fontinfo.js';
import { alignOf } from './layercss.js';

// 단위 값 → px. pointsUnit(또는 단위 없는 숫자)은 해상도로 환산, pixelsUnit은 그대로
export function toPx(v, resolution = 72) {
  if (v == null) return null;
  const res = resolution || 72;
  if (typeof v === 'number') return (v * res) / 72;
  if (typeof v._value !== 'number') return null;
  if (v._unit === 'pixelsUnit') return v._value;
  if (v._unit === 'millimetersUnit') return (v._value * res) / 25.4;
  return (v._value * res) / 72; // pointsUnit
}

// 글자 레이어 변형(크기 조절) 배율: impliedFontSize가 없을 때만 씀
const scaleOf = t => (t && typeof t.yy === 'number' ? Math.hypot(t.yx || 0, t.yy) || 1 : 1);

// RGBColor(초록은 grain), 회색(gray %)만. 그 밖은 검정
function colorOf(c) {
  if (!c) return { r: 0, g: 0, b: 0 };
  if (typeof c.red === 'number') return { r: c.red, g: c.grain ?? c.green ?? 0, b: c.blue ?? 0 };
  if (typeof c.gray === 'number') { const v = 255 * (1 - c.gray / 100); return { r: v, g: v, b: v }; }
  return { r: 0, g: 0, b: 0 };
}

// 문단의 자동 행간 비율(%). 포토샵은 paragraphStyle.autoLeadingPercentage에 1.2 같은 소수로 둠
// (문단 자체 값이 없으면 baseParentStyle 값). 120 같은 %값도 받음. 숫자가 아니거나 범위 밖이면 120
const pctOf = v => (typeof v !== 'number' || !(v > 0) ? null : v <= 10 ? v * 100 : v <= 1000 ? v : null);
const paraAt = (paras, from) => (paras || []).find(r => from >= (r.from ?? 0) && from < (r.to ?? Infinity)) || (paras || [])[0];
function autoPctAt(paras, from) {
  const ps = paraAt(paras, from)?.paragraphStyle || {};
  return pctOf(ps.autoLeadingPercentage) ?? pctOf(ps.baseParentStyle?.autoLeadingPercentage) ?? 120;
}
function alignAt(paras, from) {
  const ps = paraAt(paras, from)?.paragraphStyle || {};
  return alignOf(ps.align ?? ps.baseParentStyle?.align) ?? undefined;
}
// 진단용: 문단마다 자동 행간 원래 값 (자체 값, 기본 스타일 값, 읽은 %)
export function autoLeadingRaw(tk) {
  return (tk?.paragraphStyleRange || []).map(r => ({
    from: r.from ?? null, to: r.to ?? null,
    own: r.paragraphStyle?.autoLeadingPercentage ?? null,
    base: r.paragraphStyle?.baseParentStyle?.autoLeadingPercentage ?? null,
    leadingType: r.paragraphStyle?.leadingType?._value ?? r.paragraphStyle?.baseParentStyle?.leadingType?._value ?? null,
    pct: autoPctAt([r], r.from ?? 0),
  }));
}

const blank = s => /^[\s\u0003]*$/.test(s);

// textKey(get 결과의 textKey) → raw 스타일 목록 (레이어 안에서 같은 스타일은 한 번만)
// lookup(postScriptName) → { family, style } | null  (app.fonts)
export function stylesFromTextKey(tk, { resolution = 72, lookup = () => null } = {}) {
  if (!tk) return [];
  const text = typeof tk.textKey === 'string' ? tk.textKey : '';
  const k = scaleOf(tk.transform);
  const ranges = (tk.textStyleRange || []).filter(r => !text || !blank(text.slice(r.from ?? 0, r.to ?? text.length)));
  const out = [], seen = new Set();
  for (const r of ranges) {
    const { baseParentStyle: base = {}, ...own } = r.textStyle || {};
    const s = { ...base, ...own };
    const sizePx = s.impliedFontSize != null ? toPx(s.impliedFontSize, resolution) : s.size != null ? toPx(s.size, resolution) * k : null;
    if (sizePx == null) continue;
    const auto = s.autoLeading === true || (s.leading == null && s.impliedLeading == null);
    const leadingPx = auto ? null : s.impliedLeading != null ? toPx(s.impliedLeading, resolution) : toPx(s.leading, resolution) * k;
    const ps = s.fontPostScriptName || '';
    const f = (ps && lookup(ps)) || null;
    const raw = {
      fontName: ps || s.fontName || '',
      family: f?.family || s.fontName || null,
      style: f?.style || s.fontStyleName || null,
      sizePx: Math.round(sizePx * 100) / 100,
      leadingPx: leadingPx == null ? null : Math.round(leadingPx * 100) / 100,
      autoLeadingPct: autoPctAt(tk.paragraphStyleRange, r.from ?? 0),
      tracking: typeof s.tracking === 'number' ? s.tracking : 0,
      color: colorOf(s.color),
      // 문단 정렬 (F48): 가운데·오른쪽·양쪽만 값, 왼쪽·모름은 undefined (raw 비교·JSON에서 빠짐)
      align: alignAt(tk.paragraphStyleRange, r.from ?? 0),
    };
    const key = JSON.stringify(raw);
    if (!seen.has(key)) { seen.add(key); out.push(raw); }
  }
  return out;
}

// 설명 글자 폰트: 맥 애플 SD 산돌고딕 Neo, 윈도 맑은 고딕. bold면 굵게(없으면 보통). 없으면 null(포토샵 기본)
export function infoFont(platform, has = () => true, bold = false) {
  const win = platform === 'win32';
  const list = [...(bold ? [win ? 'MalgunGothicBold' : 'AppleSDGothicNeo-Bold'] : []), win ? 'MalgunGothic' : 'AppleSDGothicNeo-Regular'];
  return list.find(ps => has(ps)) || null;
}

// 보이는 모든 레이어의 오른쪽 끝 최댓값 (우리 그룹·배경 레이어 제외), 캔버스 폭으로 자름
export function contentRightOf(tree, canvasW) {
  let right = 0;
  for (const l of tree || []) {
    if (!l.visible || l.background || isInfoGroup(l) || !l.bounds) continue;
    if (l.bounds.right > l.bounds.left && l.bounds.bottom > l.bounds.top) right = Math.max(right, l.bounds.right);
  }
  return Math.min(right, canvasW);
}

// 레이어 종류: 글자 먼저, 그룹, 그 밖의 종류는 자식이 있을 때만 그룹(대지). K = constants.LayerKind
export function layerKind(l, K) {
  if (l.kind === K.TEXT) return 'text';
  if (l.kind === K.GROUP) return 'group';
  let kids = null;
  try { kids = l.layers; } catch { /* 자식 없음 */ }
  return kids && kids.length > 0 ? 'group' : 'layer';
}
