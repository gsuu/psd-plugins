// psd-diff 앱(gsuu/psd-diff)과 같이 쓰는 약속 (계약). 바꾸면 psd-diff의 src/core/psd-extract.js·estimate.js·xmp.js도 같이 바꿀 것
// - 우리 그룹 이름 '# 폰트 정보' (예전 '# 폰트 정보 (원래 크기 W×H)'도 읽음), 대신 남기는 숨긴 레이어 '원래 크기 W×H'
// - 원래 캔버스 크기 XMP: shared/xmp.js (psddiff:OriginalSize)
// - 메모 그룹 판단, 시안 작업 폭, 모바일 시안 판단

// 메모 그룹: 이름이 #으로 시작하거나 "퍼블"·"메모"·"시스템폰트"가 들어간 그룹
export const isMemoGroup = name => /^\s*#/.test(name || '') || /퍼블|메모|시스템\s*폰트/.test(name || '');

// 폰트 정보 그룹 이름
export const FONT_INFO_RE = /^# 폰트 정보(?: \(원래 크기 (\d+)×(\d+)\))?$/;
// 원래 크기를 XMP에 못 쓸 때 대신 남기는 숨긴 레이어 이름
export const SIZE_LAYER_RE = /^원래 크기 (\d+)×(\d+)$/;
export const sizeLayerName = (w, h) => `원래 크기 ${w}×${h}`;

// 시안의 실제 작업 폭: 왼쪽 끝(≤5px)에서 시작하는 넓은 레이어(200px 이상, 캔버스 95% 미만)들의 오른쪽 끝 최빈값
export function contentWidth(psd) {
  const count = new Map();
  const visit = (l, top) => {
    if (l.hidden || (l.children && isMemoGroup(l.name))) return;
    if (l.children) { l.children.forEach(c => visit(c, false)); return; }
    const w = (l.right ?? 0) - (l.left ?? 0);
    if ((l.left ?? 0) <= 5 && w > 200 && w < psd.width * 0.95) {
      const r = Math.round(l.right / 10) * 10;
      count.set(r, (count.get(r) || 0) + 1);
    }
  };
  (psd.children || []).forEach(l => visit(l, true));
  const [best] = [...count].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 3 ? best[0] : null;
}

// 파일 이름·폭으로 모바일 시안인지
export function isMobilePsd(fileName, psdWidth) {
  const name = (fileName || '').replace(/\.psd$/i, '');
  const mobile = /(^|[_\-\s.])(mo|m|mobile)$/i.test(name) || /(^|[_\-\s])mo([_\-\s]|$)/i.test(name);
  const pc = /(^|[_\-\s])pc([_\-\s]|$)/i.test(name);
  return mobile || (!pc && psdWidth < 1000);
}
