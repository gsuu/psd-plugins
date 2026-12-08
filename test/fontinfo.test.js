import { describe, it, expect } from 'vitest';
import { layerProps } from '../css-note/layercss.js';
import { WEIGHT_ROWS, DEFAULT_WEIGHTS, cleanWeights, setWeight, lineCategory, formatStyle, weightOf, sectionsOf, sectionsOfSelection, subGroupName, subGroupId, planFontInfo, GROUP_RE, groupName, originalSize, isInfoGroup, designRightOf, occupiedOf, CARD_TEXT_COLOR } from '../css-note/fontinfo.js';

const raw = (o = {}) => ({ fontName: 'Pretendard-Bold', family: 'Pretendard', style: 'Bold', sizePx: 16, leadingPx: 24, autoLeadingPct: 120, tracking: -31.25, color: { r: 17, g: 17, b: 17 }, ...o });
const B = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b });
const T = (id, bounds, styles = [raw()], extra = {}) => ({ id, name: 't' + id, kind: 'text', visible: true, bounds, styles, ...extra });
const G = (id, name, children, bounds = B(0, 0, 100, 100), extra = {}) => ({ id, name, kind: 'group', visible: true, bounds, children, ...extra });

// 카드 글자 = CSS (F32): font-size / font-weight / line-height / letter-spacing(0이면 없음) / color (F38)
describe('formatStyle', () => {
  const sr = (o = {}) => raw({ style: 'SemiBold', sizePx: 56, leadingPx: 80, tracking: -50, ...o });
  const css = (o, sc = 1, opt) => formatStyle(raw(o), sc, opt).lines;
  it('다섯 줄 (마지막 color), 2배는 절반, 비율은 그대로, text는 \n으로 이음', () => {
    expect(formatStyle(sr(), 2).lines).toEqual(['font-size: 28px;', 'font-weight: 600; /* semibold */', 'line-height: 1.43;', 'letter-spacing: -0.05em;', 'color: #111111;']);
    expect(formatStyle(sr(), 1).lines).toEqual(['font-size: 56px;', 'font-weight: 600; /* semibold */', 'line-height: 1.43;', 'letter-spacing: -0.05em;', 'color: #111111;']);
    expect(formatStyle(sr(), 2).text).toBe(formatStyle(sr(), 2).lines.join('\n'));
    expect(formatStyle(sr(), 2).key).toBe(formatStyle(sr(), 2).text);
  });
  it('숫자: 소수 첫째 자리, 끝의 .0 없앰, 대칭 반올림', () => {
    expect(css({ sizePx: 16.5 })).toContain('font-size: 16.5px;');
    expect(css({ sizePx: 16.04 })).toContain('font-size: 16px;');
    expect(css({ sizePx: 16.25 })).toContain('font-size: 16.3px;');
    expect(css({ leadingPx: -16.25, sizePx: 16 })).toContain('line-height: -1.02;');
  });
  it('행간 비율: 소수 둘째 자리, 끝 0 없앰', () => {
    expect(css({ sizePx: 20, leadingPx: 29 })).toContain('line-height: 1.45;');
    expect(css({ sizePx: 20, leadingPx: 30 })).toContain('line-height: 1.5;');
    expect(css({ sizePx: 20, leadingPx: 20 })).toContain('line-height: 1;');
  });
  it('자동 행간이면 line-height 줄을 안 씀 (f36)', () => {
    expect(formatStyle(sr({ leadingPx: null, autoLeadingPct: 175 }), 2).lines).toEqual(['font-size: 28px;', 'font-weight: 600; /* semibold */', 'letter-spacing: -0.05em;', 'color: #111111;']);
    expect(css({ sizePx: 15.5, leadingPx: null }).join('\n')).not.toContain('line-height');
  });
  it('자간 em: tracking/1000, 셋째 자리, 배율과 무관', () => {
    expect(css({ tracking: -25 })).toContain('letter-spacing: -0.025em;');
    expect(css({ tracking: -25 }, 2)).toContain('letter-spacing: -0.025em;');
    expect(css({ tracking: 12.5 })).toContain('letter-spacing: 0.013em;');
  });
  it('자간이 0(반올림해서 0 포함)이면 letter-spacing 줄을 안 씀 (f31)', () => {
    expect(css({ tracking: 0, leadingPx: null })).toEqual(['font-size: 16px;', 'font-weight: 700; /* bold */', 'color: #111111;']);
    expect(css({ tracking: -0.2 })).toHaveLength(4);
    const r = raw(); delete r.tracking;
    expect(formatStyle(r, 1).lines).toHaveLength(4);
    expect(formatStyle(r, 1).key).not.toBe(formatStyle(raw({ tracking: -50 }), 1).key);
  });
  it('굵기 숫자 매핑, 모르면 이름 그대로', () => {
    const cases = { Thin: 100, ExtraLight: 200, 'Ultra-Light': 200, Light: 300, Regular: 400, Normal: 400, Book: 400, Medium: 500, 'Semi Bold': 600, DemiBold: 600, Bold: 700, 'Extra Bold': 800, UltraBold: 800, Heavy: 800, Black: 900, 'Bold Italic': 700, Italic: 400, bold: 700 };
    for (const [k, v] of Object.entries(cases)) expect(weightOf(k), k).toBe(v);
    expect(weightOf('Condensed')).toBeNull();
    expect(css({ style: 'Condensed' })[1]).toBe('font-weight: condensed;');
    expect(css({ style: 'Condensed' }, 1, { withFamily: true })[1]).toBe('font-weight: condensed; /* pretendard condensed */');
  });
  it('스타일 이름을 못 찾으면 PostScript 이름 뒤쪽 (F13), \'-\'가 없으면 그대로', () => {
    expect(formatStyle(sr({ family: null, style: null, fontName: 'Pretendard-Medium' }), 1).lines[1]).toBe('font-weight: 500; /* medium */');
    expect(css({ family: null, style: null, fontName: 'MalgunGothic' })[1]).toBe('font-weight: malgungothic;');
  });
  it('color: 마지막 줄, #rrggbb 대문자, 0~255로 반올림, 못 읽으면 줄 없음, 색이 다르면 key도 다름 (f38)', () => {
    expect(css({ color: { r: 255, g: 0, b: 171 } }).at(-1)).toBe('color: #ff00ab;');
    expect(css({ color: { r: 51, g: 51, b: 51 } }).at(-1)).toBe('color: #333333;');
    expect(css({ color: { r: 300, g: -5, b: 9.6 } }).at(-1)).toBe('color: #ff000a;');
    expect(css({ color: null }).join('\n')).not.toContain('color:');
    expect(css({ color: { r: 1 } }).join('\n')).not.toContain('color:');
    expect(formatStyle(sr({ color: { r: 255, g: 0, b: 0 } }), 1).key).not.toBe(formatStyle(sr(), 1).key);
  });
  it('withFamily면 굵기 주석에 패밀리 (F21), key도 달라짐', () => {
    expect(css({}, 1, { withFamily: true })[1]).toBe('font-weight: 700; /* pretendard bold */');
    expect(formatStyle(raw({ family: 'Noto Sans KR' }), 1, { withFamily: true }).key).not.toBe(formatStyle(raw({ family: 'X' }), 1, { withFamily: true }).key);
    expect(formatStyle(raw(), 1).key).not.toBe(formatStyle(raw({ sizePx: 15 }), 1).key);
  });
});

describe('그룹 이름', () => {
  it('이름은 늘 "# 폰트 정보" (F46, 원래 크기는 XMP에), 예전 이름의 원래 크기는 읽음', () => {
    expect(groupName()).toBe('# 폰트 정보');
    expect(groupName(1000, 2400, true)).toBe('# 폰트 정보');
    expect(originalSize('# 폰트 정보 (원래 크기 1000×2400)')).toEqual({ width: 1000, height: 2400 });
    expect(GROUP_RE.test('# 폰트 정보 (원래 크기 1000×2400)')).toBe(true);
    expect(GROUP_RE.test(groupName())).toBe(true);
  });
  it('엄격 일치', () => {
    for (const n of ['# 폰트 정보 (원래 크기 1000×2400) ', ' # 폰트 정보 (원래 크기 1000×2400)', '# 폰트 정보 (원래 크기 1000x2400)', '# 폰트 정보 (원래 크기 1000×2400) 복사', '# 폰트 정보', '# 폰트 정보 (원래 크기 ×2400)', '# 폰트 정보 (원래 크기 -1×2400)', '']) {
      expect(originalSize(n), n).toBeNull();
    }
    expect(originalSize(null)).toBeNull();
  });
  it('isInfoGroup은 그룹이고 이름이 맞을 때만', () => {
    const n = groupName();
    expect(isInfoGroup({ name: n, kind: 'group' })).toBe(true);
    expect(isInfoGroup({ name: n, kind: 'text' })).toBe(false);
    expect(isInfoGroup({ name: '# 폰트 정보 (원래 크기 10×20)', kind: 'group' })).toBe(true); // 예전 이름 (F45까지)
    expect(isInfoGroup({ name: '# 폰트 정보 복사', kind: 'group' })).toBe(false);
  });
});

