# Muni 개발과 배포

개발 환경, 프로젝트 구조, 패키징과 자동 업데이트 배포 절차를 정리한다.

## 스택

| 영역      | 사용                                                                         |
| --------- | ---------------------------------------------------------------------------- |
| 셸        | Electron 33                                                                  |
| 빌드      | electron-vite (main / preload / renderer)                                    |
| 패키징    | electron-builder — mac `dmg`+`zip` (arm64·x64), win `nsis` (x64)             |
| UI        | React 18 + TypeScript + Vite                                                 |
| 앱 크롬   | 공통 React 위젯 + Tailwind CSS 3                                             |
| 본문 렌더 | react-markdown + `@tailwindcss/typography` (`prose`)                         |
| 확장      | remark-gfm, remark-math + rehype-katex, Shiki, rehype-slug/autolink, mermaid |
| 파일 감시 | chokidar (저장 시 자동 새로고침, PDF는 쓰기 완료 대기)                       |

## 개발

```bash
npm install
npm run dev          # 핫 리로드로 앱 실행
```

`SAMPLE.md`를 창에 끌어다 놓으면 렌더 결과를 바로 확인할 수 있다.

## 디자인 시스템

[디자인 시스템 페이지](../design/design-system.html)에서 색·글자·간격·위젯의 모양을 보고, [동작 규칙](../design/design-system.md)에서
위젯을 쓰는 방법과 화면별 동작을 확인한다. 토큰이나 위젯을 바꾼 뒤에는 `npm run build:design`으로 페이지를 다시 만든다. 공통 위젯은 `src/renderer/src/components/ui/`,
색·폰트·모서리 토큰은 `src/renderer/src/styles/tokens.css`, 공통 위젯 스타일은
`src/renderer/src/styles/ui.css`에서 관리한다.

## 구조

```
src/
  main/       Electron 메인 — 창, 파일 열기 다이얼로그, 파일 감시, 파일 연결
  preload/    contextBridge 로 노출하는 안전한 API (window.marky)
  shared/     main·renderer 공용 i18n 리소스와 초기화
  renderer/   React 뷰어 UI
    src/components/  Toolbar, EmptyState, MarkdownView, Mermaid
    src/styles/      Tailwind + KaTeX + 디자인 토큰
```

## 품질

```bash
npm run typecheck
npm run lint
npm run test:search  # 본문 인덱스·가시성·갱신·문서 전환·HTML 검색 회귀 검사
npm run test:headings # 목차 위치·마지막 절·확대 배율 회귀 검사
npm run test:reading # 저장·재시작·스크롤 복원 회귀 검사
npm run test:pdf # PDF 배율·회전·텍스트 레이어·검색 정규화·결과 순환·취소·쓰기 중 새로고침 회귀 검사
npm run test:recent # 고정·해제·목록 정리·재시작 회귀 검사
npm run test:settings # 기존 설정 호환·언어·단축키·복원 확인/취소/실패·IPC 입력 검사
npm run test:output # 인쇄·PDF 준비·취소·실패·IPC·임시 창 정리 검사
npm run test:code # 코드 구분·Shiki 양 테마·별칭·원문·큰 블록·일반 텍스트 검사
npm run test:media # 이미지 진입점·링크 유지·다이어그램 화면 맞춤 검사
npm run test:navigation # 문서 링크·방문별 복원·분기·실패·취소·창별 기록 검사
npm run test:quick-open # 파일명·경로·고정 우선순위·한글·Windows 경로 검사
npm run test:quick-look # 격리된 JS·실제 JavaScriptCore 렌더링, 서식·코드·외부 요청 차단·파일 크기 검사
npm run perf:fixtures # /tmp/marky-performance 에 대용량 재현 문서 생성
npm run format
```

대용량 문서의 재현 순서와 측정 결과는 [성능 기록](performance.md)에 둔다.
Markdown 검색은 검색창이 열려 있는 동안 본문 인덱스를 재사용하며 DOM·가시성·크기 변경에 무효화한다.
Shiki 토큰화는 MessageChannel로 블록 사이에 작업을 넘기고 AbortSignal로 이전 문서 작업을 취소한다.
목차의 DOM 변경 갱신은 100ms 동안 모으며 실제 스크롤과 크기 변경은 즉시 처리한다.

