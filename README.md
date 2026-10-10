# Marky

깔끔한 마크다운 뷰어. macOS · Windows 데스크톱 앱.

## 스택

| 영역      | 사용                                                                                    |
| --------- | --------------------------------------------------------------------------------------- |
| 셸        | Electron 33                                                                             |
| 빌드      | electron-vite (main / preload / renderer)                                               |
| 패키징    | electron-builder — mac `dmg`+`zip` (arm64·x64), win `nsis` (x64)                        |
| UI        | React 18 + TypeScript + Vite                                                            |
| 앱 크롬   | 공통 React 위젯 + Tailwind CSS 3                                                        |
| 본문 렌더 | react-markdown + `@tailwindcss/typography` (`prose`)                                    |
| 확장      | remark-gfm, remark-math + rehype-katex, rehype-highlight, rehype-slug/autolink, mermaid |
| 파일 감시 | chokidar (저장 시 자동 새로고침)                                                        |

## 개발

```bash
npm install
npm run dev          # 핫 리로드로 앱 실행
```

`SAMPLE.md`를 창에 끌어다 놓으면 렌더 결과를 바로 확인할 수 있다.

## 디자인 시스템

[디자인 시스템](design/design-system.md)에 색·타이포그래피·간격·상호작용 규칙과
컴포넌트 사용법을 정의한다. 공통 위젯은 `src/renderer/src/components/ui/`,
색·폰트·모서리 토큰은 `src/renderer/src/styles/tokens.css`, 공통 위젯 스타일은
`src/renderer/src/styles/ui.css`에서 관리한다.

## 빌드

```bash
npm run build:mac    # dist/ 에 dmg + zip
npm run build:win    # dist/ 에 nsis 설치 파일
```

Windows 아이콘은 `build/icon.ico`를 사용하며, 없으면 `build/icon.png` (1024²)를
electron-builder가 변환한다.

macOS 빌드는 Xcode 26 이상의 `actool`이 필요하다. `build/icon.icon`의 여백 없는
원본을 패키징 후 서명 전에 컴파일해 `Assets.car`와 구형 macOS용 `icon.icns`를
함께 넣는다. 배경의 둥근 모서리와 바깥 여백은 시스템이 적용한다.

## 릴리스 (자동 업데이트)

자동 업데이트는 GitHub Releases 피드를 쓴다. 공개 저장소여야 앱에 토큰 없이
업데이트를 내려받을 수 있다.

```bash
# package.json 의 version 을 올린 뒤
GH_TOKEN=$(gh auth token) npm run release:mac
GH_TOKEN=$(gh auth token) npm run release:win
```

`dmg`/`zip`/`nsis` 산출물과 `latest-mac.yml`·`latest.yml` 피드가 해당 버전의
릴리스에 올라간다. 앱은 실행 4초 뒤 조용히 확인하고, 새 버전이 있으면
백그라운드로 받은 다음 "지금 다시 시작" 여부를 묻는다. 메뉴의
`Marky → 업데이트 확인…`(Windows 는 `Help`)으로 직접 확인할 수도 있다.
개발 빌드(`npm run dev`)에서는 확인하지 않는다.

macOS 자동 업데이트는 코드 서명이 필요하다. 현재는 Apple Development
인증서로 서명하므로 서명 주체가 같은 내 기기에서는 교체가 되지만, 다른 사람에게
배포하려면 Developer ID Application 인증서와 공증(notarization)이 필요하다.

## 테마

`보기 → 테마`에서 고른다. 시스템 설정 따르기 / 라이트 / 다크 / 클리어(투명)
네 가지이고, 선택과 투명도는 `userData/settings.json`에 저장된다.
설정 화면에서 클리어 색상을 시스템·라이트·다크 중에서 따로 고를 수 있다.
클리어 상태에서 앱바의 밝음·어두움 버튼이나 테마 전환 단축키를 사용하면
투명 효과를 유지하며 색상만 바뀐다. 기존 설정은 시스템 색상을 따르는 동작을 유지한다.

클리어는 창 뒤가 비치는 테마다. macOS 에서는 vibrancy(`under-window`)로 뒤
화면을 흐리게 깔고, Windows 11 에서는 acrylic 으로 대체한다. 투명도는
`보기 → 더 투명하게 / 덜 투명하게`(⌘⌥- / ⌘⌥=)로 5% 씩, 20%~100% 범위에서
조절한다. 클리어가 아닐 때 이 두 항목은 비활성이다.

일반 창에 시스템 블러 재질을 켜고 렌더러의 `.app-surface` 배경색 불투명도를
조절한다. 클리어가 아닌 테마는 같은 색 토큰을 불투명하게 칠하므로, 테마 전환에
창을 다시 만들 필요가 없다.

PDF·HTML 뷰어 화면은 클리어에서도 불투명하게 둔다. 문서 배경까지 비치면
읽기 어렵기 때문이다.

## 언어

UI 언어는 OS 로케일을 따라 자동으로 고른다 (`app.getLocale()` → `en` / `ko`,
지원하지 않는 언어는 `en`). 설정 UI는 없다.

문자열은 `src/shared/locales/{en,ko}.json` 한 곳에 있고, 메인 프로세스(메뉴·
대화상자)와 렌더러(react-i18next)가 같은 리소스를 쓴다. 창을 만들 때
`additionalArguments`로 언어를 preload에 넘기므로 첫 페인트부터 올바른 언어로
그려진다. 언어를 추가하려면 JSON을 하나 더 넣고 `src/shared/i18n.ts`의
`SUPPORTED_LANGUAGES`에 코드를 추가하면 된다.