describe('sectionsOf', () => {
  it('맨 위 그룹마다 구역, 위→아래 순서 유지', () => {
    const tree = [
      G(1, '히어로', [T(10, B(0, 0, 50, 20))], B(0, 0, 800, 300)),
      G(2, '본문', [T(20, B(0, 300, 50, 320)), T(21, B(0, 330, 50, 350))], B(0, 300, 800, 900)),
    ];
    const s = sectionsOf(tree);
    expect(s.map(x => x.name)).toEqual(['히어로', '본문']);
    expect(s[1].texts.map(t => t.id)).toEqual([20, 21]);
    expect(s[0].rect).toEqual(B(0, 0, 800, 300));
    expect(s[0].texts[0]).toEqual({ id: 10, name: 't10', contents: 't10', rect: B(0, 0, 50, 20), styles: [raw()] });
    expect(sectionsOf([G(1, 'A', [T(10, B(0, 0, 5, 5), [raw()], { contents: '안녕\r하세요' })])])[0].texts[0].contents).toBe('안녕\r하세요');
  });
  it('안쪽 중첩 그룹의 글자도 구역에 포함', () => {
    const tree = [G(1, 'A', [G(2, '안', [T(10, B(0, 0, 5, 5))])])];
    expect(sectionsOf(tree)[0].texts.map(t => t.id)).toEqual([10]);
  });
  it('맨 위가 그룹 하나로 감싸면 그 안쪽 그룹들이 구역', () => {
    const tree = [G(1, '전체', [G(2, '상단', [T(10, B(0, 0, 5, 5))]), G(3, '하단', [T(11, B(0, 50, 5, 55))])])];
    expect(sectionsOf(tree).map(x => x.name)).toEqual(['상단', '하단']);
  });
  it('감싼 그룹 안의 바깥 글자는 기타', () => {
    const tree = [G(1, '전체', [G(2, '상단', [T(10, B(0, 0, 5, 5))]), T(11, B(0, 50, 5, 55))])];
    const s = sectionsOf(tree);
    expect(s.map(x => x.name)).toEqual(['상단', '기타']);
    expect(s[1].texts.map(t => t.id)).toEqual([11]);
  });
  it('그룹 밖 맨 위 글자는 기타 (rect는 글자들의 합)', () => {
    const tree = [G(1, 'A', [T(10, B(0, 0, 5, 5))]), T(11, B(0, 100, 50, 120)), T(12, B(10, 130, 70, 150))];
    const s = sectionsOf(tree);
    expect(s.map(x => x.name)).toEqual(['A', '기타']);
    expect(s[1].rect).toEqual(B(0, 100, 70, 150));
  });
  it('그룹이 둘 이상이면 감싼 규칙 적용 안 함', () => {
    const tree = [G(1, 'A', [G(2, 'a', [T(10, B(0, 0, 5, 5))])]), G(3, 'B', [T(11, B(0, 0, 5, 5))])];
    expect(sectionsOf(tree).map(x => x.name)).toEqual(['A', 'B']);
  });
  it('감싼 그룹이 메모 그룹이면 감싸기로 보지 않는다', () => {
    const tree = [G(1, '# 메모', [G(2, 'x', [T(10, B(0, 0, 5, 5))])])];
    expect(sectionsOf(tree)).toEqual([]);
  });
  it('메모 그룹(#, 퍼블, 메모, 시스템폰트) 제외, 안쪽 메모 그룹도 제외', () => {
    const tree = [
      G(1, '# 메모', [T(10, B(0, 0, 5, 5))]), G(2, '퍼블 가이드', [T(11, B(0, 0, 5, 5))]),
      G(3, '시스템 폰트', [T(12, B(0, 0, 5, 5))]), G(4, '본문', [T(13, B(0, 0, 5, 5)), G(5, '메모', [T(14, B(0, 0, 5, 5))])]),
      G(6, groupName(100, 200), [T(15, B(0, 0, 5, 5))]),
    ];
    const s = sectionsOf(tree);
    expect(s.map(x => x.name)).toEqual(['본문']);
    expect(s[0].texts.map(t => t.id)).toEqual([13]);
  });
  it('숨김 그룹·숨김 글자 제외', () => {
    const tree = [
      G(1, '숨김', [T(10, B(0, 0, 5, 5))], B(0, 0, 9, 9), { visible: false }),
      G(2, '보임', [T(11, B(0, 0, 5, 5)), T(12, B(0, 0, 5, 5), [raw()], { visible: false })]),
      T(13, B(0, 0, 5, 5), [raw()], { visible: false }),
    ];
    const s = sectionsOf(tree);
    expect(s.map(x => x.name)).toEqual(['보임']);
    expect(s[0].texts.map(t => t.id)).toEqual([11]);
  });
  it('글자 없는 구역은 뺀다, 일반 레이어는 무시', () => {
    const tree = [G(1, '그림만', [{ id: 9, name: 'img', kind: 'layer', visible: true, bounds: B(0, 0, 9, 9) }]), G(2, '글', [T(10, B(0, 0, 5, 5))])];
    expect(sectionsOf(tree).map(x => x.name)).toEqual(['글']);
  });
  it('감싼 그룹 판단: 우리 정보 그룹·배경 같은 일반 레이어는 무시', () => {
    const wrap = G(1, '전체', [G(2, '상단', [T(10, B(0, 0, 5, 5))]), G(3, '하단', [T(11, B(0, 50, 5, 55))])]);
    const bg = { id: 9, name: 'Background', kind: 'layer', visible: true, bounds: B(0, 0, 9, 9) };
    const info = G(8, groupName(100, 200), [T(12, B(0, 0, 5, 5))]);
    expect(sectionsOf([wrap, bg, info]).map(x => x.name)).toEqual(['상단', '하단']);
  });
  it('감싼 그룹이 숨김이면 감싸기로 보지 않는다', () => {
    const wrap = G(1, '전체', [G(2, '상단', [T(10, B(0, 0, 5, 5))])], B(0, 0, 9, 9), { visible: false });
    expect(sectionsOf([wrap])).toEqual([]);
  });
  it('글자 레이어도 하나뿐이면 감싼 그룹으로 보지 않음', () => {
    expect(sectionsOf([T(1, B(0, 0, 5, 5))]).map(x => x.name)).toEqual(['기타']);
  });
});

