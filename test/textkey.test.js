import { describe, it, expect } from 'vitest';
import { toPx, stylesFromTextKey, infoFont, contentRightOf, layerKind, autoLeadingRaw } from '../font-info/textkey.js';
import { formatStyle } from '../font-info/fontinfo.js';

const pt = v => ({ _unit: 'pointsUnit', _value: v });
const pxu = v => ({ _unit: 'pixelsUnit', _value: v });
const rgb = (r, g, b) => ({ _obj: 'RGBColor', red: r, grain: g, blue: b });
const style = (o = {}) => ({
  _obj: 'textStyle', fontPostScriptName: 'Pretendard-Bold', fontName: 'Pretendard', fontStyleName: 'Bold',
  size: pt(16), impliedFontSize: pt(16), autoLeading: false, leading: pt(24), impliedLeading: pt(24), tracking: -50, color: rgb(17, 17, 17), ...o,
});
const range = (from, to, s) => ({ _obj: 'textStyleRange', from, to, textStyle: s });
const para = (from, to, o = {}) => ({ _obj: 'paragraphStyleRange', from, to, paragraphStyle: { _obj: 'paragraphStyle', autoLeadingPercentage: 1.2, ...o } });
// 포토샵 get textKey 결과와 같은 모양
const tk = (text, ranges, o = {}) => ({
  _obj: 'textLayer', textKey: text, textStyleRange: ranges, paragraphStyleRange: [para(0, text.length + 1)],
  transform: { _obj: 'transform', xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 }, ...o,
});
const lookup = ps => ({ 'Pretendard-Bold': { family: 'Pretendard', style: 'Bold' }, 'Pretendard-Regular': { family: 'Pretendard', style: 'Regular' } })[ps] || null;

describe('toPx', () => {
  it('pt는 해상도로 환산, px는 그대로, 숫자는 pt로', () => {
    expect(toPx(pt(16), 72)).toBe(16);
    expect(toPx(pt(16), 144)).toBe(32);
    expect(toPx(pxu(30), 144)).toBe(30);
    expect(toPx(12, 144)).toBe(24);
    expect(toPx(null)).toBe(null);
    expect(toPx({ _unit: 'pointsUnit' })).toBe(null);
  });
});

