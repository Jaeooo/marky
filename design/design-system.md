# Marky Design System

현재 앱 크롬의 기준. 문서가 중심이고, UI는 차분한 중성색과 부드러운 모서리를 쓴다.
다크 모드의 주요 동작과 선택 상태에는 로고와 같은 아이보리를 사용한다.

## 소스와 책임

| 경로                                 | 책임                                           |
| ------------------------------------ | ---------------------------------------------- |
| `src/renderer/src/styles/tokens.css` | 라이트·다크 색, 시스템 폰트, 모서리, 전환 시간 |
| `tailwind.config.js`                 | 토큰을 Tailwind 유틸리티로 연결, UI 글자 크기  |
| `src/renderer/src/styles/ui.css`     | 위젯의 기본·선택·호버·포커스·비활성 스타일     |
| `src/renderer/src/components/ui/`    | 재사용하는 React 위젯과 아이콘                 |
| 화면 컴포넌트                        | 레이아웃, 번역, 앱 상태, IPC 호출              |

새 화면에서는 `components/ui`에서 가져온다. 공통 위젯은 Electron API나 번역에
의존하지 않으며, 값·이벤트·번역된 레이블을 호출하는 화면이 전달한다.

## 색

색은 역할로 선택한다. 앱 크롬에서 직접 `zinc-*` 또는 HEX 값을 추가하기 전에
이미 정의된 역할이 맞는지 확인한다. 색상 값은 `tokens.css`에서 수정한다.

| 역할 / Tailwind 이름 | 라이트    | 다크      | 사용                          |
| -------------------- | --------- | --------- | ----------------------------- |
| `canvas`             | `#FFFFFF` | `#18181B` | 앱 바탕                       |
| `panel`, `hover`     | `#F4F4F5` | `#27272A` | 보조 표면, 호버               |
| `ink`                | `#18181B` | `#F4F4F5` | 주요 텍스트                   |
| `muted`              | `#71717A` | `#A1A1AA` | 레이블, 설명, 날짜            |
| `subtle`             | `#A1A1AA` | `#71717A` | 앱바의 문서명                 |
| `line`               | `#E4E4E7` | `#27272A` | 영역 구분선                   |
| `control-line`       | `#E4E4E7` | `#3F3F46` | 입력·카드 테두리              |
| `accent`             | `#27272A` | `#F7F3E9` | 주요 버튼, 선택 상태          |
| `accent-ink`         | `#FFFFFF` | `#18181B` | 주요 버튼 위 텍스트           |
| `accent-hover`       | `#3F3F46` | `#FFFFFF` | 주요 버튼 호버                |
| `brand`              | `#202020` | `#F7F3E9` | 앱 로고                       |
| `focus`              | `#71717A` | `#A1A1AA` | 키보드 포커스, 크기 조절 핸들 |
| `danger`             | `#DC2626` | `#F87171` | 실패 안내                     |

`bg-canvas`, `text-muted`, `border-line`, `bg-hover/80`처럼 사용한다.
루트의 `.dark`가 값을 바꾸므로 일반 위젯에 `dark:` 색을 반복할 필요가 없다.
테마 프리뷰는 각 모드의 모습을 항상 보여주는 그림이므로 고정 색을 사용한다.
Markdown 코드·수식·차트의 색은 문서 렌더링 영역에서 관리한다.

Clear는 동일한 색 토큰을 사용하고 앱 배경에만 `--app-opacity`를 적용한다.
텍스트와 컨트롤의 불투명도는 유지한다. 현재 범위는 20–100%, 간격은 5%이며
macOS vibrancy/Windows acrylic 위에 합성된다. PDF·HTML 문서 바탕은 불투명하다.
Clear의 색상은 시스템·라이트·다크 중에서 따로 선택한다. 기본은 시스템이며,
앱바 색상 전환도 Clear를 유지한 채 밝음·어두움만 바꾼다.

## 글자·간격·모서리

| 기준           | 값 / 유틸리티                              |
| -------------- | ------------------------------------------ |
| UI 폰트        | 시스템 sans-serif, `--font-ui`             |
| 보조 텍스트    | 12px / 16px, `text-ui-caption`             |
| 일반 컨트롤    | 14px / 20px, `text-ui-body`                |
| 화면 제목      | 24px / 32px, `text-ui-title font-semibold` |
| 기본 간격      | Tailwind 4px 단위; 8·12·16·24·32px 중심    |
| 작은 컨트롤    | 6px, `rounded-control`                     |
| 입력·배지      | 8px, `rounded-field`                       |
| 카드·주요 버튼 | 12px, `rounded-card`                       |
| 전환           | 150ms; reduced-motion에서는 생략           |