// 카드 계획 (2026-12-08부터 카드 형식만). 2배·750 시안 기준: size 28, k 2, lineHeight 42, pad 32, 열 830, gutter 790, 간격 48
describe('카드 계획', () => {
  const sr = (o = {}) => raw({ style: 'SemiBold', sizePx: 56, leadingPx: 80, tracking: -50, ...o });
  const other = sr({ style: 'Bold', sizePx: 32, leadingPx: 48 });
  const tx = (id, rect, contents, styles = [sr()]) => ({ id, name: 'n' + id, contents, rect, styles });
  const sec = (name, top, texts) => ({ name, rect: B(0, top, 750, top + 100), texts });
  const base = { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 2 };
  const overlap = (a, b, g = 0) => a.x < b.x + b.width + g && a.x + a.width + g > b.x && a.y < b.y + b.height + g && a.y + a.height + g > b.y;
  const ids = p => p.blocks.flatMap(b => b.parts.flatMap(q => q.layerIds)).sort((a, b) => a - b);
  const STYLE = ['font-size: 28px;', 'font-weight: 600; /* semibold */', 'line-height: 1.43;', 'letter-spacing: -0.05em;', 'color: #111111;'];
  const BOLD16 = ['font-size: 16px;', 'font-weight: 700; /* bold */', 'line-height: 1.5;', 'letter-spacing: -0.05em;', 'color: #111111;'];
  const wide = ls => Math.max(...ls.map(l => [...l].reduce((w, ch) => w + (ch.charCodeAt(0) < 0x2e80 ? 0.7 : 1), 0) * 28));

  it('카드 = 스타일 줄 한 줄 + 사방 16k (글자 내용 없음, F31), 글자는 카드 안 (x+pad, y+pad), 모서리 12k, 색·점선', () => {
    const p = planFontInfo([sec('S', 100, [tx(1, B(0, 100, 300, 140), '제목')])], base);
    const [c] = p.blocks[0].parts;
    expect([p.size, p.lineHeight, p.pad, p.radius, p.lineWidth]).toEqual([28, 42, 32, 24, 2]);
    expect(c.lines).toEqual(STYLE);
    expect(c.roles).toEqual(STYLE.map(() => ({ role: 'style', key: STYLE.join('\n') })));
    expect(c.text).toBe(STYLE.join('\n'));
    expect(c.layerIds).toEqual([1]);
    expect([c.x, c.y, c.height]).toEqual([830, 67, 5 * 42 + 64]); // F55: 카드 첫 줄 가운데(67+32+21) = 글자 가운데(120) → 일직선
    expect(c.width).toBe(Math.ceil(wide(STYLE)) + 64);
    expect([c.textX, c.textY]).toEqual([830 + 32, 67 + 32]);
    expect(p.format).toBe('card');
    expect(p.color).toEqual({ r: 34, g: 34, b: 34 });
    expect(CARD_TEXT_COLOR).toEqual(p.color);
    expect(p.cardColor).toEqual({ r: 255, g: 255, b: 255 });
    expect(p.lineColor).toEqual({ r: 153, g: 153, b: 153 });
    expect(p.dash).toEqual({ dash: 8, gap: 8 });
    expect(p.border).toEqual({ color: { r: 204, g: 204, b: 204 }, width: 2 }); // F33: 회색 실선 1×배율
    expect(planFontInfo([sec('S', 100, [tx(1, B(0, 100, 300, 140), '제목')])], { ...base, scale: 1 }).border.width).toBe(1);
    expect(p.blocks[0].tags).toBeUndefined();
  });
  it('스타일(덩어리)마다 카드 하나, 구역 이름 줄 없음. 블록은 카드를 합친 것', () => {
    const p = planFontInfo([sec('S', 0, [tx(1, B(0, 10, 300, 60), '제목'), tx(2, B(0, 70, 300, 90), '본문', [other]), tx(3, B(0, 100, 300, 120), '부제')])], base);
    const b = p.blocks[0];
    expect(b.parts.map(q => q.lines)).toEqual([STYLE, BOLD16]);
    expect(b.parts.map(q => q.layerIds)).toEqual([[1, 3], [2]]);
    expect(b.lines).toEqual([...STYLE, '', ...BOLD16]);
    expect(b.roles.map(r => r.role)).toEqual([...STYLE.map(() => 'style'), 'blank', ...BOLD16.map(() => 'style')]);
    expect(b.text).toBe(b.lines.join('\n'));
    const top = Math.min(...b.parts.map(q => q.y)), bottom = Math.max(...b.parts.map(q => q.y + q.height));
    expect([b.x, b.y, b.height]).toEqual([830, top, bottom - top]);
    expect(p.styleCount).toBe(2);
    expect(p.sectionCount).toBe(1);
  });
  it('같은 스타일 레이어가 많아도 카드 하나 (외 n곳 없음)', () => {
    const ts = [1, 2, 3, 4, 5].map(i => tx(i, B(0, i * 10, 100, i * 10 + 8), `글자${i}`));
    const [c] = planFontInfo([sec('S', 0, ts)], base).blocks[0].parts;
    expect(c.lines).toEqual(STYLE);
    expect(c.layerIds).toEqual([1, 2, 3, 4, 5]);
  });
  it('메모 영역 글자: 기타 글자와 전부 오른쪽인 구역만 뺌 (F18·F20)', () => {
    const secs = [
      sec('S', 0, [tx(1, B(0, 0, 300, 40), '시안')]),
      sec('M', 500, [tx(4, B(760, 500, 900, 540), '메모3', [other])]),
      { name: '기타', loose: true, rect: B(0, 0, 900, 940), texts: [tx(2, B(750, 0, 900, 40), '메모'), tx(5, B(0, 900, 300, 940), '안내')] },
    ];
    const p = planFontInfo(secs, base);
    expect(p.blocks.map(b => b.name)).toEqual(['S', '기타']);
    expect(p.blocks[1].parts[0].layerIds).toEqual([5]);
    expect(p.styleCount).toBe(1);
    expect(p.blocks[0].x).toBe(830);
    expect(planFontInfo(secs, { ...base, designRight: null, designWidth: 750 }).blocks.map(b => b.name)).toEqual(['S', '기타', 'M']);
  });
  it('한 구역에 왼쪽·오른쪽 글자가 섞이면 아무것도 안 뺌, 배치는 designRight 그대로 (2단 그리드, F20·F23)', () => {
    const grid = [sec('카드', 0, [tx(1, B(10, 0, 360, 40), '왼쪽'), tx(2, B(390, 0, 740, 40), '오른쪽')]), { name: '기타', loose: true, rect: B(390, 900, 740, 940), texts: [tx(3, B(390, 900, 740, 940), '아래')] }];
    const p = planFontInfo(grid, { ...base, canvasW: 750, contentRight: 750, designRight: 380, designWidth: 750 });
    expect(ids(p)).toEqual([1, 2, 3]);
    expect(p.blocks[0].x).toBe(750 + 80); // 380~750 메모 폭이 카드보다 좁음 → 넘침 영역 (F41)
  });
  it('1920 PC 반폭 배너: 섞인 구역이면 글자 유지 (F20)', () => {
    const pc = [sec('배너', 0, [tx(1, B(100, 50, 800, 100), '왼쪽 배너'), tx(2, B(1060, 50, 1800, 100), '오른쪽 배너')])];
    const p = planFontInfo(pc, { canvasW: 1920, canvasH: 3000, contentRight: 1920, designRight: 960, occupied: [], scale: 1 });
    expect(ids(p)).toEqual([1, 2]);
    expect(p.blocks[0].x).toBe(960 + 40 * p.size / 14);
  });
  it('폰트가 여럿이면 스타일 줄 앞에 패밀리, 하나면 없음 (F21)', () => {
    const noto = sr({ family: 'Noto Sans KR', style: 'Bold' });
    const p = planFontInfo([sec('S', 0, [tx(1, B(0, 0, 9, 9), '가'), tx(2, B(0, 20, 9, 29), '나', [noto])])], base);
    expect(p.blocks[0].parts.map(q => q.lines[1])).toEqual(['font-weight: 600; /* pretendard semibold */', 'font-weight: 700; /* noto sans kr bold */']);
    const same = sr({ style: 'Bold' });
    expect(planFontInfo([sec('S', 0, [tx(1, B(0, 0, 9, 9), '가'), tx(2, B(0, 20, 9, 29), '나', [same])])], base).blocks[0].parts[0].lines).toEqual(STYLE);
  });
  it('글자 크기는 시안 폭 기준: round(14×max(1,폭/1000))×배율, designRight 없으면 designWidth·contentRight', () => {
    expect(planFontInfo([sec('S', 0, [tx(1, B(0, 0, 9, 9), '가')])], { ...base, designRight: 1500, canvasW: 3000, scale: 1 }).size).toBe(21);
    const q = planFontInfo([sec('S', 0, [tx(1, B(0, 0, 9, 9), '제목')])], { ...base, designRight: null, designWidth: 750 });
    expect([q.size, q.blocks[0].x]).toEqual([28, 1700 + 80]); // 1580~1700 폭에 카드가 안 들어가 넘침 (F41)
    expect(planFontInfo([sec('S', 0, [tx(1, B(0, 0, 9, 9), '가')])], { canvasW: 2000, canvasH: 500, contentRight: 100, scale: 1 }).size).toBe(28);
  });
  it('위치: 글자 가운데 높이가 카드 안 (일직선, F55), designRight + 40k, 캔버스 안이면 안 늘림', () => {
    const p = planFontInfo([sec('S', 100, [tx(1, B(0, 100, 9, 120), '제목')])], base);
    expect([p.blocks[0].x, p.blocks[0].y]).toEqual([830, 57]);
    expect(p.canvas).toEqual({ width: 1700, height: 3000 });
  });
  it('캔버스를 넘을 때만 늘림 (오른쪽 + 40k), 바닥 근처 글자는 카드를 위로 올려 캔버스 높이 그대로 (F55)', () => {
    const p = planFontInfo([sec('S', 2950, [tx(1, B(0, 2950, 9, 2960), '제목')])], { ...base, canvasW: 1000 });
    const b = p.blocks[0];
    expect(p.canvas.width).toBe(Math.ceil(b.x + b.width + 80));
    expect(p.canvas.height).toBe(3000);
    expect(b.y + b.height).toBeLessThanOrEqual(3000);
    expect(b.connectors[0].line).toHaveLength(2);
  });
  it('글자 없으면 빈 계획', () => {
    const p = planFontInfo([], base);
    expect(p.blocks).toEqual([]);
    expect([p.styleCount, p.sectionCount]).toEqual([0, 0]);
    expect(p.canvas).toEqual({ width: 1700, height: 3000 });
  });
  it('메모 글자와 겹치면 그 아래 + 24k로 밂, 앞 카드와도 안 겹침, 자리가 있으면 오른쪽으로 비킴 (F24)', () => {
    const occupied = [{ left: 800, top: 90, right: 1100, bottom: 200, text: true }];
    const p = planFontInfo([sec('A', 100, [tx(1, B(0, 100, 9, 120), '제목')]), sec('B', 120, [tx(2, B(0, 120, 9, 130), '부제', [other])])], { ...base, canvasW: 1600, occupied });
    expect(p.blocks[0].y).toBe(200 + 48);
    const [a] = p.blocks[0].parts, [b] = p.blocks[1].parts;
    expect(overlap(a, b, 48)).toBe(false);
    const q = planFontInfo([sec('A', 100, [tx(1, B(0, 100, 9, 120), '제목')])], { ...base, canvasW: 2000, occupied: [{ left: 760, top: 0, right: 800, bottom: 900, text: true }] }).blocks[0];
    expect([q.x, q.y]).toEqual([800 + 48, 57]);
  });
  it('카드끼리·메모 글자와 안 겹침, 문서 전체에서 위쪽 것부터 자리 잡음', () => {
    const occupied = [{ left: 800, top: 90, right: 1100, bottom: 200, text: true }];
    const secs = [
      sec('A', 0, [tx(1, B(0, 100, 9, 120), '제목'), tx(2, B(0, 1000, 9, 1020), '아래', [other])]),
      sec('B', 500, [tx(3, B(0, 990, 9, 1010), '옆', [sr({ style: 'Light' })])]),
    ];
    for (const canvasW of [1700, 3000]) {
      const p = planFontInfo(secs, { ...base, canvasW, occupied });
      const parts = p.blocks.flatMap(b => b.parts);
      expect(parts).toHaveLength(3);
      for (const [i, a] of parts.entries()) {
        expect(overlap(a, { x: 800, y: 90, width: 300, height: 110 }, 48)).toBe(false);
        for (const c of parts.slice(i + 1)) expect(overlap(a, c, 48)).toBe(false);
      }
      const [, a1] = p.blocks[0].parts, [b0] = p.blocks[1].parts;
      expect(b0.y).toBe(947); // B(990)가 A의 둘째(1000)보다 먼저 (일직선: 가운데 1000 - 32 - 21)
      // 1700: 옆에 자리가 없어 B 아래로 밀림 — 캔버스는 안 늘림 (F41, 연결선으로 이음). 3000: 오른쪽 옆에
      if (canvasW === 1700) { expect(a1.x).toBe(830); expect(a1.y).toBeGreaterThan(1000); expect(p.canvas.width).toBe(1700); }
      else { expect(a1.y).toBe(1000); expect(a1.x).toBeLessThan(3000); }
    }
  });
  it('가까운 두 글자도 카드를 위아래로 비켜서 둘 다 일직선 연결선, 안 겹침 (F55)', () => {
    const secs = [sec('A', 100, [tx(1, B(0, 100, 300, 140), '위')]), sec('B', 400, [tx(2, B(0, 420, 300, 460), '아래', [other])])];
    const p = planFontInfo(secs, base);
    const [a] = p.blocks[0].parts, [b] = p.blocks[1].parts;
    expect(overlap(a, b, 48)).toBe(false);
    for (const bl of p.blocks) {
      const [c] = bl.connectors;
      expect(c.line).toHaveLength(2);
      expect(c.line[0][1]).toBe(c.line[1][1]);
    }
  });
  it('한 스타일 글자가 300×배율 넘게 떨어지면 덩어리마다 카드 (F27)', () => {
    const ts = [0, 10, 20, 30, 40].map((y, i) => tx(i + 1, B(10, y, 300, y + 8), `위${i + 1}`)).concat([601, 700].map((y, i) => tx(i + 6, B(10, y, 300, y + 8), `아래${i + 1}`)));
    const b = planFontInfo([sec('S', 0, ts)], base).blocks[0];
    expect(b.parts.map(x => x.lines)).toEqual([STYLE, STYLE]);
    expect(b.parts.map(x => x.layerIds)).toEqual([[1, 2, 3, 4, 5], [6, 7]]);
    expect(b.parts.map(x => x.y)).toEqual([0, 552]);
    expect(planFontInfo([sec('S', 0, [tx(1, B(10, 0, 300, 8), '가'), tx(2, B(10, 600, 300, 608), '나')])], base).blocks[0].parts).toHaveLength(1);
  });
  describe('연결선', () => {
    it('카드마다 꼭 하나 (가까워도), 첫 글자에서 카드 왼쪽 끝, 첫 내용 줄 높이, 블록 안에서 1부터', () => {
      const p = planFontInfo([sec('S', 0, [tx(1, B(10, 0, 300, 40), '위'), tx(2, B(10, 50, 300, 90), '아래'), tx(3, B(10, 60, 400, 100), '굵게', [other])])], base);
      const b = p.blocks[0];
      expect(b.parts).toHaveLength(2);
      expect(b.connectors.map(c => [c.layerId, c.n])).toEqual([[1, 1], [3, 2]]);
      const [c0, c1] = b.parts;
      // F47: 점 없음, 글자 가운데가 카드 높이 안이면 가로 한 줄로 카드 왼쪽까지
      const inside = (c, mid) => mid >= c.y && mid <= c.y + c.height;
      expect(inside(c0, 20)).toBe(true);
      expect(b.connectors[0].line).toEqual([[300, 20], [c0.x, 20]]);
      expect(b.connectors[1].line[0]).toEqual([400, 80]);
      if (inside(c1, 80)) expect(b.connectors[1].line).toEqual([[400, 80], [c1.x, 80]]);
      else expect(b.connectors[1].line.at(-1)).toEqual([c1.x + 48, 80 < c1.y ? c1.y : c1.y + c1.height]);
      expect(b.connectors.every(c => c.dot === null && c.line.length <= 3)).toBe(true);
    });
    it('대지 문서(connectors: false)면 없음', () => {
      expect(planFontInfo([sec('S', 0, [tx(1, B(10, 0, 300, 40), '위')])], { ...base, connectors: false }).blocks[0].connectors).toEqual([]);
    });
    it('길이 0 구간은 뺌, 캔버스 밖까지 나간 레이어는 gutter에서 시작 (거꾸로 안 감)', () => {
      // 글자 가운데 = 첫 줄 가운데(0 + 32 + 21 = 53)
      const same = planFontInfo([sec('S', 0, [tx(1, B(10, 0, 100, 106), '가')])], base).blocks[0].connectors[0].line;
      expect(same).toEqual([[100, 53], [830, 53]]);
      const wide = planFontInfo([sec('S', 0, [tx(1, B(10, 0, 1200, 40), '가')])], base).blocks[0].connectors[0].line;
      expect(wide).toEqual([[790, 20], [830, 20]]);
    });
    it('글자가 카드 높이 밖이면 가로 → 세로 2구간, 카드 위·아래 끝에서 멈춤 (F47)', () => {
      const occ = [{ left: 760, top: 0, right: 1700, bottom: 200, text: true }];
      const p = planFontInfo([sec('S', 0, [tx(1, B(10, 0, 300, 40), '가')])], { ...base, occupied: occ });
      const [c] = p.blocks[0].parts, ln = p.blocks[0].connectors[0].line;
      expect(c.y).toBeGreaterThan(40);
      expect(ln).toEqual([[300, 20], [c.x + 48, 20], [c.x + 48, c.y]]);
    });
  });
});

