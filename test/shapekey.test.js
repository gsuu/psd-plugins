import { describe, it, expect } from 'vitest';
import { boxFromDescriptors, formatBox } from '../font-info/shapekey.js';

const px = v => ({ _unit: 'pixelsUnit', _value: v });
const pt = v => ({ _unit: 'pointsUnit', _value: v });
const rgb = (r, g, b) => ({ _obj: 'RGBColor', red: r, grain: g, blue: b });
const stroke = (o = {}) => ({ AGMStrokeStyleInfo: { _obj: 'strokeStyle', strokeStyleVersion: 2, strokeEnabled: true, fillEnabled: true, strokeStyleLineWidth: px(4),
  strokeStyleContent: { _obj: 'solidColorLayer', color: rgb(229, 229, 229) }, strokestyleopacity: { _unit: 'percentUnit', _value: 100 }, strokeStyleLineDashSet: [], ...o } });
const rrect = (tl, tr, br, bl) => ({ keyOriginType: [{ _obj: 'null', keyOriginType: 2, keyOriginRRectRadii: { _obj: 'radii', unitValueQuadVersion: 1, topLeft: px(tl), topRight: px(tr), bottomRight: px(br), bottomLeft: px(bl) } }] });
const frame = (o = {}) => ({ layerEffects: { _obj: 'layerEffects', masterFXSwitch: true, frameFX: { _obj: 'frameFX', enabled: true, present: true, style: { _enum: 'frameStyle', _value: 'insetFrame' },
  paintType: { _enum: 'frameFill', _value: 'solidColor' }, size: px(4), color: rgb(229, 229, 229), opacity: { _unit: 'percentUnit', _value: 100 }, ...o } } });
const css = (d, scale = 1, res = 72) => formatBox(boxFromDescriptors(d, res), scale)?.lines ?? null;

describe('boxFromDescriptors + formatBox (F37)', () => {
  it('모양 획 + 둥근 모서리, 2배는 절반', () => {
    expect(css({ stroke: stroke(), origin: rrect(24, 24, 24, 24) }, 2)).toEqual(['border: 2px solid #e5e5e5;', 'border-radius: 12px;']);
    expect(css({ stroke: stroke(), origin: rrect(24, 24, 24, 24) }, 1)).toEqual(['border: 4px solid #e5e5e5;', 'border-radius: 24px;']);
  });
  it('모서리가 다르면 왼쪽 위 오른쪽 위 오른쪽 아래 왼쪽 아래, 0은 0', () => {
    expect(css({ origin: rrect(24, 24, 0, 0) }, 2)).toEqual(['border-radius: 12px 12px 0 0;']);
    expect(css({ origin: rrect(8, 0, 4, 2) })).toEqual(['border-radius: 8px 0 4px 2px;']);
  });
  it('모서리가 모두 0이고 획도 없으면 null (카드 없음)', () => {
    expect(boxFromDescriptors({ origin: rrect(0, 0, 0, 0) })).toBeNull();
    expect(boxFromDescriptors({ stroke: stroke({ strokeEnabled: false }) })).toBeNull();
    expect(boxFromDescriptors({})).toBeNull();
  });
  it('획 색: 대문자 hex, 투명도 < 100이면 rgba, 굵기는 폰트처럼 반올림, 점선은 dashed', () => {
    expect(css({ stroke: stroke({ strokeStyleContent: { color: rgb(255, 0, 171) } }) })).toEqual(['border: 4px solid #ff00ab;']);
    expect(css({ stroke: stroke({ strokeStyleOpacity: { _unit: 'percentUnit', _value: 50 } }) })).toEqual(['border: 4px solid rgba(229, 229, 229, 0.5);']);
    expect(css({ stroke: stroke({ strokeStyleLineWidth: px(3) }) }, 2)).toEqual(['border: 1.5px solid #e5e5e5;']);
    expect(css({ stroke: stroke({ strokeStyleLineDashSet: [{ _unit: 'noneUnit', _value: 2 }] }) })).toEqual(['border: 4px dashed #e5e5e5;']);
  });
  it('pt 단위·해상도: 144dpi에서 2pt = 4px', () => {
    expect(css({ stroke: stroke({ strokeStyleLineWidth: pt(2) }) }, 1, 144)).toEqual(['border: 4px solid #e5e5e5;']);
  });
  it('레이어 스타일 획(frameFX): 켜져 있고 단색일 때만, 모양 획이 먼저', () => {
    expect(css({ effects: frame() }, 2)).toEqual(['border: 2px solid #e5e5e5;']);
    expect(boxFromDescriptors({ effects: frame({ enabled: false }) })).toBeNull();
    expect(boxFromDescriptors({ effects: { layerEffects: { masterFXSwitch: false, frameFX: frame().layerEffects.frameFX } } })).toBeNull();
    expect(boxFromDescriptors({ effects: frame({ paintType: { _enum: 'frameFill', _value: 'gradientFill' } }) })).toBeNull();
    expect(css({ effects: { layerEffects: { frameFXMulti: [frame({ enabled: false }).layerEffects.frameFX, frame({ color: rgb(0, 0, 0) }).layerEffects.frameFX] } } })).toEqual(['border: 4px solid #000000;']);
    expect(css({ stroke: stroke({ strokeStyleContent: { color: rgb(1, 2, 3) } }), effects: frame() })).toEqual(['border: 4px solid #010203;']);
  });
  it('키가 없거나 이상하면 null (오류 없음)', () => {
    expect(boxFromDescriptors({ stroke: { _obj: 'error' }, origin: { _obj: 'error' }, effects: { _obj: 'error' } })).toBeNull();
    expect(boxFromDescriptors({ stroke: stroke({ strokeStyleLineWidth: undefined }) })).toBeNull();
    expect(boxFromDescriptors({ stroke: stroke({ strokeStyleContent: {} }) })).toBeNull();
    expect(boxFromDescriptors({ origin: { keyOriginType: [{ keyOriginType: 1 }] } })).toBeNull();
    expect(boxFromDescriptors(null)).toBeNull();
    expect(formatBox(null)).toBeNull();
  });
});
