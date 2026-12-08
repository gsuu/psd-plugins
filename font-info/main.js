// 패널: 상태·배율·버튼 (카드 형식만, 2026-12-08)
import { readDoc, planOf, defaultScale, hasFont } from './read.js';
import { insertFontInfo, clearFontInfo, FAIL, ARTBOARD_FAIL, describeFailure, lastFailure } from './draw.js';
import { infoFont } from './textkey.js';

const { entrypoints } = require('uxp');
const { app, action } = require('photoshop');
const os = require('os');

const NO_DOC = 'PSD를 먼저 열어 주세요';
const NO_TEXT = '선택한 레이어에 보이는 글자나 테두리가 없어요';
const NO_SEL = 'PSD에서 레이어를 먼저 선택해 주세요'; // 선택한 레이어만 (F42)
// 테두리·모서리 카드 수 (F37): 있을 때만
const boxes = p => (p.boxCount > 0 ? ` · 테두리 ${p.boxCount}개` : '');
const READ_FAIL = '글자 정보를 읽지 못했어요';
const CLEARED = '폰트 정보를 지우고 캔버스를 원래 크기로 돌려놨어요';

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
  cur.plan = planOf(cur.read, s);
  show('clear', cur.read.hasInfo);
  const n = (cur.read.selectedIds || []).length;
  show('insert', true);
  enable('insert', n > 0 && cur.plan.blocks.length > 0);
  if (sticky && sticky.key === selKey(cur.read)) { setStatus(sticky.text); return; }
  sticky = null;
  setStatus(!n ? NO_SEL : cur.plan.blocks.length ? `선택한 레이어 ${n}개 · 글자 스타일 ${cur.plan.styleCount}개${boxes(cur.plan)} · ${s}배 시안으로 적어요` : NO_TEXT);
}

// light: 선택만 바뀐 때 — 선택한 부분만 새로 읽음 (같은 문서의 앞선 전체 읽기를 씀)
async function refresh({ light = false } = {}) {
  const my = ++seq;
  try {
    const doc = app.documents.length ? app.activeDocument : null;
    if (!doc) { cur = null; show('insert', false); show('clear', false); setStatus(NO_DOC); return null; }
    const read = await readDoc(doc, { light: light && cur && cur.read.docId === doc.id ? cur.read : null });
    if (my !== seq) return cur;
    cur = { read };
    replan();
    return cur;
  } catch (e) {
    console.error(e);
    if (my === seq) { cur = null; show('insert', false); show('clear', false); setStatus(app.documents.length ? READ_FAIL : NO_DOC); }
    return null;
  }
}

// 버튼 동작 하나씩만
const once = fn => async () => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } };

const insert = once(async () => {
  const r = await refresh(); // 넣기 전에는 늘 전체 읽기
  if (!r) return;
  if (!(r.read.selectedIds || []).length) { setStatus(NO_SEL); return; } // 선택 없으면 아무것도 안 함
  if (!r.plan.blocks.length) return;
  const { plan } = r;
  try {
    await insertFontInfo(plan, infoFont(os.platform(), hasFont, true), r.read.docId, { selection: r.read.selectedIds });
    const text = `폰트 정보를 넣었어요 · 선택한 레이어 ${plan.sectionCount}개, 스타일 ${plan.styleCount}개${boxes(plan)}`;
    await refresh();
    sticky = cur ? { key: selKey(cur.read), text } : null;
    setStatus(text);
  } catch (e) {
    console.error(FAIL, describeFailure(e)); // 원인은 콘솔에만, 화면에는 FAIL 문구만
    await refresh();
    // 우리 새 레이어를 대지 밖으로 꺼내지 못한 경우만 대지 문구
    if (app.documents.length) setStatus(e?.artboard || lastFailure()?.artboard ? ARTBOARD_FAIL : FAIL);
  }
});

const clear = once(async () => {
  try {
    const done = await clearFontInfo();
    await refresh();
    if (done) { sticky = cur ? { key: selKey(cur.read), text: CLEARED } : null; setStatus(CLEARED); }
  } catch (e) { console.error(e); await refresh(); }
});

const onScale = () => { if (quiet) return; const v = +getRadio('scale'); if (!cur || !v || v === cur.scale) return; chosen = { docId: cur.read.docId, scale: v }; replan(); };
// UXP 라디오 change가 그룹·라디오 어느 쪽에서 오는지 버전마다 달라 둘 다 받음 (같은 값이면 무시)
for (const [id, fn] of [['scale', onScale]]) {
  $(id).addEventListener('change', fn);
  radios(id).forEach(x => x.addEventListener('change', fn));
}
$('insert').addEventListener('click', insert);
$('clear').addEventListener('click', clear);
$('reload').addEventListener('click', () => { refresh(); });

entrypoints.setup({ panels: { psdDiffPanel: { show: () => { refresh(); } } } });
// 문서를 바꾸거나 열고 닫고 새로 만들 때는 전체 읽기. 레이어 선택이 바뀌면 (F42) 선택한 부분만, 300ms 모아서, 넣는 중에는 안 함
const isDocEvent = (event, desc) => {
  if (event === 'select') return desc?._target?.[0]?._ref === 'document';
  if (event === 'make') return desc?.new?._obj === 'document' || desc?._target?.[0]?._ref === 'document';
  return true;
};
const isLayerSelect = (event, desc) => (event === 'select' && desc?._target?.[0]?._ref === 'layer') || event === 'selectNoLayers' || event === 'selectAllLayers';
let selTimer = null;
action.addNotificationListener(['select', 'selectNoLayers', 'selectAllLayers', 'open', 'close', 'make'], (event, desc) => {
  if (busy) return;
  if (isLayerSelect(event, desc)) {
    clearTimeout(selTimer);
    selTimer = setTimeout(() => { if (!busy) refresh({ light: true }); }, 300);
    return;
  }
  if (!isDocEvent(event, desc)) return;
  refresh();
});
refresh();
