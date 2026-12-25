# Muni

깔끔한 문서 뷰어. Markdown, PDF, HTML, Office, 한글, 전자책을 한 앱에서 읽는다. macOS · Windows 데스크톱 앱.

## 주요 기능

- Markdown의 표·수식·코드·Mermaid 다이어그램 표시, 파일이 바뀌면 자동 새로고침
- PDF의 목차·링크·쪽 그림·글자 선택, 여백 잘라 보기와 부분 확대
- Word·PowerPoint·Excel·OpenDocument·한글·전자책과 이미지 열기, 암호가 걸린 문서 지원
- 문서와 폴더 검색, 하이라이트, 북마크, 읽던 위치 복원
- Windows의 탭과 나란히 보기, 라이트·다크 테마와 읽기 설정
- 설치된 Claude Code나 Codex로 읽는 문서에 대해 질문하기

동작 하나하나는 [기능 문서](docs/features/README.md)에 있다.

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
npm test
```

macOS 아이콘 빌드에는 Xcode 26 이상의 `actool`이 필요하다.
패키징·코드 서명·자동 업데이트 배포 절차는 [개발과 배포](docs/development.md)에 정리한다.

## 문서

- [변경 기록](CHANGELOG.md): 배포 버전과 미출시 기능
- [기능 문서](docs/features/README.md): 영역별 동작과 화면
- [사용 가이드](docs/usage.md): 검색·목차·배율·테마·PDF·이어 읽기
- [개발과 배포](docs/development.md): 스택·구조·검증·패키징·릴리스 절차
- [디자인 시스템](design/design-system.html): 색·글자·간격·아이콘·위젯을 보여주는 한 페이지(내려받아 Muni나 브라우저로 연다). 화면별 동작은 [동작 규칙](design/design-system.md)
- [기능 백로그](BACKLOG.md): 다음 작업의 우선순위와 구현 범위

## 라이선스

[MIT](LICENSE). 앱에 들어가는 외부 패키지의 라이선스는 설치 폴더의 `resources/THIRD_PARTY_NOTICES.txt`에 있다.