describe('넘침 영역 (F28) + 메모 레이어와 겹침 허용 (F29)', () => {
  const sr = (o = {}) => raw({ style: 'SemiBold', sizePx: 56, leadingPx: 80, tracking: -50, ...o });
  const tx = (id, rect, contents, styles = [sr()]) => ({ id, name: 'n' + id, contents, rect, styles });
  const sec = (name, top, texts) => ({ name, rect: B(0, top, 750, top + 100), texts });
  const opts = { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, scale: 2 };
  const one = [sec('S', 100, [tx(1, B(10, 100, 300, 140), '제목')])];
  it('메모 영역의 이미지·도형(text: false)은 안 피함', () => {
    const p = planFontInfo(one, { ...opts, occupied: [{ left: 760, top: 0, right: 1700, bottom: 2000, text: false }] });
    expect([p.blocks[0].parts[0].x, p.blocks[0].parts[0].y]).toEqual([830, 67]);
  });
  it('메모 글자는 피하되, FAR×배율보다 더 밀리면 겹쳐도 글자 옆에 (캔버스 그대로)', () => {
    const p = planFontInfo(one, { ...opts, occupied: [{ left: 760, top: 0, right: 1700, bottom: 2000, text: true }] });
    expect([p.blocks[0].parts[0].x, p.blocks[0].parts[0].y]).toEqual([830, 67]);
    expect(p.canvas).toEqual({ width: 1700, height: 3000 });
  });
  it('FAR×배율 안으로 밀리면 메모 글자를 피해서 아래로', () => {
    const p = planFontInfo(one, { ...opts, occupied: [{ left: 760, top: 0, right: 1700, bottom: 300, text: true }] });
    expect([p.blocks[0].parts[0].x, p.blocks[0].parts[0].y]).toEqual([830, 348]);
  });
  // F39: 넘침 영역은 한 열에 아래로 쌓음 (캔버스 폭을 작게), 캔버스 높이는 안 늘림. 열이 바닥까지 차면 다음 열
  const many = (n, top = 100) => [sec('S', top, Array.from({ length: n }, (_, i) => tx(i + 1, B(10, top, 300, top + 40), `글${i}`, [sr({ style: `S${i}` })])))];
  const over = p => p.blocks.flatMap(b => b.parts).filter(q => q.x >= 1700 + 80);
  it('카드끼리 몰려도 메모 영역에 들어가면 캔버스 안에 아래로 쌓음 (F41), 연결선은 카드마다', () => {
    const p = planFontInfo(many(8), { ...opts, occupied: [] });
    const ps = p.blocks[0].parts;
    expect(over(p)).toEqual([]);
    expect(p.canvas).toEqual({ width: 1700, height: 3000 });
    for (const [i, a] of ps.entries()) for (const c of ps.slice(i + 1)) expect(a.y + a.height <= c.y || c.y + c.height <= a.y || a.x + a.width <= c.x || c.x + c.width <= a.x).toBe(true);
    expect(p.blocks[0].connectors).toHaveLength(ps.length);
  });
  it('바닥까지 차면 글자 높이(바닥에 맞춰)에 겹쳐 둠, 캔버스 그대로 (F41)', () => {
    const p = planFontInfo(many(6), { ...opts, canvasH: 1200, occupied: [] });
    const ps = p.blocks[0].parts;
    expect(over(p)).toEqual([]);
    for (const q of ps) expect(q.y + q.height).toBeLessThanOrEqual(1200);
    expect(p.canvas).toEqual({ width: 1700, height: 1200 });
  });
  it('메모 영역이 카드보다 좁으면(메모 공간 없는 시안) 넘침 영역 한 열 (F41)', () => {
    const p = planFontInfo(many(3), { ...opts, designRight: 1600, contentRight: 1600, occupied: [] });
    const xs = [...new Set(p.blocks[0].parts.map(q => q.x))];
    expect(xs).toEqual([1700 + 40 * p.size / 14]);
    expect(p.canvas.height).toBe(3000);
  });
  it('넘침 열도 다 차면(열 50개) 어쩔 수 없이 첫 열 아래로 (높이 늘어남)', () => {
    const p = planFontInfo(many(3), { ...opts, canvasH: 200, occupied: [] });
    expect(p.canvas.height).toBeGreaterThan(200);
  });
});

