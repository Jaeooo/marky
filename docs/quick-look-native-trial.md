# 네이티브 Quick Look 시제품

2026-10-30. **서식 있는 네이티브 미리보기는 가능하지만, 이번 측정으로 첫 기동의 속도 우위는 확정하지 않았다.**
정식 설정이나 기본 렌더러는 변경하지 않았다. 설치된 앱도 실험 전 커스텀 HTML 버전으로 복원했고,
원본 앱의 CDHash 일치·전체 서명 유효성·HTML provider 등록을 확인했다.

## 비교한 구현

- 커스텀: 기존 `PreviewProvider` → JavaScriptCore의 remark/GFM 파서 → CSS를 포함한 HTML 데이터 미리보기.
- 네이티브: 실험용 `NativePreviewController` → Foundation Markdown 파서 → AppKit `NSTextView`.
  원문의 Markdown 기호를 지우는 것이 아니라 presentation intent를 글꼴·문단·표 서식으로 변환한다.
  JavaScriptCore·HTML·WebKit을 직접 사용하지 않는다.

[Apple Quick Look UI](https://developer.apple.com/documentation/quicklookui/)의 자체 뷰 컨트롤러 방식이다.
정식 패키징의 컴파일 입력은 그대로이며 `experimental/`의 코드는 포함하지 않는다.

## 서식 확인

`tests/fixtures/quick-look.md`를 실제 Finder에서 Space로 열어 다크 화면을 확인했다.
제목 크기, 굵기, 한글·이모지, 목록·체크박스, 표의 행·열, 링크, 코드의 들여쓰기·줄바꿈·배경이 표시된다.
스크롤로 문서 끝도 확인했다. 코드 블록은 한 칸짜리 네이티브 텍스트 표로 배경을 그린다.

`Verify.swift`는 실제 출력의 폰트, 표 셀 위치와 동일 테이블 참조, 코드 배경·공백,
체크 목록·Unicode, HTML 무력화, 허용한 링크만 부여하는지, 이미지 attachment 부재를 검사한다.
UTF-16 입력과 1MiB 초과·바이너리 거부도 확인했다. arm64·x86_64 시제품 컴파일과 기존 Quick Look 테스트 5개가 통과했다.

현재의 차이와 미검증 범위:

- CSS를 재사용하지 않아 여백, 인용, 구분선, 표의 너비가 기존 화면과 다르다.
- 체크박스는 읽기 전용 기호다. 구문 색상, 수식·Mermaid 렌더링, 이미지 표시는 추가하지 않았다.
  기존 커스텀 Quick Look도 코드 색상·수식·Mermaid·이미지 렌더링은 제공하지 않는다.
- 중첩·복합 목록, 넓은 표와 긴 코드, 큰 문서, 라이트 모드와 실행 중 외관 변경의 동등성은 검증하지 않았다.
- 네이티브 텍스트 뷰의 VoiceOver 제목·표 탐색이 기존 HTML과 동등한지도 검증하지 않았다.
- 현재 시제품은 전체 문서의 레이아웃을 완료한 뒤 표시한다. 대용량 성능을 주장하지 않는다.
- 현재 시제품은 내비게이션용 내부 앵커 링크를 연결하지 않는다.

## 첫 기동 관찰

[원시 결과](measurements/quick-look-native-trial-2026-10-30.json).
동일한 838-byte 서식 샘플 앞에 회차 제목을 붙인 859-byte 문서 6개를 사용했다.
커스텀→네이티브를 3회 교차하고 각 요청 전에 Marky 확장 프로세스만 종료해 없는 것을 확인했다.
매번 새 파일과 새 내용을 사용했으며 Finder 목록의 옆 미리보기는 숨긴 상태였다.
빌드·검증 명령이 끝난 뒤 측정했다. 공통 Quick Look 서비스와 디스크 캐시는 초기화하지 않았다.

측정 구간은 **Space 명령 전송 시작부터 접근성 트리에 문서 회차 제목을 관찰한 시각**이다.
자동화·조회 비용을 포함하는 관찰 상한이며 픽셀 단위의 첫 프레임 시간이 아니다.
네이티브 회차에는 시제품의 텍스트 뷰 접근성 레이블도 확인했다.

| 순서 | 커스텀 HTML | 네이티브 서식 뷰 |
| --- | ---: | ---: |
| 1쌍 | 4,596ms | 2,422ms |
| 2쌍 | 4,628ms | 1,716ms |
| 3쌍 | 1,653ms | 1,807ms |
| 중앙값 | 4,596ms | 1,807ms |

**중앙값을 성능 개선율로 사용하면 안 된다.** 측정 세션 중 시스템의 1분 load average가
66~649까지 올라갔고, Finder 제어·관찰 자체도 지연됐다. 앞의 두 쌍은 네이티브가 빨랐지만
마지막 쌍에서는 순서가 뒤집혔다. 별도 시점의 기본 TXT/PDF 수치와 직접 비교하지 않는다.
일관된 속도 우위와 그 크기를 판단하려면 부하가 낮은 상태에서 교차 측정을 다시 해야 한다.

## 운영 결정

2026-10-30 결정: **운영 버전은 현재 HTML+CSS 렌더러를 유지한다. 렌더러 선택 설정은 추가하지 않는다.**
네이티브 구현과 별도 빌드 명령은 실험용으로 보관한다.

이번 결과로 확인한 것은 **서식을 살린 네이티브 경로를 만들 수 있다는 점**이다.
CSS와의 차이를 감수할 만큼 첫 기동 이득이 있는지는 아직 미확정이다.
설정을 추가하면 두 렌더러의 유지보수와 호환 범위도 함께 책임져야 하므로 현재는 커스텀을 유지한다.

도입을 다시 검토할 조건은 다음과 같다.

- 낮은 부하에서 동일한 서식 문서를 교차 측정해 첫 기동 이득이 반복 확인될 것.
- 위의 미검증 서식, 라이트·다크 외관, 접근성 범위를 확인해 운영에 필요한 호환 수준을 확보할 것.

전환이나 선택 설정의 필요성은 이 조건을 확인한 뒤 판단한다.
선택 설정을 검토하는 경우에는 뷰 기반·데이터 기반 확장의 등록 방식과 앱 설정 전달도 검증해야 한다.
이번 실험은 서명된 앱 복사본의 확장을 교체하는 방식이며 사용자 설정 전환 기능을 시험한 것은 아니다.

## 다시 빌드하기

macOS와 Xcode가 필요하다. 일반 빌드에 포함되지 않는 명시적 명령이다.

```sh
trial_dir=$(mktemp -d -t marky-native-preview)
node scripts/build-quick-look-native-trial.cjs "$trial_dir/MarkyPreview.appex"
node scripts/build-quick-look-native-trial.cjs "$trial_dir/x64/MarkyPreview.appex" x64
xcrun swiftc -O -parse-as-library -framework AppKit \
  native/quick-look/experimental/NativeMarkdown.swift \
  native/quick-look/experimental/Verify.swift -o "$trial_dir/verify"
"$trial_dir/verify" tests/fixtures/quick-look.md
```

이 명령은 확장 번들을 생성할 뿐 앱을 설치하거나 기본 미리보기를 바꾸지 않는다.
Finder 비교 시에는 현재 앱을 보관하고, 복사본에만 실험 확장을 넣어 동일 개발 인증서로 확장·앱을 서명했다.
원본과 실험 앱을 번갈아 `/Applications/Marky.app`에 두고 그 위치의 확장을 `pluginkit -a`로 등록했다.
실험 후에는 원본을 같은 위치에 돌려놓고 재등록했다. Finder와 시스템 Quick Look 서비스는 종료하지 않았다.
