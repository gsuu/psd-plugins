// 열린 문서 읽기: 레이어 트리 + 글자 스타일(batchPlay get textKey). 아무것도 바꾸지 않음
import { stylesFromTextKey, contentRightOf, layerKind } from './textkey.js';
import { boxFromDescriptors } from './shapekey.js';
import { layerProps } from './layercss.js';
import { sectionsOfSelection, subGroupId, planFontInfo, isInfoGroup, designRightOf, occupiedOf } from './fontinfo.js';
import { storedSize } from './draw.js';
import { isMobilePsd } from '../shared/contract.js';

const { app, action, constants } = require('photoshop');

const safe = (fn, fallback = null) => { try { const v = fn(); return v === undefined ? fallback : v; } catch { return fallback; } };
const plain = b => (b ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : null);

// 설치된 폰트: PostScript 이름 → { family, style } (한 번만 읽음)
let fonts = null;
function fontMap() {
  if (fonts) return fonts;
  fonts = new Map();
  try { for (const f of Array.from(app.fonts)) fonts.set(f.postScriptName, { family: f.family, style: f.style }); } catch (e) { console.error(e); }
  return fonts;
}
export const hasFont = ps => fontMap().has(ps);

// 문서 → { docId, name, width, height(원래 크기), resolution, tree, contentRight, designRight, occupied, hasInfo,
//         selectedIds, infoSubs, selTree, timing }
// 선택한 레이어만 (F42): 글자 스타일·테두리는 선택한 레이어(그룹이면 그 안)만 읽음. 우리 그룹 안에서 선택한 것은 무시.
// infoSubs = 우리 그룹 안 하위 그룹들 { id, name, sourceId, rects(카드 상자) } — 새 카드가 피할 곳, 다시 넣으면 바꿀 것
// light: 같은 문서의 앞선 전체 읽기 — 선택만 바뀐 때(패널 미리 보기) 선택한 부분만 새로 읽고 나머지는 그대로 씀 (selTree)
export async function readDoc(doc, { light = null } = {}) {
  const t0 = Date.now();
  const timing = {};
  const texts = [];
  const shapes = []; // 속성을 읽어 볼 레이어 (F37 테두리, F48 CSS): 보이는 픽셀·스마트 오브젝트·모양(채우기) 레이어
  const K = constants.LayerKind || {};
  // 이미지(pixel): 픽셀·스마트 오브젝트(겉 레이어만, 안은 안 봄). 모양(shape): 단색·그라디언트·패턴 채우기(벡터 모양 포함). 조정 레이어 등은 건너뜀
  const pixelKinds = [K.NORMAL, K.SMARTOBJECT].filter(v => v != null);
  const boxKinds = [...pixelKinds, K.SOLIDFILL, K.GRADIENTFILL, K.PATTERNFILL].filter(v => v != null);
  const dom = new Map(); // node → DOM 불투명도·혼합 모드 (F48, 선택한 것만 읽음)
  const active = safe(() => Array.from(doc.activeLayers).map(l => l.id), []) || [];
  const sel = new Set(active);
  const found = new Set(); // 우리 그룹 밖에서 찾은 선택
  let infoSubs = [];
  let infoLayer = null; // 우리 그룹 (원래 크기 읽기용, F46)
  const walk = (list, shown, top, inSel) => Array.from(list || []).map(l => {
    const kind = layerKind(l, constants.LayerKind);
    const group = kind === 'group';
    const node = { id: l.id, name: safe(() => l.name, ''), kind,
      visible: !!safe(() => l.visible), bounds: plain(safe(() => l.boundsNoEffects)), background: !!safe(() => l.isBackgroundLayer, false) };
    const mineSel = inSel || sel.has(l.id);
    if (group && isInfoGroup(node)) { // 우리 그룹 안은 글자·선택을 안 읽고, 하위 그룹과 카드 상자만
      node.children = [];
      if (top) { infoSubs = infoSubsOf(l); infoLayer = infoLayer || l; }
      return node;
    }
    if (sel.has(l.id)) found.add(l.id);
    if (group) node.children = walk(l.layers, shown && node.visible, false, mineSel);
    if (!mineSel) return node; // 선택 밖: 트리(시안 끝·메모 영역 계산용)만
    if (node.kind === 'text' && shown && node.visible) {
      texts.push(node);
      dom.set(node, { opacity: safe(() => l.opacity), fillOpacity: safe(() => l.fillOpacity) });
    }
    if (node.kind === 'layer' && shown && node.visible && !node.background && node.bounds) {
      const k = safe(() => l.kind);
      if (boxKinds.includes(k)) {
        shapes.push({ node, pixel: pixelKinds.includes(k) });
        dom.set(node, { opacity: safe(() => l.opacity), fillOpacity: safe(() => l.fillOpacity), mode: safe(() => l.blendMode) });
      }
    }
    return node;
  });
  const lightOk = light && light.docId === doc.id && light.tree;
  let tree = null, selTree = null;
  if (lightOk) {
    // 선택한 레이어만 새로: 위 그룹 중 숨김이 있거나 우리 그룹 안이면 뺌
    const roots = [];
    for (const l of safe(() => Array.from(doc.activeLayers), []) || []) {
      let p = safe(() => l.parent), shown = true, ours = false;
      while (p && p.typename !== 'Document') {
        if (!safe(() => p.visible, true)) shown = false;
        if (isInfoGroup({ name: safe(() => p.name, ''), kind: 'group' })) ours = true;
        p = safe(() => p.parent);
      }
      if (!ours) roots.push({ l, shown });
    }
    // 위 그룹이 숨김이면 그 선택은 숨김으로 표시 → sectionsOfSelection이 뺌 (F44)
    selTree = roots.flatMap(({ l, shown }) => walk([l], shown, false, false).map(n => (shown ? n : { ...n, visible: false })));
    selTree = selTree.filter(n => !isInfoGroup(n));
  } else {
    tree = walk(doc.layers, true, true, false);
  }
  timing.walkMs = Date.now() - t0;
  const resolution = safe(() => doc.resolution, 72) || 72;
  let globalAngle = null; // 문서 전체 조명 각도 (그림자 각도, F48)
  if (texts.length) {
    // 한 번에 (F48): 글자마다 textKey + layerEffects, 끝에 문서 전체 조명 각도. 실패하면 textKey만 다시 (예전처럼)
    const get = (p, id) => ({ _obj: 'get', _target: [{ _property: p }, { _ref: 'layer', _id: id }, { _ref: 'document', _id: doc.id }] });
    let res = null, fx = null;
    try {
      const all = await action.batchPlay([...texts.flatMap(t => [get('textKey', t.id), get('layerEffects', t.id)]), globalAngleReq(doc)], {});
      res = texts.map((t, i) => all?.[2 * i]);
      fx = texts.map((t, i) => all?.[2 * i + 1]);
      globalAngle = all?.[2 * texts.length] ?? null;
    } catch (e) {
      console.error(e);
      res = await action.batchPlay(texts.map(t => get('textKey', t.id)), {});
    }
    texts.forEach((t, i) => {
      // 글자 레이어 속성 (F48): 그림자·획·불투명도. 못 읽은 것은 줄이 없음
      t.props = layerProps({ effects: fx?.[i] ?? null, ...dom.get(t), globalAngle }, resolution);
      const r = res?.[i];
      t.styles = r && r._obj !== 'error' ? stylesFromTextKey(r.textKey, { resolution, lookup: ps => fontMap().get(ps) || null }) : [];
      const c = r && r._obj !== 'error' ? r.textKey?.textKey : null; // 글자 내용
      if (typeof c === 'string') t.contents = c;
    });
  }
  timing.textMs = Date.now() - t0 - timing.walkMs;
  const tb = Date.now();
  if (shapes.length) await readBoxes(doc, shapes, resolution, dom, globalAngle);
  timing.boxMs = Date.now() - tb;
  timing.boxLayers = shapes.length;
  timing.texts = texts.length;
  if (lightOk) {
    timing.totalMs = Date.now() - t0;
    const ids = selTree.map(n => n.id);
    return { ...light, timing, selTree, selectedIds: ids };
  }
  const info = tree.find(isInfoGroup);
  // 원래 크기 (F46): XMP → 예전 그룹 이름 → 숨긴 레이어, 우리 그룹이 있을 때만. 없으면 지금 캔버스
  const stored = info ? await storedSize(doc, infoLayer) : null;
  const size = (stored && stored.size) || { width: Math.round(doc.width), height: Math.round(doc.height) };
  const contentRight = contentRightOf(tree, size.width);
  const designRight = designRightOf(tree, size.width);
  const hasArtboard = await hasArtboardOf(tree.filter(n => n.kind === 'group'));
  timing.totalMs = Date.now() - t0;
  console.log(`폰트 정보 읽기: ${timing.totalMs}ms (레이어 ${timing.walkMs}, 글자 ${timing.textMs} / ${texts.length}개, 레이어 ${timing.boxMs} / ${timing.boxLayers}개)`);
  return { timing, hasArtboard, docId: doc.id, name: doc.name, ...size, resolution, tree, selTree: null, contentRight, designRight,
    occupied: occupiedOf(tree, Math.min(designRight ?? contentRight, size.width), size.width, size.height), hasInfo: !!info, sizeFrom: stored ? stored.from : null,
    selectedIds: active.filter(id => found.has(id)), infoSubs };
}