describe('테두리·모서리 박스 (F37)', () => {
  const box = { border: { widthPx: 4, color: { r: 229, g: 229, b: 229 }, opacity: 100, dashed: false }, radii: [24, 24, 24, 24] };
  const onlyR = { border: null, radii: [24, 24, 0, 0] };
  const L = (id, bounds, extra = {}) => ({ id, name: 'b' + id, kind: 'layer', visible: true, bounds, ...extra });
  const base = { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 2 };
  const CSS = ['border: 2px solid #e5e5e5;', 'border-radius: 12px;'];
  it('sectionsOf: 그룹 안·밖 박스를 글자와 같이 모음, 숨김·배경·box 없는 레이어는 뺌', () => {
    const tree = [
      G(1, 'A', [T(10, B(0, 0, 50, 20)), L(11, B(0, 30, 200, 90), { box }), L(12, B(0, 100, 200, 160)), L(13, B(0, 0, 9, 9), { box, visible: false })]),
      G(2, 'Z', [T(30, B(0, 900, 50, 920))]),
      L(20, B(0, 500, 200, 560), { box: onlyR }), L(21, B(0, 0, 750, 3000), { box, background: true }),
    ];
    const s = sectionsOf(tree);
    expect(s.map(x => [x.name, x.texts.map(t => t.id)])).toEqual([['A', [10, 11]], ['Z', [30]], ['기타', [20]]]);
    expect(s[0].texts[1]).toMatchObject({ id: 11, styles: [], box });
  });
  it('카드 = 박스 CSS, 같은 CSS는 같은 카드, 연결선은 첫 박스로, 글자 스타일 수와 따로 셈', () => {
    const secs = sectionsOf([G(1, 'A', [T(10, B(0, 0, 50, 20)), L(11, B(10, 100, 200, 160), { box }), L(12, B(10, 200, 200, 260), { box }), L(13, B(10, 300, 200, 360), { box: onlyR })])]);
    const p = planFontInfo(secs, base);
    const parts = p.blocks[0].parts;
    expect(parts.map(q => q.lines)).toEqual([expect.arrayContaining(['font-size: 8px;']), CSS, ['border-radius: 12px 12px 0 0;']]);
    expect(parts[1].layerIds).toEqual([11, 12]);
    expect(parts[1].y - 100).toBeLessThanOrEqual(300); // 글자 카드 아래로 밀려도 FAR 안
    expect(p.blocks[0].connectors.map(c => c.layerId)).toEqual([10, 11, 13]);
    expect(p.blocks[0].connectors[1].line[0]).toEqual([200, 130]);
    expect([p.styleCount, p.layerCount]).toEqual([1, 2]);
    expect(planFontInfo(sectionsOf([T(1, B(0, 0, 9, 9))]), base).layerCount).toBe(0);
  });
  it('같은 CSS라도 300×배율 넘게 떨어지면 덩어리마다 (F27)', () => {
    const secs = sectionsOf([G(1, 'A', [L(11, B(10, 0, 200, 60), { box }), L(12, B(10, 700, 200, 760), { box })])]);
    expect(planFontInfo(secs, base).blocks[0].parts.map(q => q.layerIds)).toEqual([[11], [12]]);
  });
  it('메모 영역 박스는 뺌 (구역 안이어도), 글자가 섞인 문서(F20)면 둠, 캔버스 절반 이상 덮는 박스는 뺌', () => {
    const tree = [G(1, 'A', [T(10, B(0, 0, 50, 20)), L(11, B(800, 100, 1000, 160), { box }), L(12, B(10, 100, 200, 160), { box })]), G(2, 'Z', [T(30, B(0, 900, 50, 920))]), L(20, B(0, 0, 1700, 2000), { box })];
    expect(planFontInfo(sectionsOf(tree), base).blocks.flatMap(b => b.parts.flatMap(q => q.layerIds)).sort((a, b) => a - b)).toEqual([10, 12, 30]);
    const mixed = [G(1, 'A', [T(10, B(0, 0, 50, 20)), T(14, B(800, 0, 900, 20)), L(11, B(800, 100, 1000, 160), { box })]), G(2, 'Z', [T(30, B(0, 900, 50, 920))])];
    expect(planFontInfo(sectionsOf(mixed), base).blocks.flatMap(b => b.parts.flatMap(q => q.layerIds)).sort((a, b) => a - b)).toEqual([10, 11, 14, 30]);
  });
});

