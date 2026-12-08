import { describe, it, expect } from 'vitest';
import { layerProps, formatLayer, textLines, layerCss, alignOf, cssAngle } from '../font-info/layercss.js';

const px = v => ({ _unit: 'pixelsUnit', _value: v });
const pc = v => ({ _unit: 'percentUnit', _value: v });
const ang = v => ({ _unit: 'angleUnit', _value: v });
const rgb = (r, g, b) => ({ _obj: 'RGBColor', red: r, grain: g, blue: b });
const B = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b });

const drop = (o = {}) => ({ _obj: 'dropShadow', enabled: true, present: true, mode: { _enum: 'blendMode', _value: 'multiply' }, color: rgb(0, 0, 0), opacity: pc(40),
  useGlobalAngle: false, localLightingAngle: ang(90), distance: px(8), chokeMatte: pc(0), blur: px(16), ...o });
const inner = (o = {}) => ({ ...drop(o), _obj: 'innerShadow' });
const fx = (o = {}) => ({ layerEffects: { _obj: 'layerEffects', masterFXSwitch: true, ...o } });
const solidAdj = (c, o = {}) => ({ adjustment: [{ _obj: 'solidColorLayer', color: c, ...o }] });
const stop = (c, loc) => ({ _obj: 'colorStop', color: c, type: { _enum: 'colorStopType', _value: 'userStop' }, location: loc, midpoint: 50 });
const tstop = (op, loc) => ({ _obj: 'transferSpec', opacity: pc(op), location: loc, midpoint: 50 });
const grad = (o = {}) => ({ _obj: 'gradientClassEvent', gradientForm: { _enum: 'gradientForm', _value: 'customStops' }, interfaceIconFrameDimmed: 4096,
  colors: [stop(rgb(255, 0, 0), 0), stop(rgb(0, 0, 255), 4096)], transparency: [tstop(100, 0), tstop(100, 4096)], ...o });
const gradAdj = (o = {}) => ({ adjustment: [{ _obj: 'gradientLayer', angle: ang(-90), type: { _enum: 'gradientType', _value: 'linear' }, gradient: grad(), ...o }] });

// kind, 읽은 값, 상자, 배율 → CSS 줄
const css = (kind, d, { bounds = B(0, 0, 300, 160), scale = 2, box = null, resolution = 72 } = {}) => layerCss({ kind, descriptors: d, bounds, scale, box, resolution }).lines;

describe('cssAngle: 포토샵 각도(반시계, 0 = 왼→오) → CSS(시계, 0deg = 위로)', () => {
  it('css = 90 − ps, 0~360으로, reverse면 +180', () => {
    expect(cssAngle(90)).toBe(0);
    expect(cssAngle(0)).toBe(90);
    expect(cssAngle(-90)).toBe(180);
    expect(cssAngle(180)).toBe(270);
    expect(cssAngle(45)).toBe(45);
    expect(cssAngle(90, true)).toBe(180);
  });
});