// 우리 그룹 안 하위 그룹들 (F42): 이름의 ·#{id}로 원래 레이어를 찾고, '카드' 상자는 새 카드가 피할 곳
function infoSubsOf(g) {
  const out = [];
  for (const sub of safe(() => Array.from(g.layers), []) || []) {
    if (layerKind(sub, constants.LayerKind) !== 'group') continue; // 숨긴 원래 크기 레이어 등은 하위 그룹 아님
    const name = safe(() => sub.name, '');
    const rects = [];
    const walkRects = list => {
      for (const l of safe(() => Array.from(list), []) || []) {
        if (layerKind(l, constants.LayerKind) === 'group') walkRects(safe(() => l.layers, []));
        else if (safe(() => l.name) === '카드') { const b = plain(safe(() => l.boundsNoEffects)); if (b) rects.push(b); }
      }
    };
    walkRects(safe(() => sub.layers, []));
    out.push({ id: sub.id, name, sourceId: subGroupId(name), rects });
  }
  return out;
}

// 문서 전체 조명 각도 get (읽기만)
const globalAngleReq = doc => ({ _obj: 'get', _target: [{ _property: 'globalAngle' }, { _ref: 'document', _id: doc.id }] });

// 테두리·모서리 (F37) + 레이어 속성 CSS (F48), 읽기만, 한 번의 batchPlay:
// 모양(채우기) 레이어는 모양 획·라이브 모양 모서리·레이어 스타일·채우기 내용(adjustment)을 get,
// 이미지(픽셀·스마트 오브젝트)는 레이어 스타일만. 불투명도·채우기 불투명도·혼합 모드는 DOM 값(0~100, 이름)으로.
// 실패하면 F37 키만으로 한 번 더. 키가 없는 속성은 줄이 없음 (오류 없이 건너뜀)
const SHAPE_PROPS = ['AGMStrokeStyleInfo', 'keyOriginType', 'layerEffects', 'adjustment'];
const PIXEL_PROPS = ['layerEffects'];
const OLD_SHAPE_PROPS = ['AGMStrokeStyleInfo', 'keyOriginType', 'layerEffects'];
async function readBoxes(doc, shapes, resolution, dom = new Map(), globalAngle = null) {
  const run = async props => {
    const reqs = shapes.flatMap(({ node, pixel }) => (pixel ? PIXEL_PROPS : props).map(p => ({ node, p })));
    const res = await action.batchPlay([...reqs.map(({ node, p }) => ({ _obj: 'get', _target: [{ _property: p }, { _ref: 'layer', _id: node.id }, { _ref: 'document', _id: doc.id }] })),
      ...(globalAngle == null ? [globalAngleReq(doc)] : [])], {});
    return { reqs, res };
  };
  let out = null;
  try { out = await run(SHAPE_PROPS); } catch (e) {
    console.error(e);
    try { out = await run(OLD_SHAPE_PROPS); } catch (e2) { console.error(e2); return; }
  }
  const { reqs, res } = out;
  const ga = globalAngle ?? res?.[reqs.length] ?? null;
  const got = new Map(shapes.map(({ node }) => [node, {}])); // node → { prop: 결과 }
  reqs.forEach(({ node, p }, i) => { const r = res?.[i]; got.get(node)[p] = r && r._obj !== 'error' ? r : null; });
  for (const { node, pixel } of shapes) {
    const d = got.get(node);
    const box = boxFromDescriptors({ stroke: d.AGMStrokeStyleInfo ?? null, origin: d.keyOriginType ?? null, effects: d.layerEffects ?? null }, resolution);
    if (box) node.box = box;
    node.css = { kind: pixel ? 'pixel' : 'shape', props: layerProps({ effects: d.layerEffects ?? null, adjustment: d.adjustment ?? null, ...dom.get(node), globalAngle: ga }, resolution) };
  }
}