describe('designRightOf', () => {
  const L = (left, right, extra = {}) => ({ kind: 'layer', visible: true, bounds: B(left, 0, right, 10), ...extra });
  it('왼쪽 5px 안에서 시작, 폭 200 이상·캔버스 95% 미만 레이어의 오른쪽 끝 최빈값 (3개 이상)', () => {
    expect(designRightOf([L(0, 750), L(3, 748), G(1, 'g', [L(0, 751)]), L(0, 1600), L(100, 900)], 1600)).toBe(750);
    expect(designRightOf([L(0, 750), L(0, 750)], 1600)).toBeNull();
  });
  it('숨김·메모 그룹·우리 그룹 제외', () => {
    expect(designRightOf([L(0, 750), L(0, 750), L(0, 750, { visible: false })], 1600)).toBeNull();
    expect(designRightOf([L(0, 750), L(0, 750), G(1, '# 메모', [L(0, 750)])], 1600)).toBeNull();
    expect(designRightOf([L(0, 750), L(0, 750), G(1, groupName(1600, 3000), [L(0, 750)])], 1600)).toBeNull();
  });
});

describe('occupiedOf', () => {
  const L = (b, extra = {}) => ({ kind: 'layer', visible: true, bounds: b, ...extra });
  it('메모 영역의 레이어(그룹 안까지)는 designRight에서 잘라서, 50% 이상 덮는 바탕·배경·숨김·우리 그룹은 뺌', () => {
    const tree = [
      L(B(750, 0, 1600, 3000)), // 바탕 (100%)
      L(B(750, 0, 1600, 1500)), // 바탕 (50%)
      G(1, '메모', [L(B(800, 100, 1100, 130)), L(B(800, 200, 900, 230), { visible: false })]),
      L(B(0, 500, 800, 600)), // 시안에서 조금 넘친 것
      L(B(0, 0, 700, 100)), // 시안 안
      L(B(0, 0, 1600, 3000), { background: true }),
      G(2, groupName(1600, 3000), [L(B(800, 0, 900, 10))], B(800, 0, 2000, 3000)),
      L(B(800, 0, 900, 10), { visible: false }),
    ];
    expect(occupiedOf(tree, 750, 1600, 3000)).toEqual([{ ...B(800, 100, 1100, 130), text: false }, { ...B(750, 500, 800, 600), text: false }]);
  });
  it('49%는 피해야 할 것', () => {
    expect(occupiedOf([L(B(750, 0, 1600, 1470))], 750, 1600, 3000)).toHaveLength(1);
  });
});


describe('선택한 레이어만 (F42)', () => {
  const box = { border: { widthPx: 4, color: { r: 229, g: 229, b: 229 }, opacity: 100, dashed: false }, radii: null };
  const L = (id, bounds, extra = {}) => ({ id, name: 'b' + id, kind: 'layer', visible: true, bounds, ...extra });
  it('하위 그룹 이름 "{이름} ·#{id}" ↔ id', () => {
    expect(subGroupName('상품 카드', 123)).toBe('상품 카드 ·#123');
    expect(subGroupId('상품 카드 ·#123')).toBe(123);
    expect(subGroupId(subGroupName('a ·#1', 2))).toBe(2);
    for (const n of ['상품 카드', '상품 ·#', '상품 ·#12 복사', '상품 #12', '', null]) expect(subGroupId(n)).toBeNull();
    expect(subGroupName('기타', null)).toBe('기타');
  });
  const tree = () => [
    G(1, '상단', [T(10, B(0, 0, 50, 20)), G(2, '안쪽', [T(11, B(0, 30, 50, 50))]), G(3, '# 메모', [T(12, B(0, 0, 9, 9))]), T(13, B(0, 60, 50, 80), [raw()], { visible: false })], B(0, 0, 750, 100)),
    G(4, '상품', [T(20, B(0, 200, 50, 220)), L(21, B(0, 230, 200, 290), { box }), L(22, B(0, 300, 200, 360))], B(0, 200, 750, 400)),
    T(30, B(0, 500, 50, 520)),
    L(31, B(0, 600, 200, 660), { box }),
    G(5, '숨김', [T(40, B(0, 0, 9, 9))], B(0, 0, 9, 9), { visible: false }),
    G(6, groupName(750, 2000), [T(50, B(800, 0, 900, 20))], B(800, 0, 900, 20)),
  ];
  const ids = secs => secs.map(s => [s.name, s.sourceId, s.texts.map(t => t.id)]);
  it('선택한 것마다 구역: 그룹은 안의 보이는 글자·박스(메모 그룹 뺌), 글자·박스는 자기 자신, 패널 순서', () => {
    expect(ids(sectionsOfSelection(tree(), [30, 4, 1, 31]))).toEqual([['상단', 1, [10, 11]], ['상품', 4, [20, 21]], ['t30', 30, [30]], ['b31', 31, [31]]]);
    expect(sectionsOfSelection(tree(), [4])[0].texts[1]).toMatchObject({ id: 21, box });
  });
  it('선택 없음·숨김·우리 그룹 안·글자 없는 것은 구역 없음, 선택한 그룹 안을 또 선택하면 한 번만', () => {
    expect(sectionsOfSelection(tree(), [])).toEqual([]);
    expect(sectionsOfSelection(tree(), [5, 40, 13, 6, 50, 22])).toEqual([]);
    expect(ids(sectionsOfSelection(tree(), [1, 11, 2]))).toEqual([['상단', 1, [10, 11]]]);
    expect(ids(sectionsOfSelection(tree(), [11]))).toEqual([['t11', 11, [11]]]);
  });
  it('계획: 블록마다 sourceId, 이미 있는 카드(taken)는 늘 피함 (메모 글자 무시 단계에서도)', () => {
    const base = { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 2 };
    const secs = sectionsOfSelection(tree(), [4]);
    const p0 = planFontInfo(secs, base);
    expect(p0.blocks[0].sourceId).toBe(4);
    const first = p0.blocks[0].parts[0];
    const taken = [{ left: first.x, top: first.y, right: first.x + first.width, bottom: first.y + first.height }];
    const p1 = planFontInfo(secs, { ...base, taken });
    const q = p1.blocks[0].parts[0];
    const hit = (a, o) => a.x < o.right && a.x + a.width > o.left && a.y < o.bottom && a.y + a.height > o.top;
    for (const part of p1.blocks[0].parts) expect(hit(part, taken[0])).toBe(false);
    expect([q.x, q.y]).not.toEqual([first.x, first.y]);
    expect(planFontInfo(sectionsOf(tree()), base).blocks.every(b => b.sourceId === undefined)).toBe(true);
  });
});

