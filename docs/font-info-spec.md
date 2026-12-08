# PSD Diff 포토샵 플러그인: 폰트 정보 넣기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps use `- [ ]`.

**Goal:** 디자이너가 손으로 적던 글자 정보(폰트·굵기·크기·행간·자간·색)를 포토샵 플러그인 버튼 하나로 PSD 옆 메모 공간에 구역별로 넣는다.

**Architecture:** UXP 플러그인 패널. 열린 문서의 글자 레이어와 스타일을 읽어(DOM + batchPlay textKey), 순수 함수로 구역·스타일·배치를 계산하고, 포토샵 API로 `# 폰트 정보 (원래 크기 W×H)` 그룹 안에 구역별 설명 글자와 글자 옆 작은 표시(A, B…)를 만든다. 메모 공간이 모자라면 캔버스를 오른쪽(필요하면 아래)으로 늘린다(왼쪽 위 기준). 수정 요청 결과물(PNG)과는 관계없다.

**Tech Stack:** Photoshop UXP (manifest v5, 포토샵 2026·2027), esbuild, vitest.

**Spec:** 이 문서 "결정 사항" (2026-12-07 21:11~21:12 지수 확정).

## 결정 사항
- 적는 정보: 폰트·굵기, 크기, 행간, 자간, 글자색
- 2배 시안은 절반 값(실제 px). 기본 배율은 `isMobilePsd(문서 이름, 폭)`이면 2, 아니면 1. 패널에서 1배/2배 바꿀 수 있음
- 시안 옆 메모 공간에 적음. 공간이 모자라면 캔버스를 오른쪽으로 늘림 (기존 디자인은 왼쪽 그대로)
- 구역별로: 구역 = 맨 위 그룹. 맨 위가 그룹 하나로 전체를 감싸면 그 안쪽 그룹들 (`toggleBase`와 같은 기준). 숨김·메모 그룹(`#`로 시작, 퍼블·메모·시스템폰트) 제외. 그룹 밖 맨 위 글자 레이어들은 "기타" 구역
- 구역 안에서 같은 스타일은 한 번만. 각 글자 레이어 옆에 작게 표시(A, B…, 구역마다 A부터). 한 레이어에 스타일이 여러 개면 "A·B"
- 연결선 (21:19 지수: "피그마 주석처럼"): 모든 글자 레이어에서 메모 공간의 해당 스타일 라벨(A, B…) 줄까지 선을 그음. 경로: 글자 오른쪽 끝 세로 가운데 → 시안 오른쪽(메모 열 왼쪽 20·k 지점)까지 가로 → 라벨 줄 높이까지 세로 → 라벨 앞 4·k 지점까지 가로. 한 레이어에 스타일이 여럿이면 첫 라벨로. 선 1px(×배율), 색 #E5322D. A·B 표시도 유지
- 원본 보호: v1에서 만든 장치 그대로 (batchPlay 오류 시 중단, 새로 만든 레이어인지·최상위인지 확인, 첫 레이어가 그룹 안에 생기면 그 레이어만 꺼냄, 문서 id 확인, 실행 취소 한 번에 전부, 실패 시 전부 되돌림). 원본 레이어의 이름·위치·순서·효과는 절대 바꾸지 않음
- 다시 넣으면 우리 그룹을 지우고 원래 크기로 되돌린 뒤 새로 넣음. [폰트 정보 지우기]는 우리 그룹을 지우고 원래 크기로
- PSD Diff 비교에서는 `#` 그룹이라 자동으로 빠짐