describe('모양 레이어 (F48)', () => {
  it('width·height(÷배율) + 단색 채우기 → background-color, 소문자 hex', () => {
    expect(css('shape', solidAdj(rgb(240, 140, 40)))).toEqual(['width: 150px;', 'height: 80px;', 'background-color: #f08c28;']);
    expect(css('shape', solidAdj(rgb(240, 140, 40)), { scale: 1 })).toEqual(['width: 300px;', 'height: 160px;', 'background-color: #f08c28;']);
  });
  it('채우기 불투명도 < 100 → rgba 배경, opacity 줄은 레이어 불투명도만 (두 번 곱하지 않음)', () => {
    expect(css('shape', { ...solidAdj(rgb(0, 0, 0)), fillOpacity: 50 })).toEqual(['width: 150px;', 'height: 80px;', 'background-color: rgba(0, 0, 0, 0.5);']);
    expect(css('shape', { ...solidAdj(rgb(0, 0, 0)), fillOpacity: 50, opacity: 80 })).toContain('opacity: 0.8;');
  });
  it('그라디언트 채우기 → linear-gradient(각도, 색 %, …), 각도 변환', () => {
    expect(css('shape', gradAdj())).toContain('background: linear-gradient(180deg, #ff0000 0%, #0000ff 100%);');
    expect(css('shape', gradAdj({ angle: ang(0) }))).toContain('background: linear-gradient(90deg, #ff0000 0%, #0000ff 100%);');
    expect(css('shape', gradAdj({ angle: ang(90), reverse: true }))).toContain('background: linear-gradient(180deg, #ff0000 0%, #0000ff 100%);');
  });
  it('그라디언트: 중간 위치, 투명도(보간), 채우기 불투명도 곱함, 방사형', () => {
    const g = grad({ colors: [stop(rgb(0, 0, 0), 0), stop(rgb(255, 255, 255), 1024), stop(rgb(255, 0, 0), 4096)], transparency: [tstop(100, 0), tstop(0, 4096)] });
    expect(css('shape', gradAdj({ gradient: g }))).toContain('background: linear-gradient(180deg, #000000 0%, rgba(255, 255, 255, 0.75) 25%, rgba(255, 0, 0, 0) 100%);');
    expect(css('shape', { ...gradAdj(), fillOpacity: 50 })).toContain('background: linear-gradient(180deg, rgba(255, 0, 0, 0.5) 0%, rgba(0, 0, 255, 0.5) 100%);');
    expect(css('shape', gradAdj({ type: { _enum: 'gradientType', _value: 'radial' } }))).toContain('background: radial-gradient(circle, #ff0000 0%, #0000ff 100%);');
  });
  it('표준 CSS가 없는 그라디언트(각도형 등)는 주석, 색을 못 읽으면 배경 줄 없음', () => {
    expect(css('shape', gradAdj({ type: { _enum: 'gradientType', _value: 'diamond' } }))).toContain('/* 그라디언트 diamond — 표준 css 없음 */');
    expect(css('shape', gradAdj({ gradient: grad({ colors: [{ location: 0 }, stop(rgb(0, 0, 0), 4096)] }) }))).toEqual(['width: 150px;', 'height: 80px;']);
  });
  it('색상 오버레이가 배경색을 덮음 (불투명도 < 100이면 채우기 색과 섞음), 그라디언트 오버레이도', () => {
    const ov = (o = {}) => fx({ solidFill: { _obj: 'solidFill', enabled: true, present: true, color: rgb(0, 0, 255), opacity: pc(100), ...o } });
    expect(css('shape', { ...solidAdj(rgb(255, 0, 0)), effects: ov() })).toContain('background-color: #0000ff;');
    expect(css('shape', { ...solidAdj(rgb(255, 0, 0)), effects: ov({ opacity: pc(50) }) })).toContain('background-color: #800080;');
    expect(css('shape', { ...solidAdj(rgb(255, 0, 0)), effects: ov({ enabled: false }) })).toContain('background-color: #ff0000;');
    const go = fx({ gradientFill: { _obj: 'gradientFill', enabled: true, present: true, angle: ang(90), type: { _enum: 'gradientType', _value: 'linear' }, gradient: grad(), opacity: pc(100) } });
    expect(css('shape', { ...solidAdj(rgb(255, 0, 0)), effects: go })).toContain('background: linear-gradient(0deg, #ff0000 0%, #0000ff 100%);');
  });
  it('border·border-radius(F37) 다음 box-shadow, opacity, mix-blend-mode 순서', () => {
    const box = { border: { widthPx: 4, color: { r: 229, g: 229, b: 229 }, opacity: 100, dashed: false }, radii: [24, 24, 24, 24] };
    expect(css('shape', { ...solidAdj(rgb(255, 255, 255)), effects: fx({ dropShadow: drop() }), opacity: 50, mode: 'multiply' }, { box })).toEqual([
      'width: 150px;', 'height: 80px;', 'background-color: #ffffff;', 'border: 2px solid #e5e5e5;', 'border-radius: 12px;',
      'box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);', 'opacity: 0.5;', 'mix-blend-mode: multiply;']);
  });
});