// 레이어 속성 → CSS 카드 (F48·F49)
describe('레이어 속성 CSS (F48)', () => {
  const px = v => ({ _unit: 'pixelsUnit', _value: v });
  const pc = v => ({ _unit: 'percentUnit', _value: v });
  const rgb = (r, g, b) => ({ _obj: 'RGBColor', red: r, grain: g, blue: b });
  const drop = { _obj: 'dropShadow', enabled: true, present: true, color: rgb(0, 0, 0), opacity: pc(40), useGlobalAngle: false, localLightingAngle: { _unit: 'angleUnit', _value: 90 }, distance: px(8), chokeMatte: pc(0), blur: px(16) };
  const shadow = layerProps({ effects: { layerEffects: { dropShadow: drop } } });
  const L = (id, bounds, extra = {}) => ({ id, name: 'l' + id, kind: 'layer', visible: true, bounds, ...extra });
  const base = { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 2 };
  const parts = p => p.blocks.flatMap(b => b.parts);
  it('formatStyle: 기존 줄(color까지) 다음 text-align · text-shadow · opacity (글자 획은 안 씀, F53)', () => {
    const props = layerProps({ effects: { layerEffects: { dropShadow: drop, frameFX: { enabled: true, size: px(4), color: rgb(0, 0, 0) } } }, opacity: 50 });
    expect(formatStyle(raw({ align: 'center', tracking: 0, leadingPx: null }), 2, { layer: props }).lines).toEqual([
      'font-size: 8px;', 'font-weight: 700; /* bold */', 'color: #111111;', 'text-align: center;', 'text-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);',
      'opacity: 0.5;']);
    expect(formatStyle(raw({ align: 'center' }), 2).lines.slice(-2)).toEqual(['color: #111111;', 'text-align: center;']);
    expect(formatStyle(raw(), 2, { layer: layerProps({}) }).lines).toEqual(formatStyle(raw(), 2).lines);
  });
  it('모양·이미지 레이어(css)도 카드: width·height·배경…, 같은 CSS는 한 카드, 레이어 수는 글자 스타일과 따로', () => {
    const shape = { kind: 'shape', props: layerProps({ adjustment: { adjustment: [{ _obj: 'solidColorLayer', color: rgb(240, 140, 40) }] }, opacity: 50 }) };
    const img = { kind: 'pixel', props: shadow };
    const tree = [G(1, 'A', [T(10, B(0, 0, 50, 20)), L(11, B(0, 100, 300, 260), { css: shape }), L(12, B(0, 280, 300, 440), { css: shape }), L(13, B(0, 500, 300, 700), { css: img }), L(14, B(0, 720, 300, 900))])];
    const p = planFontInfo(sectionsOf(tree), base);
    const byId = id => parts(p).find(q => q.layerIds.includes(id));
    expect(byId(11).lines).toEqual(['width: 150px;', 'height: 80px;', 'background-color: #f08c28;', 'opacity: 0.5;']);
    expect(byId(11).layerIds).toEqual([11, 12]);
    expect(byId(13).lines).toEqual(['width: 150px;', 'height: 100px;', 'box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);']);
    expect(byId(14)).toBeUndefined(); // 읽은 값(css)도 box도 없는 레이어는 카드 없음
    expect([p.styleCount, p.layerCount]).toEqual([1, 2]);
  });
  it('css + box(F37): border·border-radius는 배경 다음', () => {
    const box = { border: { widthPx: 4, color: { r: 229, g: 229, b: 229 }, opacity: 100, dashed: false }, radii: [24, 24, 24, 24] };
    const css = { kind: 'shape', props: layerProps({ adjustment: { adjustment: [{ _obj: 'solidColorLayer', color: rgb(255, 255, 255) }] } }) };
    const p = planFontInfo(sectionsOf([L(11, B(0, 100, 300, 260), { css, box })]), base);
    expect(parts(p)[0].lines).toEqual(['width: 150px;', 'height: 80px;', 'background-color: #ffffff;', 'border: 2px solid #e5e5e5;', 'border-radius: 12px;']);
  });
  it('같은 글자 스타일이라도 레이어 속성(그림자·정렬)이 다르면 다른 카드', () => {
    const tree = [G(1, 'A', [T(10, B(0, 0, 50, 20)), T(11, B(0, 40, 50, 60), [raw()], { props: shadow }), T(12, B(0, 80, 50, 100), [raw({ align: 'center' })])])];
    const p = planFontInfo(sectionsOf(tree), base);
    expect(parts(p).map(q => q.layerIds)).toEqual([[10], [11], [12]]);
    expect(p.styleCount).toBe(3);
  });
  it('메모 영역·캔버스 절반 이상 덮는 css 레이어는 뺌 (박스와 같은 규칙), 선택(F42)에서도 css 레이어는 구역', () => {
    const img = { kind: 'pixel', props: shadow };
    const tree = [G(1, 'A', [T(10, B(0, 0, 50, 20)), L(11, B(800, 100, 1000, 160), { css: img }), L(12, B(0, 0, 1700, 2000), { css: img })])];
    expect(parts(planFontInfo(sectionsOf(tree), base)).flatMap(q => q.layerIds)).toEqual([10]);
    expect(sectionsOfSelection([L(20, B(0, 0, 100, 100), { css: img })], [20]).map(s => s.texts.map(t => t.id))).toEqual([[20]]);
  });
  it('카드 글자에 벤더 접두어 없음 (F49)', () => {
    const props = layerProps({ effects: { layerEffects: { frameFX: { enabled: true, size: px(4), color: rgb(0, 0, 0) } } } });
    const p = planFontInfo(sectionsOf([T(10, B(0, 0, 50, 20), [raw()], { props })]), base);
    expect(parts(p)[0].text).not.toMatch(/-webkit-|-moz-|-ms-/);
  });
});

// F51: 선택한 그룹 안의 이미지(픽셀·스마트 오브젝트)는 width·height 말고 더 적을 게 있을 때만 카드. 직접 선택한 이미지는 늘 카드. 도형은 늘 카드
describe('그룹 안 이미지 카드 (F51)', () => {
  const px = v => ({ _unit: 'pixelsUnit', _value: v });
  const rgb = (r, g, b) => ({ _obj: 'RGBColor', red: r, grain: g, blue: b });
  const L = (id, bounds, extra = {}) => ({ id, name: 'l' + id, kind: 'layer', visible: true, bounds, ...extra });
  const plainImg = { kind: 'pixel', props: layerProps({ opacity: 100, fillOpacity: 100, mode: 'normal' }) };
  const shadowImg = { kind: 'pixel', props: layerProps({ effects: { layerEffects: { dropShadow: { enabled: true, color: rgb(0, 0, 0), distance: px(4), blur: px(4) } } } }) };
  const halfImg = { kind: 'pixel', props: layerProps({ opacity: 50 }) };
  const blendImg = { kind: 'pixel', props: layerProps({ mode: 'multiply' }) };
  const box = { border: { widthPx: 2, color: { r: 0, g: 0, b: 0 }, opacity: 100, dashed: false }, radii: null };
  const plainShape = { kind: 'shape', props: layerProps({}) };
  const tree = () => [G(1, 'A', [
    T(10, B(0, 0, 50, 20)),
    L(11, B(0, 100, 300, 200), { css: plainImg }),
    L(12, B(0, 300, 300, 400), { css: shadowImg }),
    L(13, B(0, 500, 300, 600), { css: halfImg }),
    L(14, B(0, 700, 300, 800), { css: blendImg }),
    L(15, B(0, 900, 300, 1000), { css: plainImg, box }),
    L(16, B(0, 1100, 300, 1200), { css: plainShape }),
  ])];
  const ids = secs => secs.map(s => s.texts.map(t => t.id));
  it('그룹을 선택하면: width·height뿐인 이미지는 빼고, 그림자·opacity·혼합 모드·테두리가 있는 이미지와 도형은 둠', () => {
    expect(ids(sectionsOfSelection(tree(), [1]))).toEqual([[10, 12, 13, 14, 15, 16]]);
  });
  it('이미지를 직접 선택하면 width·height뿐이어도 카드', () => {
    expect(ids(sectionsOfSelection(tree(), [11]))).toEqual([[11]]);
    const p = planFontInfo(sectionsOfSelection(tree(), [11]), { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 2 });
    expect(p.blocks[0].parts[0].lines).toEqual(['width: 150px;', 'height: 50px;']);
  });
});

