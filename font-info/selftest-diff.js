// 자체 검사용 순수 함수 (포토샵 API 없이 테스트 가능)
// 스냅샷 = { canvas: { width, height, resolution }, layers: [{ id, name, kind, parentId, index, bounds, ... }] }
// layers는 문서 순서(위→아래, 그룹은 그 바로 뒤에 자식들). kind는 그룹이면 'group'.
import { GROUP_RE } from './fontinfo.js';

// 비교하는 레이어 속성 (index는 우리 그룹을 빼고 다시 셈)
export const FIELDS = ['name', 'kind', 'visible', 'opacity', 'blendMode', 'parentId', 'index', 'bounds', 'boundsNoEffects', 'locked', 'clipped', 'effects', 'isBackground'];

// 맨 위 단계에 있는, 이름이 정확한 우리 폰트 정보 그룹들
export const oursGroups = snap => (snap?.layers || []).filter(l => l.parentId == null && l.kind === 'group' && GROUP_RE.test(l.name || ''));

// 우리 그룹과 그 안의 모든 레이어 id
export function oursIds(snap) {
  const ids = new Set(oursGroups(snap).map(l => l.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of snap?.layers || []) if (l.parentId != null && ids.has(l.parentId) && !ids.has(l.id)) { ids.add(l.id); grew = true; }
  }
  return ids;
}

// 원래 레이어 중 우리 그룹 안으로 들어간 것 (이름 목록)
export function insideOurs(snap, originalIds) {
  const ours = oursIds(snap);
  return (snap?.layers || []).filter(l => ours.has(l.id) && originalIds.has(l.id)).map(l => `${l.id}(${l.name})`);
}

// 배경 레이어는 캔버스를 늘리면 같이 늘어남 → 원래 캔버스로 잘라서 비교
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clampBounds = (b, W, H) => (b ? { left: clamp(b.left, 0, W), top: clamp(b.top, 0, H), right: clamp(b.right, 0, W), bottom: clamp(b.bottom, 0, H) } : b);

// id → 비교용 레코드. ignoreOurs면 우리 그룹을 빼고 형제 순서(index)를 다시 셈
export function normalize(snap, { ignoreOurs = false, backgroundCanvas = null } = {}) {
  const skip = ignoreOurs ? oursIds(snap) : new Set();
  const counter = new Map(), out = new Map();
  for (const l of snap?.layers || []) {
    if (skip.has(l.id)) continue;
    const key = l.parentId ?? 'top';
    const index = counter.get(key) ?? 0;
    counter.set(key, index + 1);
    const rec = { ...l, index };
    if (backgroundCanvas && l.isBackground) {
      rec.bounds = clampBounds(l.bounds, backgroundCanvas.width, backgroundCanvas.height);
      rec.boundsNoEffects = clampBounds(l.boundsNoEffects, backgroundCanvas.width, backgroundCanvas.height);
    }
    out.set(l.id, rec);
  }
  return out;
}

const str = v => (typeof v === 'string' ? v : JSON.stringify(v));
const same = (a, b) => str(a ?? null) === str(b ?? null);
const canvasText = c => `${c?.width}×${c?.height}@${c?.resolution}`;

// 두 스냅샷의 차이 (사람이 읽을 문장 목록). 같으면 []
// options: ignoreOurs(우리 그룹 무시), backgroundCanvas(배경 레이어를 이 크기로 잘라 비교), compareCanvas(캔버스도 비교)
export function diffSnapshots(before, after, { ignoreOurs = false, backgroundCanvas = null, compareCanvas = true } = {}) {
  const diffs = [];
  if (compareCanvas && !same(canvasText(before?.canvas), canvasText(after?.canvas))) diffs.push(`캔버스: ${canvasText(before?.canvas)} → ${canvasText(after?.canvas)}`);
  const a = normalize(before, { ignoreOurs, backgroundCanvas });
  const b = normalize(after, { ignoreOurs, backgroundCanvas });
  for (const [id, x] of a) {
    const y = b.get(id);
    if (!y) { diffs.push(`없어짐: ${id}(${x.name})`); continue; }
    for (const f of FIELDS) if (!same(x[f], y[f])) diffs.push(`${id}(${x.name}) ${f}: ${str(x[f])} → ${str(y[f])}`);
  }
  for (const [id, y] of b) if (!a.has(id)) diffs.push(`새로 생김: ${id}(${y.name})`);
  return diffs;
}

// 앞의 n개만 + 남은 개수
export const firstDiffs = (diffs, n = 5) => (diffs.length > n ? [...diffs.slice(0, n), `외 ${diffs.length - n}개`] : diffs);

// 글자 내용 비교: 줄바꿈(\r, \r\n, \n)은 같은 것으로
export const sameText = (a, b) => String(a ?? '').replace(/\r\n?/g, '\n') === String(b ?? '').replace(/\r\n?/g, '\n');