describe('그림자 (box-shadow / text-shadow)', () => {
  it('오프셋 = 각도·거리 (빛 반대쪽), blur = 크기, spread = 경계 감소 % × 크기', () => {
    expect(css('pixel', { effects: fx({ dropShadow: drop({ localLightingAngle: ang(120), distance: px(10), blur: px(10), opacity: pc(75) }) }) }, { scale: 1 }))
      .toContain('box-shadow: 5px 8.7px 10px rgba(0, 0, 0, 0.75);');
    expect(css('pixel', { effects: fx({ dropShadow: drop({ chokeMatte: pc(50), opacity: pc(100) }) }) })).toContain('box-shadow: 0 4px 8px 4px #000000;');
  });
  it('전체 조명 각도: useGlobalAngle이면 문서 globalAngle, 없으면 자기 각도', () => {
    const d = fx({ dropShadow: drop({ useGlobalAngle: true, localLightingAngle: ang(90) }) });
    expect(css('pixel', { effects: d, globalAngle: 180 }, { scale: 1 })).toContain('box-shadow: 8px 0 16px rgba(0, 0, 0, 0.4);');
    expect(css('pixel', { effects: d, globalAngle: { _obj: 'globalAngle', globalLightingAngle: ang(180) } }, { scale: 1 })).toContain('box-shadow: 8px 0 16px rgba(0, 0, 0, 0.4);');
    expect(css('pixel', { effects: d, globalAngle: { globalAngle: ang(180) } }, { scale: 1 })).toContain('box-shadow: 8px 0 16px rgba(0, 0, 0, 0.4);');
    expect(css('pixel', { effects: d, globalAngle: { globalAngle: { _obj: 'globalAngle', globalLightingAngle: ang(180) } } }, { scale: 1 })).toContain('box-shadow: 8px 0 16px rgba(0, 0, 0, 0.4);');
    expect(css('pixel', { effects: d, globalAngle: { _obj: 'error' } }, { scale: 1 })).toContain('box-shadow: 0 8px 16px rgba(0, 0, 0, 0.4);');
    expect(css('pixel', { effects: d }, { scale: 1 })).toContain('box-shadow: 0 8px 16px rgba(0, 0, 0, 0.4);');
  });
  it('안쪽 그림자는 inset, 여러 개는 쉼표로 (드롭 먼저), Multi 목록이 있으면 그것만', () => {
    expect(css('shape', { effects: fx({ dropShadow: drop(), innerShadow: inner({ color: rgb(255, 255, 255), opacity: pc(100) }) }) }))
      .toContain('box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4), inset 0 4px 8px #ffffff;');
    expect(css('shape', { effects: fx({ dropShadow: drop(), dropShadowMulti: [drop(), drop({ distance: px(0), enabled: false }), drop({ distance: px(2) })] }) }))
      .toContain('box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4), 0 1px 8px rgba(0, 0, 0, 0.4);');
  });
  it('효과 전체 끔(masterFXSwitch false)·꺼진 효과·색 없음 → 줄 없음', () => {
    expect(css('pixel', { effects: fx({ masterFXSwitch: false, dropShadow: drop() }) })).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('pixel', { effects: fx({ dropShadow: drop({ present: false }) }) })).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('pixel', { effects: fx({ dropShadow: drop({ color: undefined }) }) })).toEqual(['width: 150px;', 'height: 80px;']);
  });
});

describe('픽셀(이미지) 레이어', () => {
  it('배경 없음: width·height·border(획 효과)·box-shadow·opacity(레이어 × 채우기)·mix-blend-mode', () => {
    const box = { border: { widthPx: 4, color: { r: 0, g: 0, b: 0 }, opacity: 100, dashed: false }, radii: null };
    expect(css('pixel', { ...solidAdj(rgb(1, 2, 3)), effects: fx({ dropShadow: drop() }), opacity: 80, fillOpacity: 50, mode: { _enum: 'blendMode', _value: 'screen' } }, { box }))
      .toEqual(['width: 150px;', 'height: 80px;', 'border: 2px solid #000000;', 'box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);', 'opacity: 0.4;', 'mix-blend-mode: screen;']);
  });
});