// 맨 위 단계 그룹 중 대지가 있는지 (읽기만)
async function hasArtboardOf(groups) {
  if (!groups.length) return false;
  try {
    const res = await action.batchPlay(groups.map(g => ({ _obj: 'get', _target: [{ _property: 'artboardEnabled' }, { _ref: 'layer', _id: g.id }] })), {});
    return res.some(r => r && r.artboardEnabled === true);
  } catch { return false; }
}

export const defaultScale = r => (isMobilePsd(r.name, r.width) ? 2 : 1);

// 카드 형식만 (2026-12-08). 선택한 레이어만 (F42): 선택마다 구역, 이미 있는 카드는 피함 (다시 넣는 레이어의 카드는 바뀌니 빼고)
// include (F52): 패널에서 켠 정보 { font, box, detail } — 없으면 전부. weights (F54): 굵기 표 — 없으면 기본
export function planOf(r, scale, include = null, weights = null) {
  const sections = sectionsOfSelection(r.selTree || r.tree, r.selectedIds || []);
  const again = new Set(sections.map(s => s.sourceId));
  const taken = (r.infoSubs || []).filter(g => !again.has(g.sourceId)).flatMap(g => g.rects);
  return planFontInfo(sections, {
    canvasW: r.width, canvasH: r.height, contentRight: r.contentRight, designWidth: r.width, scale,
    designRight: r.designRight, occupied: r.occupied, connectors: !r.hasArtboard, taken, include, weights,
  });
}