describe('stylesFromTextKey', () => {
  it('한 구간: raw 값', () => {
    const [r, ...rest] = stylesFromTextKey(tk('제목', [range(0, 3, style())]), { lookup });
    expect(rest).toEqual([]);
    expect(r).toEqual({ fontName: 'Pretendard-Bold', family: 'Pretendard', style: 'Bold', sizePx: 16, leadingPx: 24, autoLeadingPct: 120, tracking: -50, color: { r: 17, g: 17, b: 17 } });
    expect(formatStyle(r, 1).lines).toEqual(['font-size: 16px;', 'font-weight: 700; /* bold */', 'line-height: 1.5;', 'letter-spacing: -0.05em;', 'color: #111111;']);
  });
  it('144dpi: pt × 2 = px', () => {
    const [r] = stylesFromTextKey(tk('a', [range(0, 2, style())]), { resolution: 144, lookup });
    expect(r.sizePx).toBe(32);
    expect(r.leadingPx).toBe(48);
  });
  it('px 단위로 오면 그대로', () => {
    const [r] = stylesFromTextKey(tk('a', [range(0, 2, style({ size: pxu(28), impliedFontSize: pxu(28), leading: pxu(40), impliedLeading: pxu(40) }))]), { resolution: 144 });
    expect(r.sizePx).toBe(28);
    expect(r.leadingPx).toBe(40);
  });
  it('자동 행간: leadingPx null, 문단 비율', () => {
    const t = tk('a', [range(0, 2, style({ autoLeading: true }))]);
    t.paragraphStyleRange = [para(0, 2, { autoLeadingPercentage: 1.45 })];
    const [r] = stylesFromTextKey(t);
    expect(r.leadingPx).toBe(null);
    expect(r.autoLeadingPct).toBeCloseTo(145);
  });
  it('autoLeading 없고 leading도 없으면 자동, autoLeading 없고 leading 있으면 고정', () => {
    const s1 = style(); delete s1.autoLeading; delete s1.leading; delete s1.impliedLeading;
    expect(stylesFromTextKey(tk('a', [range(0, 2, s1)]))[0].leadingPx).toBe(null);
    const s2 = style(); delete s2.autoLeading;
    expect(stylesFromTextKey(tk('a', [range(0, 2, s2)]))[0].leadingPx).toBe(24);
  });
  it('변형된 글자: impliedFontSize 우선, 없으면 transform 배율', () => {
    expect(stylesFromTextKey(tk('a', [range(0, 2, style({ size: pt(16), impliedFontSize: pt(20) }))]))[0].sizePx).toBe(20);
    const s = style(); delete s.impliedFontSize; delete s.impliedLeading;
    const [r] = stylesFromTextKey(tk('a', [range(0, 2, s)], { transform: { xx: 1.5, xy: 0, yx: 0, yy: 1.5, tx: 0, ty: 0 } }));
    expect(r.sizePx).toBe(24);
    expect(r.leadingPx).toBe(36);
  });
  it('여러 구간: 서로 다른 스타일만, 같은 스타일은 한 번', () => {
    const text = '모카 스튜디오 촬영';
    const out = stylesFromTextKey(tk(text, [
      range(0, 2, style()),
      range(2, 3, style()), // 공백 구간: 빠짐
      range(3, 7, style({ fontPostScriptName: 'Pretendard-Regular', fontStyleName: 'Regular', size: pt(14), impliedFontSize: pt(14) })),
      range(7, 10, style()),
    ]), { lookup });
    expect(out.map(r => `${r.style} ${r.sizePx}`)).toEqual(['Bold 16', 'Regular 14']);
  });
  it('공백만 있는 구간은 빠짐 (줄바꿈 포함)', () => {
    const out = stylesFromTextKey(tk('가\r', [range(0, 1, style()), range(1, 2, style({ size: pt(40), impliedFontSize: pt(40) }))]));
    expect(out).toHaveLength(1);
    expect(out[0].sizePx).toBe(16);
  });
  it('빠진 값: baseParentStyle에서, 그래도 없으면 기본값', () => {
    const s = { _obj: 'textStyle', fontPostScriptName: 'Unknown-Font', size: pt(12), baseParentStyle: { _obj: 'textStyle', fontName: 'Myriad Pro', fontStyleName: 'Regular', tracking: 10, color: rgb(255, 0, 0), autoLeading: true } };
    const [r] = stylesFromTextKey(tk('abc', [range(0, 3, s)], { paragraphStyleRange: undefined }));
    expect(r).toEqual({ fontName: 'Unknown-Font', family: 'Myriad Pro', style: 'Regular', sizePx: 12, leadingPx: null, autoLeadingPct: 120, tracking: 10, color: { r: 255, g: 0, b: 0 } });
    const bare = stylesFromTextKey(tk('abc', [range(0, 3, { _obj: 'textStyle', fontPostScriptName: 'X-Bold', size: pt(10) })]))[0];
    expect(bare).toMatchObject({ family: null, style: null, tracking: 0, color: { r: 0, g: 0, b: 0 }, leadingPx: null });
    expect(formatStyle(bare, 1, { withFamily: true }).lines.slice(0, 2)).toEqual(['font-size: 10px;', 'font-weight: 700; /* x bold */']);
  });
  it('크기가 없는 구간은 빠짐, textKey 없으면 []', () => {
    expect(stylesFromTextKey(tk('a', [range(0, 1, { _obj: 'textStyle' })]))).toEqual([]);
    expect(stylesFromTextKey(null)).toEqual([]);
    expect(stylesFromTextKey(tk('  ', [range(0, 2, style())]))).toEqual([]);
  });
  it('회색·소수 색, green 키도 읽음', () => {
    expect(stylesFromTextKey(tk('a', [range(0, 1, style({ color: { _obj: 'grayscale', gray: 100 } }))]))[0].color).toEqual({ r: 0, g: 0, b: 0 });
    expect(stylesFromTextKey(tk('a', [range(0, 1, style({ color: { _obj: 'RGBColor', red: 16.998, green: 17.2, blue: 17 } }))]))[0].color).toEqual({ r: 16.998, g: 17.2, b: 17 });
  });
  it('lookup이 없으면 설명의 fontName/fontStyleName', () => {
    const [r] = stylesFromTextKey(tk('a', [range(0, 1, style({ fontName: 'Noto Sans KR', fontStyleName: 'Medium' }))]));
    expect(r.family).toBe('Noto Sans KR');
    expect(r.style).toBe('Medium');
  });
});

