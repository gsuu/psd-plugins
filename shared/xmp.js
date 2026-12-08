// 원래 캔버스 크기를 문서 XMP에 (F46): 우리 이름공간 값 하나만 넣고·바꾸고·지움. 나머지 글자는 한 글자도 안 바꿈.
// 순수 문자열 처리 (포토샵 API 없음). 모양이 이상한 패킷이면 null (→ 숨긴 레이어로 대신 남김)
export const XMP_NS = 'https://cttd.co.kr/ns/psd-diff/1.0/';
export const XMP_PREFIX = 'psddiff';
const PROP = 'OriginalSize';

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 우리 이름공간을 선언한 접두어 (다른 도구가 바꿨을 수도 있음). 없으면 null
const prefixOf = xmp => {
  const m = new RegExp(`xmlns:([A-Za-z_][\\w.-]*)="${esc(XMP_NS)}"`).exec(xmp);
  return m ? m[1] : null;
};
const valueRe = p => [
  new RegExp(`(\\s${esc(p)}:${PROP}=")([^"]*)(")`), // 속성 꼴
  new RegExp(`(<${esc(p)}:${PROP}>)([^<]*)(</${esc(p)}:${PROP}>)`), // 요소 꼴
];
const ok = xmp => typeof xmp === 'string' && /<rdf:RDF[\s>]/.test(xmp) && xmp.includes('</rdf:RDF>');
const fmt = ({ width, height }) => `${Math.round(width)}x${Math.round(height)}`;

// 값 읽기: { width, height } 또는 null
export function readOriginalSize(xmp) {
  if (typeof xmp !== 'string') return null;
  const p = prefixOf(xmp);
  if (!p) return null;
  for (const re of valueRe(p)) {
    const m = re.exec(xmp);
    if (!m) continue;
    const v = /^\s*(\d+)\s*x\s*(\d+)\s*$/.exec(m[2]);
    return v ? { width: +v[1], height: +v[2] } : null;
  }
  return null;
}

// 패킷이 없을 때 최소 패킷
export const minimalPacket = size => `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/">\n <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n  <rdf:Description rdf:about="" xmlns:${XMP_PREFIX}="${XMP_NS}" ${XMP_PREFIX}:${PROP}="${fmt(size)}"/>\n </rdf:RDF>\n</x:xmpmeta>\n<?xpacket end="w"?>`;

// 시작 태그 끝 ('>' 또는 '/>')의 위치: 따옴표 안의 '>'는 건너뜀
function tagEnd(s, from) {
  let q = null;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c;
    else if (c === '>') return s[i - 1] === '/' ? i - 1 : i;
  }
  return -1;
}

// 값 넣기·바꾸기: 새 패킷 문자열, 모양이 이상하면 null
export function setOriginalSize(xmp, size) {
  if (xmp == null || xmp === '') return minimalPacket(size);
  if (!ok(xmp)) return null;
  const v = fmt(size);
  const p = prefixOf(xmp);
  if (p) {
    for (const re of valueRe(p)) if (re.test(xmp)) return xmp.replace(re, (_, a, _b, c) => `${a}${v}${c}`);
  }
  const prefix = p || XMP_PREFIX;
  const add = `${p ? '' : ` xmlns:${XMP_PREFIX}="${XMP_NS}"`} ${prefix}:${PROP}="${v}"`;
  const d = /<rdf:Description[\s/>]/.exec(xmp);
  if (d) {
    const end = tagEnd(xmp, d.index);
    if (end < 0) return null;
    return xmp.slice(0, end) + add + xmp.slice(end);
  }
  const close = xmp.lastIndexOf('</rdf:RDF>');
  return `${xmp.slice(0, close)}<rdf:Description rdf:about=""${add}/>${xmp.slice(close)}`;
}

// 값 지우기: 우리 값과 (더 쓰는 곳이 없으면) 우리 이름공간 선언만 지움. 없으면 그대로, 모양이 이상하면 null
export function removeOriginalSize(xmp) {
  if (xmp == null || xmp === '') return xmp ?? '';
  if (!ok(xmp)) return null;
  const p = prefixOf(xmp);
  if (!p) return xmp;
  let out = xmp
    .replace(new RegExp(`\\s${esc(p)}:${PROP}="[^"]*"`), '')
    .replace(new RegExp(`\\s*<${esc(p)}:${PROP}>[^<]*</${esc(p)}:${PROP}>`), '');
  // 우리 접두어를 더 쓰는 곳이 없으면 선언도 지움 (xmlns:psddiff 자체는 '[<\s/]psddiff:'에 안 걸림)
  if (!new RegExp(`[<\\s/]${esc(p)}:[A-Za-z]`).test(out)) out = out.replace(new RegExp(`\\sxmlns:${esc(p)}="${esc(XMP_NS)}"`), '');
  return out; // 값을 넣을 때 새로 만든 빈 rdf:Description은 남겨 둠 (해 없음, 다른 사람 것을 지울 위험 없음)
}

// 원래 크기 값이 말이 되는지: 0보다 크고 지금 캔버스보다 크지 않음
export const sizeOk = (s, canvas) => !!s && s.width > 0 && s.height > 0 && (!canvas || (s.width <= canvas.width && s.height <= canvas.height));
