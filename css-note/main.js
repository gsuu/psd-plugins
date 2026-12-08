// 패널: 상태·배율·버튼 (카드 형식만, 2026-12-08)
import { readDoc, planOf, defaultScale, hasFont } from './read.js';
import { insertFontInfo, clearFontInfo, clearSelected, FAIL, ARTBOARD_FAIL, describeFailure, lastFailure } from './draw.js';
import { infoFont } from './textkey.js';
import { WEIGHT_ROWS, DEFAULT_WEIGHTS, cleanWeights, setWeight } from './fontinfo.js';

const { entrypoints } = require('uxp');
const { app, action } = require('photoshop');
const os = require('os');

const NO_DOC = 'PSD를 먼저 열어 주세요';
const NO_TEXT = '선택한 레이어에 보이는 글자·도형·이미지가 없어요';
const NO_SEL = 'PSD에서 레이어를 먼저 선택해 주세요'; // 선택한 레이어만 (F42)
// 글자가 아닌 레이어 카드 수 (F48: 도형·이미지·테두리): 있을 때만
const boxes = p => (p.layerCount > 0 ? ` · 레이어 ${p.layerCount}개` : '');
const READ_FAIL = '글자 정보를 읽지 못했어요';
const CLEARED = '정보를 지우고 캔버스를 원래 크기로 돌려놨어요';
const NOTHING = '지울 정보가 없어요';
const NOTHING_SEL = '선택한 레이어에 넣은 정보가 없어요';
const CLEAR_FAIL = '정보를 지우지 못해 원래대로 되돌렸어요';
const HINT = '레이어를 선택하고 [정보 넣기]를 눌러 주세요'; // 가볍게 (F47): 레이어를 클릭할 때마다 읽지 않음
const NONE_ON = '넣을 정보를 하나 이상 켜 주세요'; // F52: 체크가 모두 꺼졌을 때

// 넣을 정보 (F52): 폰트 정보(font) / 박스 정보(box) / 세부 정보(detail). 기본 모두 켬, localStorage에 기억
const INC_KEY = 'css-note.include';
const INC_IDS = { font: 'inc-font', box: 'inc-box', detail: 'inc-detail' };
function loadInclude() {
  try {
    const v = JSON.parse(localStorage.getItem(INC_KEY) || 'null');
    if (v && typeof v === 'object') return { font: v.font !== false, box: v.box !== false, detail: v.detail !== false };
  } catch (e) { console.error(e); }
  return { font: true, box: true, detail: true };
}
let include = loadInclude();
const anyOn = () => include.font || include.box || include.detail;

// 굵기 표 (F54): 스타일 이름 → font-weight 숫자. localStorage에 기억, 바꾸면 계획만 다시 (문서는 안 읽음)
const W_KEY = 'css-note.weights';
function loadWeights() {
  try { return cleanWeights(JSON.parse(localStorage.getItem(W_KEY) || 'null')); } catch (e) { console.error(e); return { ...DEFAULT_WEIGHTS }; }
}
let weights = loadWeights();
const saveWeights = () => { try { localStorage.setItem(W_KEY, JSON.stringify(weights)); } catch (e) { console.error(e); } };

const $ = id => document.getElementById(id);
const show = (id, on) => { $(id).style.display = on ? '' : 'none'; };
// 넣기 버튼: 보이되 선택이 없으면 누를 수 없게
const enable = (id, on) => { const b = $(id); if (on) b.removeAttribute('disabled'); else b.setAttribute('disabled', ''); };
const setStatus = t => { $('status').textContent = t; };
const radios = id => Array.from($(id).querySelectorAll('sp-radio'));
const getRadio = id => { const r = radios(id).find(x => x.checked); return r ? r.getAttribute('value') : null; };
// 코드에서 바꿀 때 생기는 change는 무시
let quiet = false;
const setRadio = (id, v) => { quiet = true; try { radios(id).forEach(x => { x.checked = x.getAttribute('value') === String(v); }); } finally { quiet = false; } };

let cur = null; // { read, plan, scale }
let chosen = null; // 이 문서에서 바꾼 배율 { docId, scale }
let seq = 0;
let busy = false;
let sticky = null; // 넣은 뒤 문구: 선택이 바뀔 때까지 유지 { key, text }
const selKey = r => (r?.selectedIds || []).join(',');