// 포토샵 get textKey 실제 모양: 글자 스타일은 autoLeading(불리언), 비율은 문단 스타일 autoLeadingPercentage(소수).
// 새로 만든 글자 레이어는 문단 자체 값 없이 baseParentStyle에만 값이 있음
describe('자동 행간: 실제 textKey 모양', () => {
  const real = (paraStyle, textStyle = {}) => ({
    _obj: 'textLayer', textKey: '모카 스튜디오',
    textClickPoint: { _obj: 'paint', horizontal: { _unit: 'percentUnit', _value: 5 }, vertical: { _unit: 'percentUnit', _value: 33 } },
    textStyleRange: [{ _obj: 'textStyleRange', from: 0, to: 8, textStyle: {
      _obj: 'textStyle', styleSheetHasParent: true, fontPostScriptName: 'AppleSDGothicNeo-Bold', fontName: 'Apple SD Gothic Neo', fontStyleName: 'Bold',
      size: pt(24), impliedFontSize: pt(24), horizontalScale: 100, verticalScale: 100, tracking: 0, autoLeading: true, color: rgb(51, 51, 51),
      baseParentStyle: { _obj: 'textStyle', fontPostScriptName: 'MyriadPro-Regular', size: pt(12), autoLeading: true, leading: pt(0), tracking: 0 }, ...textStyle } }],
    paragraphStyleRange: [{ _obj: 'paragraphStyleRange', from: 0, to: 8, paragraphStyle: { _obj: 'paragraphStyle', styleSheetHasParent: true, align: { _enum: 'alignmentType', _value: 'left' }, ...paraStyle } }],
    transform: { _obj: 'transform', xx: 1, xy: 0, yx: 0, yy: 1, tx: 0, ty: 0 },
  });
  const base = o => ({ baseParentStyle: { _obj: 'paragraphStyle', autoLeadingPercentage: 1.2, leadingType: { _enum: 'leadingType', _value: 'leadingBelow' }, ...o } });
  it('문단에 값이 없으면 baseParentStyle의 1.2 → 120%, 글자 스타일 leading(0pt)은 무시', () => {
    const [r] = stylesFromTextKey(real(base()));
    expect(r.sizePx).toBe(24);
    expect(r.leadingPx).toBe(null);
    expect(r.autoLeadingPct).toBeCloseTo(120);
    expect(formatStyle(r, 1).lines.join('\n')).not.toContain('line-height');
  });
  it('문단 자체 값이 base보다 먼저 (1.75 → 175%)', () => {
    expect(stylesFromTextKey(real({ autoLeadingPercentage: 1.75, ...base() }))[0].autoLeadingPct).toBeCloseTo(175);
  });
  it('숫자가 아니거나 0이면 120', () => {
    expect(stylesFromTextKey(real({ autoLeadingPercentage: 0 }))[0].autoLeadingPct).toBe(120);
    expect(stylesFromTextKey(real({ autoLeadingPercentage: { _unit: 'percentUnit', _value: 175 } }))[0].autoLeadingPct).toBe(120);
  });
  it('고정 행간: autoLeading false + leading pt', () => {
    const [r] = stylesFromTextKey(real(base(), { autoLeading: false, leading: pt(40), impliedLeading: pt(40) }), { resolution: 144 });
    expect(r.leadingPx).toBe(80);
  });
  it('문단 정렬 → raw.align (F48): 가운데·오른쪽·양쪽만, 왼쪽은 없음(undefined), base 값도', () => {
    expect(stylesFromTextKey(real({ align: { _enum: 'alignmentType', _value: 'center' } }))[0].align).toBe('center');
    expect(stylesFromTextKey(real({ align: { _enum: 'alignmentType', _value: 'justifyAll' } }))[0].align).toBe('justify');
    expect(stylesFromTextKey(real({ align: undefined, baseParentStyle: { align: { _enum: 'alignmentType', _value: 'right' } } }))[0].align).toBe('right');
    expect(stylesFromTextKey(real({}))[0].align).toBeUndefined();
  });
  it('autoLeadingRaw: 문단마다 자체 값·base 값·읽은 %', () => {
    expect(autoLeadingRaw(real(base()))).toEqual([{ from: 0, to: 8, own: null, base: 1.2, leadingType: 'leadingBelow', pct: 120 }]);
    expect(autoLeadingRaw(null)).toEqual([]);
  });
});

