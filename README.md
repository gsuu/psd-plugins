# psd-plugins

디자이너·퍼블리셔용 포토샵 플러그인.

## css-note — 레이어 CSS 카드 (예전 이름: font-info / PSD Diff 플러그인)

이름 변경: css-note (2026-12-08). 폴더 `css-note/`, 플러그인 id `com.cttd.cssnote`. PSD 안 그룹 이름 `# 폰트 정보`, XMP 키, `shared/` 약속은 그대로(PSD Diff 앱이 읽음).

PSD에서 레이어를 선택하고 [폰트 정보 넣기]를 누르면, 선택한 글자·도형·이미지 레이어 옆에 퍼블리셔가 바로 복사할 수 있는 CSS 카드를 붙입니다 (표준 CSS 속성만).

- 카드: 흰 둥근 카드 + 회색 테두리, 회색 점선 연결선 (점 없음, F47)
- 글자: `font-size` / `font-weight` / `line-height`(배율, 자동이면 생략) / `letter-spacing`(0이면 생략) / `color` — 전부 소문자
- 글자 레이어 속성: `text-align`(왼쪽이면 생략) / `text-shadow` / `opacity` — 글자 획(레이어 스타일 획)은 안 씀 (F53)
- 도형(채우기·벡터 모양): `width` / `height` / `background-color` 또는 `background: linear-gradient(…)` / `border` / `border-radius` / `box-shadow`(inset 포함) / `opacity` / `mix-blend-mode`
- 이미지(픽셀·스마트 오브젝트): `width` / `height` / `border`(레이어 스타일 획) / `box-shadow` / `opacity` / `mix-blend-mode`
- [굵기 설정]: 굵기 이름 → 숫자 표(Thin 100 … Black 900, 별칭은 대표 줄로)를 사이트에 맞게 바꿈 (기억됨, [기본값으로])
- 패널 체크로 넣을 정보를 정함 (기억됨): 폰트 정보(font-size … text-align) / 박스 정보(width·height·배경·border·border-radius) / 세부 정보(그림자·opacity·mix-blend-mode·주석)
- 기본값(0, 1, normal)은 생략, 2배 시안은 px 절반. 조정 레이어·마스크·필터·스마트 오브젝트 안쪽은 건너뜀
- 선택한 부분만, 쌓아 가기 (같은 레이어를 다시 넣으면 그 카드만 바뀜). 숨긴 레이어는 뺌
- 원본 레이어는 절대 안 건드림, 넣기 한 번 = 실행 취소 한 번, 실패하면 전부 되돌림
- 우리 그룹 이름은 `# 폰트 정보`. 캔버스를 늘렸을 때 원래 크기는 문서 XMP(`psddiff:OriginalSize`)에

### 개발

```
npm install
npm test                 # vitest
npm run build            # release/css-note/css-note.ccx
npm run build:selftest   # release/dev/css-note-selftest.ccx (자체 검사 버튼 포함, 별도 id com.cttd.cssnote.selftest)
```

자체 검사 보고서 위치는 빌드할 때 `SELFTEST_REPORT_DIR`로 정합니다.

### psd-diff 앱과의 약속

`shared/contract.js`, `shared/xmp.js`는 gsuu/psd-diff의 `src/core/psd-extract.js`·`estimate.js`·`xmp.js`와 같은 내용입니다. 그룹 이름·XMP 키를 바꾸면 양쪽을 같이 바꿔야 합니다.

자세한 결정 기록: `docs/font-info-spec.md`
