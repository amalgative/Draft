# Korean (ko-KR) glossary — for the reviewer

**Status: machine-drafted 2026-12-16, NOT reviewed by a native speaker.** The
`ko-KR` overlay in `src/i18n/overlays/ko-KR.ts` covers the core UI, settings,
panels, commands, drafting prompts, plot/publish workflows, CAM export, and
associated messages as a **preview** until a Korean-speaking drafter has
reviewed it. This page documents the rules and terminology choices the draft
was held to so a reviewer can adjust a rule once rather than editing hundreds
of individual strings.

## Conventions

| Topic | Rule | Example |
|---|---|---|
| Address | Polite formal **합니다/하십시오** (합쇼체) or **하세요** (해요체) for user-facing messages and instructions; terse noun/imperative phrases for prompts. | *먼저 블록 참조를 하나 선택하세요.* · *첫 번째 점 지정* |
| Prompts | Concise CAD prompt phrasing using noun phrases or `~ 지정` / `~ 입력`, matching Korean CAD conventions. | *스냅 간격 <{current}>* · *자를 객체 선택* |
| Buttons and menu items | Concise noun or verb-noun form; trailing ellipsis (`…`) preserved where a dialog or submenu follows. | *저장* · *열기…* · *실행 취소* |
| Quotation marks | Double quotes `"{name}"` around substituted names (matching straight quotes or standard Korean UI practice; straight `"` kept inside graph/command syntax). | *"{name}"이(가) 열려 있습니다.* |
| Particles (조사) | Where `{name}` / `{count}` / `{file}` may end in either a consonant (받침) or vowel, use neutral phrasing or `(이)가`, `을(를)`, `은(는)`, `(으)로` — or restructure as `레이어: {name}` / `{name} — ...` to avoid awkward particle mismatches. | *"{name}" 삭제됨.* · *대상: {target}* |
| Dashes | Spaced em dash (` — `) or colon (`: `) preserved consistently with the source structure. | *플롯 — {name}* |
| Colon | No space before `:`, one space after. | *도면층: {name}* |
| Keyboard keys | Standard Korean CAD/OS key names: **Ctrl**, **Shift**, **Alt**, **Esc**, **Enter**, **Delete**, **Space** (key names kept crisp and recognizable to Korean CAD users). | *Shift+오른쪽 클릭* · *Esc로 취소* |
| Word order & length | Natural Korean SOV order; Settings dropdown choices kept concise (`<= 16` chars for `m` sections, `<= 24` chars for `l` sections) so no control clips. | *제3각법* · *와이어프레임* · *남서 등각투영* |

## What is never translated

These are typed input, parser syntax, or fixed technical identifiers:

- **Command names and aliases** — `LINE`, `ERASE`, `BCLOSE`, `COMPPARAM`, `UCS World`, `REPORT`, … stay upper-case English.
- **Option keywords** offered at prompts inside `[...]` or `<...>`, e.g., `<Size>`, `Yes`, `No`, `ByLayer`, `ByBlock`, `ON`, `OFF`, stay in English so typed input matches what the prompt displays.
- **Values the drafter types**: `ByLayer`, `ByBlock`, `#rrggbb`, angle forms `45d30'`, `0.785r`, coordinates `2,3`, `<>` measurement tokens.
- **Decimal point**: always `.` (comma separates coordinates on the command line).
- **File-format names and product names**: DXF, DWG, PDF, SVG, STEP, IGES, SAT, STL, PLY, GLB, 3MF, 3DM, IFC, SKP, G-code, NURBS, SubD, PBR, OLED, and *Amalgative Draft*, *Redline*, *Plan Room*, *Huddle*, *Draft Space*, *Sequence*.
- **Placeholders**: every `{placeholder}` token is kept verbatim.

## Plurals

Korean has only the CLDR `other` category; nouns do not inflect for singular vs.
plural (`1개` / `{count}개`). Both `.one` and `.other` keys in the catalog are
translated using the exact placeholders present in each canonical entry (keeping
literal `1` where `.one` uses `1` and `{count}` where `.one` uses `{count}`).

## Terms