const scaleFor = r => (chosen && chosen.docId === r.docId ? chosen.scale : defaultScale(r));

// 읽은 문서로 계획·상태 다시 계산 (문서는 다시 읽지 않음)
function replan() {
  if (!cur) return;
  const s = scaleFor(cur.read);
  cur.scale = s;
  setRadio('scale', s);
  cur.plan = planOf(cur.read, s, include, weights);
  show('clear', cur.read.hasInfo); show('clear-sel', cur.read.hasInfo);
  const n = (cur.read.selectedIds || []).length;
  show('insert', true);
  enable('insert', anyOn() && n > 0 && cur.plan.blocks.length > 0);
  if (!anyOn()) { sticky = null; setStatus(NONE_ON); return; }
  if (sticky && sticky.key === selKey(cur.read)) { setStatus(sticky.text); return; }
  sticky = null;
  setStatus(!n ? NO_SEL : cur.plan.blocks.length ? `선택한 레이어 ${n}개 · 글자 스타일 ${cur.plan.styleCount}개${boxes(cur.plan)} · ${s}배 시안으로 적어요` : NO_TEXT);
}

// 가볍게 (F47): 문서를 읽지 않고 안내만. 배율은 파일 이름·폭으로만 (읽기 없음)
function idle(text = null) {
  const doc = app.documents.length ? app.activeDocument : null;
  if (!doc) { cur = null; show('insert', false); show('clear', false); show('clear-sel', false); setStatus(NO_DOC); return; }
  const r = { docId: doc.id, name: doc.name, width: Math.round(doc.width) };
  setRadio('scale', scaleFor(r));
  show('insert', true); enable('insert', anyOn()); show('clear', true); show('clear-sel', true);
  setStatus(text || (anyOn() ? HINT : NONE_ON));
}

// light: 선택만 바뀐 때 — 선택한 부분만 새로 읽음 (같은 문서의 앞선 전체 읽기를 씀)
async function refresh({ light = false } = {}) {
  const my = ++seq;
  try {
    const doc = app.documents.length ? app.activeDocument : null;
    if (!doc) { cur = null; show('insert', false); show('clear', false); show('clear-sel', false); setStatus(NO_DOC); return null; }
    const read = await readDoc(doc, { light: light && cur && cur.read.docId === doc.id ? cur.read : null });
    if (my !== seq) return cur;
    cur = { read };
    replan();
    return cur;
  } catch (e) {
    console.error(e);
    if (my === seq) { cur = null; show('insert', false); show('clear', false); show('clear-sel', false); setStatus(app.documents.length ? READ_FAIL : NO_DOC); }
    return null;
  }
}

// 버튼 동작 하나씩만
const once = fn => async () => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } };

const insert = once(async () => {
  if (!anyOn()) { setStatus(NONE_ON); return; } // F52: 켠 정보가 없으면 아무것도 안 함
  const r = await refresh(); // 넣기 전에는 늘 전체 읽기
  if (!r) return;
  if (!(r.read.selectedIds || []).length) { setStatus(NO_SEL); return; } // 선택 없으면 아무것도 안 함
  if (!r.plan.blocks.length) return;
  const { plan } = r;
  try {
    await insertFontInfo(plan, infoFont(os.platform(), hasFont, true), r.read.docId, { selection: r.read.selectedIds });
    const text = `정보를 넣었어요 · 선택한 레이어 ${plan.sectionCount}개, 글자 스타일 ${plan.styleCount}개${boxes(plan)}`;
    idle(text); // 넣은 뒤 다시 읽지 않음 (F47)
  } catch (e) {
    console.error(FAIL, describeFailure(e)); // 원인은 콘솔에만, 화면에는 FAIL 문구만
    idle();
    // 우리 새 레이어를 대지 밖으로 꺼내지 못한 경우만 대지 문구
    if (app.documents.length) setStatus(e?.artboard || lastFailure()?.artboard ? ARTBOARD_FAIL : FAIL);
  }
});

const clear = once(async () => {
  try {
    const done = await clearFontInfo();
    idle(done ? CLEARED : NOTHING);
  } catch (e) { console.error(e); idle(CLEAR_FAIL); }
});

