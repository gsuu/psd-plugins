# psd-plugins

디자이너·퍼블리셔용 포토샵 플러그인 모음.

## font-info — 폰트 정보 (PSD Diff)

PSD에서 레이어를 선택하고 [폰트 정보 넣기]를 누르면, 선택한 글자·테두리 옆에 퍼블리셔가 바로 복사할 수 있는 CSS 카드를 붙입니다.

- 카드: 흰 둥근 카드 + 회색 테두리, 회색 점선 연결선 + 점
- 글자: `font-size` / `font-weight` / `line-height`(배율, 자동이면 생략) / `letter-spacing`(0이면 생략) / `color` — 전부 소문자
- 테두리·둥근 모서리 박스: `border` / `border-radius`
- 선택한 부분만, 쌓아 가기 (같은 레이어를 다시 넣으면 그 카드만 바뀜). 숨긴 레이어는 뺌
- 원본 레이어는 절대 안 건드림, 넣기 한 번 = 실행 취소 한 번, 실패하면 전부 되돌림
- 우리 그룹 이름은 `# 폰트 정보`. 캔버스를 늘렸을 때 원래 크기는 문서 XMP(`psddiff:OriginalSize`)에

### 개발

```
npm install
npm test                 # vitest
npm run build            # release/PSD-Diff-photoshop.ccx
npm run build:selftest   # release/PSD-Diff-photoshop-selftest.ccx (자체 검사 버튼 포함, 별도 id)
```

자체 검사 보고서 위치는 빌드할 때 `SELFTEST_REPORT_DIR`로 정합니다.

### psd-diff 앱과의 약속

`shared/contract.js`, `shared/xmp.js`는 gsuu/psd-diff의 `src/core/psd-extract.js`·`estimate.js`·`xmp.js`와 같은 내용입니다. 그룹 이름·XMP 키를 바꾸면 양쪽을 같이 바꿔야 합니다.

자세한 결정 기록: `docs/font-info-spec.md`
