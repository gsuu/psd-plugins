import { describe, it, expect } from 'vitest';
import { diffSnapshots, oursIds, oursGroups, insideOurs, firstDiffs, normalize, sameText } from '../font-info/selftest-diff.js';

const B = (left, top, right, bottom) => ({ left, top, right, bottom });
const layer = (id, name, extra = {}) => ({ id, name, kind: 'pixel', visible: true, opacity: 100, blendMode: 'normal', parentId: null, index: 0,
  bounds: B(0, 0, 10, 10), boundsNoEffects: B(0, 0, 10, 10), locked: { allLocked: false }, clipped: false, effects: null, isBackground: false, ...extra });

const original = () => ({
  canvas: { width: 750, height: 2000, resolution: 72 },
  layers: [
    layer(3, '제목', { kind: 'text', index: 0, bounds: B(40, 100, 340, 136), boundsNoEffects: B(40, 100, 340, 136) }),
    layer(2, '상품', { index: 1, bounds: B(40, 300, 700, 900), boundsNoEffects: B(40, 300, 700, 900) }),
    layer(1, '배경', { index: 2, isBackground: true, bounds: B(0, 0, 750, 2000), boundsNoEffects: B(0, 0, 750, 2000) }),
  ],
});

// 그린 뒤: 맨 위에 우리 그룹(항목 그룹 1개 + 레이어 1개), 캔버스 늘어남, 배경 늘어남, 나머지 index +1
const drawn = () => {
  const s = original();
  s.canvas = { width: 1350, height: 2000, resolution: 72 };
  s.layers = [
    layer(10, '# 폰트 정보 (원래 크기 750×2000)', { kind: 'group', index: 0 }),
    layer(11, '상품 영역', { kind: 'group', parentId: 10, index: 0 }),
    layer(12, '설명', { kind: 'text', parentId: 11, index: 0 }),
    ...s.layers.map(l => ({ ...l, index: l.index + 1 })),
  ];
  s.layers[5].bounds = B(0, 0, 1350, 2000);
  s.layers[5].boundsNoEffects = B(0, 0, 1350, 2000);
  return s;
};

describe('diffSnapshots', () => {
  it('같으면 차이 없음', () => {
    expect(diffSnapshots(original(), original())).toEqual([]);
  });
  it('위치·이름·잠금·효과·캔버스 바뀜, 없어짐·새로 생김을 찾음', () => {
    const a = original(), b = original();
    b.canvas.resolution = 144;
    b.layers[0].name = '제목2';
    b.layers[1].bounds = B(41, 300, 701, 900);
    b.layers[1].locked = { allLocked: true };
    b.layers[1].effects = '{"dropShadow":{}}';
    b.layers.pop();
    b.layers.push(layer(99, '새 레이어'));
    const d = diffSnapshots(a, b);
    expect(d).toContain('캔버스: 750×2000@72 → 750×2000@144');
    expect(d).toContain('3(제목) name: 제목 → 제목2');
    expect(d.some(x => x.startsWith('2(상품) bounds:'))).toBe(true);
    expect(d.some(x => x.startsWith('2(상품) locked:'))).toBe(true);
    expect(d.some(x => x.startsWith('2(상품) effects:'))).toBe(true);
    expect(d).toContain('없어짐: 1(배경)');
    expect(d).toContain('새로 생김: 99(새 레이어)');
  });
  it('그룹 밖으로 옮겨지면 parentId 차이', () => {
    const a = original(), b = original();
    a.layers[0].parentId = 2;
    expect(diffSnapshots(a, b).some(x => x.startsWith('3(제목) parentId:'))).toBe(true);
  });
});

describe('우리 그룹 무시', () => {
  it('우리 그룹과 그 안은 빼고, 형제 순서를 다시 셈', () => {
    const d = diffSnapshots(original(), drawn(), { ignoreOurs: true, backgroundCanvas: { width: 750, height: 2000 }, compareCanvas: false });
    expect(d).toEqual([]);
  });
  it('ignoreOurs 없이는 새 레이어와 순서 차이로 잡힘', () => {
    const d = diffSnapshots(original(), drawn(), { backgroundCanvas: { width: 750, height: 2000 }, compareCanvas: false });
    expect(d).toContain('새로 생김: 10(# 폰트 정보 (원래 크기 750×2000))');
    expect(d.some(x => x.startsWith('3(제목) index: 0 → 1'))).toBe(true);
  });
  it('이름이 비슷하거나 맨 위 단계가 아닌 그룹은 우리 그룹이 아님', () => {
    const s = drawn();
    s.layers.push(layer(20, '# 폰트 정보 (원래 크기 750×2000) 복사', { kind: 'group', index: 4 }));
    s.layers.push(layer(21, '# 폰트 정보 (원래 크기 1×1)', { kind: 'group', parentId: 2 }));
    expect(oursGroups(s).map(l => l.id)).toEqual([10]);
    expect([...oursIds(s)].sort()).toEqual([10, 11, 12]);
    const d = diffSnapshots(original(), s, { ignoreOurs: true, backgroundCanvas: { width: 750, height: 2000 }, compareCanvas: false });
    expect(d).toContain('새로 생김: 20(# 폰트 정보 (원래 크기 750×2000) 복사)');
  });
  it('원래 레이어가 우리 그룹 안에 들어가면 찾음', () => {
    const s = drawn();
    s.layers[3].parentId = 11;
    expect(insideOurs(s, new Set([1, 2, 3]))).toEqual(['3(제목)']);
    expect(insideOurs(drawn(), new Set([1, 2, 3]))).toEqual([]);
  });
});

describe('배경 레이어 예외', () => {
  it('배경만 원래 캔버스로 잘라 비교', () => {
    const d = diffSnapshots(original(), drawn(), { ignoreOurs: true, compareCanvas: false });
    expect(d.some(x => x.startsWith('1(배경) bounds:'))).toBe(true);
    const n = normalize(drawn(), { backgroundCanvas: { width: 750, height: 2000 } });
    expect(n.get(1).bounds).toEqual(B(0, 0, 750, 2000));
  });
  it('배경이 아닌 레이어가 늘어나면 그대로 차이', () => {
    const s = drawn();
    s.layers[4].bounds = B(40, 300, 1300, 900);
    const d = diffSnapshots(original(), s, { ignoreOurs: true, backgroundCanvas: { width: 750, height: 2000 }, compareCanvas: false });
    expect(d.some(x => x.startsWith('2(상품) bounds:'))).toBe(true);
  });
});

describe('firstDiffs', () => {
  it('앞 5개 + 남은 개수', () => {
    expect(firstDiffs(['a', 'b'])).toEqual(['a', 'b']);
    expect(firstDiffs(['1', '2', '3', '4', '5', '6', '7'])).toEqual(['1', '2', '3', '4', '5', '외 2개']);
  });
});

describe('sameText', () => {
  it('줄바꿈 종류는 무시, 내용 차이는 잡음', () => {
    expect(sameText('A\rfont-size: 14px;', 'A\nfont-size: 14px;')).toBe(true);
    expect(sameText('A\r\nb', 'A\nb')).toBe(true);
    expect(sameText('A\rb', 'A\nc')).toBe(false);
    expect(sameText(undefined, '')).toBe(true);
  });
});