UI 글자 크기는 문서 확대에 영향받지 않는다. Markdown 본문은 기존 `prose` 규칙과
문서 배율을 사용한다. 버튼 안 단축키는 `Kbd`, 파일 종류는 `Badge`로 표현한다.

Markdown·텍스트의 읽기 설정은 `--document-width-*`와 `--document-line-height-*` 토큰을 사용한다.
최대 너비는 좁게 48rem·기본 64rem·넓게 80rem이며 내부 좌우 여백을 포함한다.
너비 토큰에는 rem 단위의 수치(48·64·80)를 저장하고 문서에서 `calc(... * 1rem)`으로 사용한다.
본문 줄 간격은 촘촘하게 1.5·기본 1.75·여유롭게 2배다. 기본값은 기존 문서 스타일과 같다.
문서 배율은 선택한 너비와 본문 요소에 함께 적용한다. 제목·코드·표의 전용 줄 간격과 앱 UI는 유지한다.
설정 화면은 기존 `SettingsRow`·112px `Select`를 재사용하고 선택은 모든 창의 Markdown·텍스트 문서에 반영한다.
읽기 미리보기는 같은 너비 토큰을 넓게 기준의 비율로 환산하고 동일한 줄 간격 토큰·기본 배율을 적용한다.
예문은 번역 리소스에서 가져오고 테마 색을 따른다. 작은 고정 높이 영역 안에서 표시해 배율 변경으로 설정 페이지가 늘어나지 않는다.

## 문서 출력

인쇄·PDF 출력은 별도의 문서 렌더러에서 같은 Markdown 렌더링 파이프라인을 사용한다.
출력은 밝은 배경·11pt 본문·종이 폭·16mm 여백을 기준으로 하며 선택한 본문 줄 간격을 반영한다.
앱 크롬이나 검색 강조를 포함하지 않고 화면 테마·배율·읽던 위치를 바꾸지 않는다.
폰트·이미지·Mermaid 준비를 기다린 뒤 페이지를 나눈다. 긴 코드는 줄바꿈하고 넓은 수식·표는 폭에 맞춘다.
진입점은 파일 메뉴·문서 우클릭 메뉴이며 앱바에 버튼을 추가하지 않는다.

## 코드 블록

`CodeBlock`은 Markdown 파서의 `pre > code`에만 적용한다. 하이라이트 전에 보존한 코드 텍스트를 복사하고 명시한 언어를 표시한다.
작은 언어 표시와 24px `IconButton`을 같은 코드 배경 안에 둔다. 복사 버튼은 호버·키보드 포커스에서 나타나며 완료 체크는 2초간 유지한다.
블록 안 도구는 문서 배율을 따르고, 하이라이트가 없는 코드도 테마의 본문 색으로 읽을 수 있게 한다.
키보드로 복사한 뒤에도 버튼의 포커스를 유지한다.
언어·버튼·접근성 상태는 `data-document-ui`로 문서 검색에서 제외하고, 출력 렌더러는 도구 없이 기존 `pre > code`를 사용한다.
Mermaid는 별도 다이어그램으로 렌더링한다. 복사·체크 아이콘은 공통 `Icons`에서 관리한다.

## 이미지·다이어그램 확대 보기

`PreviewImage`와 `Mermaid`는 준비된 미디어에 확대 커서·키보드 포커스를 제공한다. 링크 안의 이미지는 링크 동작을 유지한다.
`MediaPreview`는 네이티브 모달 `dialog`를 본문 밖에 띄워 포커스를 가두고 배경 조작을 막는다. 닫으면 진입 요소에 `preventScroll`로 포커스를 돌려준다.
본문 배율과 별개로 조절하며, 창 크기가 바뀌면 화면 맞춤 크기를 다시 계산한다. 화면을 넘으면 내부에서 스크롤한다.
우상단의 작은 배율·닫기 패널은 동일한 24px 버튼과 중심을 맞춘 SVG 확대·축소 아이콘을 사용한다.
공통 `Button`·`IconButton`, 불투명한 `canvas` 배경과 `control-line/40` 테두리를 사용한다.
바탕은 검은색 65%로 어둡게 하고 다이어그램은 현재 테마의 불투명한 바탕 위에 표시해 라이트·다크·Clear에서도 대비를 유지한다.
다이어그램은 완성된 SVG를 독립 이미지로 보여주어 본문 SVG의 ID와 충돌하지 않는다. 도구는 검색·인쇄·PDF 출력에 포함하지 않는다.

