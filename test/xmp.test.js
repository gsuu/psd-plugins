import { describe, it, expect } from 'vitest';
import { readOriginalSize, setOriginalSize, removeOriginalSize, minimalPacket, sizeOk, XMP_NS } from '../font-info/xmp.js';

// 포토샵이 쓰는 모양과 비슷한 패킷 (다른 이름공간·요소·속성이 섞여 있음)
const PS = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 9.1-c002">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
    xmp:CreatorTool="Adobe Photoshop 26.0 (Macintosh)"
    xmp:CreateDate="2026-12-01T10:00:00+09:00"
    photoshop:ColorMode="3">
   <photoshop:DocumentAncestors>
    <rdf:Bag>
     <rdf:li>adobe:docid:photoshop:1234</rdf:li>
    </rdf:Bag>
   </photoshop:DocumentAncestors>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

describe('XMP 원래 크기 (F46)', () => {
  it('다른 이름공간이 있는 패킷에 넣기: 첫 rdf:Description 시작 태그 끝에 선언+값, 나머지는 그대로', () => {
    const out = setOriginalSize(PS, { width: 2507, height: 16900 });
    expect(out).toContain(`photoshop:ColorMode="3" xmlns:psddiff="${XMP_NS}" psddiff:OriginalSize="2507x16900">`);
    expect(out.replace(` xmlns:psddiff="${XMP_NS}" psddiff:OriginalSize="2507x16900"`, '')).toBe(PS);
    expect(readOriginalSize(out)).toEqual({ width: 2507, height: 16900 });
  });
  it('이미 있으면 값만 바꿈 (속성 꼴·요소 꼴, 다른 접두어도)', () => {
    const once = setOriginalSize(PS, { width: 100, height: 200 });
    const twice = setOriginalSize(once, { width: 300, height: 400 });
    expect(twice).toBe(once.replace('100x200', '300x400'));
    const el = PS.replace('<photoshop:DocumentAncestors>', `<pd:OriginalSize>10x20</pd:OriginalSize>\n   <photoshop:DocumentAncestors>`).replace('xmlns:xmp=', `xmlns:pd="${XMP_NS}"\n    xmlns:xmp=`);
    expect(readOriginalSize(el)).toEqual({ width: 10, height: 20 });
    expect(setOriginalSize(el, { width: 30, height: 40 })).toBe(el.replace('10x20', '30x40'));
  });
  it('지우기: 우리 값과 선언만, 넣기 전과 똑같아짐. 없으면 그대로', () => {
    const out = setOriginalSize(PS, { width: 2507, height: 16900 });
    expect(removeOriginalSize(out)).toBe(PS);
    expect(removeOriginalSize(PS)).toBe(PS);
    expect(readOriginalSize(removeOriginalSize(out))).toBeNull();
    // 요소 꼴도
    const el = PS.replace('<photoshop:DocumentAncestors>', `<pd:OriginalSize>10x20</pd:OriginalSize>\n   <photoshop:DocumentAncestors>`).replace('xmlns:xmp=', `xmlns:pd="${XMP_NS}"\n    xmlns:xmp=`);
    const r = removeOriginalSize(el);
    expect(readOriginalSize(r)).toBeNull();
    expect(r).not.toContain(XMP_NS);
  });
  it('패킷이 없으면 최소 패킷, rdf:Description이 없으면 새로 만듦', () => {
    expect(setOriginalSize('', { width: 1, height: 2 })).toBe(minimalPacket({ width: 1, height: 2 }));
    expect(setOriginalSize(null, { width: 1, height: 2 })).toBe(minimalPacket({ width: 1, height: 2 }));
    expect(readOriginalSize(minimalPacket({ width: 750, height: 2000 }))).toEqual({ width: 750, height: 2000 });
    const bare = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"></rdf:RDF></x:xmpmeta>';
    const out = setOriginalSize(bare, { width: 5, height: 6 });
    expect(readOriginalSize(out)).toEqual({ width: 5, height: 6 });
    expect(out.startsWith('<x:xmpmeta')).toBe(true);
  });
  it('따옴표 안의 > 는 태그 끝이 아님, 스스로 닫는 Description도', () => {
    const tricky = PS.replace('photoshop:ColorMode="3">', 'photoshop:ColorMode="3" xmp:Label="a>b">');
    expect(setOriginalSize(tricky, { width: 1, height: 1 })).toContain('xmp:Label="a>b" xmlns:psddiff=');
    const self = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmp:A="1"/></rdf:RDF></x:xmpmeta>';
    expect(setOriginalSize(self, { width: 1, height: 2 })).toContain(`xmp:A="1" xmlns:psddiff="${XMP_NS}" psddiff:OriginalSize="1x2"/>`);
    expect(removeOriginalSize(setOriginalSize(self, { width: 1, height: 2 }))).toBe(self);
  });
  it('모양이 이상하면 null (숨긴 레이어로 대신), 읽기는 null', () => {
    expect(setOriginalSize('<x:xmpmeta>깨진', { width: 1, height: 1 })).toBeNull();
    expect(setOriginalSize('<rdf:RDF><rdf:Description rdf:about="', { width: 1, height: 1 })).toBeNull();
    expect(removeOriginalSize('깨진')).toBeNull();
    expect(readOriginalSize('깨진')).toBeNull();
    expect(readOriginalSize(null)).toBeNull();
    expect(readOriginalSize(setOriginalSize(PS, { width: 1, height: 1 }).replace('1x1', 'abc'))).toBeNull();
    // 다른 이름공간의 OriginalSize는 우리 것이 아님
    expect(readOriginalSize(PS.replace('photoshop:ColorMode="3"', 'photoshop:ColorMode="3" other:OriginalSize="1x1"'))).toBeNull();
  });
  it('sizeOk: 0보다 크고 지금 캔버스를 넘지 않음', () => {
    expect(sizeOk({ width: 750, height: 2000 }, { width: 1600, height: 2000 })).toBe(true);
    expect(sizeOk({ width: 1700, height: 2000 }, { width: 1600, height: 2000 })).toBe(false);
    expect(sizeOk({ width: 0, height: 2000 }, { width: 1600, height: 2000 })).toBe(false);
    expect(sizeOk(null, { width: 1, height: 1 })).toBe(false);
  });
});
