// 자체 검사 (개발용 빌드에만 들어감: node css-note/build.mjs --selftest)
// 포토샵 안에서 시험용 문서를 직접 만들고 → 진짜 readDoc / insertFontInfo / 실행 취소 / clearFontInfo를 돌려 →
// 원래 레이어가 그대로인지 비교하고 → 문서는 저장하지 않고 닫은 뒤 → <홈>/Downloads/PSD Diff/selftest-report.json에 기록.
// 모든 단계는 try/catch: 실패는 검사 항목에 적고 다음으로 넘어감. 어떤 파일에도 저장하지 않음.
import { insertFontInfo, clearFontInfo, clearSelected, INSERT, CLEAR, CLEAR_SEL, describeFailure, styleText, escapeLog, dashLog, cardLog, lineLog, lastTiming, sizeLog } from './draw.js';
import { readOriginalSize, removeOriginalSize } from './xmp.js';
import { readDoc, planOf, defaultScale, hasFont } from './read.js';
import { infoFont, toPx, layerKind, autoLeadingRaw } from './textkey.js';
import { isInfoGroup, CARD_TEXT_COLOR, subGroupName, subGroupId, lineCategory, DEFAULT_WEIGHTS } from './fontinfo.js';
import { isMemoGroup, SIZE_LAYER_RE, sizeLayerName } from '../shared/contract.js';
import { diffSnapshots, firstDiffs, oursGroups, oursIds, insideOurs, sameText } from './selftest-diff.js';

const { app, core, action, constants } = require('photoshop');
const fs = require('fs');
const os = require('os');

const VERSION = typeof PSDDIFF_VERSION !== 'undefined' ? PSDDIFF_VERSION : '?'; // build.mjs가 넣음
const FIXTURE_FONT = 'AppleSDGothicNeo-Bold';
const sep = os.platform() === 'win32' ? '\\' : '/';
const REPORT_NAME = 'selftest-report.json';
const EXTRA_REPORT_DIR = typeof SELFTEST_REPORT_DIR !== 'undefined' ? SELFTEST_REPORT_DIR : ''; // build.mjs가 넣음(환경변수 SELFTEST_REPORT_DIR)
const reportDir = () => [os.homedir(), 'Downloads', 'PSD Diff'].join(sep);
const reportPath = () => `${reportDir()}${sep}${REPORT_NAME}`;
// 저장 위치 목록 (홈/Downloads/PSD Diff + 빌드 때 지정한 폴더)
const reportTargets = () => [reportDir(), EXTRA_REPORT_DIR].filter(Boolean).map(d => `${d.replace(/[\\/]+$/, '')}${sep}${REPORT_NAME}`);

const msg = e => (e && (e.message || String(e))) || '알 수 없는 오류';
const safe = (fn, fallback = null) => { try { const v = fn(); return v === undefined ? fallback : v; } catch { return fallback; } };
const px = v => ({ _unit: 'pixelsUnit', _value: v });
const pt = v => ({ _unit: 'pointsUnit', _value: v });
const rgb = c => ({ _obj: 'RGBColor', red: c.r, grain: c.g, blue: c.b });
const solid = c => { const s = new app.SolidColor(); s.rgb.red = c.r; s.rgb.green = c.g; s.rgb.blue = c.b; return s; };
const modal = (name, fn) => core.executeAsModal(fn, { commandName: `자체 검사: ${name}` });

// batchPlay: 오류 결과가 있으면 throw (내용 일부를 메시지에)
async function bp(descs) {
  const res = await action.batchPlay(Array.isArray(descs) ? descs : [descs], {});
  const err = (res || []).find(r => r && r._obj === 'error');
  if (err) throw new Error(`batchPlay 오류: ${JSON.stringify(err).slice(0, 300)}`);
  return res;
}
// 읽기 전용 batchPlay: 오류여도 throw하지 않고 결과 그대로
async function bpRead(descs) {
  if (!descs.length) return [];
  try { return await action.batchPlay(descs, {}); } catch (e) { return descs.map(() => ({ _obj: 'error', message: msg(e) })); }
}

// ───────── 스냅샷 ─────────
const plainBounds = b => (b ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom } : null);
const kindOf = l => (layerKind(l, constants.LayerKind) === 'group' ? 'group' : String(l.kind));

// 캔버스 + 모든 레이어(그룹 안까지)의 속성. 효과는 batchPlay get layerEffects를 문자열로
async function snapshot(doc) {
  const layers = [];
  const walk = (list, parentId) => Array.from(list || []).forEach((l, index) => {
    layers.push({
      id: l.id, name: safe(() => l.name), kind: safe(() => kindOf(l)), visible: safe(() => l.visible),
      opacity: safe(() => l.opacity), blendMode: safe(() => String(l.blendMode)), parentId: safe(() => (l.parent ? l.parent.id : null)), index,
      bounds: safe(() => plainBounds(l.bounds)), boundsNoEffects: safe(() => plainBounds(l.boundsNoEffects)),
      locked: { allLocked: safe(() => l.allLocked), pixelsLocked: safe(() => l.pixelsLocked), positionLocked: safe(() => l.positionLocked), transparentPixelsLocked: safe(() => l.transparentPixelsLocked) },
      clipped: safe(() => l.isClippingMask), isBackground: safe(() => l.isBackgroundLayer, false), effects: null,
    });
    if (kindOf(l) === 'group') walk(l.layers, l.id);
  });
  walk(doc.layers, null);
  const res = await bpRead(layers.map(l => ({ _obj: 'get', _target: [{ _property: 'layerEffects' }, { _ref: 'layer', _id: l.id }, { _ref: 'document', _id: doc.id }] })));
  layers.forEach((l, i) => { const r = res?.[i]; l.effects = r && r._obj !== 'error' && r.layerEffects ? JSON.stringify(r.layerEffects) : null; });
  return { canvas: { width: safe(() => doc.width), height: safe(() => doc.height), resolution: safe(() => doc.resolution) }, layers };
}

// ───────── 시험 문서 만들기 ─────────
async function newDoc(name, { width = 750, height = 2000, resolution = 72, background = false } = {}) {
  return modal('문서 만들기', () => app.documents.add({
    name, width, height, resolution, mode: constants.NewDocumentMode.RGB,
    fill: background ? constants.DocumentFill.WHITE : constants.DocumentFill.TRANSPARENT,
  }));
}

// 아래 함수들은 modal 안에서만 부름
async function emptyLayer(doc, name) {
  if (typeof doc.createPixelLayer === 'function') return doc.createPixelLayer({ name });
  return doc.createLayer({ name });
}
const selectOnly = l => bp({ _obj: 'select', _target: [{ _ref: 'layer', _id: l.id }], makeVisible: false });
async function pixelLayer(doc, name, { x, y, w, h }, color) {
  const l = await emptyLayer(doc, name);
  await selectOnly(l);
  await bp([
    { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _obj: 'rectangle', top: px(y), left: px(x), bottom: px(y + h), right: px(x + w) } },
    { _obj: 'fill', using: { _enum: 'fillContents', _value: 'color' }, color: rgb(color), opacity: { _unit: 'percentUnit', _value: 100 }, mode: { _enum: 'blendMode', _value: 'normal' } },
    { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'none' } },
  ]);
  return l;
}
// 글자 레이어 (색 #333333). 크기·행간·자간(pt)은 DOM TextItem으로 이 레이어에만 (안 되면 batchPlay), 결과를 routes에 적음
const routes = [];
async function textLayer(doc, name, contents, x, y, fontSize, { leading = null, tracking = null } = {}) {
  let l;
  try { l = await doc.createTextLayer({ name, contents, fontSize, position: { x, y }, textColor: solid(INK), fontName: FIXTURE_FONT }); }
  catch (e) { console.error(e); l = await doc.createTextLayer({ name, contents, fontSize, position: { x, y }, textColor: solid(INK) }); } // 폰트가 없으면 기본 폰트
  const k = (safe(() => doc.resolution, 72) || 72) / 72;
  try {
    const r = await styleText(doc, l, { sizePx: fontSize * k, leadingPx: leading == null ? null : leading * k, tracking }, `fixture ${name}`);
    routes.push({ name, route: r.route, tries: r.tries });
  } catch (e) { routes.push({ name, error: describeFailure(e) }); }
  return l;
}
// 한 레이어에 스타일 두 개 (앞 3글자 20pt, 나머지 36pt)
async function multiStyleText(doc, name, contents) {
  const style = size => ({ _obj: 'textStyle', fontPostScriptName: FIXTURE_FONT, size: pt(size), color: rgb(INK), autoLeading: true, tracking: 0 });
  await bp({ _obj: 'make', _target: [{ _ref: 'textLayer' }], using: { _obj: 'textLayer', textKey: contents,
    textClickPoint: { _obj: 'paint', horizontal: { _unit: 'percentUnit', _value: 6 }, vertical: { _unit: 'percentUnit', _value: 80 } },
    textStyleRange: [{ _obj: 'textStyleRange', from: 0, to: 3, textStyle: style(20) }, { _obj: 'textStyleRange', from: 3, to: contents.length, textStyle: style(36) }],
    paragraphStyleRange: [{ _obj: 'paragraphStyleRange', from: 0, to: contents.length, paragraphStyle: { _obj: 'paragraphStyle', align: { _enum: 'alignmentType', _value: 'left' } } }] } });
  const l = doc.activeLayers[0];
  l.name = name;
  return l;
}
// 모양 레이어 사각형 (radii = [왼쪽 위, 오른쪽 위, 오른쪽 아래, 왼쪽 아래] px, 없으면 각진 사각형)
async function shapeRect(doc, name, { x, y, w, h }, fill, radii = null) {
  const shape = { _obj: 'rectangle', unitValueQuadVersion: 1, top: px(y), left: px(x), bottom: px(y + h), right: px(x + w) };
  if (radii) Object.assign(shape, { topLeft: px(radii[0]), topRight: px(radii[1]), bottomRight: px(radii[2]), bottomLeft: px(radii[3]) });
  await bp({ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using: { _obj: 'contentLayer', type: { _obj: 'solidColorLayer', color: rgb(fill) }, shape } });
  const l = doc.activeLayers[0];
  l.name = name;
  return l;
}
// 모양 레이어에 단색 획 (안쪽)
async function shapeStroke(l, width, color) {
  await selectOnly(l);
  await bp({ _obj: 'set', _target: [{ _ref: 'contentLayer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'shapeStyle', strokeStyle: {
    _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: true, strokeStyleLineWidth: px(width),
    strokeStyleLineAlignment: { _enum: 'strokeStyleLineAlignment', _value: 'strokeStyleAlignInside' }, strokeStyleLineDashSet: [],
    strokeStyleOpacity: { _unit: 'percentUnit', _value: 100 }, strokeStyleContent: { _obj: 'solidColorLayer', color: rgb(color) }, strokeStyleResolution: 72 } } });
}
// 레이어 스타일 획 (frameFX, 안쪽, 단색)
async function frameStroke(l, size, color) {
  await selectOnly(l);
  await bp({ _obj: 'set', _target: [{ _ref: 'property', _property: 'layerEffects' }, { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }],
    to: { _obj: 'layerEffects', scale: { _unit: 'percentUnit', _value: 100 }, frameFX: { _obj: 'frameFX', enabled: true, present: true, showInDialog: true,
      style: { _enum: 'frameStyle', _value: 'insetFrame' }, paintType: { _enum: 'frameFill', _value: 'solidColor' }, mode: { _enum: 'blendMode', _value: 'normal' },
      opacity: { _unit: 'percentUnit', _value: 100 }, size: px(size), color: rgb(color) } } });
}
// 진단(F37): 박스 레이어마다 포토샵이 돌려준 원래 정보 (키 확인용, 읽기만)
async function probeBoxes(doc, layers) {
  const props = ['AGMStrokeStyleInfo', 'keyOriginType', 'layerEffects'];
  const res = await bpRead(layers.flatMap(l => props.map(p => ({ _obj: 'get', _target: [{ _property: p }, { _ref: 'layer', _id: l.id }, { _ref: 'document', _id: doc.id }] }))));
  return layers.map((l, i) => ({ id: l.id, name: safe(() => l.name), kind: String(safe(() => l.kind)),
    ...Object.fromEntries(props.map((p, j) => [p, JSON.stringify(res?.[i * props.length + j] ?? null).slice(0, 1500)])) }));
}
const BOX_LINE = { r: 229, g: 229, b: 229 }; // #E5E5E5