// F52: 패널에서 켠 정보만 (font / box / detail). 거르고 나서 같은 CSS끼리 카드 합침
describe('정보 종류 거르기 (F52)', () => {
  const px = v => ({ _unit: 'pixelsUnit', _value: v });
  const rgb = (r, g, b) => ({ _obj: 'RGBColor', red: r, grain: g, blue: b });
  const L = (id, bounds, extra = {}) => ({ id, name: 'l' + id, kind: 'layer', visible: true, bounds, ...extra });
  const drop = d => ({ layerEffects: { dropShadow: { enabled: true, color: rgb(0, 0, 0), distance: px(d), blur: px(4), localLightingAngle: { _unit: 'angleUnit', _value: 90 } } } });
  const stroke = { layerEffects: { frameFX: { enabled: true, size: px(4), color: rgb(0, 0, 0) } } };
  const fill = { adjustment: [{ _obj: 'solidColorLayer', color: rgb(255, 0, 0) }] };
  const shape = (d = {}) => ({ kind: 'shape', props: layerProps({ adjustment: fill, ...d }) });
  const box = { border: null, radii: [8, 8, 8, 8] };
  const base = { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 1 };
  const plan = (tree, include) => planFontInfo(sectionsOf(tree), { ...base, include });
  const lines = p => p.blocks.flatMap(b => b.parts.map(q => q.lines));
  const textT = () => T(10, B(0, 0, 50, 20), [raw({ align: 'center', tracking: 0, leadingPx: null })], { props: layerProps({ effects: { layerEffects: { ...drop(4).layerEffects, ...stroke.layerEffects } }, opacity: 50 }) });
  const shapeL = () => L(11, B(0, 100, 300, 200), { css: shape({ effects: drop(4), opacity: 50, mode: 'multiply' }), box });
  it('lineCategory: 속성 이름으로, 주석 줄은 detail, font-weight 뒤 주석은 font', () => {
    expect(['font-size: 1px;', 'font-weight: 700; /* bold */', 'line-height: 1.5;', 'letter-spacing: 0.1em;', 'color: #000000;', 'text-align: center;'].map(lineCategory)).toEqual(Array(6).fill('font'));
    expect(['width: 1px;', 'height: 1px;', 'background-color: #000000;', 'background: linear-gradient(0deg, #000000 0%, #ffffff 100%);', 'border: 1px solid #000000;', 'border-radius: 2px;'].map(lineCategory)).toEqual(Array(6).fill('box'));
    expect(['box-shadow: 0 1px 2px #000000;', 'text-shadow: 0 1px 2px #000000;', 'opacity: 0.5;', 'mix-blend-mode: multiply;', '/* 그라디언트 diamond — 표준 css 없음 */', '/* 혼합 모드 linearburn — 표준 css 없음 */'].map(lineCategory)).toEqual(Array(6).fill('detail'));
  });
  it('기본(include 없음·전부 켬)은 전부', () => {
    const all = lines(plan([textT(), shapeL()]));
    expect(lines(plan([textT(), shapeL()], { font: true, box: true, detail: true }))).toEqual(all);
    expect(all.flat()).toEqual(expect.arrayContaining(['text-align: center;', 'opacity: 0.5;', 'width: 300px;', 'mix-blend-mode: multiply;']));
  });
  it('폰트만: 글자는 font-size…text-align까지, 도형은 카드 없음(연결선도 없음)', () => {
    const p = plan([textT(), shapeL()], { font: true, box: false, detail: false });
    expect(lines(p)).toEqual([['font-size: 16px;', 'font-weight: 700; /* bold */', 'color: #111111;', 'text-align: center;']]);
    expect(p.blocks.flatMap(b => b.connectors).map(c => c.layerId)).toEqual([10]);
    expect([p.styleCount, p.layerCount]).toEqual([1, 0]);
  });
  it('박스만: 도형은 width·height·배경·border-radius, 글자는 카드 없음', () => {
    const p = plan([textT(), shapeL()], { font: false, box: true, detail: false });
    expect(lines(p)).toEqual([['width: 300px;', 'height: 100px;', 'background-color: #ff0000;', 'border-radius: 8px;']]);
    expect([p.styleCount, p.layerCount]).toEqual([0, 1]);
  });
  it('세부만: 그림자·opacity·혼합 모드·주석', () => {
    expect(lines(plan([textT(), shapeL()], { font: false, box: false, detail: true }))).toEqual([
      ['text-shadow: 0 4px 4px #000000;', 'opacity: 0.5;'],
      ['box-shadow: 0 4px 4px #000000;', 'opacity: 0.5;', 'mix-blend-mode: multiply;']]);
  });
  it('폰트+세부, 박스+세부', () => {
    expect(lines(plan([shapeL()], { font: true, box: false, detail: true }))).toEqual([['box-shadow: 0 4px 4px #000000;', 'opacity: 0.5;', 'mix-blend-mode: multiply;']]);
    expect(lines(plan([textT()], { font: false, box: true, detail: true }))).toEqual([['text-shadow: 0 4px 4px #000000;', 'opacity: 0.5;']]);
    expect(lines(plan([textT(), shapeL()], { font: true, box: true, detail: false })).flat()).not.toEqual(expect.arrayContaining(['opacity: 0.5;']));
  });
  it('거르고 나서 합침: 그림자만 다른 도형 둘·글자 둘은 세부를 끄면 한 카드씩', () => {
    const tree = [G(1, 'A', [
      T(10, B(0, 0, 50, 20), [raw()], { props: layerProps({ effects: drop(4) }) }), T(11, B(0, 40, 50, 60), [raw()], { props: layerProps({ effects: drop(8) }) }),
      L(12, B(0, 100, 300, 200), { css: shape({ effects: drop(4) }) }), L(13, B(0, 220, 300, 320), { css: shape({ effects: drop(8) }) })])];
    expect(plan(tree).blocks[0].parts.length).toBe(4);
    const p = plan(tree, { font: true, box: true, detail: false });
    expect(p.blocks[0].parts.map(q => q.layerIds)).toEqual([[10, 11], [12, 13]]);
    expect([p.styleCount, p.layerCount]).toEqual([1, 1]);
  });
  it('모두 꺼지면 카드 없음, 구역 없음', () => {
    const p = plan([textT(), shapeL()], { font: false, box: false, detail: false });
    expect([p.blocks.length, p.sectionCount, p.styleCount, p.layerCount]).toEqual([0, 0, 0, 0]);
  });
  it('그룹 안 이미지(F51)는 거른 뒤에도 width·height 말고 남는 게 있어야 카드, 직접 선택한 이미지는 그대로', () => {
    const img = { kind: 'pixel', props: layerProps({ effects: drop(4) }) };
    const tree = [G(1, 'A', [T(10, B(0, 0, 50, 20)), L(11, B(0, 100, 300, 200), { css: img })])];
    const ids = p => p.blocks.flatMap(b => b.parts.flatMap(q => q.layerIds));
    const sel = include => planFontInfo(sectionsOfSelection(tree, [1]), { ...base, include });
    expect(ids(sel())).toEqual([10, 11]);
    expect(ids(sel({ font: true, box: true, detail: false }))).toEqual([10]);
    const direct = planFontInfo(sectionsOfSelection(tree, [11]), { ...base, include: { font: true, box: true, detail: false } });
    expect(direct.blocks[0].parts[0].lines).toEqual(['width: 300px;', 'height: 100px;']);
  });
});

// F54: 굵기 이름 → 숫자 매핑 (패널 "굵기 설정"에서 바꿈)
describe('굵기 매핑 (F54)', () => {
  it('기본 표 아홉 줄, 별칭은 대표 줄로', () => {
    expect(WEIGHT_ROWS.map(r => [r.label, DEFAULT_WEIGHTS[r.key]])).toEqual([['Thin', 100], ['ExtraLight', 200], ['Light', 300], ['Regular', 400], ['Medium', 500], ['SemiBold', 600], ['Bold', 700], ['ExtraBold', 800], ['Black', 900]]);
    const w = { ...DEFAULT_WEIGHTS, semibold: 500, regular: 300, extrabold: 850 };
    expect(['Semi Bold', 'DemiBold', 'SemiBold Italic', 'Book', 'Normal', '', 'Heavy', 'UltraBold', 'Ultra-Light'].map(s => weightOf(s, w))).toEqual([500, 500, 500, 300, 300, 300, 850, 850, 200]);
    expect(weightOf('Condensed', w)).toBeNull();
    expect(weightOf('Bold', null)).toBe(700);
  });
  it('formatStyle·planFontInfo가 매핑을 씀, 표에 없는 이름은 그대로', () => {
    const weights = { ...DEFAULT_WEIGHTS, semibold: 500 };
    expect(formatStyle(raw({ style: 'SemiBold' }), 1, { weights }).lines[1]).toBe('font-weight: 500; /* semibold */');
    expect(formatStyle(raw({ style: 'Condensed' }), 1, { weights }).lines[1]).toBe('font-weight: condensed;');
    const p = planFontInfo(sectionsOf([T(1, B(0, 0, 50, 20), [raw({ style: 'SemiBold' })])]), { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 1, weights });
    expect(p.blocks[0].parts[0].lines[1]).toBe('font-weight: 500; /* semibold */');
  });
  it('같은 숫자가 돼도 주석(스타일 이름)이 달라 카드는 따로', () => {
    const weights = { ...DEFAULT_WEIGHTS, semibold: 500 };
    const p = planFontInfo(sectionsOf([G(1, 'A', [T(1, B(0, 0, 50, 20), [raw({ style: 'SemiBold' })]), T(2, B(0, 40, 50, 60), [raw({ style: 'Medium' })])])]),
      { canvasW: 1700, canvasH: 3000, contentRight: 1500, designRight: 750, occupied: [], scale: 1, weights });
    expect(p.blocks[0].parts.map(q => q.lines[1])).toEqual(['font-weight: 500; /* semibold */', 'font-weight: 500; /* medium */']);
  });
  it('cleanWeights: 1~1000 정수만, 아니면 기본값 / setWeight: 잘못된 값은 전 값 그대로', () => {
    expect(cleanWeights({ bold: 650, thin: 0, light: 'x', medium: 500.5, black: 1001, semibold: '550', nope: 1 })).toEqual({ ...DEFAULT_WEIGHTS, bold: 650, semibold: 550 });
    expect(cleanWeights(null)).toEqual(DEFAULT_WEIGHTS);
    const w = { ...DEFAULT_WEIGHTS, bold: 650 };
    expect(setWeight(w, 'bold', '750')).toEqual({ ...w, bold: 750 });
    for (const bad of ['', 'abc', '0', '1001', '7.5', '-100']) expect(setWeight(w, 'bold', bad)).toEqual(w);
    expect(setWeight(w, 'nope', '500')).toEqual(w);
  });
});