describe('infoFont', () => {
  it('맥·윈도 폰트, 없으면 null', () => {
    expect(infoFont('darwin')).toBe('AppleSDGothicNeo-Regular');
    expect(infoFont('win32')).toBe('MalgunGothic');
    expect(infoFont('darwin', () => false)).toBe(null);
    expect(infoFont('darwin', () => true, true)).toBe('AppleSDGothicNeo-Bold');
    expect(infoFont('win32', () => true, true)).toBe('MalgunGothicBold');
    expect(infoFont('darwin', ps => ps !== 'AppleSDGothicNeo-Bold', true)).toBe('AppleSDGothicNeo-Regular');
  });
});

describe('contentRightOf', () => {
  const B = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b });
  it('보이는 레이어 오른쪽 끝 최댓값, 캔버스로 자름, 우리 그룹·배경·숨김·빈 레이어 제외', () => {
    expect(contentRightOf([
      { kind: 'layer', visible: true, bounds: B(0, 0, 700, 100) },
      { kind: 'group', name: '# 메모', visible: true, bounds: B(800, 0, 1000, 100) },
      { kind: 'layer', visible: false, bounds: B(0, 0, 1090, 100) },
      { kind: 'group', name: '# 폰트 정보 (원래 크기 1100×2000)', visible: true, bounds: B(0, 0, 2000, 100) },
      { kind: 'layer', visible: true, background: true, bounds: B(0, 0, 1100, 2000) },
      { kind: 'layer', visible: true, bounds: B(0, 0, 0, 0) },
    ], 1100)).toBe(1000);
    expect(contentRightOf([{ kind: 'layer', visible: true, bounds: B(-50, 0, 1300, 10) }], 1100)).toBe(1100);
    expect(contentRightOf([], 750)).toBe(0);
  });
});

describe('layerKind', () => {
  const K = { TEXT: 'text', GROUP: 'group', PIXEL: 'pixel', ARTBOARD: 'artboard' };
  it('글자 먼저, 그룹, 자식 있는 다른 종류(대지)는 그룹', () => {
    expect(layerKind({ kind: 'text', layers: [{}] }, K)).toBe('text');
    expect(layerKind({ kind: 'group', layers: [] }, K)).toBe('group');
    expect(layerKind({ kind: 'artboard', layers: [{}] }, K)).toBe('group');
    expect(layerKind({ kind: 'artboard', layers: [] }, K)).toBe('layer');
    expect(layerKind({ kind: 'pixel', layers: null }, K)).toBe('layer');
    expect(layerKind({ kind: 'pixel', get layers() { throw new Error('x'); } }, K)).toBe('layer');
  });
});