describe('opacity·mix-blend-mode', () => {
  it('opacity 1이면 줄 없음, 소수 둘째 자리, 퍼센트 객체도 받음', () => {
    expect(css('pixel', { opacity: 100, fillOpacity: 100 })).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('pixel', { opacity: pc(33) })).toContain('opacity: 0.33;');
    expect(css('pixel', { opacity: 99.9 })).toEqual(['width: 150px;', 'height: 80px;']);
  });
  it('normal·passThrough는 없음, CSS 이름으로(케밥), 표준 css가 없는 모드는 주석', () => {
    expect(css('pixel', { mode: 'normal' })).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('pixel', { mode: 'passThrough' })).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('pixel', { mode: 'colorDodge' })).toContain('mix-blend-mode: color-dodge;');
    expect(css('pixel', { mode: 'softLight' })).toContain('mix-blend-mode: soft-light;');
    expect(css('pixel', { mode: 'HARDLIGHT' })).toContain('mix-blend-mode: hard-light;');
    expect(css('pixel', { mode: 'linearBurn' })).toContain('/* 혼합 모드 linearburn — 표준 css 없음 */');
  });
});

describe('키가 없거나 이상하면 그 속성만 없음 (오류 없음)', () => {
  it('빈 값, 오류 결과, null', () => {
    expect(css('shape', {})).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('shape', { effects: { _obj: 'error' }, adjustment: { _obj: 'error' }, opacity: 'x', mode: null })).toEqual(['width: 150px;', 'height: 80px;']);
    expect(css('shape', null, { bounds: null })).toEqual([]);
    expect(css('shape', {}, { bounds: B(0, 0, 0, 10) })).toEqual([]);
    expect(layerProps(undefined)).toMatchObject({ shadows: [], fill: null, overlay: null, textStroke: null });
  });
  it('상자 없이 box만 있으면 F37 줄만 (예전 박스와 같음)', () => {
    const box = { border: null, radii: [24, 24, 0, 0] };
    expect(formatLayer('shape', null, { bounds: null, scale: 2, box }).lines).toEqual(['border-radius: 12px 12px 0 0;']);
  });
});

describe('글자 레이어 추가 줄 (F48·F49)', () => {
  const tl = (d, align = null, scale = 2) => textLines(layerProps(d), { align, scale });
  it('text-align: 가운데·오른쪽·양쪽만 (왼쪽은 없음)', () => {
    expect(tl({}, 'center')).toEqual(['text-align: center;']);
    expect(tl({}, 'right')).toEqual(['text-align: right;']);
    expect(tl({}, 'justify')).toEqual(['text-align: justify;']);
    expect(tl({}, 'left')).toEqual([]);
    expect(tl({}, null)).toEqual([]);
  });
  it('alignOf: 포토샵 정렬 이름 → css (justifyAll 등은 justify, left는 null)', () => {
    expect(['left', 'center', 'right', 'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyAll', undefined, 'x'].map(alignOf))
      .toEqual([null, 'center', 'right', 'justify', 'justify', 'justify', 'justify', null, null]);
    expect(alignOf({ _enum: 'alignmentType', _value: 'center' })).toBe('center');
  });
  it('text-shadow (드롭 섀도만, spread 없음), 글자 획은 표준 css가 없어 주석 (F49), opacity = 레이어 × 채우기', () => {
    const d = { effects: fx({ dropShadow: drop({ chokeMatte: pc(50) }), innerShadow: inner(),
      frameFX: { _obj: 'frameFX', enabled: true, present: true, paintType: { _enum: 'frameFill', _value: 'solidColor' }, size: px(4), color: rgb(0, 0, 0), opacity: pc(100) } }),
      opacity: 50, fillOpacity: 80 };
    expect(tl(d, 'center')).toEqual(['text-align: center;', 'text-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);', '/* 글자 테두리 2px #000000 — 표준 css 없음 */', 'opacity: 0.4;']);
  });
  it('벤더 접두어 없음 (-webkit- 등)', () => {
    const d = { effects: fx({ frameFX: { enabled: true, size: px(2), color: rgb(1, 1, 1) } }) };
    expect(tl(d).join('\n')).not.toMatch(/-webkit-|-moz-|-ms-/);
  });
  it('효과 없으면 줄 없음', () => {
    expect(tl(undefined)).toEqual([]);
    expect(textLines(null, { align: 'center', scale: 1 })).toEqual(['text-align: center;']);
  });
});