HTML 검색은 격리된 webview의 `findInPage` / `found-in-page`를 사용하며 문서 스크립트를 실행하지 않는다.
Electron의 `findNext`는 새 검색에서 `true`, 결과 이동에서 `false`다.
`tests/fixtures/html-search.html`로 실제 앱에서 결과 3개·앞뒤 순환·자동 스크롤, 한글·특수문자·숨겨진 글자 제외와 스크립트 차단을 확인한다.

코드 블록은 파서 원문을 `pre`와 `code`에 보존한 뒤 `HighlightedCode`에서 Shiki 토큰을 React 요소로 표시한다.
[Shiki의 양 테마 방식](https://shiki.style/guide/dual-themes)으로 Light+·Dark+의 CSS 변수를 함께 생성하고 앱의 `.dark`를 따른다.
내장 언어 문법은 개별 청크로 포함하며 필요한 언어만 지연 로딩한다. 테마는 두 개만 포함하고 JavaScript 정규식 엔진을 사용한다.
문법을 오프라인용으로 포함하면서 기존 하이라이트보다 renderer 산출물 크기는 약 8MB 증가했다.
언어를 추측하지 않으며 20만 UTF-16 코드 단위가 넘는 블록, 1만 자가 넘는 줄은 토큰화를 생략한다. 로딩 실패 시 원문으로 돌아간다.
출력은 기존 `data-render-pending` 준비 대기로 하이라이트 완료를 기다린다.
`tests/fixtures/code-highlighting.md`로 양 테마, 코드 복사·검색, 파일 저장 후 갱신, Mermaid와 밝은 PDF 출력을 확인한다.

문서 링크와 우클릭 메뉴는 `main/document-links.ts`의 경로 해석을 공유한다.
Markdown의 `href`는 소스 파일 기준으로 표시하고, 클릭은 preload API를 통해 main에 전달한다.
main이 소유한 현재 문서 경로를 기준으로 다시 해석하며 웹·메일 주소와 지원하는 로컬 문서만 연다.
앱의 webContents는 [Electron의 `will-navigate`](https://www.electronjs.org/docs/latest/api/web-contents#event-will-navigate)에서 기본 페이지 이동을 차단해 React 화면을 유지한다.

`main/document-navigation.ts`는 창별로 경로·제목 주소·읽던 위치만 최대 100개 보관한다.
기존 파일 로더와 읽던 위치 저장을 재사용하며 새 문서가 성공적으로 준비된 뒤에만 기록을 변경한다.
열기 실패는 현재 문서와 기록을 유지하고, 홈·창 닫기는 진행 중인 파일 읽기의 뒤늦은 결과도 취소한다.
Markdown 제목 링크는 기존 스크롤 복원 훅에서 초기 레이아웃과 늦게 로드된 이미지 크기를 반영한다.
이동 기록은 메모리에만 있고 파일별 읽던 위치 저장 형식은 그대로 유지한다.
`tests/fixtures/navigation/start.md`로 한글·공백·제목 링크, 125% 배율에서 돌아오기, 없는 파일과 웹 링크를 확인한다.

빠르게 열기는 네이티브 파일 메뉴의 `recent:quick-open` 이벤트로 App의 작은 모달을 연다.
기존 `recent:list`·`recent:updated`와 `recent:open`을 재사용한다. 검색은 renderer에서만 수행하며 저장 형식이나 의존성을 추가하지 않는다.
`recent/quick-open.ts`는 유니코드를 NFC로 맞추고 모든 검색어를 이름·경로에서 찾는다. 결과는 핀 우선·최근 열기 순서다.
네이티브 `dialog`로 배경 포커스를 막고 combobox/listbox와 선택 항목 스크롤을 연결한다.
한글 조합 중 Enter는 무시하며 중복 열기를 막고 파일이 실제로 열린 이벤트에서만 패널을 닫는다.
실제 앱에서 홈·문서·설정의 `⌘K`, 화살표·Enter·Esc·바깥 클릭, 없는 결과, 같은 이름의 경로 구분,
핀 변경의 창 간 반영, 열기 실패 후 문서·검색어 유지와 밝은·어두운·Clear 화면을 확인한다.

## 빌드

```bash
npm run build:mac    # dist/ 에 dmg + zip
npm run tauri:package    # Windows. dist/tauri/ 에 설치 파일과 latest.yml
```

Windows용은 Tauri(Rust)로, macOS용은 Electron으로 만든다. Windows에서 빌드하려면 Rust와 Microsoft C++ 빌드 도구가 필요하다. `npm run build:win`은 비교용 Electron판을 만들며 배포하지 않는다.

두 명령은 앱에 들어가는 외부 패키지의 라이선스를 `out/THIRD_PARTY_NOTICES.txt`에 모아 앱과 함께 넣는다.
HEIC 사진을 푸는 `libheif-js`는 LGPL이라서 사용자가 바꿔 넣을 수 있도록 `app.asar` 밖에 둔다.
이 패키지의 버전을 올릴 때는 `scripts/third-party-notices.cjs`에 적힌 libheif와 libde265의 버전도 고친다.

Windows 아이콘은 `build/icon.ico`(16~256px, 36px 기준 타일 34px)이며 창과 설치 파일이 함께 쓴다.
앱 안의 로고와 macOS 앱 아이콘은 `build/icon.icon/Assets/artwork.png`를 쓴다.

macOS 빌드는 Xcode 26 이상의 `actool`이 필요하다. `build/icon.icon`의 여백 없는
원본을 패키징 후 서명 전에 컴파일해 `Assets.car`와 구형 macOS용 `icon.icns`를
함께 넣는다. 배경의 둥근 모서리와 바깥 여백은 시스템이 적용한다.

### macOS Quick Look

`native/quick-look/`는 macOS 12 이상에서 동작하는 데이터 기반 Quick Look Preview Extension이다.
`scripts/after-pack.cjs`가 아이콘과 `Contents/PlugIns/MarkyPreview.appex`를 서명 전에 생성한다.
Swift 확장은 요청받은 문서를 JavaScriptCore에서 HTML로 변환해 `QLPreviewReply`로 반환한다.
Muni 본체나 Electron을 실행하지 않는다. `src/quick-look/render.ts`는 앱과 같은 remark 파서·GFM을 사용하고,
문서 CSS는 공통 디자인 토큰과 Tailwind Typography에서 생성한다. 화면은 시스템의 밝은·어두운 모드를 따른다.

**운영 방침 (2026-10-30): HTML+CSS 렌더러를 유지하고 렌더러 선택 설정은 추가하지 않는다.**
네이티브 서식 뷰는 `native/quick-look/experimental/`의 시제품으로 보관하며 정식 빌드에는 포함하지 않는다.
낮은 부하에서 반복 확인한 첫 기동 이득과 서식·접근성 호환이 확보되면 도입을 재검토한다.
[실험 결과와 재검토 조건](quick-look-native-trial.md#운영-결정)을 참고한다.

확장 프로세스마다 파서·JavaScriptCore 컨텍스트·CSS를 한 번 준비하고 재사용한다.
공유 엔진은 잠금으로 직렬화하며, 내용 기반 `NSCache`는 8개·8MiB의 count/cost limit을 사용한다.
캐시를 조회하기 전에 매번 요청 파일을 열어 크기 제한 안에서 읽는다. 같은 길이·수정 시각의 편집도
실제 내용으로 구분하며, 삭제·접근 실패는 이전 미리보기를 반환하지 않는다. 변환 실패 시 엔진을 다시 준비한다.
캐시는 메모리에만 있고 시스템이 회수할 수 있다. 첫 프로세스 실행과 macOS 미리보기 창 준비는 별도로 남는다.
측정 범위는 [Quick Look 성능 기록](performance.md#2026-10-30-quick-look-반복-준비)을 참고한다.

`scripts/sign-mac.cjs`는 확장 번들을 별도 샌드박스 권한으로 먼저 서명한 뒤 기존 Electron 서명을 실행한다.
electron-builder 25의 기본 서명 경로는 `Contents/PlugIns`를 제외하므로 이 순서를 유지해야 한다.
네트워크·주변 파일 접근·Electron용 JIT 예외 권한은 확장에 부여하지 않는다.

```bash
npm run build:quick-look        # release/quick-look/arm64/MarkyPreview.appex
npm run build:quick-look -- x64 # Intel용 교차 컴파일
```

첫 범위는 UTF-8·BOM 있는 UTF-16 문서, 최대 1MiB다. 포함된 HTML은 실행·표시하지 않고,
이미지는 설명으로 표시하며 수식·Mermaid는 원문으로 둔다. 큰 파일과 읽기·변환 실패는 Quick Look에 오류를 반환한다.
이 경로에는 미리보기 전용 스크립트나 외부 자원을 넣지 않는다.

실제 설치 앱에서 확장이 등록되는지 확인한 뒤 Finder에서 `tests/fixtures/quick-look.md`를 선택하고
스페이스바를 누른다. 서식·한글·표·코드, 스크롤, Space·Esc 닫기, 다른 Markdown 파일과 밝은·어두운 화면을 확인한다.
확장이 비활성화돼 있으면 시스템 설정 → 일반 → 로그인 항목 및 확장 프로그램 → Quick Look에서 켠다.

공식 기준: [Quick Look UI](https://developer.apple.com/documentation/quicklookui/),
[QLPreviewProvider](https://developer.apple.com/documentation/quicklookui/qlpreviewprovider).

2026-10-29 검증: Apple Silicon·Intel 확장 교차 컴파일, 설치 앱·확장 `codesign --verify --deep --strict` 통과.
macOS 27 Finder에서 앱 본체가 꺼진 상태의 `.md`·UTF-16 `.markdown` 렌더링, 한글·표·코드,
스크롤·Space 재열기/닫기·Esc 닫기를 확인했다. 실제 화면은 시스템 Dark에서 확인했으며 Light는 생성 CSS 검사 범위다.
116개 테스트와 타입·린트 검사를 통과했다.

## 릴리스 (자동 업데이트)

자동 업데이트는 GitHub Releases 피드를 쓴다. 공개 저장소여야 앱에 토큰 없이
업데이트를 내려받을 수 있다.

1. `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`의 버전을 똑같이 올리고 [변경 기록](../CHANGELOG.md)에 배포일을 적어 커밋한다.
   그 커밋에 `v0.4.0`처럼 태그를 붙이고 `main`과 태그를 함께 push한다. 태그가 없으면 GitHub가 초안을 공개할 때의 `main`에 태그를 붙인다.
2. Windows와 Mac에서 그 태그를 받아 `npm ci`를 실행한다. 커밋하지 않은 수정이 있는 폴더에서는 빌드하지 않는다.
3. 각 컴퓨터에서 빌드해 같은 초안에 올린다. Windows에서 초안을 먼저 만든다.

   ```bash
   # Windows
   npm run tauri:package
   gh release create v0.4.0 --draft --verify-tag --title "Muni 0.4.0" \
     dist/tauri/Muni-Setup-0.4.0.exe dist/tauri/Muni-Setup-0.4.0.exe.blockmap dist/tauri/latest.yml

   # Mac
   GH_TOKEN=$(gh auth token) npm run release:mac
   ```

4. 초안의 설치 파일을 내려받아 설치하고 설정과 최근 파일이 남아 있는지 확인한다.
5. 초안에 `latest.yml`과 `latest-mac.yml`이 모두 있는지 확인하고 공개한다. 하나라도 없으면 그 운영체제의 업데이트 확인이 실패한다.
6. 이전 버전이 깔린 컴퓨터에서 업데이트를 확인한다. 앱은 초안을 보지 못하므로 공개하기 전에는 시험할 수 없다. 실패하면 릴리스를 초안으로 되돌린다.

앱은 `Jaeooo/muni`의 릴리스를 확인한다. 0.2.0까지는 옛 저장소 이름인 `Jaeooo/marky`를 확인하며 GitHub가 새 이름으로 넘겨준다.
`marky`라는 저장소를 새로 만들면 이 연결이 끊긴다.

`dmg`/`zip`/`nsis` 산출물과 `latest-mac.yml`·`latest.yml` 피드가 해당 버전의
릴리스에 올라간다. 앱은 실행 4초 뒤 조용히 확인하고, 새 버전이 있으면
백그라운드로 받은 다음 "지금 다시 시작" 여부를 묻는다. 메뉴의
`Muni → 업데이트 확인…`(Windows 는 `Help`)으로 직접 확인할 수도 있다.
개발 빌드(`npm run dev`)에서는 확인하지 않는다.

macOS 자동 업데이트는 코드 서명이 필요하다. 현재는 Apple Development
인증서로 서명하므로 서명 주체가 같은 내 기기에서는 교체가 되지만, 다른 사람에게
배포하려면 Developer ID Application 인증서와 공증(notarization)이 필요하다.

## 변경 기록 관리

기능이나 수정 작업을 완료할 때 [변경 기록](../CHANGELOG.md)의 **미출시** 항목에
사용자가 체감할 변경을 기록한다. 사용법은 [사용 가이드](usage.md), 예정 작업은
[기능 백로그](../BACKLOG.md)에 반영한다.

배포할 때 미출시 내용을 새 버전 항목으로 옮기고 실제 배포일을 적는다.
`package.json`의 버전과 릴리스 태그를 맞추며, 새 작업을 위한 미출시 항목은 남겨둔다.

[프로젝트 소개](../README.md) · [변경 기록](../CHANGELOG.md)