## 위젯

| 컴포넌트                                                                    | 용도 / 주요 속성                                                                  |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `Button`                                                                    | `variant="primary \| secondary \| ghost \| row"`, `size="sm \| md \| lg \| none"` |
| `IconButton`                                                                | 아이콘 동작. `label` 필수, `size="sm \| md"`                                      |
| `Select`                                                                    | 네이티브 선택 메뉴. 일반 select 속성과 ref 전달                                   |
| `TextInput`                                                                 | 네이티브 텍스트 입력. 일반 input 속성과 ref 전달                                  |
| `Slider`                                                                    | 네이티브 range 입력. min·max·step·value·onChange 전달                             |
| `Switch`                                                                    | `checked`, `onCheckedChange`; 접근성 이름 전달                                    |
| `RadioCard`                                                                 | name·value·checked·onChange·label, 선택적인 preview                               |
| `SettingsSection`                                                           | 제목과 묶음. `divided`로 앞 구분선 표시                                           |
| `SettingsRow`                                                               | 레이블·설명·컨트롤 정렬. `controlId`로 연결                                       |
| `Kbd`, `Badge`                                                              | 단축키와 짧은 상태/파일 종류                                                      |
| `SidebarIcon`, `SettingsIcon`, `SearchIcon`, `ChevronLeftIcon`, `CloseIcon`, `PinIcon` | 공통 SVG 아이콘                                                                   |

일반 버튼 높이는 sm 28px, md 36px, lg 44px이다. 앱바 아이콘은 28px,
밀집된 배율 컨트롤은 24px이다. 최근 파일 행은 최소 48px이다.
`Select`는 높이 32px, 값 왼쪽 정렬, 오른쪽 여백 12px의 화살표를 사용한다.
옅은 `ink/5` 배경과 `control-line/50` 테두리로 Clear 표면에도 자연스럽게 섞인다.
설정 화면의 선택 컨트롤은 모두 폭 112px로 맞춘다. 메뉴와 키보드 동작은 네이티브 select를 유지한다.
`TextInput`도 높이 32px와 옅은 배경·테두리를 사용하고, 포커스 링과 비활성 상태를 표시한다.
`size="none"`은 앱바 배율이나 목록처럼 화면이 치수를 소유하는 경우에 사용한다.
`className`은 위치·간격·폭을 조절하는 용도이며, 기본 색과 상호작용은 `ui.css`에서 바꾼다.

```tsx
import { Button, Kbd, Select, SettingsRow, Switch } from './ui'

<Button variant="primary" size="lg" onClick={openFile}>
  {t('home.openFile')}
  <Kbd onAccent>⌘O</Kbd>
</Button>

<SettingsRow label="Default zoom" description="Used when opening a document." controlId="zoom">
  <Select id="zoom" value={zoom} aria-describedby="zoom-hint" onChange={handleZoom}>
    <option value={1}>100%</option>
    <option value={1.25}>125%</option>
  </Select>
</SettingsRow>

<SettingsRow label="Show table of contents" controlId="toc">
  <Switch id="toc" aria-labelledby="toc-label" checked={toc} onCheckedChange={setToc} />
</SettingsRow>
```

## 접근성과 레이아웃

- 버튼은 기본 `type="button"`이다. 아이콘만 있는 버튼에는 번역된 `label`을 전달한다.
- 네이티브 select/range/radio의 키보드 동작을 사용한다. 라디오 그룹은 fieldset/legend로 묶는다.
- Switch는 Space/Enter로 조작하며 `aria-checked`를 제공한다.
- 모든 컨트롤에 키보드 포커스를 표시한다. 비활성 컨트롤은 실제 `disabled`를 전달한다.
- 설정 저장 실패는 `role="alert"`로 표시한다. 자동 저장 안내 문구는 표시하지 않는다.
- 화면별 배치와 반응형 규칙은 화면이 소유한다. 설정 테마 카드는 640px 미만에서 2열이다.
- 설정은 일반·화면·문서 보기 페이지로 분리하고 각 페이지가 컨트롤을 소유한다. 저장·실패 처리는 설정 셸에서 유지한다.
  일반 페이지의 언어 선택은 112px Select를 재사용하고 언어 이름은 한국어·English로 고정해 전환 후에도 찾기 쉽게 한다.
  단축키 안내는 네이티브 details로 접어 두고 필요할 때 펼친다. 기능 레이블과 Kbd를 좌우로 정렬하고 동작 중인 화면별로 묶는다.
  메뉴와 안내는 shared/shortcuts.ts의 키 정의를 공유하며 운영체제에 맞춰 표기한다.
  분류 메뉴는 768px 이상에서 좌측, 그보다 좁으면 가로로 배치하며 `aria-current="page"`로 현재 페이지를 표시한다.
  페이지 전환 시 제목으로 포커스를 이동하고 설정 스크롤을 맨 위로 되돌린다.
