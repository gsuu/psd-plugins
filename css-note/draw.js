// 포토샵에 폰트 정보 넣기·지우기 (원본 레이어는 건드리지 않고 우리 그룹만 만들고 지움)
import { groupName, originalSize, isInfoGroup, subGroupName, subGroupId } from './fontinfo.js';
import { readOriginalSize, setOriginalSize, removeOriginalSize, sizeOk } from './xmp.js';
import { SIZE_LAYER_RE, sizeLayerName } from '../shared/contract.js';
import { toPx, layerKind } from './textkey.js';

const { app, core, action, constants } = require('photoshop');
const px = v => ({ _unit: 'pixelsUnit', _value: v });
const RED = { r: 229, g: 50, b: 45 }; // #E5322D
const rgb = c => ({ _obj: 'RGBColor', red: c.r, grain: c.g, blue: c.b });
const safeName = l => { try { return l.name; } catch { return '?'; } };
const safeKind = l => { try { return l.kind; } catch { return null; } };
const solid = c => { const s = new app.SolidColor(); s.rgb.red = c.r; s.rgb.green = c.g; s.rgb.blue = c.b; return s; };
export const INSERT = '정보 넣기';
export const CLEAR = '정보 지우기';
export const CLEAR_SEL = '선택 정보 지우기';
export const FAIL = '폰트 정보를 넣지 못해 원래대로 되돌렸어요';
export const ARTBOARD_FAIL = '대지가 있는 문서는 아직 폰트 정보를 넣을 수 없어요';

