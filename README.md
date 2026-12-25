# Marky

깔끔한 Markdown·PDF·HTML 뷰어. macOS · Windows 데스크톱 앱.

## 주요 기능

- Markdown 표·수식·코드·Mermaid 다이어그램과 저장 시 자동 새로고침
- 문서 검색·링크 탐색, 현재 위치를 표시하는 목차, 확대·축소와 읽던 위치 복원
- PDF 페이지 탐색·텍스트 선택·복사, 읽기 전용 HTML 뷰어
- 최근 파일 고정·빠르게 열기, 멀티 윈도우, 라이트·다크·클리어 테마와 설정

## 시작하기

```bash
npm install
npm run dev          # 핫 리로드로 앱 실행
```

[SAMPLE.md](SAMPLE.md)를 창에 끌어다 놓으면 렌더 결과를 확인할 수 있다.

## 빌드와 검증

```bash
npm run build:mac    # dist/에 dmg + zip
npm run build:win    # dist/에 nsis 설치 파일

npm run typecheck
npm run lint
npm run test:search
npm run test:headings
npm run test:reading
npm run test:pdf
npm run test:recent
npm run test:settings
npm run test:navigation
npm run test:quick-open
```

macOS 아이콘 빌드에는 Xcode 26 이상의 `actool`이 필요하다.
패키징·코드 서명·자동 업데이트 배포 절차는 [개발과 배포](docs/development.md)에 정리한다.

## 문서

- [변경 기록](CHANGELOG.md): 배포 버전과 미출시 기능
- [사용 가이드](docs/usage.md): 검색·목차·배율·테마·PDF·이어 읽기
- [개발과 배포](docs/development.md): 스택·구조·검증·패키징·릴리스 절차
- [디자인 시스템](design/design-system.html): 색·글자·간격·아이콘·위젯을 보여주는 한 페이지(내려받아 Muni나 브라우저로 연다). 화면별 동작은 [동작 규칙](design/design-system.md)
- [기능 백로그](BACKLOG.md): 다음 작업의 우선순위와 구현 범위