- 홈은 900px 이상에서 35:65의 2열이며, 최근 파일 목록만 내부 스크롤한다.
- 앱바 높이는 40px이다. 홈·설정은 아래 구분선이 없고 문서는 구분선을 표시한다.
- 앱바 제목은 앱바 중앙에 고정한다. 좌우 컨트롤 중 넓은 쪽만큼 양쪽 공간을 확보하고,
  공간이 부족하면 말줄임하거나 숨긴다. 검색이나 버튼 추가로 제목의 중심을 옮기지 않는다.
- 앱바 컨트롤은 `no-drag` 영역에 둔다. 배율·설정 전환 후 문서 상태와 스크롤을 유지한다.
- 문서 검색은 앱바 아래 8px·본문 오른쪽 12px에 폭 320px·높이 32px의 작은 패널로 띄운다.
  좁은 본문에서는 패널 폭을 본문 폭에서 24px 뺀 크기까지 줄인다. 본문을 밀지 않고 문서 확대에 영향받지 않는다.
  검색어·결과 개수·이전/다음·닫기를 하나의 얇은 테두리 안에 둔다. 기본 테두리는 `control-line/40`,
  입력 포커스는 `focus/25`로 한 단계 또렷하게 표시한다.
  패널은 불투명한 `canvas` 배경과 작은 그림자를 사용한다. 앱바에는 돋보기만 남기고 검색 열기·닫기로 앱바 배치를 바꾸지 않는다.
- 검색 결과는 `search-match`(연한 크림), 현재 결과는 `search-active`(차분한 황토색), 글자는 `search-ink` 토큰을 사용한다.
  CSS Highlight로 본문 구조를 유지하며 표시하고, 검색을 닫으면 본문 포커스를 복원한다.
- 목차의 현재 항목은 `aria-current="location"`으로 표시하고, `hover/80` 배경·`ink` 글자·medium 두께를 사용한다.
  본문 상단 24px을 지난 마지막 제목을 따르며, 문서 끝에서는 마지막 제목을 표시한다.
  현재 항목이 가려지면 목차만 최소한으로 스크롤하고, 포커스와 본문 위치를 이동하지 않는다.

- PDF 페이지 탐색은 기존 `Button`과 `text-ui-meta`를 사용한다. PDF 화면은 불투명한 `panel`, 페이지는 흰색으로 유지한다.
  투명 텍스트 레이어는 글자를 중복해서 그리지 않고, 선택 영역에 `focus/35`만 표시한다.
  모두 선택은 현재 페이지에만 적용하며 페이지·배율 변경 시 선택을 지운다.

- 홈 파일 목록은 `Pinned`와 `Recent`의 작은 제목으로 구분하고 비어 있는 영역은 숨긴다.
  두 영역은 하나의 스크롤 영역을 공유하며 32px 간격으로 구분한다. 별도 카드나 구분선을 추가하지 않는다.
  파일 행의 호버·키보드 포커스에서 이름 옆의 `PinIcon` 고정 버튼과 행 오른쪽의 제거 버튼을 표시한다.
  고정된 파일의 핀은 항상 이름 옆에 표시하며 해제 버튼으로 동작한다.
  고정 버튼에는 번역된 파일명 포함 레이블과 `aria-pressed`를 적용하고 영역 이동 후에도 포커스를 유지한다.
  핀과 제거 버튼의 공간은 항상 비워 두어 호버에 따라 이름·날짜가 움직이지 않는다.
  `Clear all`은 Recent 헤더 우측에 배치하고 파일 날짜의 오른쪽 끝과 정렬한다.

새 위젯은 실제 화면에서 필요한 동작이 생겼을 때 추가한다. 새 색이나 변형이 필요하면
토큰·스타일·이 문서와 해당 위젯을 함께 수정하고 라이트·다크·Clear를 확인한다.