// ───────── 실패 원인 기록 ─────────
// 사용자에게는 FAIL 문구만 보이고, 진짜 원인(원래 오류·batchPlay 오류 설명·짧은 이유)은 err.cause / err.step / err.trail에 붙임
let trail = [];
let lastFail = null;
const errText = e => (e && (e.message || String(e))) || String(e);
const mark = s => { trail.push(String(s)); if (trail.length > 20) trail.shift(); };
// cause: Error | batchPlay 오류 설명 | 짧은 이유 문자열
function oops(cause, step) {
  const e = new Error(FAIL);
  e.cause = cause; e.step = step; e.trail = trail.slice(); e.psdDiff = true;
  return e;
}
const isOurs = e => !!(e && e.psdDiff);
// 원인 사슬을 문자열 목록으로 (Error는 이름: 메시지, 객체는 JSON)
export function causeChain(e) {
  const out = [];
  let c = e, n = 0;
  while (c != null && n++ < 6) {
    if (typeof c === 'string') { out.push(c); break; }
    if (c instanceof Error || (c && typeof c.message === 'string')) {
      out.push(`${c.name || 'Error'}: ${c.message}${c.number != null ? ` (#${c.number})` : ''}${c.result != null ? ` result=${c.result}` : ''}`);
      c = c.cause;
    } else {
      let j; try { j = JSON.stringify(c); } catch { j = String(c); }
      out.push((j || String(c)).slice(0, 2000)); break;
    }
  }
  return out;
}
// 실패 설명 (자체 검사 보고서용): { message, step, cause, trail }
// executeAsModal이 오류를 다른 객체로 감싸 넘겨도 마지막 실패(lastFail)의 원인을 붙임
export function describeFailure(e) {
  if (isOurs(e)) return { message: errText(e), step: e.step || null, cause: causeChain(e.cause), trail: e.trail || trail.slice() };
  const out = { message: errText(e), step: (e && e.step) || null, cause: causeChain(e), trail: trail.slice() };
  if (lastFail && lastFail.error !== e) {
    out.step = out.step || lastFail.step;
    out.cause = out.cause.concat(['← 마지막 실패:'], lastFail.cause || []);
    out.trail = lastFail.trail || out.trail;
  }
  return out;
}
export const lastFailure = () => lastFail;

// 단계 하나: 실패하면 단계 이름과 원래 오류를 붙여 FAIL로
async function at(step, fn) {
  mark(step);
  try { return await fn(); } catch (e) { throw isOurs(e) ? e : oops(e, step); }
}

// batchPlay는 실패해도 reject하지 않고 { _obj: 'error' }를 돌려줌
async function play(desc, step = desc._obj) {
  mark(`play ${step}`);
  let res;
  try { res = await action.batchPlay([desc], {}); } catch (e) { throw oops(e, step); }
  const err = (res || []).find(r => r && r._obj === 'error');
  if (err) { console.error(step, err); throw oops(err, step); }
  return res;
}

const kindOf = l => layerKind(l, constants.LayerKind);
// 맨 위 단계의 우리 그룹만 (이름이 정확히 같고 그룹일 때)
const ours = doc => Array.from(doc.layers).filter(l => isInfoGroup({ name: l.name, kind: kindOf(l) }));
export const hasInfo = doc => ours(doc).length > 0;
// 그룹 안에 있는지: parent가 없거나 문서면 맨 위 단계
const parentGroup = l => { let p = null; try { p = l.parent; } catch { p = null; } return p && p.typename !== 'Document' ? p : null; };

// 문서의 모든 레이어 id (그룹 안까지)
function allIds(layers, set = new Set()) {
  for (const l of Array.from(layers || [])) { set.add(l.id); if (kindOf(l) === 'group') allIds(l.layers, set); }
  return set;
}

// 레이어 선택을 모두 해제 (새 레이어가 어떤 그룹 안도 아닌 문서 맨 위에 생기게). 실패해도 계속 (mine()이 위치를 확인)
async function selectNone() {
  try { await play({ _obj: 'selectNoLayers', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }, 'selectNoLayers'); }
  catch (e) { mark(`selectNoLayers 무시: ${causeChain(e.cause).join(' / ').slice(0, 200)}`); }
}

// ───────── 원래 캔버스 크기 (F46) ─────────
// 문서 XMP(우리 이름공간 값 하나)에 남김. XMP를 못 쓰면 우리 그룹 안 숨긴 빈 레이어 "원래 크기 W×H".
// 읽기: XMP → 예전 그룹 이름(F45까지) → 숨긴 레이어. 우리 그룹이 있을 때만, 0 < 값 ≤ 지금 캔버스일 때만 믿음
// (실행 취소로 XMP가 안 돌아가도 그룹이 없으면 무시되니 해 없음)
export const sizeLog = []; // 이번 넣기·지우기에서 원래 크기를 어떻게 다뤘는지 { step, route, error? }
async function getXmp(doc) {
  try {
    const [r] = await action.batchPlay([{ _obj: 'get', _target: [{ _property: 'XMPMetadataAsUTF8' }, { _ref: 'document', _id: doc.id }] }], {});
    if (!r || r._obj === 'error') return null; // 못 읽음 → 쓰지도 않음
    return typeof r.XMPMetadataAsUTF8 === 'string' ? r.XMPMetadataAsUTF8 : '';
  } catch { return null; }
}
const setXmp = (doc, str, step) => play({ _obj: 'set', _target: [{ _ref: 'property', _property: 'XMPMetadataAsUTF8' }, { _ref: 'document', _id: doc.id }], to: { _obj: 'document', XMPMetadataAsUTF8: str } }, step);
export async function storedSize(doc, info) {
  if (!info) return null;
  const cur = { width: Math.round(doc.width), height: Math.round(doc.height) };
  const layer = Array.from(info.layers || []).map(l => SIZE_LAYER_RE.exec(safeName(l))).find(Boolean);
  const cands = [['xmp', readOriginalSize(await getXmp(doc))], ['name', originalSize(safeName(info))], ['layer', layer ? { width: +layer[1], height: +layer[2] } : null]];
  const hit = cands.find(([, v]) => sizeOk(v, cur));
  return hit ? { size: hit[1], from: hit[0] } : null;
}
// XMP에 쓰고 다시 읽어 확인. 되면 true, 안 되면 false (→ 숨긴 레이어로)
async function writeSizeXmp(doc, size, step) {
  const xmp = await getXmp(doc);
  if (xmp == null) { sizeLog.push({ step, route: 'layer', error: 'XMP를 못 읽음' }); return false; }
  const next = setOriginalSize(xmp, size);
  if (next == null) { sizeLog.push({ step, route: 'layer', error: 'XMP 모양이 이상함' }); return false; }
  try {
    await setXmp(doc, next, `${step}: xmp set`);
    const back = readOriginalSize(await getXmp(doc));
    if (!back || back.width !== size.width || back.height !== size.height) throw new Error(`다시 읽은 값 ${JSON.stringify(back)}`);
    sizeLog.push({ step, route: 'xmp' });
    return true;
  } catch (e) {
    const why = errText(isOurs(e) ? causeChain(e.cause).join(' / ') : e).slice(0, 200);
    mark(`${step}: XMP 쓰기 실패 → 숨긴 레이어 ${why.slice(0, 120)}`);
    sizeLog.push({ step, route: 'layer', error: why });
    return false;
  }
}
// 우리 XMP 값만 지움 (다른 값은 그대로). 실패해도 계속 (그룹이 없으면 남은 값은 무시됨)
async function removeSizeXmp(doc, step) {
  const xmp = await getXmp(doc);
  if (!xmp || !readOriginalSize(xmp)) return;
  const next = removeOriginalSize(xmp);
  if (next == null) { mark(`${step}: XMP 모양이 이상해 그대로`); return; }
  try { await setXmp(doc, next, `${step}: xmp remove`); sizeLog.push({ step, route: 'xmp-removed' }); }
  catch (e) { mark(`${step}: XMP 지우기 실패 ${errText(e).slice(0, 120)}`); sizeLog.push({ step, route: 'xmp-left', error: errText(e).slice(0, 200) }); }
}

// 우리 그룹만 지우고 캔버스를 원래 크기로 (왼쪽 위 기준이라 시안 위치 그대로), 우리 XMP 값도 지움 (실행 취소 한 번)
async function clearOld(doc) {
  const old = ours(doc);
  if (!old.length) return false;
  const st = await storedSize(doc, old[0]); // 없으면 캔버스를 안 늘렸던 것
  await deleteOurs(doc, old, 'clear');
  const size = st && st.size;
  if (size && (Math.round(doc.width) !== size.width || Math.round(doc.height) !== size.height)) await at('clear: resizeCanvas', () => doc.resizeCanvas(size.width, size.height, constants.AnchorPosition.TOPLEFT));
  await removeSizeXmp(doc, 'clear');
  return true;
}

// 우리 레이어(roots와 그 안 전부)만 지우고 다 없어졌는지 확인 (지우기·다시 넣기 공용). 남으면 throw → 전부 되돌림
async function deleteOurs(doc, old, tag) {
  // 그룹만 지우면 포토샵이 안의 레이어를 맨 위 단계에 남길 수 있어, 안쪽(깊은 것)부터 하나씩 지우고 확인
  const ids = new Set();
  const order = [];
  const walk = (l, depth) => { ids.add(l.id); if (kindOf(l) === 'group') Array.from(l.layers || []).forEach(k => walk(k, depth + 1)); order.push({ l, depth }); };
  old.forEach(l => walk(l, 0));
  order.sort((a, b) => b.depth - a.depth);
  // 빠르게(F39): 맨 위 우리 그룹을 batchPlay delete 한 번으로 → 남은 것이 있으면 안쪽부터 하나씩 (예전 방법) → 그래도 남으면 batchPlay
  let fast = false;
  try {
    await play({ _obj: 'delete', _target: old.map(l => ({ _ref: 'layer', _id: l.id })), layerID: old.map(l => l.id) }, `${tag}: delete groups`);
    fast = true;
  } catch (e) { mark(`${tag}: 한 번에 지우기 실패 → 하나씩 ${causeChain(e.cause).join(' / ').slice(0, 120)}`); }
  const rest = fast ? [...allIds(doc.layers)].filter(id => ids.has(id)) : null;
  if (!fast || rest.length) {
    if (fast) mark(`${tag}: 남은 ${rest.length}개 → 하나씩`);
    const restSet = rest ? new Set(rest) : null;
    await at(`${tag}: delete ${order.length}`, () => order.forEach(({ l }) => { if (!restSet || restSet.has(l.id)) l.delete(); }));
  }
  const left = [...allIds(doc.layers)].filter(id => ids.has(id));
  if (left.length) {
    mark(`${tag}: leftovers ${left.join(',')} → batchPlay delete`);
    await play({ _obj: 'delete', _target: left.map(id => ({ _ref: 'layer', _id: id })), layerID: left }, `${tag}: delete leftovers`);
    const still = [...allIds(doc.layers)].filter(id => ids.has(id));
    if (still.length) throw oops(`${tag}: leftovers ${still.join(',')}`, tag);
  }
}

// 넣기 전 사용자의 레이어 선택으로 되돌림 (F42, 실패해도 계속). 아직 있는 레이어만
async function restoreSelection(doc, ids) {
  const live = allIds(doc.layers);
  const keep = (ids || []).filter(id => live.has(id));
  if (!keep.length) return;
  try {
    await play({ _obj: 'select', _target: [{ _ref: 'layer', _id: keep[0] }], makeVisible: false }, 'restore select');
    for (const id of keep.slice(1)) {
      await play({ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], selectionModifier: { _enum: 'selectionModifierType', _value: 'addToSelection' }, makeVisible: false }, 'restore select add');
    }
  } catch (e) { mark(`선택 되돌리기 실패 ${causeChain(e.cause).join(' / ').slice(0, 120)}`); }
}

// docId가 있으면 그 문서가 지금 열린 문서일 때만 (아니면 아무것도 안 건드리고 throw)
const modal = (name, fn, docId = null) => {
  trail = []; lastFail = null;
  return core.executeAsModal(async ctx => {
    const doc = app.documents.length ? app.activeDocument : null;
    if (!doc) throw new Error('PSD를 먼저 열어 주세요');
    if (docId != null && doc.id !== docId) throw oops(`active doc ${doc.id} != ${docId}`, 'modal: doc');
    // 실행 취소 한 번에 전부 되돌리게, 실패하면 전부 롤백
    mark(`modal ${name}`);
    const hid = await ctx.hostControl.suspendHistory({ documentID: doc.id, name });
    try { const r = await fn(doc); await ctx.hostControl.resumeHistory(hid); return r; }
    catch (e) {
      lastFail = { error: e, artboard: !!(e && e.artboard), ...describeFailure(e) };
      console.error(FAIL, lastFail);
      try { await ctx.hostControl.resumeHistory(hid, false); } catch (e2) { console.error(e2); lastFail.rollbackError = errText(e2); }
      throw e;
    }
  }, { commandName: name });
};

// 선택 지우기: 지금 PSD에서 선택한 레이어의 카드(우리 그룹 안 하위 그룹)만 지움.
//  하위 그룹 이름의 ·#id가 (선택한 레이어) 또는 (선택한 그룹 안 레이어)이면 지움.
//  우리 그룹 안의 카드·하위 그룹을 직접 선택해도 그 하위 그룹을 지움. 우리 그룹 자체를 선택하면 전체.
//  하위 그룹이 하나도 안 남으면 전체 지우기와 같이 (캔버스·XMP 원래대로). 원본 레이어는 건드리지 않음.
//  반환: { removed, all } (선택 없음 → removed -1, 지울 것 없음 → removed 0)
// 무엇을 지울지만 계산 (문서는 안 바꿈): { picked, groupsIn, gone, whole }. 선택 없음 → null
function pickGone(doc) {
  const picked = safeList(() => Array.from(doc.activeLayers));
  if (!picked.length) return null;
  const info = ours(doc)[0] || null;
  if (!info) return { picked, groupsIn: [], gone: [], whole: false };
  const groupsIn = Array.from(info.layers || []).filter(l => kindOf(l) === 'group');
  // 우리 그룹 자체를 선택했으면 전체 지우기와 같음
  if (picked.some(l => l.id === info.id)) return { picked, groupsIn, gone: groupsIn, whole: true };
  const inIds = new Set(groupsIn.map(l => l.id)); // 직접 고른 것: 예전(·#id 없는) 하위 그룹도
  const targets = new Set(); // 원본 레이어 id (선택 + 선택한 그룹 안)
  const direct = new Set(); // 우리 그룹 안에서 직접 고른 하위 그룹 id
  for (const l of picked) {
    let x = l, inOurs = false;
    while (x) {
      if (x.id === info.id) { inOurs = true; break; }
      if (inIds.has(x.id)) { direct.add(x.id); inOurs = true; break; }
      x = parentGroup(x);
    }
    if (inOurs) continue;
    targets.add(l.id);
    if (kindOf(l) === 'group') allIds(l.layers, targets);
  }
  const gone = groupsIn.filter(l => direct.has(l.id) || targets.has(subGroupId(safeName(l))));
  return { picked, groupsIn, gone, whole: false };
}
async function clearPicked(doc) {
  const p = pickGone(doc);
  if (!p) return { removed: -1, all: false };
  if (!p.gone.length) return { removed: 0, all: false };
  const keep = p.picked.map(l => l.id);
  const all = p.whole || p.gone.length === p.groupsIn.length;
  if (all) await clearOld(doc); else await deleteOurs(doc, p.gone, 'clear picked');
  // 사용자 선택 그대로. 고른 것이 다 지워졌으면 선택 없음 (원본 레이어가 저절로 선택되지 않게)
  const live = allIds(doc.layers);
  if (keep.some(id => live.has(id))) await restoreSelection(doc, keep); else await selectNone();
  return { removed: p.gone.length, all };
}
const safeList = fn => { try { return fn() || []; } catch { return []; } };
// 지울 것이 없으면 실행 취소 기록 없이 바로 끝냄
export const clearSelected = () => {
  const doc = app.documents.length ? app.activeDocument : null;
  const p = doc ? pickGone(doc) : null;
  if (doc && !p) return Promise.resolve({ removed: -1, all: false });
  if (doc && !p.gone.length) return Promise.resolve({ removed: 0, all: false });
  sizeLog.length = 0;
  const t0 = Date.now();
  return modal(CLEAR_SEL, clearPicked).then(r => { lastTiming.clearMs = Date.now() - t0; console.log(`선택 정보 지우기: ${lastTiming.clearMs}ms, ${r.removed}개`); return r; });
};

export const clearFontInfo = () => { sizeLog.length = 0; const t0 = Date.now(); return modal(CLEAR, clearOld).then(r => { lastTiming.clearMs = Date.now() - t0; console.log(`정보 지우기: ${lastTiming.clearMs}ms`); return r; }); };

// 글자 레이어의 첫 구간 스타일 (단위 그대로)
async function textStyleOf(doc, id) {
  const [r] = await play({ _obj: 'get', _target: [{ _property: 'textKey' }, { _ref: 'layer', _id: id }, { _ref: 'document', _id: doc.id }] }, 'get textKey');
  const tr = r?.textKey?.textStyleRange?.[0]?.textStyle || {};
  return { ...(tr.baseParentStyle || {}), ...tr };
}
const near = (a, b) => a != null && b != null && Math.abs(a - b) <= 0.5;
// 지금 크기·행간(px). 행간은 자동이면 null
async function measured(doc, id) {
  const res = doc.resolution || 72;
  const s = await textStyleOf(doc, id);
  return { s, sizePx: toPx(s.impliedFontSize ?? s.size, res), leadingPx: s.autoLeading === true ? null : toPx(s.impliedLeading ?? s.leading, res) };
}

// 글자 레이어 하나(방금 만든 그 레이어 객체만)의 크기·행간·자간을 px로 맞춤. 활성 레이어는 쓰지 않음.
// 1) DOM TextItem.characterStyle (값은 72ppi 기준 px = pt) → 읽어서 확인, 단위가 다르면 비율로 한 번 더
// 2) 안 되면 batchPlay set textStyle (이 레이어 id 지정)
// 반환: 쓴 방법과 결과 (자체 검사 기록용). 크기를 못 읽으면 throw
export async function styleText(doc, layer, { sizePx = null, leadingPx = null, tracking = null }, step = 'style') {
  const res = doc.resolution || 72;
  const k = 72 / res;
  const out = { route: null, tries: [] };
  const ok = m => (sizePx == null || near(m.sizePx, sizePx)) && (leadingPx == null || near(m.leadingPx, leadingPx));
  const domSet = r => {
    const cs = layer.textItem.characterStyle;
    if (sizePx != null) cs.size = sizePx * k * r;
    if (leadingPx != null) { cs.useAutoLeading = false; cs.leading = leadingPx * k * r; }
    if (tracking != null) cs.tracking = tracking;
  };
  let m = null;
  try {
    mark(`${step}: dom`);
    domSet(1);
    m = await measured(doc, layer.id);
    out.tries.push({ via: 'dom', sizePx: m.sizePx, leadingPx: m.leadingPx, tracking: m.s.tracking ?? null });
    if (!ok(m) && sizePx != null && m.sizePx > 0) {
      domSet(sizePx / m.sizePx); // 단위 해석이 다를 때 한 번 보정
      m = await measured(doc, layer.id);
      out.tries.push({ via: 'dom-ratio', sizePx: m.sizePx, leadingPx: m.leadingPx });
    }
    if (ok(m) && (tracking == null || m.s.tracking === tracking)) { out.route = 'dom'; return out; }
  } catch (e) { out.tries.push({ via: 'dom', error: errText(e) }); mark(`${step}: dom 실패 ${errText(e).slice(0, 120)}`); }
  // batchPlay: 읽은 단위 그대로 비율로
  m = await measured(doc, layer.id);
  const unit = m.s.size && typeof m.s.size === 'object' ? m.s.size._unit : 'pointsUnit';
  const cur = typeof m.s.size === 'number' ? m.s.size : m.s.size?._value;
  if (!(cur > 0) || !(m.sizePx > 0)) throw oops(`${step}: 글자 크기를 읽지 못함 ${JSON.stringify(m.s.size)}`, step);
  const r = (sizePx ?? m.sizePx) / m.sizePx;
  const to = { _obj: 'textStyle', textOverrideFeatureName: 808465458, typeStyleOperationType: 3 };
  if (sizePx != null) to.size = { _unit: unit, _value: cur * r };
  if (leadingPx != null) { to.autoLeading = false; to.leading = { _unit: unit, _value: cur * r * (leadingPx / (sizePx ?? m.sizePx)) }; }
  if (tracking != null) to.tracking = tracking;
  await play({ _obj: 'set', _target: [{ _ref: 'property', _property: 'textStyle' }, { _ref: 'textLayer', _id: layer.id }], to }, `${step}: batchPlay`);
  m = await measured(doc, layer.id);
  out.tries.push({ via: 'batchPlay', sizePx: m.sizePx, leadingPx: m.leadingPx, tracking: m.s.tracking ?? null });
  out.route = ok(m) ? 'batchPlay' : 'none';
  if (!ok(m)) mark(`${step}: 크기·행간 안 맞음 ${JSON.stringify(out.tries).slice(0, 300)}`);
  return out;
}

// 연결선 한 구간(가로·세로): 선 모양 → 사각형 모양 → 픽셀 채우기 순서로 시도
async function lineLayer(doc, [x1, y1], [x2, y2], w, step, c = RED) {
  const half = w / 2;
  const rect = { left: Math.min(x1, x2) - (x1 === x2 ? half : 0), right: Math.max(x1, x2) + (x1 === x2 ? half : 0), top: Math.min(y1, y2) - (y1 === y2 ? half : 0), bottom: Math.max(y1, y2) + (y1 === y2 ? half : 0) };
  return shapeLayer(doc, rect, [
    ['line', () => ({ _obj: 'line', start: { _obj: 'paint', horizontal: px(x1), vertical: px(y1) }, end: { _obj: 'paint', horizontal: px(x2), vertical: px(y2) }, width: px(w) })],
  ], step, c);
}
// 점 하나(지름 d): 원 모양 → 사각형 모양 → 픽셀 채우기
const dotLayer = (doc, { x, y, d }, step, c = RED) => {
  const rect = { left: x - d / 2, right: x + d / 2, top: y - d / 2, bottom: y + d / 2 };
  return shapeLayer(doc, rect, [['ellipse', () => ({ _obj: 'ellipse', unitValueQuadVersion: 1, top: px(rect.top), left: px(rect.left), bottom: px(rect.bottom), right: px(rect.right) })]], step, c);
};
// 카드(F26): 둥근 사각형 모양 → 사각형 → 픽셀 채우기, 테두리 없음
const cardLayer = (doc, rect, r, step, c) => shapeLayer(doc, rect, [['roundedRect', () => ({
  _obj: 'rectangle', unitValueQuadVersion: 1, top: px(rect.top), left: px(rect.left), bottom: px(rect.bottom), right: px(rect.right),
  topLeft: px(r), topRight: px(r), bottomLeft: px(r), bottomRight: px(r),
})]], step, c);
// 한 번 넣을 때 한 번만 다시 읽어 확인 (F39): 첫 카드·첫 선에서 확인되면 같은 호출은 믿고 나머지는 안 읽음
const verified = { dash: false, border: false };
// ordinal 대상(set shapeStyle)은 활성 레이어: 이미 그 레이어가 활성이면 select 생략 (F39)
async function activate(doc, l, step) {
  let on = false;
  try { on = doc.activeLayers.length === 1 && doc.activeLayers[0].id === l.id; } catch { on = false; }
  if (!on) await play({ _obj: 'select', _target: [{ _ref: 'layer', _id: l.id }], makeVisible: false }, step);
}
// 선 모양 레이어를 점선으로 (F26): 채우기 끄고 점선 테두리. 다시 읽어 확인, 안 되면 원래대로(실선) 두고 trail에 남김
// dash·gap은 px → 포토샵은 선 굵기의 배수로 받음
export const dashLog = [];
async function dashIt(doc, l, w, { dash, gap }, c, step) {
  const sel = { _obj: 'select', _target: [{ _ref: 'layer', _id: l.id }], makeVisible: false };
  const set = strokeStyle => ({ _obj: 'set', _target: [{ _ref: 'contentLayer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'shapeStyle', strokeStyle } });
  try {
    await activate(doc, l, `${step}: dash select`);
    await play(set({
      _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: false,
      strokeStyleLineWidth: px(w), strokeStyleLineDashOffset: { _unit: 'pointsUnit', _value: 0 }, strokeStyleMiterLimit: 100,
      strokeStyleLineCapType: { _enum: 'strokeStyleLineCapType', _value: 'strokeStyleButtCap' },
      strokeStyleLineJoinType: { _enum: 'strokeStyleLineJoinType', _value: 'strokeStyleMiterJoin' },
      strokeStyleLineAlignment: { _enum: 'strokeStyleLineAlignment', _value: 'strokeStyleAlignCenter' },
      strokeStyleScaleLock: false, strokeStyleStrokeAdjust: false,
      strokeStyleLineDashSet: [{ _unit: 'noneUnit', _value: dash / w }, { _unit: 'noneUnit', _value: gap / w }],
      strokeStyleBlendMode: { _enum: 'blendMode', _value: 'normal' }, strokeStyleOpacity: { _unit: 'percentUnit', _value: 100 },
      strokeStyleContent: { _obj: 'solidColorLayer', color: rgb(c) }, strokeStyleResolution: 72,
    }), `${step}: dash`);
    if (!verified.dash) {
      const [r] = await play({ _obj: 'get', _target: [{ _property: 'AGMStrokeStyleInfo' }, { _ref: 'layer', _id: l.id }] }, `${step}: dash check`);
      const st = r && r.AGMStrokeStyleInfo;
      if (!(st && st.strokeEnabled === true && (st.strokeStyleLineDashSet || []).length)) throw new Error(`점선 안 붙음 ${JSON.stringify(st || r).slice(0, 200)}`);
      verified.dash = true;
    }
    dashLog.push({ step, route: 'dashed' });
    mark(`${step}: dash → dashed`);
    return 'dashed';
  } catch (e) {
    const why = errText(isOurs(e) ? causeChain(e.cause).join(' / ') : e).slice(0, 200);
    mark(`${step}: dash 실패 → 실선 ${why.slice(0, 120)}`);
    // 채우기를 꺼 버렸으면 다시 켜서 실선으로 (실패해도 계속: 선은 이미 있음)
    try { await play(sel, `${step}: solid select`); await play(set({ _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: false, fillEnabled: true }), `${step}: solid`); }
    catch (e2) { mark(`${step}: solid 되돌리기 실패 ${errText(e2).slice(0, 80)}`); }
    dashLog.push({ step, route: 'solid', error: why });
    return 'solid';
  }
}
// 연결선 한 레이어 (F39): 열린 경로(꺾인 선)를 작업 패스로 만들고 → 그 패스로 모양 레이어 → 채우기 끄고 점선 획 → 작업 패스 지움.
// 사용자 작업 패스가 이미 있으면 덮지 않게 이번 넣기에서는 안 씀. 처음 한 번은 획을 다시 읽고, 매번 상자가 선과 맞는지 확인.
// 실패하면 만든 레이어를 지우고 null (구간마다 선으로 넘어감). 결과는 lineLog에
export const lineLog = [];
const pathState = { tried: false, off: false, why: null };
// 기기에서 이 경로(작업 패스 → 모양 레이어)로 포토샵이 꺼진 일이 있어 끔 (F40). 구간마다 선으로만 그림
const PATH_LINE_ENABLED = false;
async function pathLine(doc, points, w, { dash, gap }, c, step) {
  if (!PATH_LINE_ENABLED) return null; // 부른 쪽이 구간 선으로 그리고 lineLog에 남김
  if (pathState.off) return null;
  if (!pathState.tried) {
    pathState.tried = true;
    const [r] = await action.batchPlay([{ _obj: 'get', _target: [{ _ref: 'path', _property: 'workPath' }, { _ref: 'document', _id: doc.id }] }], {}).catch(() => [null]);
    if (r && r._obj !== 'error') { pathState.off = true; pathState.why = '사용자 작업 패스가 있어 안 씀'; mark(`${step}: ${pathState.why}`); return null; }
  }
  let l = null;
  try {
    const pt = ([x, y]) => ({ _obj: 'pathPoint', anchor: { _obj: 'paint', horizontal: px(x), vertical: px(y) }, smooth: false });
    await play({ _obj: 'set', _target: [{ _ref: 'path', _property: 'workPath' }], to: { _obj: 'pathClass', pathComponents: [{ _obj: 'pathComponent',
      shapeOperation: { _enum: 'shapeOperation', _value: 'add' }, subpathListKey: [{ _obj: 'subpathsList', closedSubpath: false, points: points.map(pt) }] }] } }, `${step}: workPath`);
    try {
      await play({ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using: { _obj: 'contentLayer', type: { _obj: 'solidColorLayer', color: rgb(c) } } }, `${step}: path layer`);
      l = doc.activeLayers[0];
    } finally {
      await play({ _obj: 'delete', _target: [{ _ref: 'path', _property: 'workPath' }] }, `${step}: workPath delete`).catch(e => mark(`${step}: workPath 지우기 실패 ${errText(e).slice(0, 80)}`));
    }
    if (!l || safeKind(l) === constants.LayerKind.PIXEL || safeKind(l) === constants.LayerKind.TEXT) throw new Error(`모양 레이어 아님 ${l ? String(safeKind(l)) : 'none'}`);
    await play({ _obj: 'set', _target: [{ _ref: 'contentLayer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'shapeStyle', strokeStyle: {
      _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: false,
      strokeStyleLineWidth: px(w), strokeStyleLineDashOffset: { _unit: 'pointsUnit', _value: 0 }, strokeStyleMiterLimit: 100,
      strokeStyleLineCapType: { _enum: 'strokeStyleLineCapType', _value: 'strokeStyleButtCap' },
      strokeStyleLineJoinType: { _enum: 'strokeStyleLineJoinType', _value: 'strokeStyleMiterJoin' },
      strokeStyleLineAlignment: { _enum: 'strokeStyleLineAlignment', _value: 'strokeStyleAlignCenter' },
      strokeStyleScaleLock: false, strokeStyleStrokeAdjust: false,
      strokeStyleLineDashSet: [{ _unit: 'noneUnit', _value: dash / w }, { _unit: 'noneUnit', _value: gap / w }],
      strokeStyleBlendMode: { _enum: 'blendMode', _value: 'normal' }, strokeStyleOpacity: { _unit: 'percentUnit', _value: 100 },
      strokeStyleContent: { _obj: 'solidColorLayer', color: rgb(c) }, strokeStyleResolution: 72 } } }, `${step}: path stroke`);
    if (!pathState.checked) {
      const [r] = await play({ _obj: 'get', _target: [{ _property: 'AGMStrokeStyleInfo' }, { _ref: 'layer', _id: l.id }] }, `${step}: path check`);
      const st = r && r.AGMStrokeStyleInfo;
      if (!(st && st.strokeEnabled === true && st.fillEnabled === false && (st.strokeStyleLineDashSet || []).length)) throw new Error(`점선 획 안 붙음 ${JSON.stringify(st || r).slice(0, 200)}`);
      pathState.checked = true;
    }
    // 상자 = 선이 지나는 상자(± 굵기): 다르면 경로가 잘못 만들어진 것 (닫혀서 채워졌거나 엉뚱한 패스)
    const b = l.boundsNoEffects || l.bounds;
    const xs = points.map(q => q[0]), ys = points.map(q => q[1]);
    const tol = w * 2 + 2;
    const fits = b && Math.abs(b.left - Math.min(...xs)) <= tol && Math.abs(b.right - Math.max(...xs)) <= tol && Math.abs(b.top - Math.min(...ys)) <= tol && Math.abs(b.bottom - Math.max(...ys)) <= tol;
    if (!fits) throw new Error(`상자가 선과 다름 ${JSON.stringify(b && { left: b.left, top: b.top, right: b.right, bottom: b.bottom })}`);
    return l;
  } catch (e) {
    const why = errText(isOurs(e) ? causeChain(e.cause).join(' / ') : e).slice(0, 200);
    mark(`${step}: 한 레이어 선 실패 → 구간마다 ${why.slice(0, 120)}`);
    if (l) { try { l.delete(); } catch (e2) { mark(`${step}: 실패한 선 지우기 실패 ${errText(e2).slice(0, 80)}`); throw oops(`path line cleanup: ${errText(e2)}`, step); } }
    pathState.off = true; pathState.why = why; // 이번 넣기의 나머지는 바로 구간마다
    return null;
  }
}

// 카드 테두리(F33): 채우기(흰색)는 그대로, 회색 실선 테두리(안쪽 정렬). 다시 읽어 확인, 안 되면 테두리 없이 두고 cardLog에 남김
export const cardLog = [];
async function borderIt(doc, l, { color, width }, step) {
  const sel = { _obj: 'select', _target: [{ _ref: 'layer', _id: l.id }], makeVisible: false };
  const set = strokeStyle => ({ _obj: 'set', _target: [{ _ref: 'contentLayer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'shapeStyle', strokeStyle } });
  try {
    if (safeKind(l) === constants.LayerKind.PIXEL) throw new Error('픽셀 카드라 테두리 없음');
    await activate(doc, l, `${step}: border select`);
    await play(set({
      _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: true,
      strokeStyleLineWidth: px(width), strokeStyleLineDashOffset: { _unit: 'pointsUnit', _value: 0 }, strokeStyleMiterLimit: 100,
      strokeStyleLineCapType: { _enum: 'strokeStyleLineCapType', _value: 'strokeStyleButtCap' },
      strokeStyleLineJoinType: { _enum: 'strokeStyleLineJoinType', _value: 'strokeStyleMiterJoin' },
      strokeStyleLineAlignment: { _enum: 'strokeStyleLineAlignment', _value: 'strokeStyleAlignInside' },
      strokeStyleScaleLock: false, strokeStyleStrokeAdjust: false, strokeStyleLineDashSet: [],
      strokeStyleBlendMode: { _enum: 'blendMode', _value: 'normal' }, strokeStyleOpacity: { _unit: 'percentUnit', _value: 100 },
      strokeStyleContent: { _obj: 'solidColorLayer', color: rgb(color) }, strokeStyleResolution: 72,
    }), `${step}: border`);
    if (!verified.border) {
      const [r] = await play({ _obj: 'get', _target: [{ _property: 'AGMStrokeStyleInfo' }, { _ref: 'layer', _id: l.id }] }, `${step}: border check`);
      const st = r && r.AGMStrokeStyleInfo;
      if (!(st && st.strokeEnabled === true)) throw new Error(`테두리 안 붙음 ${JSON.stringify(st || r).slice(0, 200)}`);
      verified.border = true;
    }
    cardLog.push({ step, route: 'border' });
    mark(`${step}: border → ok`);
    return 'border';
  } catch (e) {
    const why = errText(isOurs(e) ? causeChain(e.cause).join(' / ') : e).slice(0, 200);
    mark(`${step}: 테두리 실패 → 없이 ${why.slice(0, 120)}`);
    // 테두리를 끄고 채우기를 켠 상태로 되돌림 (실패해도 계속: 카드는 이미 있음)
    if (safeKind(l) !== constants.LayerKind.PIXEL) {
      try { await play(sel, `${step}: noBorder select`); await play(set({ _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: false, fillEnabled: true }), `${step}: noBorder`); }
      catch (e2) { mark(`${step}: 테두리 되돌리기 실패 ${errText(e2).slice(0, 80)}`); }
    }
    cardLog.push({ step, route: 'noBorder', error: why });
    return 'noBorder';
  }
}
// 모양 레이어 (first 방법들 → 사각형 → 픽셀 채우기), 색 기본 #E5322D
async function shapeLayer(doc, rect, first, step, c = RED) {
  const color = rgb(c);
  const tries = [
    ...first,
    ['rectangle', () => ({ _obj: 'rectangle', unitValueQuadVersion: 1, top: px(rect.top), left: px(rect.left), bottom: px(rect.bottom), right: px(rect.right) })],
  ];
  const errs = [];
  for (const [kind, shape] of tries) {
    try {
      await play({ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using: { _obj: 'contentLayer', type: { _obj: 'solidColorLayer', color }, shape: shape() } }, `${step}: ${kind}`);
      return doc.activeLayers[0];
    } catch (e) { errs.push(e); }
  }
  // 픽셀 레이어에 채우기 (선택 영역은 쓰고 바로 해제)
  try {
    mark(`${step}: pixel`);
    const l = typeof doc.createPixelLayer === 'function' ? await doc.createPixelLayer({ name: 'line' }) : await doc.createLayer({ name: 'line' });
    await play({ _obj: 'select', _target: [{ _ref: 'layer', _id: l.id }], makeVisible: false }, `${step}: pixel select`);
    await play({ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _obj: 'rectangle', top: px(rect.top), left: px(rect.left), bottom: px(Math.max(rect.bottom, rect.top + 1)), right: px(Math.max(rect.right, rect.left + 1)) } }, `${step}: pixel marquee`);
    await play({ _obj: 'fill', using: { _enum: 'fillContents', _value: 'color' }, color, opacity: { _unit: 'percentUnit', _value: 100 }, mode: { _enum: 'blendMode', _value: 'normal' } }, `${step}: pixel fill`);
    await play({ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'none' } }, `${step}: pixel deselect`);
    return l;
  } catch (e) {
    errs.push(e);
    const c = new Error(`${step}: 모양 세 방법 모두 실패`); c.cause = errs.map(x => causeChain(isOurs(x) ? x.cause : x).join(' / ')).join(' || ');
    throw oops(c, step);
  }
}

// 이름 넣기: 넣고 읽어서 확인, 안 붙었으면 한 번 더 (그래도 안 되면 batchPlay)
async function nameIt(l, name, step) {
  l.name = name;
  if (safeName(l) === name) return;
  mark(`${step}: name → "${String(safeName(l)).slice(0, 30)}", 다시`);
  l.name = name;
  if (safeName(l) === name) return;
  await play({ _obj: 'set', _target: [{ _ref: 'layer', _id: l.id }], to: { _obj: 'layer', name } }, `${step}: name batchPlay`);
  if (safeName(l) !== name) mark(`${step}: name 안 붙음 "${String(safeName(l)).slice(0, 30)}"`);
}

// 그룹·대지 안에 생긴 우리 새 레이어를 맨 위 단계로: (a) 바깥 부모 앞으로 move → (b) batchPlay move 맨 위 index → (c) 빈 그룹을 맨 위에 만들어 거쳐 꺼냄
export const escapeLog = [];
async function escape(doc, l, step) {
  const outer = () => { let p = parentGroup(l), q = p; while (q) { p = q; q = parentGroup(q); } return p; };
  const tries = [
    ['a: move before outer parent', async () => { const p = outer(); l.move(p, constants.ElementPlacement.PLACEBEFORE); }],
    ['a2: move before doc.layers[0]', async () => { l.move(doc.layers[0], constants.ElementPlacement.PLACEBEFORE); }],
    ['b: batchPlay move to top index', async () => {
      const [r] = await play({ _obj: 'get', _target: [{ _property: 'numberOfLayers' }, { _ref: 'document', _id: doc.id }] }, `${step}: numberOfLayers`);
      const n = r.numberOfLayers;
      await play({ _obj: 'move', _target: [{ _ref: 'layer', _id: l.id }], to: { _ref: 'layer', _index: n }, adjustment: false, version: 5, layerID: [l.id] }, `${step}: move index ${n}`);
    }],
    ['c: via temp top group', async () => {
      await play({ _obj: 'selectNoLayers', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }, `${step}: c selectNone`);
      await play({ _obj: 'make', _target: [{ _ref: 'layerSection' }], using: { _obj: 'layerSection', name: 'tmp' } }, `${step}: c make layerSection`);
      const g = doc.activeLayers[0];
      if (!g || before_(g) || parentGroup(g)) throw new Error(`temp group not top-level (${g ? safeName(parentGroup(g)) : 'none'})`);
      try { l.move(g, constants.ElementPlacement.PLACEINSIDE); l.move(g, constants.ElementPlacement.PLACEBEFORE); }
      finally { g.delete(); }
    }],
  ];
  for (const [name, fn] of tries) {
    try { await fn(); } catch (e) { mark(`${step}: escape ${name} 오류 ${errText(isOurs(e) ? causeChain(e.cause).join(' / ') : e).slice(0, 120)}`); escapeLog.push({ step, via: name, ok: false, error: errText(e).slice(0, 200) }); continue; }
    const p = parentGroup(l);
    escapeLog.push({ step, via: name, ok: !p, parent: p ? safeName(p) : null });
    mark(`${step}: escape ${name} → ${p ? `still in ${safeName(p)}` : 'ok'}`);
    if (!p) return name;
  }
  return null;
}
let before_ = () => false;

// 선택한 레이어만, 쌓아 가기 (F42): 우리 그룹이 있으면 그대로 두고, 이번에 다시 넣는 레이어의 하위 그룹만 지우고 새로 그림.
// selection = 넣기 전 사용자의 레이어 선택 (끝나고 되돌림)
export const insertFontInfo = (plan, fontName, docId, { selection = null } = {}) => {
  if (!(plan.blocks || []).length) return Promise.resolve(0);
  dashLog.length = 0; // 이번 넣기의 점선 기록만
  cardLog.length = 0; // 이번 넣기의 카드 테두리 기록만
  lineLog.length = 0; // 이번 넣기의 연결선 기록만
  sizeLog.length = 0; // 이번 넣기의 원래 크기 기록만
  verified.dash = false; verified.border = false;
  Object.assign(pathState, { tried: false, off: false, why: null, checked: false });
  const t0 = Date.now();
  return modal(INSERT, async doc => {
    const W = Math.round(doc.width), H = Math.round(doc.height);
    // 이미 있는 우리 그룹 (원래 크기는 그 이름에 있음). 다시 넣는 레이어(·#id)의 하위 그룹만 지움
    const info = ours(doc)[0] || null;
    if (info) {
      const again = new Set(plan.blocks.map(b => b.sourceId).filter(v => v != null));
      const subs = Array.from(info.layers || []).filter(l => kindOf(l) === 'group' && again.has(subGroupId(safeName(l))));
      if (subs.length) await deleteOurs(doc, subs, 'replace');
      mark(`replace: ${subs.length}개`);
    }
    const before = allIds(doc.layers); // 원래 있던 레이어: 이름·위치를 절대 바꾸지 않음
    before_ = l => before.has(l.id);
    const made = new Set();
    // 새로 만든 레이어인지, 문서 맨 위 단계에 생겼는지 확인 (아니면 throw → 전부 되돌림)
    const mine = async (l, step) => {
      if (!l) throw oops(`mine: no layer (${step})`, step);
      if (before.has(l.id)) throw oops(`mine: not new id ${l.id} (${step})`, step);
      if (made.has(l.id)) throw oops(`mine: duplicate id ${l.id} (${step})`, step);
      // 새 레이어가 그룹·대지 안에 생겼으면(포토샵은 위치에 따라 대지 안에 넣음) 그 새 레이어만 맨 위 단계로 꺼냄
      if (parentGroup(l)) await escape(doc, l, step);
      const p = parentGroup(l);
      if (p) {
        const e = oops(`mine: parent after move = ${safeName(p)}#${p.id} (${step})`, step);
        try { const [r] = await action.batchPlay([{ _obj: 'get', _target: [{ _property: 'artboardEnabled' }, { _ref: 'layer', _id: p.id }] }], {}); e.artboard = r && r.artboardEnabled === true; } catch { e.artboard = false; }
        throw e;
      }
      made.add(l.id); return l;
    };
    const group = async (name, list, step) => {
      if (!list.length) throw oops(`group: empty (${step})`, step);
      const stray = list.filter(l => !made.has(l.id)).map(l => l.id);
      if (stray.length) throw oops(`group: not ours ${stray.join(',')} (${step})`, step);
      const g = await at(step, () => doc.createLayerGroup({ name, fromLayers: list }));
      if (!g) throw oops(`createLayerGroup returned null (${step})`, step);
      return mine(g, step);
    };
    // 기존 디자인은 왼쪽 그대로, 오른쪽(필요하면 아래)으로 늘림
    const nw = Math.max(W, Math.ceil(plan.canvas.width)), nh = Math.max(H, Math.ceil(plan.canvas.height));
    // 크기가 같으면 캔버스를 아예 안 건드림 (큰 PSD에서 무거움, F41)
    const grown = nw !== Math.round(doc.width) || nh !== Math.round(doc.height);
    if (grown) await at('resizeCanvas', () => doc.resizeCanvas(nw, nh, constants.AnchorPosition.TOPLEFT));
    // 처음 늘릴 때만 늘리기 전 크기(W×H)를 남김 (F46): XMP, 안 되면 숨긴 빈 레이어. 이미 남아 있으면 그대로
    let sizeLayer = null, needSizeLayer = false;
    if (grown) {
      const st = info ? await storedSize(doc, info) : null;
      if (st) sizeLog.push({ step: 'size', route: 'kept', from: st.from });
      else needSizeLayer = !(await writeSizeXmp(doc, { width: W, height: H }, 'size'));
    }
    const text = async (name, contents, x, y, step) => {
      const opts = { name, contents, fontSize: plan.size, position: { x, y }, textColor: solid(plan.color || RED) };
      if (fontName) opts.fontName = fontName;
      let l = await at(`${step}: createTextLayer`, () => doc.createTextLayer(opts)).catch(e => { if (!fontName) throw e; return null; });
      if (!l && fontName) { // 폰트 지정이 문제면 기본 폰트로 한 번 더
        mark(`${step}: retry without fontName`);
        delete opts.fontName;
        l = await at(`${step}: createTextLayer(no font)`, () => doc.createTextLayer(opts));
      }
      if (!l) throw oops(`createTextLayer returned null (${step})`, step);
      await mine(l, step);
      await at(`${step}: style`, () => styleText(doc, l, { sizePx: plan.size, leadingPx: plan.lineHeight }, step));
      await nameIt(l, name, step); // 포토샵이 글자 레이어 이름을 내용으로 바꾸므로 맨 마지막에
      return l;
    };
    const lineColor = plan.lineColor || RED;
    const line = async (name, a, b, step) => {
      const l = await mine(await lineLayer(doc, a, b, plan.lineWidth, step, lineColor), step);
      // 점선 (모양 레이어일 때만 시도, 안 되면 실선)
      if (plan.dash) { if (safeKind(l) === constants.LayerKind.PIXEL) mark(`${step}: 픽셀 선이라 점선 생략`); else await dashIt(doc, l, plan.lineWidth, plan.dash, lineColor, step); }
      await nameIt(l, name, step); return l;
    };
    const dot = async (name, d, step) => {
      const l = await mine(await dotLayer(doc, d, step, lineColor), step);
      await nameIt(l, name, step); return l;
    };
    // 카드: 흰 둥근 사각형 (글자보다 먼저 만들어 글자 아래에)
    const cardOf = async (p, step) => {
      const l = await mine(await cardLayer(doc, { left: p.x, top: p.y, right: p.x + p.width, bottom: p.y + p.height }, plan.radius || 0, step, plan.cardColor), step);
      if (plan.border) await borderIt(doc, l, plan.border, step); // F33 회색 테두리
      await nameIt(l, '카드', step); return l;
    };
    // 1) 모든 레이어를 먼저 만듦: 처음에 선택을 모두 해제하고, 그다음부터는 방금 만든
    //    일반 레이어(그룹 아님)가 선택된 채로 그 위에 만들어지므로 어떤 그룹 안에도 들어가지 않음
    //    (그래도 그룹·대지 안에 생기면 mine()이 그 새 레이어만 꺼내고, 못 꺼내면 전부 되돌림)
    await selectNone();
    if (needSizeLayer) { // XMP를 못 썼을 때: 숨긴 빈 레이어 (선택 해제 뒤에 만들어 어떤 그룹 안에도 안 생기게)
      const l = await at('size layer', () => (typeof doc.createPixelLayer === 'function' ? doc.createPixelLayer({ name: sizeLayerName(W, H) }) : doc.createLayer({ name: sizeLayerName(W, H) })));
      sizeLayer = await mine(l, 'size layer');
      await nameIt(sizeLayer, sizeLayerName(W, H), 'size layer');
      await at('size layer hide', () => { sizeLayer.visible = false; });
    }
    const all = []; // { name: 하위 그룹 이름 ("{이름} ·#{id}"), parts }
    // 설명 첫 줄 기준선: 줄 높이 가운데에 글자 가운데가 오게
    const base = Math.round(plan.lineHeight / 2 + plan.size * 0.35);
    for (const [bi, b] of plan.blocks.entries()) {
      // 카드마다: 흰 카드 → 그 안 (textX, textY)에 설명
      const parts = [];
      for (const [pi, p] of b.parts.entries()) {
        parts.push(await cardOf(p, `block${bi} part${pi} 카드`));
        parts.push(await text('설명', p.text.replace(/\n/g, '\r'), p.textX, p.textY + base, `block${bi} part${pi} 설명`));
      }
      // 카드마다 연결선 하나 + 글자 쪽 점 (대지 문서는 계획에 없음)
      // 연결선은 한 레이어(꺾인 점선 경로, F39)로, 안 되면 구간마다
      for (const c of b.connectors || []) {
        const step = `block${bi} conn${c.n}`;
        const one = plan.dash && c.line.length > 1 ? await pathLine(doc, c.line, plan.lineWidth, plan.dash, lineColor, step) : null;
        if (one) {
          await mine(one, step);
          await nameIt(one, `${c.n} 연결선`, step);
          parts.push(one);
          lineLog.push({ step, route: 'path' });
        } else {
          for (let i = 0; i < c.line.length - 1; i++) parts.push(await line(`${c.n} 연결선`, c.line[i], c.line[i + 1], `${step} line${i}`));
          lineLog.push({ step, route: 'segments', segments: c.line.length - 1, error: pathState.why });
        }
        if (c.dot) parts.push(await dot(`${c.n} 점`, c.dot, `${step} dot`)); // F47: 지금 계획에는 점 없음
      }
      all.push({ name: subGroupName(b.name, b.sourceId), parts });
    }
    // 2) 다 만든 뒤에 구역별로 묶고, 3) 전체 그룹으로 묶고, 4) 문서 맨 위로 (우리 그룹만 옮김)
    const groups = [];
    for (const [bi, it] of all.entries()) groups.push(await group(it.name, it.parts, `group block${bi}`));
    if (info) {
      // 쌓아 가기: 새 하위 그룹을 기존 우리 그룹 안으로 (우리 레이어만 옮김), 들어갔는지 확인
      for (const sg of sizeLayer ? [...groups, sizeLayer] : groups) {
        await at(`move into ours ${sg.id}`, () => sg.move(info, constants.ElementPlacement.PLACEINSIDE));
        const p = parentGroup(sg);
        if (!p || p.id !== info.id) throw oops(`move into ours: parent ${p ? `${safeName(p)}#${p.id}` : 'none'}`, 'move into ours');
      }
    } else {
      const g = await group(groupName(), sizeLayer ? [...groups, sizeLayer] : groups, 'group all');
      if (doc.layers[0].id !== g.id) await at('move top', () => g.move(doc.layers[0], constants.ElementPlacement.PLACEBEFORE));
    }
    if (selection && selection.length) await restoreSelection(doc, selection);
    mark('done');
    lastTiming.insertMs = Date.now() - t0;
    lastTiming.layers = made.size;
    console.log(`정보 넣기: ${lastTiming.insertMs}ms, 레이어 ${made.size}개`);
    return plan.blocks.length;
  }, docId);
};
// 마지막 넣기·지우기 시간 (자체 검사·콘솔용, F39)
export const lastTiming = { insertMs: null, layers: null, clearMs: null };