macOS 메뉴의 About/Hide/Quit 처럼 `role` 로 만든 항목은 Electron 과 시스템이
직접 번역한다.

## PDF 텍스트 선택·복사

텍스트가 포함된 PDF에서 드래그로 글자를 선택하고 `⌘C` / `Ctrl+C` 또는 우클릭의 복사로 복사한다.
`⌘A` / `Ctrl+A`와 우클릭의 모두 선택은 현재 PDF 페이지의 텍스트만 선택한다.
텍스트 레이어는 화면과 같은 배율·회전을 사용하며, 페이지나 배율을 바꿀 때 이전 선택을 지운다.
이미지만 있는 스캔 PDF는 그대로 표시하지만 OCR은 지원하지 않는다. PDF 검색은 후속 작업이다.

## 읽던 위치 복원

Markdown·텍스트는 파일별 스크롤 위치와 배율, PDF는 마지막 페이지·스크롤 위치·배율을 복원한다.
문서를 닫거나 앱을 재시작한 뒤 다시 열어도 이어 읽을 수 있다.
처음 여는 파일에는 설정의 기본 배율을 적용한다. HTML은 기존처럼 기본 배율로 연다.
위치는 앱 데이터 폴더의 `reading-positions.json`에 저장하며 최근 500개 파일까지 유지한다.
저장은 창 사이에서 공유하고, 최근 파일 목록을 지워도 읽던 위치는 유지한다.

## 목차

Markdown의 제목에서 목차를 만들며 `⌘B` / `Ctrl+B`로 열고 닫는다.
본문을 스크롤하면 상단 24px의 읽기 기준선을 지난 마지막 제목을 목차에서 강조한다.
문서 끝에서는 짧은 마지막 절도 현재 위치로 표시한다.
현재 항목이 목차 밖에 있으면 목차만 최소한으로 스크롤해 보여주며 본문 위치는 유지한다.
확대·축소, 창 크기 변경, 검색 이동과 파일 저장 후에도 현재 위치를 갱신한다.

## 문서 검색

Markdown·텍스트 문서에서 앱바의 검색 버튼 또는 `⌘F` / `Ctrl+F`로 검색 바를 연다.
대소문자를 구분하지 않고 입력한 글자를 그대로 찾으며, 본문의 검색 결과만 강조한다.
목차·앱바·숨겨진 글자와 KaTeX의 중복 MathML 표현은 결과에서 제외한다.

- `Enter`: 다음 결과, `Shift+Enter`: 이전 결과. 양 끝에서는 순환한다.
- `Esc` 또는 닫기 버튼: 검색 바와 강조를 닫고 본문으로 포커스를 돌린다.
- 검색 바를 다시 열면 같은 문서의 검색어를 유지하고 선택한다.
- 파일 저장으로 내용이 바뀌면 결과를 갱신한다. 다른 파일을 열면 검색 상태를 초기화한다.

검색 바는 앱바 아래 우상단에 작은 패널로 떠 있고 본문 높이·문서 확대에 영향받지 않는다.
앱바에는 돋보기만 표시하며 검색을 열고 닫아도 제목과 버튼 위치는 유지된다. PDF·HTML 검색은 후속 작업이다.

## 구조

```
src/
  main/       Electron 메인 — 창, 파일 열기 다이얼로그, 파일 감시, 파일 연결
  preload/    contextBridge 로 노출하는 안전한 API (window.marky)
  shared/     main·renderer 공용 i18n 리소스와 초기화
  renderer/   React 뷰어 UI
    src/components/  Toolbar, EmptyState, MarkdownView, Mermaid
    src/styles/      Tailwind + KaTeX + highlight.js
```

## 품질

```bash
npm run typecheck
npm run lint
npm run test:search  # 한글·특수문자·검색 위치·결과 순환 회귀 검사
npm run test:headings # 목차 위치·마지막 절·확대 배율 회귀 검사
npm run test:reading # 저장·재시작·스크롤 복원 회귀 검사
npm run test:pdf # PDF 배율·회전·취소·텍스트 레이어 회귀 검사
npm run format
```

## 로드맵

다음 기능의 우선순위와 첫 구현 범위는 [기능 백로그](BACKLOG.md)에 정리한다.

- [x] 최근 파일 (홈 화면, 클릭해서 열기)
- [x] 멀티 윈도우 (⌘N)
- [x] 앱 아이콘
- [x] PDF 뷰어 (자체 렌더링, ⌘N/드래그앤드롭/Finder 연결 지원)
- [x] HTML 뷰어 (읽기 전용 — 스크립트 실행 차단, 원격 리소스 차단, 로컬 상대경로 리소스만 허용)
- [x] 사이드바 목차(TOC) — 마크다운 헤딩 자동 추출, ⌘B로 토글
- [x] 읽던 위치 복원 (Markdown·텍스트·PDF)
- [x] PDF 텍스트 선택·복사
- [x] 목차 현재 위치 강조·목차 내 자동 스크롤
- [x] Markdown·텍스트 문서 내 검색 (⌘F / Ctrl+F)
- [ ] PDF·HTML 문서 검색
- [ ] 코드 하이라이트를 Shiki 로 교체 (VS Code 테마 정확도)
- [ ] 인쇄 / PDF 내보내기
- [x] electron-updater 자동 업데이트 (GitHub Releases)