## Global Constraints
- 그룹 이름 정확히 `# 폰트 정보 (원래 크기 {W}×{H})` (최상위 그룹, 이름 완전 일치 /^# 폰트 정보 \(원래 크기 (\d+)×(\d+)\)$/)
- 구역 그룹 이름 `{구역 이름}`, 그 안 `설명`(글자 레이어 하나, 여러 줄), 표시 레이어 이름 `{라벨} 표시`, 연결선 레이어 이름 `{라벨} 연결선` (선 셰이프 여러 개는 그 레이어 이름 그대로 반복 가능)
- 설명 형식 (21:15 지수: "피그마처럼, 코드 형식이나 속성 값 형식") — 패널에서 형식 선택, 기본 코드 형식. 구역마다 한 블록, 블록 첫 줄은 구역 이름, 스타일 사이 빈 줄 하나
  코드 형식:
  ```
  A
  font-family: Pretendard;
  font-weight: 700; /* Bold */
  font-size: 16px;
  line-height: 24px; /* 1.5 */
  letter-spacing: -0.05em;
  color: #111111;
  ```
  속성 값 형식:
  ```
  A  Pretendard / Bold 700
     Size 16px · Line height 24px (1.5) · Letter spacing -0.05em · Color #111111
  ```
  - font-family: 패밀리 이름 (app.fonts family; 못 찾으면 PostScript 이름). 공백 있으면 그대로(따옴표 없음)
  - font-weight: 스타일 이름 → 숫자 (Thin 100, ExtraLight/UltraLight 200, Light 300, Regular/Normal/Book 400, Medium 500, SemiBold/DemiBold 600, Bold 700, ExtraBold/UltraBold/Heavy 800, Black 900; 대소문자·공백·하이픈 무시, Italic 등 뒷말 무시). 모르면 `font-weight: {스타일 이름};`처럼 이름만, 속성 형식은 `/ {스타일 이름}`
  - 숫자: 소수 첫째 자리까지, 끝의 .0 없앰 (16, 16.5, -0.5)
  - 행간 (21:17): 값이 있으면 `{px}px; /* {px/size} */` (비율, 소수 둘째 자리까지, 끝 0 없앰: 1.5, 1.45). 자동이면 코드 `line-height: normal; /* {자동행간%/100} */`(예 1.2), 속성 `Line height 자동 ({비율})`
  - 자간 (21:17): em 단위 = tracking / 1000 (배율과 무관), 소수 셋째 자리까지 끝 0 없앰: -0.05em, -0.025em, 0em
  - 색: `#RRGGBB` 대문자
- 위치: 메모 열 x = (원래 문서의 보이는 모든 레이어 오른쪽 끝 중 최댓값, 캔버스 폭으로 자름) + 40. 블록 y = max(구역 위쪽, 앞 블록 아래 + 24). 블록 폭 560px 기준(코드 형식은 스타일마다 7줄). 필요한 캔버스 = max(원래 폭, 메모 열 x + 600) × max(원래 높이, 마지막 블록 아래 + 40)
- 글자 크기(설명·표시): `round(14 × max(1, 시안 폭 / 1000)) × 배율`px — 2배 시안이면 28px로 보여 실제 14px 느낌
- 색: 설명 글자 `#E5322D`, 표시(A, B) 글자 `#E5322D`
- 패널 문구 (금지어 고르다/골라, 자리(위치), 모음, 집약 없음):

| 위치 | 문구 |
|---|---|
| 상태 | 구역 {s}개 · 글자 스타일 {n}개 · {배율}배 시안으로 적어요 |
| 배율 바꾸기 | 1배 / 2배 (라디오) |
| 형식 | 코드 형식 / 속성 값 형식 (라디오, 기본 코드 형식, 마지막 선택 기억) |
| 버튼 | 폰트 정보 넣기 · 폰트 정보 지우기 · 새로 읽기 |
| 넣은 후 | 폰트 정보를 넣었어요 · 구역 {s}개, 스타일 {n}개 |
| 지운 후 | 폰트 정보를 지우고 캔버스를 원래 크기로 돌려놨어요 |
| 글자 없음 | 보이는 글자 레이어가 없어요 |
| PSD 없음 | PSD를 먼저 열어 주세요 |
| 실패 | 폰트 정보를 넣지 못해 원래대로 되돌렸어요 |

- 버전 0.3.0, manifest id `com.cttd.psddiff`, 이름 "PSD Diff"
- 기반 코드: 브랜치 `feat/photoshop-plugin`의 `photoshop-plugin/`(build.mjs, draw.js의 안전 장치, selftest 구조)에서 필요한 것만 가져온다. 검수 결과(marks·results·PNG) 관련 코드는 가져오지 않는다

## Tasks

### Task A: 순수 계산 모듈 (`photoshop-plugin/fontinfo.js`, 테스트 `test/fontinfo.test.js`)
Interfaces (Produces):
- `formatStyle(raw, scale) → { key, text }` — raw `{ fontName, family, style, sizePx, leadingPx|null, autoLeadingPct=120, tracking, color:{r,g,b} }`
- `sectionsOf(tree) → [{ name, rect, texts:[{ id, name, rect, styles:[raw] }] }]` — tree `[{ id, name, kind:'group'|'text'|'layer', visible, bounds:{left,top,right,bottom}, children?, styles? }]`, 위→아래 순서, toggleBase 규칙, 메모 그룹·숨김 제외, 그룹 밖 맨 위 글자는 "기타"
- `planFontInfo(sections, { canvasW, canvasH, contentRight, designWidth, scale }) → { canvas:{width,height}, blocks:[{ name, x, y, text, tags:[{ layerId, label, x, y }] }], styleCount, sectionCount }`
- `GROUP_RE`, `groupName(w,h)`, `originalSize(name)`, `isInfoGroup({name, kind})`
TDD: 숫자 형식, 자동 행간, 자간 계산(2배), 색 대문자, 같은 스타일 합치기, 한 레이어 여러 스타일 "A·B", 구역 나누기(감싼 그룹 하나 / 그룹 밖 글자 → 기타 / 메모 그룹 제외 / 숨김 제외), 블록 겹침 밀기, 캔버스 늘림 계산, 그룹 이름 왕복·엄격 일치.

### Task B: 플러그인 (manifest·index.html·main.js·read.js·draw.js·build.mjs·selftest)
- read.js: 열린 문서에서 tree 만들기. 글자 레이어 스타일은 batchPlay `get` textKey로 textStyleRange 전체 읽기(구간별 스타일 → raw 목록), 크기 단위(pt면 해상도로 px 환산), 자동 행간 여부·비율, tracking, 색. family/style은 app.fonts에서 PostScript 이름으로 찾기
- draw.js: feat/photoshop-plugin의 안전 장치(modal, play, mine, group, selectTop, clearOld) 가져와 폰트 정보용으로: clearOld → resizeCanvas → 구역별 설명 글자 + 표시 글자 생성(모두 최상위·새 id 확인) → 구역 그룹 → 전체 그룹 `groupName(W,H)` → 맨 위로
- main.js: 상태·배율 라디오·버튼, 문구 표 그대로
- selftest(--selftest 빌드): 포토샵 안에서 fixture 만들기(일반, 감싼 그룹 하나, 펼치고 선택한 그룹, 대지, 클리핑된 맨 위 레이어, 스마트 오브젝트+효과, 배경 레이어, 144dpi, 한 레이어 여러 스타일, 메모 공간이 이미 있는 1100폭 모바일), 넣기 → 원본 스냅샷 비교(배경은 원래 캔버스로 잘라 비교) → 실행 취소 한 번 → 처음과 같음 → 다시 넣기 두 번 → 그룹 하나·캔버스 한 번만 → 지우기 → 처음과 같음. 설명 글자 내용이 기대 형식인지 검사. 보고서 `~/Downloads/PSD Diff/selftest-report.json`
- 빌드: 정식 `PSD-Diff-photoshop.ccx`, 자체 검사 `PSD-Diff-photoshop-selftest.ccx` (id `com.cttd.psddiff.selftest`)

### Task C: 기기 확인 (지수 맥, 컴퓨터 사용)
자체 검사 빌드 설치 → [자체 검사] → 보고서 읽기 → 실패 고침 반복 → 정식 빌드로 실제 시안 하나에서 눈으로 확인.

## 변경 (2026-12-08 10:02~10:04, 지수 확정: 실제 디자이너 메모 방식에 맞춤)
디자이너들이 실제로 넣던 방식(시안 옆 회색 메모 영역에 노란 굵은 글씨로 "글자 내용 / 굵기 / 크기")을 기준으로 바꾼다.

### Task E: 디자이너 형식 (기본)
- 패널 형식 라디오 3개: `디자이너 형식`(기본) · `코드 형식` · `속성 값 형식`. 마지막 선택 기억
- 디자이너 형식 블록(구역마다, 구역 이름 줄 없음 — 글자 내용이 제목 역할):
  ```
  {해당 스타일을 쓰는 글자 레이어 내용, 레이어마다 한 줄씩(레이어 안 줄바꿈은 그대로 줄로), 한 줄 최대 40자(넘으면 …), 레이어 최대 3개 + "외 {n}곳"}
  {스타일 이름} / {크기}px / 행간 {px}px / 자간 {em}em
  (빈 줄)
  ```
  - 스타일 이름: 포토샵 폰트 스타일 이름 그대로(SemiBold, Bold, Regular…). 못 찾으면 PostScript 이름 뒤쪽(F13 규칙)
  - 행간: 값이 있으면 `행간 {px}px`, 자동이면 `행간 자동({크기×비율}px)`. 숫자 규칙은 기존과 같음(배율 적용, 소수 첫째 자리)
  - 자간: `자간 {em}em` (기존 em 규칙)
  - 폰트 패밀리·색은 디자이너 형식에서는 쓰지 않음
- 글자 색 `#FFE600`, 굵게: 맥 `AppleSDGothicNeo-Bold`, 윈도우 `MalgunGothicBold`. (코드·속성 형식은 지금처럼 빨강·보통)
- 표시·연결선: 디자이너 형식에서는 기본으로 그리지 않음. 설명 블록 위쪽과 해당 글자 레이어 위쪽의 세로 거리가 `150 × 배율`px(2배 시안 300px)를 넘으면 그 글자 레이어에만 연결선을 그림: 글자 오른쪽 끝 → 블록 안에서 그 레이어 내용이 적힌 줄(내용이 "외 n곳"에 묶였으면 스타일 줄)까지, 기존 꺾인 선 규칙. 디자이너 형식에는 A·B 라벨이 없으므로 표시 글자는 만들지 않고 선 끝(글자 쪽)에 지름 6·k px 점 하나. 코드·속성 형식은 지금처럼 모든 글자에 그림
- 위치: 시안 바로 옆 메모 영역의 빈 곳
  - 시안 오른쪽 끝(designRight): PSD Diff `contentWidth`와 같은 규칙(왼쪽 끝 5px 이내에서 시작하고 폭 200px 이상·캔버스 95% 미만인 레이어들의 오른쪽 끝 최빈값, 3개 이상일 때). 없으면 지금처럼 contentRight
  - 메모 열 x = designRight + 40·k
  - 이미 있는 것(피해야 할 것): designRight 오른쪽에 있는 보이는 레이어 중, 그 영역을 거의 다 덮는 바탕 레이어(메모 영역 면적의 50% 이상)를 뺀 나머지(디자이너 메모 글자·이미지 등)
  - 블록 y = 구역 위쪽에서 시작해, 피해야 할 것·앞 블록과 겹치지 않는 첫 위치로 아래로 밂(간격 24·k)
  - 블록이 캔버스 오른쪽·아래를 넘을 때만 캔버스를 늘림(왼쪽 위 기준, 기존 규칙)
- 테스트: 디자이너 형식 문자열, 레이어 3개 초과 "외 n곳", 40자 자르기, 레이어 안 줄바꿈, 자동 행간 표기, 멀어졌을 때만 표시·선, designRight 계산, 바탕 레이어 무시·메모 글자 피하기, 캔버스를 안 늘려도 되는 경우
- 자체 검사: j-mobile-1100-memo에 디자이너 메모 글자 하나 + 회색 바탕 레이어를 넣어, 우리 블록이 메모 글자와 겹치지 않고 회색 영역 안에 들어가는지 확인. 기본 형식 바뀐 것 반영

## 변경 (2026-12-08 카드 형식만)
- 지수 결정: "다 빼고 카드형식만 사용하려고 함". 디자이너·코드·속성 값 형식은 없앰. 위의 형식별 내용은 기록으로만 남김
- 패널: 형식 라디오 없음(배율 1배/2배, 넣기·지우기·새로 읽기만). 예전에 저장한 형식 값은 쓰지 않음
- 계획(`planFontInfo`)은 늘 카드: 스타일마다(멀리 흩어지면 덩어리마다, F27) 흰 카드 하나 = 글자 내용 줄들(레이어 최대 3개 + "외 n곳", 레이어당 2줄, 40자) + `{스타일} / {크기}px / 행간 … / 자간 …em`(폰트가 여럿이면 앞에 패밀리, F21) + 사방 16·k 여백, 모서리 12·k
- 글자 #222222(굵게), 카드 #FFFFFF, 연결선·점 #999999 점선(4·k/4·k, 안 되면 실선). 연결선은 카드마다 꼭 하나(카드 첫 글자 → 카드 왼쪽 끝), 대지 문서는 없음
- 배치는 그대로: 메모 영역 빈 곳(F24), 메모 글자만 피함·멀리 밀리면 겹쳐도 글자 옆(F29), 그래도 멀면 원래 캔버스 오른쪽 넘침 영역(F28). 메모 글자 빼기 F18/F20/F23 그대로
- 자체 검사: 모든 케이스가 카드. j 메모 영역 문서는 폭 1700(회색 750~1700): 1600에서는 카드(830 + 약 820)가 오른쪽으로 넘쳐 "캔버스 그대로" 검사를 할 수 없어서

## 변경 (2026-12-08 카드 글자 = CSS)
- 지수 결정: "그 모카스튜디오촬영 이런 글씨는 안나와도 될듯 / 그리고 자간 0이면 표시 안함" (F31), 카드 글자는 퍼블리셔가 포토샵 글자 레이어에서 그대로 복사하는 CSS (F32)
- 카드 = 스타일(덩어리, F27)마다 하나, 글자 내용·"외 n곳" 없음. 연결선은 그대로 카드마다 하나(덩어리 첫 글자)
- 카드 글자 (줄 순서 고정):
  ```
  font-size: {px}px;
  font-weight: {숫자}; /* {스타일} */        ← 폰트가 여럿이면 /* {패밀리} {스타일} */ (F21), 숫자를 모르면 font-weight: {스타일};
  line-height: {px}px; /* {비율} */          ← 비율 = px/크기, 소수 둘째 자리(끝 0 없앰). 자동 행간이면 /* 자동 */
  letter-spacing: {em}em;                    ← 자간 0이면 줄 자체를 안 씀
  ```
- 자체 검사: j 메모 영역 문서는 다시 폭 1600 (카드가 좁아져 회색 영역 안에 들어감). h-dpi144 기대값은 1배 기준 112px·160px

## 변경 (2026-12-08 글자 색, 테두리·모서리)
- F38: 글자 카드 마지막 줄 `color: #RRGGBB;` (못 읽으면 줄 없음). 색이 다르면 다른 카드
- F37 (지수: "border나 border-radius가 있는 경우 컬러랑, width값이랑 라운드값도 넣어줄 수 있어?"): 테두리·둥근 모서리가 있는 박스(버튼·태그·카드)에도 카드
  ```
  border: {px}px solid|dashed #RRGGBB;   ← 투명도가 있으면 rgba(). 획 없으면 줄 없음
  border-radius: {px}px;                  ← 네 모서리가 다르면 "왼쪽 위 오른쪽 위 오른쪽 아래 왼쪽 아래". 0이면 줄 없음
  ```
  - 읽기만: 모양 레이어 획(AGMStrokeStyleInfo), 라이브 모양 모서리(keyOriginType의 keyOriginRRectRadii), 레이어 스타일 획(layerEffects.frameFX, 단색). 픽셀·모양(채우기) 레이어만. 키가 없으면 건너뜀
  - 값은 폰트와 같은 배율·해상도 규칙. 같은 CSS는 같은 카드(덩어리 규칙 F27), 배치·연결선 규칙 같음
  - 빼는 것: 숨김, 우리 그룹, 배경 레이어, 캔버스 절반 이상 덮는 박스, 메모 영역 박스(글자가 섞인 문서(F20)면 둠)
  - 패널 상태: 테두리 카드가 있을 때만 "· 테두리 n개"

## 변경 (2026-12-08 선택한 레이어만)
- 지수: "레이어를 선택하고 해당 영역에 대한 표시를 만드는 방식은 안되나?" / "디자이너가 원하는 부분만" (F42)
- [폰트 정보 넣기]는 지금 PSD에서 선택한 레이어만: 글자 레이어 → 그 글자, 그룹 → 안의 보이는 글자·테두리 박스, 테두리·모서리 박스 → 그 박스. 우리 그룹 안에서 선택한 것은 무시
- 쌓아 가기: 우리 그룹 "# 폰트 정보 (원래 크기 W×H)"는 처음 넣을 때 만들고 그다음부터 그대로 씀. 안에 선택한 레이어마다 하위 그룹 "{레이어 이름} ·#{레이어 id}". 같은 레이어를 다시 넣으면 그 하위 그룹만 지우고 새로 그림. 실행 취소 한 번에 그 넣기 전체
- 새 카드는 이미 있는 카드를 피함. 캔버스는 F41 규칙으로만 늘고, 앞에서 늘어난 캔버스는 [지우기] 전까지 그대로
- 선택이 없으면 넣기 버튼을 누를 수 없고 "PSD에서 레이어를 먼저 선택해 주세요"
- 패널: "선택한 레이어 n개 · 글자 스타일 m개[ · 테두리 b개] · {배율}배 시안으로 적어요". 레이어 선택이 바뀌면 선택한 부분만 다시 읽음(300ms 모아서). 넣은 뒤 문구는 선택이 바뀔 때까지 둠
- 넣은 뒤 사용자의 레이어 선택을 되돌림. [지우기]는 그대로 (우리 그룹 전체 + 원래 캔버스)

## 변경 (2026-12-08 원래 크기는 메타데이터에)
- 지수: "원래크기 정보를 레이어 명에서 숨기고 싶은데" → 문서 XMP에 (F46)
- 우리 그룹 이름은 늘 `# 폰트 정보`. 예전 이름 `# 폰트 정보 (원래 크기 W×H)`도 계속 읽음
- 넣기로 캔버스를 처음 늘릴 때만 늘리기 전 크기를 문서 XMP에: 우리 이름공간 `xmlns:psddiff="https://cttd.co.kr/ns/psd-diff/1.0/"`, 첫 `rdf:Description`에 `psddiff:OriginalSize="2507x16900"`. 다른 XMP는 한 글자도 안 바꿈. 같은 실행 취소 단계 안
- XMP를 못 쓰면(못 읽음·모양 이상·다시 읽어 안 맞음) 우리 그룹 안 숨긴 빈 레이어 `원래 크기 W×H`
- 읽기: XMP → 예전 그룹 이름 → 숨긴 레이어. 우리 그룹이 있을 때만, 0 < 값 ≤ 지금 캔버스일 때만 믿음 (실행 취소로 XMP가 남아도 그룹이 없으면 무시)
- [지우기]: 원래 크기로 캔버스 되돌리고, 우리 그룹 지우고, 우리 XMP 값만 지움 (실행 취소 한 번)
- PSD Diff 코어(`fontInfoOriginalSize`)도 같은 순서로 읽음 (ag-psd `imageResources.xmpMetadata`)

## 변경 (2026-12-08 레이어 속성 CSS)
- 지수: "폰트 뿐만 아니라 해당 레이어의 속성값을 css로 변환하는걸 만들려면?" → B 선택: 지금처럼 PSD 안 카드로 (F48). 카드·배치·연결선·선택·쌓아 가기 규칙은 그대로
- 지수: "웹표준 속성으로" (F49): 표준 CSS 속성만, 벤더 접두어 없음. 표준 속성이 없는 것은 주석 한 줄
- 모두 소문자, px 값은 폰트처럼 ÷ 배율, 기본값은 줄을 안 씀. 순수 모듈 `font-info/layercss.js` (`layerProps`, `formatLayer`, `textLines`, `layerCss`)
- 글자 레이어 (기존 줄 다음, 이 순서):
  ```
  text-align: center|right|justify;            ← 왼쪽이면 없음
  text-shadow: Xpx Ypx Bpx 색;                 ← 드롭 섀도(여러 개면 쉼표). 안쪽 그림자는 글자에 표준 css가 없어 안 씀
  /* 글자 테두리 2px #000000 — 표준 css 없음 */ ← 레이어 스타일 획 (F49: -webkit-text-stroke 안 씀)
  opacity: 0.N;                                ← 레이어 × 채우기 불투명도, 1이면 없음
  ```
- 도형 (단색·그라디언트·패턴 채우기, 벡터 모양):
  ```
  width: Npx; height: Npx;                     ← boundsNoEffects
  background-color: #hex;                      ← 단색 채우기 (채우기 불투명도 < 100이면 rgba). 색상 오버레이가 덮음(불투명도 < 100이면 채우기 색과 섞음)
  background: linear-gradient(Ndeg, #hex p%, …); ← 그라디언트 채우기 / 그라디언트 오버레이. 방사형은 radial-gradient(circle, …), 각도형·반사형·다이아몬드는 주석
  border / border-radius                       ← F37 그대로
  box-shadow: Xpx Ypx Bpx [Spx] 색, inset …;   ← 드롭 섀도 먼저, 안쪽 그림자는 inset
  opacity: 0.N;                                ← 배경을 적었으면 레이어 불투명도만 (채우기 불투명도는 배경 rgba에 이미 들어감, 두 번 곱하지 않음)
  mix-blend-mode: multiply|screen|…;           ← normal·통과는 없음, 표준에 없는 모드(선형 번 등)는 주석
  ```
- 이미지 (픽셀·스마트 오브젝트 겉 레이어): width / height / border(레이어 스타일 획) / box-shadow / opacity(레이어 × 채우기) / mix-blend-mode. 배경 없음
- 그림자 값: 빛 각도 a·거리 d → x = −cos(a)·d, y = sin(a)·d (전체 조명 사용이면 문서 globalAngle). blur = 크기, spread = 경계 감소 % × 크기 / 100. 색 + 효과 불투명도(< 100이면 rgba)
- 그라디언트 각도: 포토샵(0° = 왼→오, 반시계) → CSS(0deg = 위로, 시계): css = 90 − ps, 반전이면 +180. 정지점 위치 = location / 4096, 투명도 정지점은 사이를 직선 보간
- 건너뜀 (카드 없음, 오류 없음): 조정 레이어, 마스크, 필터, 스마트 오브젝트 안쪽. 읽지 못한 키는 그 줄만 없음
- 같은 CSS → 한 카드 (덩어리 규칙 F27 그대로). 글자는 레이어 속성까지 같아야 같은 카드. 도형·이미지는 width·height가 들어가므로 크기가 같아야 같은 카드
- 읽기 (읽기만, 원본은 안 바꿈): 글자는 textKey + layerEffects + 문서 globalAngle을 한 번의 batchPlay로(실패하면 textKey만). 도형은 AGMStrokeStyleInfo·keyOriginType·layerEffects·adjustment, 이미지는 layerEffects를 한 번의 batchPlay로(실패하면 F37 키만). 불투명도·채우기 불투명도·혼합 모드는 DOM 값(0~100, 이름 — batchPlay 값의 단위가 0~255일 수 있어서)
- 패널: "선택한 레이어 n개 · 글자 스타일 m개[ · 레이어 k개] · {배율}배 시안으로 적어요" ("테두리 b개" 대신)
- 자체 검사: 새 케이스 p-layer-css (2배 문서: 둥근 사각형 + 드롭 섀도 + 불투명도 50, 그라디언트 채우기, 픽셀 + 드롭 섀도, 가운데 글자 + 드롭 섀도 + 획, 곱하기 모양) — 카드 글자 정확히, 원본 그대로, 실행 취소 한 번, 지우기. 읽은 원래 값은 fixtureInfo.probe에. l-borders 기대값은 width·height부터로 바뀜(박스 D도 카드)
- F51: 선택한 그룹 안의 이미지(픽셀·스마트 오브젝트)는 width·height 말고 적을 게 있을 때만 카드 (box-shadow, opacity ≠ 1, mix-blend-mode, border·border-radius, 주석). 직접 선택한 이미지는 늘 카드(width·height만이라도). 도형은 늘 카드. 자체 검사 l-borders 레이어 카드 수 7 → 4

## 이름 변경: css-note (2026-12-08)
- F50 (지수): 플러그인 이름 css-note. 폴더 `font-info/` → `css-note/`, manifest name·패널 이름 `css-note`, id `com.cttd.cssnote`, 0.7.0
- 자체 검사판: id `com.cttd.cssnote.selftest`, 이름 `css-note 자체 검사`. 보고서 파일 이름·위치(SELFTEST_REPORT_DIR)는 그대로
- 빌드 결과: `release/css-note/css-note.ccx`, `release/dev/css-note-selftest.ccx`
- 그대로 둔 것: PSD 안 그룹 이름 `# 폰트 정보`, XMP 키 `psddiff:OriginalSize`, `shared/` 약속(PSD Diff 앱이 읽음), 패널 버튼 문구(정보 넣기 · 선택 지우기 · 전체 지우기)

## 변경 (2026-12-08 넣을 정보 체크)
- 지수: "도구에서 디자이너가 설정하게 해줘 폰트정보 박스정보 세부정보 이런식으로" (F52)
- 패널: 1배/2배 아래 체크 셋 "폰트 정보", "박스 정보", "세부 정보". 기본 모두 켬, localStorage(`css-note.include`)에 기억. 모두 끄면 넣기 버튼을 누를 수 없고 "넣을 정보를 하나 이상 켜 주세요"
- 종류: 폰트 = font-size, font-weight, line-height, letter-spacing, color, text-align / 박스 = width, height, background-color, background, border, border-radius / 세부 = box-shadow, text-shadow, opacity, mix-blend-mode, 모든 주석 줄
- 거르기는 카드 묶기 전에 (`planFontInfo` 옵션 `include`, `lineCategory`, `filterCard`): 거른 CSS가 같으면 한 카드. 줄이 다 걸러진 레이어는 카드·연결선 없음. 그룹 안 이미지(F51)는 거른 뒤에도 width·height 말고 남는 줄이 있어야 카드
- 상태 문구의 개수는 거른 계획 기준
- 자체 검사: q-font-only (p-layer-css 문서, 폰트만) — box·detail 줄 없음, 글자 카드 하나

## 변경 (2026-12-08 글자 획 빼기)
- F53 (지수: "글자테두리는 패스"): 글자 레이어의 레이어 스타일 획은 아무 줄도 안 씀 (F49의 `/* 글자 테두리 … */` 주석 없앰). 도형·이미지의 획(border, F37)은 그대로

## 변경 (2026-12-08 굵기 설정)
- F54 (지수: 사이트마다 font-weight 숫자가 달라 "굵기 이름 → 숫자 매핑"): 패널 [굵기 설정]을 누르면 표가 열림
- 표 아홉 줄: Thin 100, ExtraLight 200, Light 300, Regular 400, Medium 500, SemiBold 600, Bold 700, ExtraBold 800, Black 900. 별칭은 대표 줄로 (UltraLight → ExtraLight, Normal·Book·빈 이름 → Regular, DemiBold·Semi Bold → SemiBold, UltraBold·Heavy → ExtraBold). Italic·Oblique는 떼고 봄. 한글 굵기 이름은 지금 없음
- 숫자 칸은 1~1000 정수만, 잘못 넣으면 전 값으로. [기본값으로]는 기본 표로. localStorage `css-note.weights`
- 순수 함수: `formatStyle`/`planFontInfo`/`planOf` 옵션 `weights`, `weightOf(style, weights)`, `cleanWeights`, `setWeight`. 표에 없는 이름은 예전처럼 `font-weight: {이름};`
- 바꾸면 계획만 다시 (문서는 안 읽음). 같은 숫자가 돼도 주석의 스타일 이름이 달라 카드는 따로
- 자체 검사: a-plain에서 계획만 Bold → 650으로 다시 만들어 'font-weight: 700;'만 650으로 바뀌는지

## 선택 지우기 (0.8.0)
- 버튼: 정보 넣기 · 선택 지우기 · 전체 지우기
- [선택 지우기]: 지금 PSD에서 선택한 레이어의 카드만 지움. 선택한 그룹 안 레이어의 카드도 같이. `# 폰트 정보` 안의 카드나 하위 그룹을 직접 선택해도 그 하위 그룹을 지움. `# 폰트 정보` 자체를 선택하면 전체
- 카드가 하나도 안 남으면 [전체 지우기]와 같음 (캔버스·XMP 원래대로). 실행 취소 한 번, 원본 레이어·사용자 선택 그대로
- 선택 없음 → "PSD에서 레이어를 먼저 선택해 주세요", 지울 카드 없음 → "선택한 레이어에 넣은 정보가 없어요"

## 일직선 연결선 (0.8.2, F55)
- 카드를 글자 가운데 높이가 카드 첫 줄에 오게 놓아 연결선이 가로 한 줄. 겹치면 위아래로 비키고, 그래도 안 되면 오른쪽 열로
- 연결선이 다른 카드를 지나가야 하거나 자리가 없을 때만 예전처럼 꺾인 선(2구간)