// 선택 지우기: 선택한 레이어의 카드만 (다 지워지면 전체 지우기와 같이 캔버스도 원래대로)
const clearSel = once(async () => {
  try {
    const r = await clearSelected();
    idle(r.removed < 0 ? NO_SEL : !r.removed ? NOTHING_SEL : r.all ? CLEARED : `선택한 레이어의 정보 ${r.removed}개를 지웠어요`);
  } catch (e) { console.error(e); idle(CLEAR_FAIL); }
});

// 배율: 읽기 전에도 바꿀 수 있게 지금 문서 id로 기억 (넣기 때 다시 읽어도 유지)
const onScale = () => {
  if (quiet) return;
  const v = +getRadio('scale');
  const doc = app.documents.length ? app.activeDocument : null;
  if (!v || !doc) return;
  chosen = { docId: doc.id, scale: v };
  if (cur && cur.read.docId === doc.id && v !== cur.scale) replan();
};
// UXP 라디오 change가 그룹·라디오 어느 쪽에서 오는지 버전마다 달라 둘 다 받음 (같은 값이면 무시)
for (const [id, fn] of [['scale', onScale]]) {
  $(id).addEventListener('change', fn);
  radios(id).forEach(x => x.addEventListener('change', fn));
}
// 넣을 정보 체크 (F52): 바꾸면 기억하고, 읽은 문서가 있으면 계획만 다시 (문서는 다시 읽지 않음)
for (const [k, id] of Object.entries(INC_IDS)) {
  const box = $(id);
  if (!box) continue;
  if (include[k]) box.setAttribute('checked', ''); else box.removeAttribute('checked');
  try { box.checked = include[k]; } catch { /* 속성만으로도 됨 */ }
  box.addEventListener('change', () => {
    include = { ...include, [k]: !!box.checked };
    try { localStorage.setItem(INC_KEY, JSON.stringify(include)); } catch (e) { console.error(e); }
    if (cur) replan(); else idle();
  });
}
// 굵기 설정 (F54): [굵기 설정]으로 표 열고 닫기, 숫자 칸(1~1000 정수, 잘못 넣으면 전 값으로), [기본값으로]
const weightFields = new Map(); // key → sp-textfield
function fillWeights() { for (const [k, f] of weightFields) f.value = String(weights[k]); }
function onWeightsChanged() { saveWeights(); fillWeights(); if (cur) replan(); }
for (const r of WEIGHT_ROWS) {
  const row = document.createElement('div'); row.className = 'wrow';
  const label = document.createElement('span'); label.textContent = r.label;
  const field = document.createElement('sp-textfield'); field.setAttribute('type', 'number');
  field.addEventListener('change', () => { weights = setWeight(weights, r.key, field.value); onWeightsChanged(); });
  row.appendChild(label); row.appendChild(field);
  $('weight-rows').appendChild(row);
  weightFields.set(r.key, field);
}
fillWeights();
// 굵기 설정: 패널이 작아도 잘리지 않게 따로 뜨는 창 (UXP dialog)
$('weights-toggle').addEventListener('click', () => {
  const dlg = $('weights');
  fillWeights();
  try { Promise.resolve(dlg.uxpShowModal({ title: '굵기 설정', resize: 'none', size: { width: 300, height: 330 } })).catch(e => console.error(e)); }
  catch (e) { console.error(e); try { dlg.showModal(); } catch (e2) { console.error(e2); } }
});
$('weights-close').addEventListener('click', () => { try { $('weights').close(); } catch (e) { console.error(e); } });
$('weights-reset').addEventListener('click', () => { weights = { ...DEFAULT_WEIGHTS }; onWeightsChanged(); });
$('insert').addEventListener('click', insert);
$('clear').addEventListener('click', clear);
$('clear-sel').addEventListener('click', clearSel);

entrypoints.setup({ panels: { psdDiffPanel: { show: () => { idle(); } } } });
// 가볍게 (F47): 자동으로 문서를 읽지 않음. 문서를 바꾸거나 열고 닫을 때는 안내만 (읽기 없음).
// 문서는 [정보 넣기]를 누를 때만 읽음
const isDocEvent = (event, desc) => {
  if (event === 'select') return desc?._target?.[0]?._ref === 'document';
  if (event === 'make') return desc?.new?._obj === 'document' || desc?._target?.[0]?._ref === 'document';
  return true;
};
action.addNotificationListener(['select', 'open', 'close', 'make'], (event, desc) => {
  if (busy || !isDocEvent(event, desc)) return;
  idle();
});
idle();