// ───────── 레이어 속성 CSS (F48) 시험 재료 ─────────
// 드롭 섀도: 빛 90°(자기 각도), 거리 8, 크기 16, 경계 감소 0, 검정 40% → 2배 시안 'box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);'
const SHADOW = { _obj: 'dropShadow', enabled: true, present: true, showInDialog: true, mode: { _enum: 'blendMode', _value: 'multiply' }, color: rgb({ r: 0, g: 0, b: 0 }),
  opacity: { _unit: 'percentUnit', _value: 40 }, useGlobalAngle: false, localLightingAngle: { _unit: 'angleUnit', _value: 90 }, distance: px(8),
  chokeMatte: { _unit: 'percentUnit', _value: 0 }, blur: px(16), noise: { _unit: 'percentUnit', _value: 0 }, antiAlias: false,
  transferSpec: { _obj: 'shapeCurveType', name: 'Linear' }, layerConceals: true };
// 레이어 효과 한 번에 설정 (set은 효과 전체를 바꿈): 드롭 섀도 + (있으면) 획
async function setEffects(l, { shadow = true, frame = null } = {}) {
  await selectOnly(l);
  const to = { _obj: 'layerEffects', scale: { _unit: 'percentUnit', _value: 100 } };
  if (shadow) to.dropShadow = SHADOW;
  if (frame) to.frameFX = { _obj: 'frameFX', enabled: true, present: true, showInDialog: true, style: { _enum: 'frameStyle', _value: 'outsetFrame' },
    paintType: { _enum: 'frameFill', _value: 'solidColor' }, mode: { _enum: 'blendMode', _value: 'normal' }, opacity: { _unit: 'percentUnit', _value: 100 }, size: px(frame.size), color: rgb(frame.color) };
  await bp({ _obj: 'set', _target: [{ _ref: 'property', _property: 'layerEffects' }, { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to });
}
// 그라디언트 채우기 모양 사각형 (선형, 각도 deg, 빨강 → 파랑)
async function gradientRect(doc, name, { x, y, w, h }, deg) {
  const stop = (c, loc) => ({ _obj: 'colorStop', color: rgb(c), type: { _enum: 'colorStopType', _value: 'userStop' }, location: loc, midpoint: 50 });
  const tstop = loc => ({ _obj: 'transferSpec', opacity: { _unit: 'percentUnit', _value: 100 }, location: loc, midpoint: 50 });
  await bp({ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using: { _obj: 'contentLayer',
    type: { _obj: 'gradientLayer', angle: { _unit: 'angleUnit', _value: deg }, type: { _enum: 'gradientType', _value: 'linear' },
      gradient: { _obj: 'gradientClassEvent', name: 'selftest', gradientForm: { _enum: 'gradientForm', _value: 'customStops' }, interfaceIconFrameDimmed: 4096,
        colors: [stop({ r: 255, g: 0, b: 0 }, 0), stop({ r: 0, g: 0, b: 255 }, 4096)], transparency: [tstop(0), tstop(4096)] } },
    shape: { _obj: 'rectangle', unitValueQuadVersion: 1, top: px(y), left: px(x), bottom: px(y + h), right: px(x + w) } } });
  const l = doc.activeLayers[0];
  l.name = name;
  return l;
}
// 가운데 정렬 글자 (한 스타일, 크기 pt, 색 INK)
async function centeredText(doc, name, contents, size) {
  await bp({ _obj: 'make', _target: [{ _ref: 'textLayer' }], using: { _obj: 'textLayer', textKey: contents,
    textClickPoint: { _obj: 'paint', horizontal: { _unit: 'percentUnit', _value: 30 }, vertical: { _unit: 'percentUnit', _value: 40 } },
    textStyleRange: [{ _obj: 'textStyleRange', from: 0, to: contents.length, textStyle: { _obj: 'textStyle', fontPostScriptName: FIXTURE_FONT, size: pt(size), color: rgb(INK), autoLeading: true, tracking: 0 } }],
    paragraphStyleRange: [{ _obj: 'paragraphStyleRange', from: 0, to: contents.length, paragraphStyle: { _obj: 'paragraphStyle', align: { _enum: 'alignmentType', _value: 'center' } } }] } });
  const l = doc.activeLayers[0];
  l.name = name;
  return l;
}
// 불투명도·혼합 모드: DOM으로, 안 되면 batchPlay (원래 레이어를 만드는 시험 재료에만)
async function setOpacity(l, v, info) {
  try { l.opacity = v; } catch (e) { info.opacityDomError = msg(e); }
  if (safe(() => l.opacity) !== v) { await selectOnly(l); await bp({ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', opacity: { _unit: 'percentUnit', _value: v } } }); }
}
async function setMultiply(l, info) {
  try { l.blendMode = constants.BlendMode.MULTIPLY; } catch (e) { info.blendDomError = msg(e); }
  if (String(safe(() => l.blendMode)).toLowerCase() !== 'multiply') { await selectOnly(l); await bp({ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', mode: { _enum: 'blendMode', _value: 'multiply' } } }); }
}
// 진단(F48, 읽기만): 레이어마다 batchPlay 원래 값 + DOM 값 + 문서 전체 조명 각도 → 기기에서 키 이름 확인용
async function probeLayerCss(doc, layers) {
  const props = ['layerEffects', 'adjustment', 'opacity', 'fillOpacity', 'mode', 'AGMStrokeStyleInfo', 'keyOriginType'];
  const res = await bpRead([...layers.flatMap(l => props.map(p => ({ _obj: 'get', _target: [{ _property: p }, { _ref: 'layer', _id: l.id }, { _ref: 'document', _id: doc.id }] }))),
    { _obj: 'get', _target: [{ _property: 'globalAngle' }, { _ref: 'document', _id: doc.id }] }]);
  return {
    globalAngle: JSON.stringify(res?.[layers.length * props.length] ?? null).slice(0, 400),
    layers: layers.map((l, i) => ({ id: l.id, name: safe(() => l.name), kind: String(safe(() => l.kind)),
      dom: { opacity: safe(() => l.opacity), fillOpacity: safe(() => l.fillOpacity), blendMode: String(safe(() => l.blendMode)) },
      ...Object.fromEntries(props.map((p, j) => [p, JSON.stringify(res?.[i * props.length + j] ?? null).slice(0, 1500)])) })),
  };
}
// p-layer-css 기대 카드 (2배 시안, 전부 소문자). 글자 카드는 굵기 줄이 폰트에 따라 달라 앞·뒤만 봄
const LAYER_CSS = {
  a: 'width: 150px;\nheight: 80px;\nbackground-color: #f08c28;\nborder-radius: 12px;\nbox-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);\nopacity: 0.5;',
  b: 'width: 150px;\nheight: 50px;\nbackground: linear-gradient(180deg, #ff0000 0%, #0000ff 100%);',
  c: 'width: 150px;\nheight: 100px;\nbox-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);',
  dHead: 'font-size: 16px;',
  dTail: 'color: #333333;\ntext-align: center;\ntext-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);', // 글자 획은 안 씀 (F53)
  e: 'width: 100px;\nheight: 50px;\nbackground-color: #3c3c3c;\nmix-blend-mode: multiply;',
};

const getProp = async (prop, id) => { const [r] = await bpRead([{ _obj: 'get', _target: [{ _property: prop }, { _ref: 'layer', _id: id }] }]); return r && r._obj !== 'error' ? r[prop] : `읽기 실패: ${JSON.stringify(r).slice(0, 120)}`; };

const GRAY = { r: 200, g: 200, b: 200 }, DARK = { r: 60, g: 60, b: 60 }, ORANGE = { r: 240, g: 140, b: 40 }, INK = { r: 51, g: 51, b: 51 };

// 기본 내용: 픽셀 3개 + 글자 3개 (s = 배율, 144dpi 문서는 2). 제목은 28pt, 행간 40pt, 자간 -50
async function baseContent(doc, s = 1) {
  const hero = await pixelLayer(doc, '대표 이미지', { x: 0, y: 0, w: 750 * s, h: 600 * s }, GRAY);
  const title = await textLayer(doc, '상품명', '모카 스튜디오 프로필 촬영', 40 * s, 660 * s, 28 * s, { leading: 40 * s, tracking: -50 });
  const card = await pixelLayer(doc, '상품 카드', { x: 40 * s, y: 700 * s, w: 670 * s, h: 400 * s }, ORANGE);
  const price = await textLayer(doc, '가격', '120,000원', 60 * s, 1160 * s, 32 * s);
  const btn = await pixelLayer(doc, '구매 버튼', { x: 40 * s, y: 1200 * s, w: 300 * s, h: 80 * s }, DARK);
  const note = await textLayer(doc, '안내', '촬영 전 안내를 꼭 읽어 주세요', 40 * s, 1340 * s, 24 * s);
  return { hero, title, card, price, btn, note };
}
// 구역 두 개(상단, 상품) + 그룹 밖 글자(안내 → 기타)
async function sectioned(doc, s = 1) {
  const c = await baseContent(doc, s);
  const top = await doc.createLayerGroup({ name: '상단', fromLayers: [c.title, c.hero] });
  const goods = await doc.createLayerGroup({ name: '상품', fromLayers: [c.btn, c.price, c.card] });
  return { ...c, top, goods };
}

// 기대 문구 (카드 글자 = CSS, F32): 글자 내용은 안 씀(F31), 자간 0이면 letter-spacing 줄 없음
// 2배 시안(750 폭): 제목 28/40/-50 → 14px, 행간 20px(1.43), -0.05em. 가격(32pt)은 자동 행간(줄 안 씀), 자간 0
// 글자 색 #333333(INK) → 카드 마지막 줄 color (F38)
const EXPECT = ['font-size: 14px;\nfont-weight: ', 'line-height: 1.43;\nletter-spacing: -0.05em;\ncolor: #333333;', 'font-size: 16px;', 'font-size: 12px;'];
const MEMO_GRAY = { r: 225, g: 225, b: 225 };

// 케이스별 시험 문서. make는 modal 안에서 돎. info에 만든 상태(펼침·선택 등)를 적음
// expect: 설명 글자(계획)에 들어 있어야 하는 문구. 모든 케이스가 카드 형식
const CASES = [
  { case: 'a-plain', doc: {}, diagnose: true, expect: EXPECT, make: async (doc, info) => {
    await sectioned(doc);
    // 캔버스 밖으로 나간 픽셀: 캔버스를 줄였다 늘려도 잘리지 않는지 확인용
    const out = await pixelLayer(doc, '밖으로 나간 띠', { x: 600, y: 1400, w: 140, h: 60 }, DARK);
    await out.translate(60, 0);
    info.outsideBounds = plainBounds(out.bounds);
  } },
  { case: 'b-wrap-group', doc: {}, expect: EXPECT, make: async (doc, info) => {
    const c = await sectioned(doc);
    const all = await doc.createLayerGroup({ name: '전체', fromLayers: [c.note, c.goods, c.top] });
    info.top = doc.layers[0].name;
    info.wrapperId = all.id;
  } },
  { case: 'c-group-expanded-selected', doc: {}, expect: ['font-size: 16px;', 'color: #333333;'], make: async (doc, info) => {
    const { goods } = await sectioned(doc);
    try { await bp({ _obj: 'set', _target: [{ _ref: 'property', _property: 'layerSectionExpanded' }, { _ref: 'layer', _id: goods.id }], to: true }); }
    catch (e) { info.expandError = msg(e); }
    if (doc.layers[0].id !== goods.id) goods.move(doc.layers[0], constants.ElementPlacement.PLACEBEFORE);
    await selectOnly(goods);
    info.expanded = await getProp('layerSectionExpanded', goods.id);
    info.topIsGroup = doc.layers[0].id === goods.id;
    info.selected = Array.from(doc.activeLayers).map(l => l.name);
  } },
  { case: 'd-artboard', doc: {}, expect: ['font-size: 14px;', 'color: #333333;'], make: async (doc, info) => {
    await baseContent(doc);
    await bp({ _obj: 'selectAllLayers', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] });
    await bp({ _obj: 'make', _target: [{ _ref: 'artboardSection' }], from: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' },
      artboard: { _obj: 'artboard', artboardRect: { _obj: 'classFloatRect', top: 0, left: 0, bottom: 2000, right: 750 }, guideIDs: [], artboardPresetName: '', color: rgb({ r: 255, g: 255, b: 255 }), artboardBackgroundType: 1 },
      name: '대지 1' });
    info.top = { name: doc.layers[0].name, kind: String(doc.layers[0].kind), artboardEnabled: await getProp('artboardEnabled', doc.layers[0].id) };
    info.selected = Array.from(doc.activeLayers).map(l => l.name);
  } },
  { case: 'e-clipped-top', doc: {}, expect: EXPECT, make: async (doc, info) => {
    await sectioned(doc);
    const base = await pixelLayer(doc, '클리핑 바탕', { x: 100, y: 1500, w: 400, h: 300 }, GRAY);
    const top = await pixelLayer(doc, '클리핑 위', { x: 50, y: 1450, w: 500, h: 400 }, ORANGE);
    try { top.isClippingMask = true; } catch (e) { info.domClipError = msg(e); }
    if (!safe(() => top.isClippingMask)) { await selectOnly(top); await bp({ _obj: 'groupEvent', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }); }
    info.topIsClipped = safe(() => doc.layers[0].isClippingMask);
    info.topName = doc.layers[0].name;
    info.baseId = base.id;
  } },
  { case: 'f-smart-object-effects', doc: {}, expect: EXPECT, make: async (doc, info) => {
    await sectioned(doc);
    const so1 = await pixelLayer(doc, '스마트 그림자', { x: 100, y: 1400, w: 300, h: 200 }, ORANGE);
    await selectOnly(so1);
    await bp({ _obj: 'newPlacedLayer' });
    await bp({ _obj: 'set', _target: [{ _ref: 'property', _property: 'layerEffects' }, { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }],
      to: { _obj: 'layerEffects', scale: { _unit: 'percentUnit', _value: 100 }, dropShadow: { _obj: 'dropShadow', enabled: true, present: true, showInDialog: true,
        mode: { _enum: 'blendMode', _value: 'multiply' }, color: rgb({ r: 0, g: 0, b: 0 }), opacity: { _unit: 'percentUnit', _value: 75 },
        useGlobalAngle: false, localLightingAngle: { _unit: 'angleUnit', _value: 120 }, distance: px(10), chokeMatte: px(0), blur: px(10),
        noise: { _unit: 'percentUnit', _value: 0 }, antiAlias: false, transferSpec: { _obj: 'shapeCurveType', name: 'Linear' }, layerConceals: true } } });
    info.layers = Array.from(doc.layers).slice(0, 2).map(l => ({ name: l.name, kind: String(l.kind) }));
  } },
  { case: 'g-background', doc: { background: true }, expect: EXPECT, make: async (doc, info) => {
    await sectioned(doc);
    const bg = Array.from(doc.layers).find(l => safe(() => l.isBackgroundLayer));
    info.hasBackground = !!bg;
    info.backgroundName = bg ? bg.name : null;
  } },
  // 1500 폭 → 1배 시안. 글자 크기 단위(pt/px)는 기기에서 확인: 읽은 raw를 fixtureInfo에 남김
  // 제목 56pt·행간 80pt → 144dpi에서 112px·160px (1배)
  { case: 'h-dpi144', doc: { width: 1500, height: 4000, resolution: 144 }, expect: ['font-size: 112px;', 'line-height: 1.43;', 'color: #333333;'], make: async (doc, info) => {
    await sectioned(doc, 2);
    info.canvas = { width: doc.width, height: doc.height, resolution: doc.resolution };
  } },
  { case: 'i-multi-style', doc: {}, expect: ['font-size: 10px;', 'font-size: 18px;', 'color: #333333;'], make: async (doc, info) => {
    await sectioned(doc);
    const m = await multiStyleText(doc, '두 스타일', '가격 12,000원');
    info.multiId = m.id;
  } },
  // 모바일(_mo) 750 시안 + 오른쪽 회색 메모 영역(750~1600, 바탕 레이어) + 디자이너 메모 글자 하나.
  // 시안 오른쪽 끝은 폭 750 레이어 셋(대표 이미지·띠 둘)으로 찾음 → 블록은 회색 영역 안, 메모 글자를 피해서, 캔버스는 안 늘림
  // 테두리·모서리 (F37): 750 2배 문서. A 둥근 사각형(24) + 모양 획 4px #E5E5E5 → 'border: 2px solid #e5e5e5;' + 'border-radius: 12px;'
  // B 위만 둥근(24/24/0/0) → 'border-radius: 12px 12px 0 0;', C 픽셀 + 레이어 스타일 획 4px → 'border: 2px solid #e5e5e5;'
  // F48부터 모두 width·height(+모양은 background-color)부터: D 그냥 사각형도 카드 (width·height·background-color)
  { case: 'l-borders', doc: {}, expect: ['border: 2px solid #e5e5e5;\nborder-radius: 12px;', 'border-radius: 12px 12px 0 0;', 'font-size: 14px;'], make: async (doc, info) => {
    await sectioned(doc);
    const a = await shapeRect(doc, '박스 A', { x: 40, y: 1450, w: 300, h: 80 }, { r: 255, g: 255, b: 255 }, [24, 24, 24, 24]);
    await shapeStroke(a, 4, BOX_LINE);
    const b = await shapeRect(doc, '박스 B', { x: 40, y: 1560, w: 300, h: 80 }, ORANGE, [24, 24, 0, 0]);
    const c = await pixelLayer(doc, '박스 C', { x: 40, y: 1670, w: 300, h: 80 }, GRAY);
    await frameStroke(c, 4, BOX_LINE);
    const d = await shapeRect(doc, '박스 D', { x: 40, y: 1780, w: 300, h: 80 }, DARK);
    await doc.createLayerGroup({ name: '박스', fromLayers: [d, c, b, a] });
    info.boxIds = { a: a.id, b: b.id, c: c.id, d: d.id };
    info.probe = await probeBoxes(doc, [a, b, c, d]);
  } },
  // 레이어 속성 → CSS (F48·F49): 750 2배 문서, 각각 따로 선택.
  // A 둥근 사각형 + 드롭 섀도 + 불투명도 50, B 그라디언트 채우기(-90° → 180deg), C 픽셀 + 드롭 섀도, D 가운데 글자 + 드롭 섀도 + 획(주석), E 곱하기 모양
  { case: 'p-layer-css', doc: {}, expect: [LAYER_CSS.a, LAYER_CSS.b, LAYER_CSS.c, LAYER_CSS.dTail, LAYER_CSS.e],
    select: (doc, info) => Object.values(info.ids || {}), make: async (doc, info) => {
      const a = await shapeRect(doc, '도형 그림자', { x: 40, y: 100, w: 300, h: 160 }, ORANGE, [24, 24, 24, 24]);
      await setEffects(a);
      await setOpacity(a, 50, info);
      const b = await gradientRect(doc, '그라디언트', { x: 40, y: 320, w: 300, h: 100 }, -90);
      const c = await pixelLayer(doc, '이미지 그림자', { x: 40, y: 480, w: 300, h: 200 }, GRAY);
      await setEffects(c);
      const d = await centeredText(doc, '가운데 글자', '가운데 제목', 32);
      await setEffects(d, { frame: { size: 4, color: { r: 0, g: 0, b: 0 } } });
      const e = await shapeRect(doc, '곱하기', { x: 40, y: 1000, w: 200, h: 100 }, DARK);
      await setMultiply(e, info);
      info.ids = { a: a.id, b: b.id, c: c.id, d: d.id, e: e.id };
      info.probe = await probeLayerCss(doc, [a, b, c, d, e]);
    } },
  // 넣을 정보 (F52): p-layer-css와 같은 문서, 폰트 정보만 켬 → 글자 카드 하나(font 줄만), 도형·이미지 카드 없음, 그림자·획 주석·opacity 없음
  { case: 'q-font-only', doc: {}, include: { font: true, box: false, detail: false }, expect: ['font-size: 16px;', 'color: #333333;\ntext-align: center;'],
    select: (doc, info) => Object.values(info.ids || {}), make: (doc, info) => CASES.find(x => x.case === 'p-layer-css').make(doc, info) },
  // 선택한 레이어만·쌓아 가기 (F42): 선택 없음 → 아무것도 안 함, 상품 → 하위 그룹 1, 상단 → 2 (상품 그대로), 상품 다시 → 2 (상품만 새로),
  // 실행 취소 한 번 → 그 전, 지우기 → 원래
  { case: 'm-selection', doc: {}, select: () => [], selection: (c, doc, orig) => selectionCase(c, doc, orig), make: async (doc, info) => {
    const s = await sectioned(doc);
    info.ids = { top: s.top.id, goods: s.goods.id, note: s.note.id };
  } },
  // 예전 이름 그룹 (F45까지): '# 폰트 정보 (원래 크기 750×2000)'로 캔버스를 1000으로 늘린 문서 → 지우기가 750×2000으로 돌리고 그룹만 지움
  { case: 'o-legacy-name', doc: {}, select: () => [], selection: (c, doc, orig) => legacyCase(c, doc, orig), make: async (doc, info) => {
    await sectioned(doc);
    await doc.resizeCanvas(1000, 2000, constants.AnchorPosition.TOPLEFT);
    const dummy = await pixelLayer(doc, '설명', { x: 800, y: 100, w: 100, h: 40 }, GRAY);
    const g = await doc.createLayerGroup({ name: '# 폰트 정보 (원래 크기 750×2000)', fromLayers: [dummy] });
    if (doc.layers[0].id !== g.id) g.move(doc.layers[0], constants.ElementPlacement.PLACEBEFORE);
    info.legacy = { id: g.id, name: g.name };
  } },
  { case: 'j-mobile-memo-area', name: 'selftest-j-memo_mo', doc: { width: 1600, height: 2400 }, memoArea: true, expect: EXPECT, make: (doc, info) => memoFixture(doc, info) },
];
async function memoFixture(doc, info) {
  await sectioned(doc);
  await pixelLayer(doc, '띠 1', { x: 0, y: 1500, w: 750, h: 40 }, DARK);
  await pixelLayer(doc, '띠 2', { x: 0, y: 1600, w: 750, h: 40 }, DARK);
  const gray = await pixelLayer(doc, '메모 바탕', { x: 750, y: 0, w: 850, h: 2400 }, MEMO_GRAY);
  const t = await textLayer(doc, '메모 글자', '퍼블 참고: 버튼 모서리 8px', 800, 730, 24); // '상품' 블록이 오는 높이(700 근처)
  await doc.createLayerGroup({ name: '# 메모', fromLayers: [t, gray] });
  info.gray = { left: 750, top: 0, right: 1600, bottom: 2400 };
}

// ───────── 검사 도우미 ─────────
function addCheck(c, name, pass, detail) { c.checks.push({ name, pass: !!pass, detail: detail ?? null }); }
// 실패하면 원인 사슬(cause)·실패 단계(step)·마지막 20단계(trail)까지 적음
async function step(c, name, fn) {
  try { return await fn(); } catch (e) {
    console.error(e);
    const f = describeFailure(e);
    addCheck(c, name, false, { error: `오류: ${msg(e)}`, step: f.step, cause: f.cause, trail: f.trail });
    return undefined;
  }
}

// 진단: 글자 레이어마다 batchPlay get textKey 원본 JSON + DOM textItem 값 + 버전
const hostVersion = () => safe(() => app.version) || safe(() => require('uxp').host.version) || null;
async function diagnostics(doc) {
  const texts = [];
  const walk = list => Array.from(list || []).forEach(l => {
    if (safe(() => l.kind) === constants.LayerKind.TEXT) texts.push(l);
    if (layerKind(l, constants.LayerKind) === 'group') walk(l.layers);
  });
  walk(doc.layers);
  const res = await bpRead(texts.map(l => ({ _obj: 'get', _target: [{ _property: 'textKey' }, { _ref: 'layer', _id: l.id }, { _ref: 'document', _id: doc.id }] })));
  const [appInfo] = await bpRead([{ _obj: 'get', _target: [{ _property: 'hostVersion' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }] }]);
  const dom = l => {
    const ti = safe(() => l.textItem);
    if (!ti) return { textItem: null };
    const cs = safe(() => ti.characterStyle);
    const g = f => { try { const v = f(); return v === undefined ? null : v; } catch (e) { return `오류: ${msg(e)}`; } };
    return {
      contents: g(() => ti.contents),
      characterStyle: cs ? {
        size: g(() => cs.size), leading: g(() => cs.leading), useAutoLeading: g(() => cs.useAutoLeading), autoLeading: g(() => cs.autoLeading),
        tracking: g(() => cs.tracking), font: g(() => cs.font), color: g(() => { const c = cs.color.rgb; return { r: c.red, g: c.green, b: c.blue }; }),
      } : null,
      paragraphStyle: g(() => { const p = ti.paragraphStyle; return p ? { autoLeadingAmount: g(() => p.autoLeadingAmount), leadingType: g(() => String(p.leadingType)) } : null; }),
    };
  };
  return {
    appVersion: hostVersion(), hostVersion: appInfo && appInfo._obj !== 'error' ? appInfo.hostVersion : appInfo,
    texts: texts.map((l, i) => {
      const r = res?.[i];
      return { name: safe(() => l.name), id: l.id, autoLeading: r?.textKey ? autoLeadingRaw(r.textKey) : null, textKey: JSON.stringify(r).slice(0, 30000), dom: dom(l) };
    }),
  };
}

async function ensureActive(doc) {
  if (app.activeDocument && app.activeDocument.id === doc.id) return;
  await modal('문서 바꾸기', () => { app.activeDocument = doc; });
  if (app.activeDocument.id !== doc.id) throw new Error('시험 문서를 활성화하지 못함');
}

// 실행 취소 한 번 (기록 패널에서 바로 앞 단계 선택)
async function undoOnce(doc) {
  return modal('실행 취소', async () => {
    const states = Array.from(doc.historyStates);
    const cur = doc.activeHistoryState;
    const i = states.findIndex(s => s.id === cur.id);
    const info = { undone: cur.name, count: states.length, index: i };
    try { doc.activeHistoryState = states[i - 1]; info.via = 'dom'; }
    catch (e) { info.domError = msg(e); await bp({ _obj: 'select', _target: [{ _ref: 'historyState', _enum: 'ordinal', _value: 'previous' }] }); info.via = 'batchPlay'; }
    info.now = safe(() => doc.activeHistoryState.name);
    return info;
  });
}

// 우리 그룹 안 구역별 '설명' 글자: 내용·폰트·크기·행간·색 (batchPlay textKey)
async function noteTexts(doc) {
  const g = Array.from(doc.layers).find(l => isInfoGroup({ name: l.name, kind: kindOf(l) }));
  if (!g) return [];
  const notes = [];
  for (const sec of Array.from(g.layers || [])) {
    const kids = Array.from(sec.layers || []);
    // 구역 안 '설명'을 모두 (카드마다 하나). 이름이 바뀌었어도 내용은 검사하게:
    // 이름 '설명'이 없으면 구역의 첫 글자 레이어 (nameOk로 표시)
    const ns = kids.filter(l => l.name === '설명');
    if (!ns.length) ns.push(kids.find(l => safe(() => l.kind) === constants.LayerKind.TEXT) || null);
    for (const n of ns) notes.push({ section: sec.name, layer: n, nameOk: !!n && n.name === '설명', layerName: n ? safe(() => n.name) : null });
  }
  const has = notes.filter(n => n.layer);
  const res = await bpRead(has.map(n => ({ _obj: 'get', _target: [{ _property: 'textKey' }, { _ref: 'layer', _id: n.layer.id }, { _ref: 'document', _id: doc.id }] })));
  const resolution = safe(() => doc.resolution, 72);
  has.forEach((n, i) => {
    const tk = res?.[i]?.textKey;
    const s = tk?.textStyleRange?.[0]?.textStyle || {};
    const c = s.color || {};
    Object.assign(n, {
      text: tk?.textKey ?? null, font: s.fontPostScriptName ?? null,
      sizePx: toPx(s.impliedFontSize ?? s.size, resolution), leadingPx: s.autoLeading ? null : toPx(s.impliedLeading ?? s.leading, resolution),
      color: [c.red, c.grain ?? c.green, c.blue].map(v => Math.round(v ?? -1)), rawSize: s.size ?? null, error: tk ? null : JSON.stringify(res?.[i]).slice(0, 200),
    });
  });
  return notes.map(({ layer, ...n }) => n);
}

const near = (a, b) => a != null && Math.abs(a - b) <= 0.5;

// 우리 그룹 안 하위 그룹 이름 = "{선택한 레이어 이름} ·#{id}" (F42)
const sgName = b => subGroupName(b.name, b.sourceId);

// 선택 (F42): ids를 선택 (빈 목록이면 선택 해제). 패널에서 사용자가 하는 것과 같음
async function selectIds(ids) {
  await modal('레이어 선택', async () => {
    if (!ids.length) { await bp({ _obj: 'selectNoLayers', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }); return; }
    await bp({ _obj: 'select', _target: [{ _ref: 'layer', _id: ids[0] }], makeVisible: false });
    for (const id of ids.slice(1)) await bp({ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], selectionModifier: { _enum: 'selectionModifierType', _value: 'addToSelection' }, makeVisible: false });
  });
}
// 기본 선택: 맨 위 단계의 그룹·글자 (메모 그룹·우리 그룹 빼고) = 문서 전체를 넣던 예전과 같은 범위
const topIds = doc => Array.from(doc.layers).filter(l => { const k = kindOf(l); const n = safe(() => l.name, ''); return (k === 'group' || String(l.kind) === String(constants.LayerKind.TEXT)) && !isMemoGroup(n) && !isInfoGroup({ name: n, kind: k }); }).map(l => l.id);
const activeIds = doc => safe(() => Array.from(doc.activeLayers).map(l => l.id), []) || [];
const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

// 문서 XMP (읽기만, F46). 못 읽으면 null
async function readXmp(doc) {
  const [r] = await bpRead([{ _obj: 'get', _target: [{ _property: 'XMPMetadataAsUTF8' }, { _ref: 'document', _id: doc.id }] }]);
  return r && r._obj !== 'error' ? (typeof r.XMPMetadataAsUTF8 === 'string' ? r.XMPMetadataAsUTF8 : '') : null;
}
const squash = x => (x == null ? null : x.replace(/\s+/g, ' ').trim());
// 우리 값을 뺀 나머지가 넣기 전과 같은지: 글자 그대로, 안 되면 공백만 다른지
function xmpRestSame(before, now) {
  const rest = removeOriginalSize(now ?? '');
  const exact = rest === (before ?? '');
  return { exact, same: exact || squash(rest) === squash(before ?? '') || (!(before ?? '').trim() && !readOriginalSize(rest)) };
}
// 넣은 뒤 원래 크기 기록 검사 (F46): 늘렸으면 XMP 값(또는 숨긴 레이어), 다른 XMP는 그대로. 안 늘렸으면 우리 값 없음
async function checkSizeStored(c, doc, orig, xmpBefore, label) {
  const snap = await snapshot(doc);
  const W = Math.round(orig.canvas.width), H = Math.round(orig.canvas.height);
  const grew = Math.round(snap.canvas.width) !== W || Math.round(snap.canvas.height) !== H;
  const xmp = await readXmp(doc);
  const val = readOriginalSize(xmp);
  const route = (sizeLog.find(x => x.step === 'size') || {}).route || null;
  c.sizeRoute = c.sizeRoute || route;
  c.sizeLog = sizeLog.slice(0, 6);
  if (!grew) { addCheck(c, `${label}: 캔버스 안 늘림 → 우리 XMP 값 없음`, !val, { val }); return; }
  const ours = oursIds(snap);
  const hidden = snap.layers.find(l => ours.has(l.id) && l.name === sizeLayerName(W, H));
  const okXmp = route === 'xmp' && !!val && val.width === W && val.height === H;
  const okLayer = route === 'layer' && !!hidden && hidden.visible === false;
  addCheck(c, `${label}: 원래 크기 기록 (${route})`, okXmp || okLayer, { route, val, hidden: hidden ? { name: hidden.name, visible: hidden.visible } : null, want: { W, H } });
  const rest = xmpRestSame(xmpBefore, xmp);
  addCheck(c, `${label}: 다른 XMP 그대로`, rest.same, { exact: rest.exact, before: (xmpBefore || '').slice(0, 600), after: (xmp || '').slice(0, 600) });
}

// 넣은 직후 검사
async function checkInserted(c, doc, orig, plan, font, label) {
  const snap = await snapshot(doc);
  const ours = oursGroups(snap);
  addCheck(c, `${label}: 우리 그룹 1개 (정확한 이름, 맨 위)`, ours.length === 1 && snap.layers[0]?.id === ours[0]?.id,
    { count: ours.length, names: ours.map(l => l.name), topLayer: snap.layers[0]?.name });
  if (ours.length) {
    // F46: 이름은 늘 '# 폰트 정보' (원래 크기는 XMP에, 안 되면 숨긴 레이어)
    addCheck(c, `${label}: 그룹 이름 '# 폰트 정보'`, ours[0].name === '# 폰트 정보', { got: ours[0].name });
    const kids = snap.layers.filter(l => l.parentId === ours[0].id && !SIZE_LAYER_RE.test(l.name || ''));
    addCheck(c, `${label}: 구역 그룹 = 계획 블록`, kids.length === plan.blocks.length && kids.every(k => k.kind === 'group') && plan.blocks.every(b => kids.some(k => k.name === sgName(b))),
      { expected: plan.blocks.map(sgName), actual: kids.map(k => `${k.name}(${k.kind})`) });
    // 구역마다: 카드·설명은 parts 수만큼, 카드마다 {n} 점 1개, {n} 연결선은 한 레이어(F39) 또는 구간 수만큼(예전 방법)
    const parts = plan.blocks.map(b => {
      const sec = kids.find(k => k.name === sgName(b));
      const names = sec ? snap.layers.filter(l => l.parentId === sec.id).map(l => l.name) : [];
      const count = list => list.reduce((m, n) => m.set(n, (m.get(n) || 0) + 1), new Map());
      const want = count([...Array(b.parts.length).fill('설명'), ...Array(b.parts.length).fill('카드'), ...(b.connectors || []).filter(cn => cn.dot).map(cn => `${cn.n} 점`)]);
      const got = count(names.filter(n => !/ 연결선$/.test(n)));
      const lines = count(names.filter(n => / 연결선$/.test(n)));
      const linesOk = lines.size === (b.connectors || []).length && (b.connectors || []).every(cn => [1, cn.line.length - 1].includes(lines.get(`${cn.n} 연결선`)));
      const ok = linesOk && want.size === got.size && [...want].every(([n, k]) => got.get(n) === k);
      return { section: b.name, ok, expected: Object.fromEntries(want), actual: Object.fromEntries(got), lines: Object.fromEntries(lines) };
    });
    addCheck(c, `${label}: 구역 안 카드·설명·연결선 이름과 수`, parts.every(p => p.ok), parts.filter(p => !p.ok).slice(0, 3));
    // 설명 글자 높이 ≈ 줄 수 × 줄 높이 (±1줄): pt/px 환산이 틀리면 2배쯤 어긋남
    // parts가 있으면 설명마다: 위(y)·왼쪽(x) 순서로 짝지음 (설명끼리 안 겹치므로 순서가 같음)
    const byPos = (a, b) => a.top - b.top || a.left - b.left;
    const heights = plan.blocks.flatMap(b => {
      const sec = kids.find(k => k.name === sgName(b));
      const rs = (sec ? snap.layers.filter(l => l.parentId === sec.id && l.name === '설명') : []).map(l => l.boundsNoEffects || l.bounds).filter(Boolean).sort(byPos);
      const ps = (b.parts || [b]).map(p => ({ top: p.y, left: p.x, n: p.lines.length })).sort(byPos);
      return ps.map((p, i) => {
        const r = rs.length === ps.length ? rs[i] : null;
        const h = r ? r.bottom - r.top : null;
        const want = p.n * plan.lineHeight;
        return { section: b.name, part: i, height: h, expected: want, ok: h != null && Math.abs(h - want) <= plan.lineHeight };
      });
    });
    addCheck(c, `${label}: 설명 글자 높이 ≈ 줄 수 × 줄 높이`, heights.every(h => h.ok), heights);
  }
  const want = { width: Math.max(orig.canvas.width, Math.ceil(plan.canvas.width)), height: Math.max(orig.canvas.height, Math.ceil(plan.canvas.height)) };
  addCheck(c, `${label}: 캔버스 = 계획 크기`, Math.round(snap.canvas.width) === want.width && Math.round(snap.canvas.height) === want.height && snap.canvas.resolution === orig.canvas.resolution,
    { expected: { ...want, resolution: orig.canvas.resolution }, actual: snap.canvas });
  const d = diffSnapshots(orig, snap, { ignoreOurs: true, backgroundCanvas: orig.canvas, compareCanvas: false });
  addCheck(c, `${label}: 원래 레이어 그대로 (배경은 원래 캔버스로 잘라 비교)`, d.length === 0, firstDiffs(d));
  const inside = insideOurs(snap, new Set(orig.layers.map(l => l.id)));
  addCheck(c, `${label}: 원래 레이어가 우리 그룹 안에 없음`, inside.length === 0, inside.slice(0, 5));
  const ids = oursIds(snap);
  const clipped = snap.layers.filter(l => ids.has(l.id) && l.clipped === true).map(l => `${l.id}(${l.name})`);
  addCheck(c, `${label}: 우리 레이어는 클리핑 안 됨`, clipped.length === 0, clipped.slice(0, 5));
  const notes = await noteTexts(doc);
  // 구역마다 설명 글자(들) = 계획 글자(parts면 설명마다): 수가 같고, 계획 글자마다 같은 설명이 하나씩 (한 번 짝지은 설명은 다시 안 씀)
  const textMatch = plan.blocks.map(b => {
    const want = b.parts ? b.parts.map(p => p.text) : [b.text];
    const got = notes.filter(n => n.section === sgName(b)).map(n => n.text);
    const left = [...got];
    const ok = got.length === want.length && want.every(w => { const i = left.findIndex(t => sameText(t, w)); if (i < 0) return false; left.splice(i, 1); return true; });
    return { section: b.name, ok, expected: want.map(t => t.slice(0, 200)), actual: got.map(t => t?.slice(0, 200) ?? null) };
  });
  addCheck(c, `${label}: 설명 글자 = 계획 글자`, textMatch.every(m => m.ok), textMatch.filter(m => !m.ok).slice(0, 3));
  addCheck(c, `${label}: 설명 글자 크기·행간(px)`, notes.length > 0 && notes.every(n => near(n.sizePx, plan.size) && near(n.leadingPx, plan.lineHeight)),
    { expected: { size: plan.size, lineHeight: plan.lineHeight }, actual: notes.map(n => ({ section: n.section, sizePx: n.sizePx, leadingPx: n.leadingPx, rawSize: n.rawSize, error: n.error })) });
  const col = CARD_TEXT_COLOR;
  addCheck(c, `${label}: 설명 글자 색 #222222`, notes.length > 0 && notes.every(n => Array.isArray(n.color) && n.color.join() === `${col.r},${col.g},${col.b}`), notes.map(n => n.color));
  if (font) addCheck(c, `${label}: 설명 글자 폰트`, notes.length > 0 && notes.every(n => n.font === font), { expected: font, actual: notes.map(n => n.font) });
  return snap;
}

// 메모 영역: 넣은 카드(안의 '설명' 포함)가 회색 바탕 안에 있고 디자이너 메모 글자와 겹치지 않음 (실제 레이어 상자)
const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
async function checkMemoArea(c, doc, orig) {
  const snap = await snapshot(doc);
  const ids = oursIds(snap);
  const notes = snap.layers.filter(l => ids.has(l.id) && (l.name === '설명' || l.name === '카드')).map(l => l.boundsNoEffects || l.bounds);
  const memo = orig.layers.find(l => l.name === '메모 글자' || l.name === '퍼블 참고: 버튼 모서리 8px'); // 포토샵이 글자 레이어 이름을 내용으로 바꿈
  const mb = memo && (memo.boundsNoEffects || memo.bounds);
  const g = c.fixtureInfo.gray;
  addCheck(c, '메모 영역: 카드·설명이 회색 바탕 안', notes.length > 0 && notes.every(b => b.left >= g.left && b.right <= g.right && b.top >= g.top && b.bottom <= g.bottom), { gray: g, notes });
  addCheck(c, '메모 영역: 카드·설명이 메모 글자와 안 겹침', !!mb && notes.every(b => !hits(b, mb)), { memo: mb, notes });
}

// 카드: 카드 수 = 설명 수 = 계획 parts, 설명마다 자기 카드 안(카드 하나에 설명 하나),
// 연결선 = parts (대지 문서는 0), 연결선이 있으면 점선 경로 기록 (실제 레이어 상자)
const insideBox = (a, b) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
async function checkCards(c, doc, plan, artboard) {
  const snap = await snapshot(doc);
  const ids = oursIds(snap);
  const box = l => l.boundsNoEffects || l.bounds;
  const cards = snap.layers.filter(l => ids.has(l.id) && l.name === '카드').map(box);
  const notes = snap.layers.filter(l => ids.has(l.id) && l.name === '설명').map(box);
  const parts = plan.blocks.reduce((n, b) => n + (b.parts || []).length, 0);
  const conns = plan.blocks.reduce((n, b) => n + (b.connectors || []).length, 0);
  addCheck(c, '카드: 카드 수 = 설명 수 = parts', parts > 0 && cards.length === parts && notes.length === parts, { parts, cards: cards.length, notes: notes.length });
  addCheck(c, '카드: 설명마다 자기 카드 안 (카드 하나에 설명 하나)', notes.length > 0 && notes.every(n => cards.filter(k => insideBox(n, k)).length === 1) && cards.every(k => notes.filter(n => insideBox(n, k)).length === 1), { cards: cards.slice(0, 6), notes: notes.slice(0, 6) });
  const want = artboard ? 0 : parts;
  addCheck(c, `카드: 연결선 = ${artboard ? '0 (대지 문서)' : 'parts (설명마다 하나)'}`, conns === want && snap.layers.filter(l => ids.has(l.id) && / 점$/.test(l.name)).length === 0, { parts, artboard, connectors: conns });
  // 연결선 (F39): 연결선마다 기록 하나(한 레이어 'path' 또는 구간마다 'segments'), 구간마다면 점선 기록도 있어야 함
  c.lineRoutes = lineLog.slice(0, 40);
  if (want) addCheck(c, '카드: 연결선 기록 = 연결선 수', lineLog.length === want, { want, log: lineLog.length, routes: [...new Set(lineLog.map(x => x.route))] });
  if (want) addCheck(c, '카드: 점선 경로 기록', lineLog.every(x => x.route === 'path') || dashLog.length > 0, { dash: dashLog.slice(0, 6), lines: lineLog.filter(x => x.route !== 'path').slice(0, 3) });
  // F33: 카드마다 회색 테두리 (이번 넣기 기록)
  addCheck(c, '카드: 모든 카드에 테두리', cardLog.length === parts && cardLog.every(x => x.route === 'border'), { parts, log: cardLog.filter(x => x.route !== 'border').slice(0, 6), count: cardLog.length });
}

// F46: 예전 이름 그룹 지우기
async function legacyCase(c, doc, orig) {
  const r = await readDoc(doc);
  addCheck(c, '예전 이름: 원래 크기 750×2000으로 읽음', r.width === 750 && r.height === 2000 && r.sizeFrom === 'name', { width: r.width, height: r.height, from: r.sizeFrom });
  const xmpBefore = await readXmp(doc);
  await ensureActive(doc);
  const cleared = await clearFontInfo();
  const snap = await snapshot(doc);
  addCheck(c, '예전 이름: 지우기 → 캔버스 750×2000, 우리 그룹 없음', cleared === true && Math.round(snap.canvas.width) === 750 && Math.round(snap.canvas.height) === 2000 && oursGroups(snap).length === 0, { canvas: snap.canvas, ours: oursGroups(snap).map(l => l.name) });
  const d = diffSnapshots(orig, snap, { ignoreOurs: true, backgroundCanvas: { width: 750, height: 2000, resolution: orig.canvas.resolution }, compareCanvas: false });
  addCheck(c, '예전 이름: 원래 레이어 그대로', d.length === 0, firstDiffs(d));
  addCheck(c, '예전 이름: XMP 그대로', (await readXmp(doc)) === xmpBefore, null);
  await ensureActive(doc);
  const u = await undoOnce(doc);
  addCheck(c, '예전 이름: 실행 취소 대상이 정보 지우기', u.undone === CLEAR, u);
  equalCheck(c, '예전 이름: 실행 취소 한 번 → 원래와 같음', orig, await snapshot(doc));
}

// F42 케이스 본문
async function selectionCase(c, doc, orig) {
  const font = infoFont(os.platform(), hasFont, true);
  const ids = c.fixtureInfo.ids;
  const planNow = async () => { const r = await readDoc(doc); return { r, plan: planOf(r, defaultScale(r)) }; };
  const subs = async () => {
    const snap = await snapshot(doc);
    const g = oursGroups(snap)[0];
    return g ? snap.layers.filter(l => l.parentId === g.id).map(l => ({ id: l.id, name: l.name, src: subGroupId(l.name) })) : [];
  };
  const insert = async (r, plan, label) => {
    await ensureActive(doc);
    const n = await insertFontInfo(plan, font, doc.id, { selection: r.selectedIds });
    addCheck(c, `${label}: 사용자 선택 되돌림`, sameSet(activeIds(doc), r.selectedIds), { before: r.selectedIds, after: activeIds(doc) });
    return n;
  };
  const untouched = async label => {
    const d = diffSnapshots(orig, await snapshot(doc), { ignoreOurs: true, backgroundCanvas: orig.canvas, compareCanvas: false });
    addCheck(c, `${label}: 원래 레이어 그대로`, d.length === 0, firstDiffs(d));
  };
  // 0) 선택 없음
  let { r, plan } = await planNow();
  addCheck(c, '선택 없음 → 계획 없음', r.selectedIds.length === 0 && plan.blocks.length === 0, { selected: r.selectedIds, blocks: plan.blocks.length });
  const n0 = await insertFontInfo(plan, font, doc.id, { selection: r.selectedIds });
  addCheck(c, '선택 없음 → 넣기 안 함', n0 === 0, { returned: n0 });
  equalCheck(c, '선택 없음 → 원래와 같음', orig, await snapshot(doc));
  // 1) 상품만
  await selectIds([ids.goods]);
  ({ r, plan } = await planNow());
  const text1 = plan.blocks.map(b => b.text).join('\n');
  addCheck(c, '상품만: 상품 안 글자만 (16px, 14·12px 없음)', plan.blocks.length === 1 && plan.blocks[0].sourceId === ids.goods && text1.includes('font-size: 16px;') && !text1.includes('font-size: 14px;') && !text1.includes('font-size: 12px;'), { blocks: plan.blocks.map(b => [b.name, b.sourceId]), text: text1.slice(0, 300) });
  await insert(r, plan, '상품');
  await checkInserted(c, doc, orig, plan, font, '상품');
  const s1 = await subs();
  addCheck(c, '상품: 하위 그룹 1개 (이름 ·#상품 id)', s1.length === 1 && s1[0].src === ids.goods && s1[0].name === subGroupName('상품', ids.goods), s1);
  // 2) 상단 → 쌓기
  await selectIds([ids.top]);
  ({ r, plan } = await planNow());
  await insert(r, plan, '상단');
  const s2 = await subs();
  const snap2 = await snapshot(doc);
  addCheck(c, '상단: 하위 그룹 2개, 상품 것은 그대로', s2.length === 2 && s2.some(x => x.id === s1[0].id) && s2.some(x => x.src === ids.top), s2);
  // 3) 상품 다시 → 상품 하위 그룹만 새로
  await selectIds([ids.goods]);
  ({ r, plan } = await planNow());
  await insert(r, plan, '상품 다시');
  const s3 = await subs();
  const top2 = s2.find(x => x.src === ids.top), top3 = s3.find(x => x.src === ids.top), goods3 = s3.find(x => x.src === ids.goods);
  addCheck(c, '상품 다시: 하위 그룹 2개 그대로, 상품 것만 새 id, 상단 것은 그대로', s3.length === 2 && !!goods3 && goods3.id !== s1[0].id && !!top3 && top3.id === top2?.id, { s2, s3 });
  // 카드끼리 안 겹침 (이미 있는 카드는 피함)
  const snap3 = await snapshot(doc);
  const ours3 = oursIds(snap3);
  const cards = snap3.layers.filter(l => ours3.has(l.id) && l.name === '카드').map(l => l.boundsNoEffects || l.bounds);
  const over = cards.some((a, i) => cards.slice(i + 1).some(b => hits(a, b)));
  addCheck(c, '카드끼리 안 겹침', cards.length > 0 && !over, { cards: cards.length });
  await untouched('상품 다시');
  // 4) 실행 취소 한 번 → 상단까지 넣은 상태
  await ensureActive(doc);
  const u = await undoOnce(doc);
  addCheck(c, '실행 취소 대상이 정보 넣기', u.undone === INSERT, u);
  equalCheck(c, '다시 넣기 실행 취소 한 번 → 그 전과 같음', snap2, await snapshot(doc));
  // 5) 선택 지우기 (상품, 상단 카드 둘 있는 상태)
  const sNow = await subs();
  const goodsSub = sNow.find(x => x.src === ids.goods), topSub = sNow.find(x => x.src === ids.top);
  // 5a) 선택 없음 → 아무것도 안 지움
  await selectIds([]);
  await ensureActive(doc);
  let k = await clearSelected();
  addCheck(c, '선택 지우기: 선택 없음 → -1, 그대로', k.removed === -1 && (await subs()).length === 2, { k });
  // 5b) 상품 선택 → 상품 카드만
  await selectIds([ids.goods]);
  await ensureActive(doc);
  k = await clearSelected();
  const s5 = await subs();
  addCheck(c, '선택 지우기: 상품 → 상품 카드만 지움, 상단 것 그대로', k.removed === 1 && !k.all && s5.length === 1 && s5[0].id === topSub?.id, { k, s5 });
  addCheck(c, '선택 지우기: 사용자 선택 그대로', sameSet(activeIds(doc), [ids.goods]), { after: activeIds(doc) });
  await untouched('선택 지우기 상품');
  // 5c) 실행 취소 한 번 → 두 카드
  await ensureActive(doc);
  let u5 = await undoOnce(doc);
  addCheck(c, '실행 취소 대상이 선택 정보 지우기', u5.undone === CLEAR_SEL, u5);
  equalCheck(c, '선택 지우기 실행 취소 한 번 → 그 전과 같음', snap2, await snapshot(doc));
  // 5d) 우리 그룹 안 카드 레이어(상단 하위 그룹 안)를 직접 선택 → 그 하위 그룹만
  const snapD = await snapshot(doc);
  const inTop = topSub ? snapD.layers.find(l => l.parentId === topSub.id) : null;
  if (inTop) {
    await selectIds([inTop.id]);
    await ensureActive(doc);
    k = await clearSelected();
    const s6 = await subs();
    addCheck(c, '선택 지우기: 카드 직접 선택 → 그 하위 그룹만', k.removed === 1 && s6.length === 1 && s6[0].id === goodsSub?.id, { k, s6 });
    await ensureActive(doc);
    addCheck(c, '카드 직접 선택 지우기: 선택 없음으로 (원본 레이어 자동 선택 없음)', activeIds(doc).length === 0, { after: activeIds(doc) });
    await ensureActive(doc);
    u5 = await undoOnce(doc);
    addCheck(c, '카드 직접 선택 지우기: 실행 취소 대상', u5.undone === CLEAR_SEL, u5);
    equalCheck(c, '카드 직접 선택 지우기 실행 취소 → 그 전과 같음', snap2, await snapshot(doc));
  } else addCheck(c, '선택 지우기: 상단 하위 그룹 안 레이어 찾기', false, { topSub });
  // 5e) 원본 문서에 없는 글자(메모)만 선택 → 지울 것 없음
  await selectIds([ids.note]);
  await ensureActive(doc);
  k = await clearSelected();
  addCheck(c, '선택 지우기: 카드 없는 레이어 → 0, 그대로', k.removed === 0 && (await subs()).length === 2, { k });
  // 5f) 상품 + 상단 선택 → 다 지워짐 → 전체 지우기와 같이 원래대로
  await selectIds([ids.goods, ids.top]);
  await ensureActive(doc);
  k = await clearSelected();
  addCheck(c, '선택 지우기: 둘 다 → all, 2개', k.removed === 2 && k.all === true, { k });
  equalCheck(c, '선택 지우기로 다 지움 → 원래와 같음 (선택 빼고)', orig, await snapshot(doc));
  addCheck(c, '선택 지우기로 다 지움: 사용자 선택 그대로', sameSet(activeIds(doc), [ids.goods, ids.top]), { after: activeIds(doc) });
  // 5g) 실행 취소 → 두 카드, 6) 전체 지우기 → 원래
  await ensureActive(doc);
  u5 = await undoOnce(doc);
  addCheck(c, '다 지움 실행 취소 대상이 선택 정보 지우기', u5.undone === CLEAR_SEL, u5);
  equalCheck(c, '다 지움 실행 취소 → 두 카드 상태', snap2, await snapshot(doc));
  const cleared = await clearFontInfo();
  addCheck(c, '지우기 반환값 true', cleared === true, { actual: cleared });
  equalCheck(c, '지우기 → 원래와 같음', orig, await snapshot(doc));
}

const equalCheck = (c, name, orig, snap) => {
  const d = diffSnapshots(orig, snap);
  addCheck(c, name, d.length === 0, firstDiffs(d));
};

// ───────── 케이스 하나 ─────────
async function runCase(spec, report, save) {
  const c = { case: spec.case, fixture: 'ok', fixtureInfo: {}, checks: [] };
  report.cases.push(c);
  let doc = null;
  try {
    try {
      doc = await newDoc(spec.name || `selftest-${spec.case}`, spec.doc);
      routes.length = 0;
      await modal('시험 레이어 만들기', () => spec.make(doc, c.fixtureInfo));
      c.fixtureInfo.styleRoutes = routes.slice();
    } catch (e) {
      console.error(e);
      c.fixture = 'fixture_failed'; c.fixtureError = msg(e);
      addCheck(c, '시험 문서 만들기', false, `fixture_failed: ${msg(e)}`);
      return;
    }
    const orig = await snapshot(doc);
    c.fixtureInfo.layerCount = orig.layers.length;
    c.fixtureInfo.canvas = orig.canvas;
    if (spec.diagnose) c.diagnostics = await step(c, '진단 정보', () => diagnostics(doc));

    // 선택 → 읽기 → 계획 (패널과 같은 길). 케이스마다 고른 레이어(spec.select) 또는 맨 위 그룹·글자 전부
    await ensureActive(doc);
    await selectIds(spec.select ? spec.select(doc, c.fixtureInfo) : topIds(doc));
    if (spec.selection) { await step(c, '선택한 레이어만 (F42)', () => spec.selection(c, doc, orig)); return; }
    const read = await readDoc(doc);
    c.selection = read.selectedIds;
    c.timing = { read: read.timing }; // F39: 읽기·넣기·지우기 시간 (ms)
    const scale = defaultScale(read);
    const format = 'card';
    const plan = planOf(read, scale, spec.include || null); // F52: 케이스가 정한 정보만 (없으면 전부)
    const font = infoFont(os.platform(), hasFont, true);
    const texts = [];
    const walk = list => list.forEach(l => { if (l.kind === 'text') texts.push({ name: l.name, styles: l.styles || null }); if (l.children) walk(l.children); });
    walk(read.tree);
    c.read = { width: read.width, height: read.height, resolution: read.resolution, contentRight: read.contentRight, designRight: read.designRight, occupied: read.occupied, scale, texts };
    c.plan = { format, canvas: plan.canvas, size: plan.size, lineHeight: plan.lineHeight, sections: plan.blocks.map(b => b.name), styleCount: plan.styleCount, font, text: plan.blocks.map(b => b.text).join('\n\n'),
      blocks: plan.blocks.map(b => ({ name: b.name, x: b.x, y: b.y, width: b.width, height: b.height, parts: b.parts ? b.parts.length : 1, connectors: (b.connectors || []).length })) };
    if (!plan.blocks.length) { addCheck(c, '계획 만들기', false, '보이는 글자 레이어가 없음'); return; }
    // 한 줄 제목의 실제 높이 ÷ 읽은 크기: textKey를 거치지 않고 pt/px 환산 확인
    const title = orig.layers.find(l => l.name === '상품명');
    const titleRead = texts.find(t => t.name === '상품명');
    if (title && titleRead?.styles?.length) {
      const b = title.boundsNoEffects || title.bounds;
      const ratio = (b.bottom - b.top) / titleRead.styles[0].sizePx;
      addCheck(c, '제목 높이 ÷ 읽은 글자 크기 0.6~1.3', ratio >= 0.6 && ratio <= 1.3, { height: b.bottom - b.top, sizePx: titleRead.styles[0].sizePx, ratio });
    }
    const all = plan.blocks.map(b => b.text).join('\n');
    const miss = (spec.expect || []).filter(s => !all.includes(s));
    addCheck(c, '읽은 스타일 → 설명 문구', miss.length === 0, { missing: miss });
    addCheck(c, '자간 0은 안 씀 (letter-spacing: 0em 없음)', !/letter-spacing: -?0em;/.test(all), null);
    if (spec.memoArea) addCheck(c, '시안 오른쪽 끝 750 · 2배 · 캔버스 그대로 (카드가 들어감)', read.designRight === 750 && scale === 2 && plan.canvas.width === orig.canvas.width && plan.canvas.height === orig.canvas.height,
      { designRight: read.designRight, scale, canvas: plan.canvas });
    if (spec.case === 'l-borders') { // 박스마다 맞는 카드 (F37). 키가 틀리면 fixtureInfo.probe에 실제 정보
      const ids = c.fixtureInfo.boxIds || {};
      const cardOf = id => plan.blocks.flatMap(b => b.parts).find(p => (p.layerIds || []).includes(id));
      c.read.boxCards = plan.blocks.flatMap(b => b.parts).filter(p => p.lines.some(l => l.startsWith('width'))).map(p => ({ ids: p.layerIds, text: p.text }));
      const want = {
        a: 'width: 150px;\nheight: 40px;\nbackground-color: #ffffff;\nborder: 2px solid #e5e5e5;\nborder-radius: 12px;',
        b: 'width: 150px;\nheight: 40px;\nbackground-color: #f08c28;\nborder-radius: 12px 12px 0 0;',
        c: 'width: 150px;\nheight: 40px;\nborder: 2px solid #e5e5e5;',
        d: 'width: 150px;\nheight: 40px;\nbackground-color: #3c3c3c;',
      };
      addCheck(c, '박스 a → width·height·background-color + border + border-radius', cardOf(ids.a)?.text === want.a, { card: cardOf(ids.a)?.text ?? null });
      addCheck(c, '박스 b → … border-radius 12px 12px 0 0', cardOf(ids.b)?.text === want.b, { card: cardOf(ids.b)?.text ?? null });
      addCheck(c, '박스 c (픽셀 + 레이어 스타일 획) → width·height + border', cardOf(ids.c)?.text === want.c, { card: cardOf(ids.c)?.text ?? null });
      addCheck(c, '박스 D (획·모서리 없음) → width·height·background-color (F48)', cardOf(ids.d)?.text === want.d, { card: cardOf(ids.d)?.text ?? null });
      // 레이어 카드: 박스 넷만. 그룹 안 대표 이미지·상품 카드·구매 버튼(픽셀, width·height뿐)은 카드 없음 (F51)
      addCheck(c, '레이어 카드 수 4 (그룹 안 width·height뿐인 이미지는 없음, F51)', plan.layerCount === 4, { layerCount: plan.layerCount, cards: c.read.boxCards });
    }
    if (spec.case === 'p-layer-css') { // 레이어마다 맞는 카드 (F48). 키가 틀리면 fixtureInfo.probe에 실제 정보
      const ids = c.fixtureInfo.ids || {};
      const cardOf = id => plan.blocks.flatMap(b => b.parts).find(p => (p.layerIds || []).includes(id));
      const got = Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, cardOf(id)?.text ?? null]));
      c.read.layerCards = got;
      addCheck(c, 'A 둥근 사각형 → 배경·모서리·box-shadow·opacity 0.5', got.a === LAYER_CSS.a, { card: got.a });
      addCheck(c, 'B 그라디언트 → linear-gradient(180deg, …)', got.b === LAYER_CSS.b, { card: got.b });
      addCheck(c, 'C 이미지 → width·height·box-shadow (배경 없음)', got.c === LAYER_CSS.c, { card: got.c });
      addCheck(c, 'D 가운데 글자 → … color · text-align · text-shadow (획 줄 없음, F53)', !!got.d && got.d.startsWith(LAYER_CSS.dHead) && got.d.endsWith(LAYER_CSS.dTail), { card: got.d });
      addCheck(c, 'E 곱하기 → mix-blend-mode: multiply', got.e === LAYER_CSS.e, { card: got.e });
      addCheck(c, '표준 css만 (벤더 접두어 없음, F49)', !/-webkit-|-moz-|-ms-/.test(all), null);
      addCheck(c, '카드 글자 전부 소문자', all === all.toLowerCase(), null);
      addCheck(c, '레이어 카드 4 · 글자 스타일 1', plan.layerCount === 4 && plan.styleCount === 1, { layerCount: plan.layerCount, styleCount: plan.styleCount });
    }
    if (spec.case === 'a-plain') { // F54 굵기 표 (계획만, 넣지 않음): Bold → 650이면 'font-weight: 700;'만 650으로 바뀜
      const custom = planOf(read, scale, null, { ...DEFAULT_WEIGHTS, bold: 650 });
      const txt = custom.blocks.map(b => b.text).join('\n');
      const want = all.replaceAll('font-weight: 700;', 'font-weight: 650;');
      addCheck(c, '굵기 표 Bold → 650 (F54, 계획만)', txt === want && (all.includes('font-weight: 700;') ? txt.includes('font-weight: 650; /* bold */') : true), { had700: all.includes('font-weight: 700;'), sample: txt.slice(0, 300) });
    }
    if (spec.case === 'q-font-only') { // F52: 폰트만 → box·detail 줄 없음
      const lines = plan.blocks.flatMap(b => b.parts.flatMap(p => p.lines));
      const bad = lines.filter(l => lineCategory(l) !== 'font');
      const ids = c.fixtureInfo.ids || {};
      const cards = plan.blocks.flatMap(b => b.parts);
      c.read.fontOnly = cards.map(p => ({ ids: p.layerIds, text: p.text }));
      addCheck(c, '폰트만: box·detail 줄 없음', bad.length === 0, { bad });
      addCheck(c, '폰트만: 카드는 글자 하나 (도형·이미지 카드·연결선 없음)', cards.length === 1 && cards[0].layerIds.length === 1 && cards[0].layerIds[0] === ids.d
        && plan.blocks.flatMap(b => b.connectors).length === 1 && plan.layerCount === 0, { cards: c.read.fontOnly, layerCount: plan.layerCount });
      addCheck(c, '폰트만: 글자 카드 끝이 color · text-align', !!cards[0] && cards[0].text.startsWith('font-size: 16px;') && cards[0].text.endsWith('color: #333333;\ntext-align: center;'), { card: cards[0]?.text ?? null });
    }
    if (spec.case === 'i-multi-style') { // 한 레이어 두 스타일 → 그 레이어가 두 카드에 (스타일마다)
      const n = plan.blocks.flatMap(b => b.parts).filter(p => (p.layerIds || []).includes(c.fixtureInfo.multiId)).length;
      addCheck(c, '한 레이어 두 스타일 → 카드 둘에', n >= 2, { cards: n });
    }

    // 1) 넣기 → 검사
    let done = false;
    escapeLog.length = 0;
    dashLog.length = 0;
    cardLog.length = 0;
    const top = () => Array.from(doc.layers).map(l => `${l.id}:${safe(() => l.name)}(${safe(() => kindOf(l))})`);
    const xmpBefore = await readXmp(doc); // F46: 넣기 전 XMP (나머지 비교용)
    c.xmpBefore = xmpBefore == null ? null : xmpBefore.slice(0, 2000);
    await step(c, '1차 넣기', async () => {
      await ensureActive(doc);
      const n = await insertFontInfo(plan, font, doc.id, { selection: read.selectedIds });
      addCheck(c, '1차 넣기: 사용자 선택 되돌림', sameSet(activeIds(doc), read.selectedIds), { before: read.selectedIds, after: activeIds(doc) });
      c.timing.insertMs = lastTiming.insertMs; c.timing.layers = lastTiming.layers;
      addCheck(c, '1차 넣기: 구역 수 반환', n === plan.blocks.length, { expected: plan.blocks.length, actual: n });
      done = true;
    });
    if (done) await step(c, '1차 넣기 검사', () => checkInserted(c, doc, orig, plan, font, '1차'));
    if (done) await step(c, '원래 크기 기록', () => checkSizeStored(c, doc, orig, xmpBefore, '1차'));
    if (done && spec.memoArea) await step(c, '메모 영역 검사', () => checkMemoArea(c, doc, orig));
    if (done) await step(c, '카드 검사', () => checkCards(c, doc, plan, !!read.hasArtboard));

    // 2) 실행 취소 한 번 → 원래와 똑같아야 함 (캔버스 포함)
    if (done) await step(c, '실행 취소 한 번', async () => {
      await ensureActive(doc);
      const u = await undoOnce(doc);
      addCheck(c, '실행 취소 대상이 정보 넣기', u.undone === INSERT, u);
      equalCheck(c, '실행 취소 한 번 → 원래와 같음', orig, await snapshot(doc));
      // XMP가 실행 취소에 같이 돌아가는지 기록. 안 돌아가도 그룹이 없으니 읽을 때 무시 → 원래 크기는 지금 캔버스
      const left = readOriginalSize(await readXmp(doc));
      c.xmpAfterUndo = left;
      const r2 = await readDoc(doc);
      addCheck(c, '실행 취소 뒤 남은 XMP 값은 무시 (원래 크기 = 지금 캔버스)', r2.width === Math.round(orig.canvas.width) && r2.height === Math.round(orig.canvas.height), { xmpLeft: left, read: { width: r2.width, height: r2.height } });
    });
    await save();

    // 3) 두 번 연달아 넣기 → 그룹 하나, 캔버스 한 번만 → 지우기 → 원래와 같음
    await step(c, '두 번 넣기 → 지우기', async () => {
      await ensureActive(doc);
      await insertFontInfo(plan, font, doc.id, { selection: read.selectedIds });
      const s1 = await snapshot(doc);
      // 두 번째는 패널처럼 다시 읽어서 (우리 그룹이 있는 상태에서 읽어도 같은 계획이어야 함)
      const plan2 = planOf(await readDoc(doc), scale, spec.include || null);
      addCheck(c, '우리 그룹이 있어도 같은 계획', JSON.stringify(plan2) === JSON.stringify(plan), { first: plan.canvas, second: plan2.canvas });
      await insertFontInfo(plan2, font, doc.id, { selection: read.selectedIds });
      c.topLevelAfterSecond = top();
      const s2 = await checkInserted(c, doc, orig, plan, font, '두 번째');
      addCheck(c, '두 번 넣어도 우리 그룹 1개', oursGroups(s2).length === 1, { count: oursGroups(s2).length });
      addCheck(c, '두 번 넣어도 캔버스 그대로', s1.canvas.width === s2.canvas.width && s1.canvas.height === s2.canvas.height, { first: s1.canvas, second: s2.canvas });
      const cleared = await clearFontInfo();
      c.timing.clearMs = lastTiming.clearMs;
      c.topLevelAfterClear = top();
      addCheck(c, '지우기 반환값 true', cleared === true, { actual: cleared });
      equalCheck(c, '지우기 → 원래와 같음', orig, await snapshot(doc));
      const xmpEnd = await readXmp(doc);
      const rest = xmpRestSame(xmpBefore, xmpEnd);
      addCheck(c, '지우기 → 우리 XMP 값 없음, 다른 XMP 그대로', !readOriginalSize(xmpEnd) && rest.same, { exact: rest.exact, clearLog: sizeLog.slice(0, 4), after: (xmpEnd || '').slice(0, 600) });
    });
  } catch (e) {
    console.error(e);
    addCheck(c, '케이스 실행', false, `오류: ${msg(e)}`);
  } finally {
    if (escapeLog.length) c.escape = escapeLog.slice(0, 40);
    // 저장하지 않고 닫기 (우리가 만든 문서만)
    if (doc) {
      try { await modal('문서 닫기', () => doc.closeWithoutSaving()); }
      catch (e) {
        try { await modal('문서 닫기', () => doc.close(constants.SaveOptions.DONOTSAVECHANGES)); }
        catch (e2) { addCheck(c, '저장하지 않고 닫기', false, `오류: ${msg(e)} / ${msg(e2)}`); }
      }
    }
  }
}

// ───────── 보고서 ─────────
// UXP fs에는 recursive mkdir이 없을 수 있어 한 단계씩 만든다 (이미 있으면 무시)
function mkdirEach(dir) {
  const parts = dir.split(/[\\/]+/);
  let cur = dir.startsWith(sep) ? '' : parts.shift();
  for (const part of parts) {
    if (!part) continue;
    cur = `${cur}${sep}${part}`;
    try { fs.mkdirSync(cur); } catch (e) { if (!/exist|EEXIST/i.test(msg(e) + (e && e.code || ''))) { /* 상위 폴더(/Users 등)는 권한 오류여도 이미 있을 수 있어 계속 */ } }
  }
}

function writeReport(report) {
  report.summary = report.cases.reduce((s, c) => { c.checks.forEach(k => (k.pass ? s.passed++ : s.failed++)); return s; }, { passed: 0, failed: 0 });
  report.failedChecks = report.cases.flatMap(c => c.checks.filter(k => !k.pass).map(k => ({ case: c.case, name: k.name, detail: k.detail })));
  const targets = reportTargets();
  const errors = [];
  const written = [];
  for (const file of targets) {
    try {
      mkdirEach(file.slice(0, file.lastIndexOf(sep)));
      fs.writeFileSync(file, JSON.stringify({ ...report, reportTargets: targets, writtenTo: written.concat(file) }, null, 2), { encoding: 'utf-8' });
      written.push(file);
    } catch (e) { errors.push(`${file}: ${msg(e)}`); }
  }
  report.reportTargets = targets; report.writtenTo = written;
  if (written.length) { delete report.writeError; return; }
  throw new Error(`저장 실패 (${targets.length}곳, 홈=${safe(() => os.homedir())}) → ${errors.join(' | ')}`);
}

let running = false;
export async function runSelfTest(onProgress = () => {}) {
  if (running) return null;
  running = true;
  const report = { version: VERSION, photoshopVersion: hostVersion(), platform: os.platform(), startedAt: new Date().toISOString(), finished: false, cases: [], summary: { passed: 0, failed: 0 } };
  const save = async () => { try { writeReport(report); } catch (e) { console.error(e); report.writeError = msg(e); } };
  try {
    const before = new Set(Array.from(app.documents).map(d => d.id));
    report.openDocsBefore = before.size;
    if (!report.photoshopVersion) { // DOM에 버전이 없으면 batchPlay로
      const [r] = await bpRead([{ _obj: 'get', _target: [{ _property: 'hostVersion' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }] }]);
      const v = r && r.hostVersion;
      report.photoshopVersion = v ? `${v.versionMajor}.${v.versionMinor}.${v.versionFix}` : `읽기 실패: ${JSON.stringify(r).slice(0, 200)}`;
    }
    report.fontInstalled = safe(() => hasFont(FIXTURE_FONT), false);
    // 진단용: 이미 열려 있던 문서를 읽기만 해서 남김 (바꾸지 않음). 실제 PSD로 배치 계산을 밖에서 다시 해 보려고
    try {
      const d0 = app.documents.length ? app.activeDocument : null;
      if (d0 && before.has(d0.id)) report.openDocRead = await readDoc(d0);
    } catch (e) { report.openDocReadError = msg(e); }
    await save();
    for (const spec of CASES) {
      onProgress(`자체 검사 중: ${spec.case}`);
      await runCase(spec, report, save);
      await save(); // 중간에 멈춰도 여기까지는 남게
    }
    report.leftOpen = Array.from(app.documents).filter(d => !before.has(d.id)).map(d => d.name);
  } catch (e) {
    console.error(e); report.error = msg(e);
  } finally {
    report.finished = true; report.finishedAt = new Date().toISOString();
    await save();
    running = false;
  }
  return report;
}

// 패널에 [자체 검사] 버튼과 결과 한 줄 붙이기 (개발용 빌드에서만 import됨)
export function mountSelfTest() {
  const row = document.createElement('div'); row.className = 'row';
  const btn = document.createElement('sp-button'); btn.setAttribute('variant', 'secondary'); btn.textContent = '자체 검사';
  const out = document.createElement('p'); out.id = 'selftest';
  row.appendChild(btn);
  const status = document.getElementById('status');
  status.after(out); out.after(row);
  btn.addEventListener('click', async () => {
    out.textContent = '자체 검사 중… 끝날 때까지 포토샵을 만지지 마세요';
    try {
      const r = await runSelfTest(t => { out.textContent = t; });
      if (!r) return;
      out.textContent = `자체 검사 완료: 통과 ${r.summary.passed} · 실패 ${r.summary.failed}${r.writeError ? ` (보고서 저장 실패: ${r.writeError})` : ` · ${(r.writtenTo || [reportPath()]).join(" , ")}`}`;
    } catch (e) { console.error(e); out.textContent = `자체 검사 오류: ${msg(e)}`; }
  });
}

mountSelfTest();