| English | Korean | Note |
|---|---|---|
| drawing | 도면 | |
| layer | 도면층 | Standard Korean CAD term; alternatively *레이어* |
| block / block reference | 블록 / 블록 참조 | |
| component (parametric block) | 컴포넌트 | |
| dimension (object) | 치수 | |
| dimension style | 치수 스타일 | |
| hatch / hatch pattern | 해치 / 해치 패턴 | |
| viewport | 뷰포트 | |
| layout | 배치 | paper-space layout tab |
| sheet | 시트 | |
| model space / paper space | 모형 공간 / 도면 공간 | |
| polyline | 폴리선 | |
| object snap (snap) | 객체 스냅 | |
| grid snap | 그리드 스냅 | |
| grip / hot grip | 그립 / 활성 그립 | |
| command line | 명령줄 | |
| command | 명령 | |
| prompt | 프롬프트 | |
| ribbon | 리본 | |
| panel (docked) | 패널 | |
| pane (the 2D/3D pane) | 창 | *3D 창*, *2D 창* |
| tab | 탭 | |
| object / entity | 객체 / 도면요소 | *객체* for object, *도면요소* for entity |
| selection / select | 선택 / 선택하기 | |
| specify (a point) | 지정 | |
| linetype / lineweight | 선종류 / 선가중치 | |
| text style / font | 문자 스타일 / 글꼴 | |
| single-line / multiline text | 단일 행 문자 / 여러 줄 문자 | |
| leader / multileader | 지시선 / 다중 지시선 | |
| attribute | 속성 | |
| insertion point / base point | 삽입점 / 기준점 | |
| origin | 원점 | |
| UCS / WCS | UCS / WCS | kept English (typed command `UCS`) |
| external reference (xref) | 외부 참조 (Xref) | |
| underlay | 언더레이 | |
| plot / plot style | 플롯 / 플롯 스타일 | |
| print | 인쇄 | |
| scale (ratio / command) | 축척 | |
| annotative / annotation scale | 주석 / 주석 축척 | |
| view / named view | 뷰 / 명명된 뷰 | |
| visual style | 비주얼 스타일 | |
| wireframe / hidden / shaded | 와이어프레임 / 숨김 / 음영 | *Shaded with Edges* → *모서리 음영* |
| solid / surface / mesh / region | 솔리드 / 표면 / 메쉬 / 영역 | |
| vertex / edge / face | 정점 / 모서리 / 면 | |
| extrude / revolve / sweep / loft | 돌출 / 회전 / 스윕 / 로프트 | |
| elevation / thickness | 고도 / 두께 | |
| fillet / chamfer | 모깎기 / 모따기 | |
| trim / extend / offset | 자르기 / 연장 / 간격띄우기 | |
| array / mirror / rotate | 배열 / 대칭 / 회전 | |
| move / copy / stretch / explode | 이동 / 복사 / 신축 / 분해 | |
| erase | 지우기 | |
| line / construction line / ray | 선 / 구성선 / 광선 | |
| arc / circle / ellipse / spline | 호 / 원 / 타원 / 스플라인 | |
| rectangle / polygon | 직사각형 / 다각형 | |
| endpoint / midpoint / center | 끝점 / 중간점 / 중심 | snap labels |
| geometric center | 도심 | snap label (`gcenter`) |
| quadrant / intersection / extension | 사분점 / 교차점 / 연장선 | snap labels |
| apparent intersection | 가상 교차점 | snap label |
| perpendicular / tangent / nearest | 직교 / 접선 / 근처점 | snap labels |
| zoom / pan / orbit | 줌 / 초점이동 / 궤도 | |
| ortho / polar tracking | 직교 / 극좌표 추적 | |
| object snap tracking | 객체 스냅 추적 | |
| dynamic UCS / dynamic input | 동적 UCS / 동적 입력 | |
| aperture | 조준창 | snap search radius |
| template | 템플릿 | |
| library / symbol / package | 라이브러리 / 기호 / 패키지 | |
| graph / node | 그래프 / 노드 | |
| branch / version | 브랜치 / 버전 | |
| profile | 프로파일 | closed shape for CAM/extrude |
| parameter / formula | 매개변수 / 수식 | |
| constraint | 구속조건 | *2D 구속조건*, *자유도(DOF)* |
| undo / redo | 실행 취소 / 다시 실행 | |
| settings | 설정 | |
| default | 기본값 | |
| recovery / autosave | 복구 / 자동 저장 | |
| license | 라이선스 | |
| freeze / thaw (a layer) | 동결 / 동결 해제 | |
| plug-in | 플러그인 | |
| overlay / attachment (xref mode) | 오버레이 / 부착 | |
| taper / slice / shell | 테이퍼 / 슬라이스 / 셸 | |
| kerf (laser) | 커프 | cutting width |
| isoplane | 등각투영 평면 | *좌측*, *위쪽*, *우측* |
| SW/SE/NE/NW isometric | 남서/남동/북동/북서 등각투영 | display only |
| material / materials | 재질 | |
| diffuse / specular / emission | 분산 / 반사광 / 발광 | |
| roughness / metallic / opacity | 거칠기 / 금속성 / 불투명도 | |
| reference plane | 참조 평면 | |
| ordinate dimension | 세로좌표 치수 | |
| jogged radius dimension | 꺾어진 반지름 치수 | |
| associative view | 연관 뷰 | |
| publish | 게시 | |
| preview (language) | 미리보기 | `language.label.preview`: `{language} (미리보기)` |
