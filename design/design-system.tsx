import { Fragment, type ReactNode } from 'react'
import * as Icons from '../src/renderer/src/components/ui/Icons'
import {
  Badge,
  Button,
  IconButton,
  Kbd,
  RadioCard,
  Select,
  SettingsRow,
  Slider,
  Switch,
  TextInput,
  WindowControls
} from '../src/renderer/src/components/ui'

/* The design system page. scripts/build-design-system.cjs turns it into design-system.html. */

type Tokens = Record<string, string>

interface Props {
  values: {
    light: Tokens
    dark: Tokens
    warm: Tokens
    gray: Tokens
    highlights: Tokens
    strength: Record<'light' | 'dark', string>
    type: Record<string, [string, string]>
  }
  mark: string
}

const noop = (): void => undefined
const px = (rem: string): string => `${parseFloat(rem) * 16}px`
const rgb = (value: string): number[] => value.split(' ').map(Number)
const hex = (value: string): string =>
  `#${rgb(value)
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`

/** WCAG contrast of two colors, 1 to 21. */
function contrast(a: string, b: string): number {
  const [light, dark] = [a, b]
    .map((color) => {
      const [r, g, bl] = rgb(color).map((part) => {
        const c = part / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl
    })
    .sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

const SECTIONS = [
  ['principles', '원칙'],
  ['color', '색'],
  ['type', '글자'],
  ['space', '간격과 크기'],
  ['shape', '모서리와 그림자'],
  ['motion', '움직임'],
  ['icons', '아이콘'],
  ['buttons', '버튼'],
  ['inputs', '입력과 선택'],
  ['menus', '메뉴와 툴팁'],
  ['bars', '탭 막대와 도구 막대'],
  ['sidebar', '사이드바'],
  ['search', '검색과 빠르게 열기'],
  ['ask', '질문하기 패널'],
  ['document', '문서 위의 표시'],
  ['notes', '안내와 대기'],
  ['access', '접근성'],
  ['source', '고치는 방법']
] as const

const Section = ({
  id,
  children
}: {
  id: (typeof SECTIONS)[number][0]
  children: ReactNode
}): JSX.Element => (
  <section id={id}>
    <h2>{SECTIONS.find(([key]) => key === id)![1]}</h2>
    {children}
  </section>
)

/** The same example in the light and the dark theme. */
const Both = ({
  children,
  flush
}: {
  children: (theme: string) => ReactNode
  flush?: boolean
}): JSX.Element => (
  <div className="ds-both">
    {['light', 'dark'].map((theme) => (
      <div key={theme} className={`ds-stage ${flush ? 'ds-stage--flush' : ''} ${theme}`}>
        {children(theme)}
      </div>
    ))}
  </div>
)

const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }): JSX.Element => (
  <div className="ds-scroll">
    <table className="ds-table">
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell}>{cell}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)

const Row = ({ tag, children }: { tag: string; children: ReactNode }): JSX.Element => (
  <div className="ds-row">
    <span className="ds-tag">{tag}</span>
    {children}
  </div>
)

const List = ({ items }: { items: ReactNode[] }): JSX.Element => (
  <ul className="ds-list">
    {items.map((item, i) => (
      <li key={i}>{item}</li>
    ))}
  </ul>
)

const Swatch = ({ value }: { value: string }): JSX.Element => (
  <span className="ds-value">
    <span className="ds-swatch" style={{ background: `rgb(${value})` }} />
    {hex(value)}
  </span>
)

const COLORS: [string, string][] = [
  ['canvas', '문서와 앱의 바탕'],
  ['panel', '코드 블록, 팝업 목록, 단축키 표시의 바탕'],
  ['chrome', '탭 막대와 사이드바의 바탕'],
  ['hover', '마우스를 올린 항목과 켜진 버튼의 바탕'],
  ['ink', '주요 글자'],
  ['muted', '레이블, 설명, 아이콘'],
  ['subtle', '도구 막대의 파일 이름처럼 가장 약한 글자'],
  ['line', '영역을 나누는 선'],
  ['control-line', '입력 칸과 카드의 테두리'],
  ['accent', '주요 버튼과 켜진 스위치'],
  ['accent-ink', '주요 버튼 위의 글자'],
  ['accent-hover', '마우스를 올린 주요 버튼'],
  ['brand', '앱 로고'],
  ['focus', '키보드 포커스 테두리'],
  ['danger', '실패 안내와 지울 글']
]

const SEARCH_COLORS: [string, string][] = [
  ['search-match', '찾은 글자의 바탕'],
  ['search-active', '지금 보고 있는 결과의 바탕'],
  ['search-ink', '찾은 글자'],
  ['search-mark', '스크롤 막대의 결과 표시'],
  ['search-mark-active', '스크롤 막대의 지금 결과']
]

const HIGHLIGHTS = [
  ['yellow', '노랑'],
  ['green', '초록'],
  ['blue', '파랑'],
  ['pink', '분홍']
]

const TYPE: Record<string, [string, string]> = {
  'ui-caption': ['보조', '시각, 쪽 번호, 안내 문구'],
  'ui-body': ['기본', '메뉴, 버튼, 탭, 목록처럼 훑어보고 누르는 글'],
  'ui-chat': ['대화', '질문하기 패널의 질문과 답변처럼 이어 읽는 글'],
  'ui-title': ['화면 제목', '설정처럼 한 화면을 대표하는 제목']
}

const Tab = ({ name, active }: { name: string; active?: boolean }): JSX.Element => (
  <div
    className={`flex h-7 w-40 min-w-0 shrink items-center gap-1 rounded-md pl-3 pr-1 text-ui-body ${
      active ? 'bg-hover text-ink' : 'text-muted'
    }`}
  >
    <span className="min-w-0 flex-1 truncate">{name}</span>
    {active && (
      <IconButton size="sm" label="탭 닫기">
        <Icons.CloseIcon />
      </IconButton>
    )}
  </div>
)

const OUTLINE: [string, string[], string?][] = [
  ['1장 시작하기', []],
  ['1.1 처음 열기', ['tree-col']],
  ['1.2 이어 읽기', ['tree-col'], 'current'],
  ['1.3 자세한 설정', ['tree-col tree-col--end']],
  ['2장 검색', []]
]

export default function Page({ values, mark }: Props): JSX.Element {
  const { light, dark, warm, gray } = values
  const color = (tokens: Tokens, name: string): string => tokens[`--color-${name}`]
  const icons = Object.entries(Icons).filter(([name]) => name.endsWith('Icon'))
  const markStyle = { mask: `url(${mark}) center / contain no-repeat` }

  return (
    <div className="ds">
      <nav className="ds-nav" aria-label="디자인 시스템 목차">
        <ul>
          {SECTIONS.map(([id, name]) => (
            <li key={id}>
              <a href={`#${id}`} className="ui-button ui-button--ghost sidebar-row">
                {name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <main className="ds-main">
        <header>
          <span className="block h-20 w-20 bg-brand" style={markStyle} />
          <h1 className="brand-wordmark mt-4">무늬</h1>
          <p className="mt-4">
            Muni 화면의 색, 글자, 간격, 움직임, 부품을 모은 디자인 시스템이다. 보기로 나온 버튼과
            입력 칸은 앱의 컴포넌트와 스타일로 그렸다. 토큰은 색이나 크기에 붙인 이름이다. 색, 글자
            크기, 모서리, 간격의 값은 토큰 파일에서 읽었다.
          </p>
          <p className="mt-2 text-muted">
            보기는 라이트 테마, 다크 테마 순서로 놓았다. 버튼에 마우스를 올리면 실제 색 변화를 볼 수
            있다.
          </p>
        </header>

        <Section id="principles">
          <List
            items={[
              '문서가 주인공이다. 앱의 막대와 패널은 무채색으로 두고 문서보다 눈에 띄지 않게 한다.',
              '색은 뜻이 있을 때만 쓴다. 검색 결과, 하이라이트, 바뀐 부분, 실패 안내가 여기에 든다.',
              '색과 크기는 역할 이름으로 고른다. 화면에 값을 직접 적지 않는다.',
              '이미 있는 부품을 먼저 쓴다. 새 부품은 실제 화면에 필요할 때만 만든다.',
              '탭 막대와 문서는 항상 같은 순간에 바뀐다.'
            ]}
          />
        </Section>

        <Section id="color">
          <p>
            <code>bg-canvas</code>, <code>text-muted</code>, <code>border-line</code>처럼 역할
            이름을 Tailwind 클래스로 쓴다. 테마가 바뀌면 값도 바뀌므로 화면마다 다크 색을 따로
            정하지 않는다.
          </p>
          <h3>역할별 색</h3>
          <Table
            head={['이름', '라이트', '다크', '쓰는 곳']}
            rows={COLORS.map(([name, use]) => [
              <code key="n">{name}</code>,
              <Swatch key="l" value={color(light, name)} />,
              <Swatch key="d" value={color(dark, name)} />,
              use
            ])}
          />
          <h3>글자와 바탕의 대비</h3>
          <p>
            대비는 글자와 바탕의 밝기 차이를 나타내며 클수록 읽기 쉽다. 작은 글자는 4.5 이상이
            접근성 기준(WCAG AA)이다. <code>subtle</code>은 이 기준보다 낮으므로 꼭 읽어야 하는
            글에는 쓰지 않는다.
          </p>
          <Table
            head={['글자', '라이트', '미색 종이', '회색 종이', '다크']}
            rows={['ink', 'muted', 'subtle', 'danger'].map((name) => [
              <code key="n">{name}</code>,
              ...[light, warm, gray, dark].map((set) =>
                contrast(color(set, name), color(set, 'canvas')).toFixed(1)
              )
            ])}
          />
          <h3>종이 색</h3>
          <p>
            라이트 테마에서만 고를 수 있다. 바탕색만 바꾸면 주변의 회색이 어색해 보이므로 막대, 선,
            글자의 색도 함께 바꾼다.
          </p>
          <div className="ds-both" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {(
              [
                ['흰색', undefined, light],
                ['미색', 'warm', warm],
                ['회색', 'gray', gray]
              ] as const
            ).map(([name, tone, set]) => (
              <div key={name} data-paper={tone} className="ds-stage ds-stage--flush">
                <div className="bg-chrome px-4 py-2 text-ui-caption text-muted">{name}</div>
                <div className="p-4">
                  <p>물결의 간격은 바람이 부는 방향에 따라 달라집니다.</p>
                  <p className="mt-2 text-ui-caption text-muted">
                    canvas {hex(color(set, 'canvas'))}
                    <br />
                    chrome {hex(color(set, 'chrome'))}
                    <br />
                    ink {hex(color(set, 'ink'))}
                  </p>
                </div>
              </div>
            ))}
          </div>
          <h3>검색 색</h3>
          <Table
            head={['이름', '라이트', '다크', '쓰는 곳']}
            rows={SEARCH_COLORS.map(([name, use]) => [
              <code key="n">{name}</code>,
              <Swatch key="l" value={color(light, name)} />,
              <Swatch key="d" value={color(dark, name)} />,
              use
            ])}
          />
          <h3>하이라이트 색</h3>
          <p>
            같은 색을 옅게 섞어 칠한다. 라이트와 PDF에서는 {values.strength.light}, 다크에서는{' '}
            {values.strength.dark}이다. 글자는 읽기 쉽게 <code>ink</code>로 바꾼다.
          </p>
          <Both>
            {(theme) => (
              <div className="ds-row">
                {HIGHLIGHTS.map(([key, name]) => (
                  <span
                    key={key}
                    className="px-1"
                    style={{
                      background: `rgb(${values.highlights[`--highlight-${key}`]} / ${values.strength[theme as 'light' | 'dark']})`
                    }}
                  >
                    {name} {hex(values.highlights[`--highlight-${key}`])}
                  </span>
                ))}
              </div>
            )}
          </Both>
          <h3>투명한 테마</h3>
          <p>
            macOS에는 창 뒤가 비치는 클리어 테마가 있다. 같은 색을 쓰고 앱 바탕의 불투명도만 20~100%
            사이에서 바꾼다. 글자, 버튼, PDF와 HTML의 바탕은 불투명하게 둔다. Windows에는 이 테마가
            없다.
          </p>
        </Section>

        <Section id="type">
          <p>
            앱 화면의 글자 크기는 네 가지뿐이다. 문서를 확대해도 앱 화면의 글자는 커지지 않는다.
          </p>
          <Table
            head={['보기', '이름', '크기 / 행간', '쓰는 곳']}
            rows={Object.entries(values.type).map(([name, [size, line]]) => [
              <span
                key="s"
                className="whitespace-nowrap"
                style={{
                  fontSize: size,
                  lineHeight: line,
                  fontWeight: name === 'ui-title' ? 600 : 400
                }}
              >
                {TYPE[name][0]} 글자 Aa 123
              </span>,
              <code key="n">text-{name}</code>,
              <span key="v" className="ds-value">
                {px(size)} / {px(line)}
              </span>,
              TYPE[name][1]
            ])}
          />
          <List
            items={[
              <>
                굵기는 보통(400)을 기본으로 한다. 레이블과 고른 항목은 <code>font-medium</code>
                (500), 제목은 <code>font-semibold</code>(600)이다.
              </>,
              <>
                줄이 바뀔 수 있는 안내와 설명에는 <code>leading-ui-text</code>(1.5배)를 붙인다. 한
                줄로 끝나는 글은 위 표의 행간을 그대로 쓴다.
              </>,
              <>
                쪽 번호와 시각처럼 바뀌는 숫자에는 <code>tabular-nums</code>를 붙여 자리가 흔들리지
                않게 한다.
              </>
            ]}
          />
          <h3>글꼴</h3>
          <Table
            head={['글꼴', '쓰는 곳']}
            rows={[
              ['Inter', '앱 화면과 고딕 본문의 영문과 숫자'],
              ['Pretendard', '앱 화면과 고딕 본문의 한글'],
              ['본명조(Noto Serif KR)', '설정에서 명조를 고른 본문'],
              ['Geist Serif, 고운바탕', '홈 화면의 이름(Muni, 무늬)']
            ]}
          />
          <p>모두 앱에 들어 있어 인터넷이 없어도 같은 모양으로 나온다.</p>
          <h3>문서 본문</h3>
          <Table
            head={['설정', '값']}
            rows={[
              [
                '본문 너비',
                `좁게 ${light['--document-width-narrow']}rem, 기본 ${light['--document-width-standard']}rem, 넓게 ${light['--document-width-wide']}rem`
              ],
              [
                '줄 간격',
                `촘촘하게 ${light['--document-line-height-compact']}배, 기본 ${light['--document-line-height-standard']}배, 여유롭게 ${light['--document-line-height-relaxed']}배`
              ],
              ['본문 색', <code key="c">ink 88%</code>]
            ]}
          />
        </Section>

        <Section id="space">
          <p>간격은 4px 단위로 정한다. 부품 안쪽에는 4·8·12px, 영역 사이에는 16px 이상을 쓴다.</p>
          <Table
            head={['이름', '값', '크기']}
            rows={Object.entries(light)
              .filter(([name]) => name.startsWith('--space-'))
              .map(([name, value]) => [
                <code key="n">{name}</code>,
                px(value),
                <span
                  key="b"
                  className="inline-block h-3 rounded-sm bg-ink align-middle"
                  style={{ width: value }}
                />
              ])}
          />
          <h3>부품의 높이</h3>
          <Table
            head={['높이', '부품']}
            rows={[
              ['24px', '작은 아이콘 버튼'],
              ['28px', '아이콘 버튼, 작은 버튼, 탭, 보내기 버튼'],
              ['32px', '입력 칸, 선택 목록, 검색 바, 사이드바의 찾기 줄'],
              ['36px', '보통 버튼'],
              ['40px', '탭 막대, 도구 막대'],
              ['44px', '큰 버튼, 빠르게 열기의 입력 줄']
            ]}
          />
          <h3>영역의 너비</h3>
          <Table
            head={['영역', '너비']}
            rows={[
              ['사이드바의 아이콘 줄(Windows)', '44px'],
              ['사이드바', '180~480px, 처음 200px'],
              ['질문하기 패널', '320~800px, 처음 460px'],
              ['문서', '창이 좁아도 320px 이상'],
              ['검색 바', '392px'],
              ['문서 정보', '480px'],
              ['빠르게 열기', '520px, 위에서 64px'],
              ['홈 화면의 내용', '최대 736px']
            ]}
          />
        </Section>

        <Section id="shape">
          <Both>
            {() => (
              <div className="ds-row">
                {(
                  [
                    ['control', '일반 버튼, 탭'],
                    ['field', '입력 칸, 목록 항목'],
                    ['card', '주요 버튼, 메뉴, 창']
                  ] as const
                ).map(([name, use]) => (
                  <div key={name} className="text-center">
                    <div
                      className="mx-auto h-16 w-24 border border-control-line bg-panel"
                      style={{ borderRadius: `var(--radius-${name})` }}
                    />
                    <div className="mt-2 text-ui-caption">
                      {name} {px(light[`--radius-${name}`])}
                    </div>
                    <div className="text-ui-caption text-muted">{use}</div>
                  </div>
                ))}
              </div>
            )}
          </Both>
          <p>
            클래스는 <code>rounded-control</code>, <code>rounded-field</code>,{' '}
            <code>rounded-card</code>이다. 보내기 버튼과 스위치처럼 끝이 둥근 부품은{' '}
            <code>rounded-full</code>을 쓴다.
          </p>
          <h3>그림자</h3>
          <p>
            그림자는 메뉴나 창처럼 다른 내용 위에 뜨는 것과 PDF의 쪽에 쓴다. 큰 창일수록 넓게 번지게
            한다.
          </p>
          <div className="ds-row" style={{ gap: 32, padding: '20px 8px 28px' }}>
            {[
              ['메뉴', '0 4px 12px rgb(0 0 0 / 0.12)', '4 / 12px, 12%'],
              ['선택 목록', '0 8px 24px rgb(0 0 0 / 0.18)', '8 / 24px, 18%'],
              ['화면 가운데 창', '0 8px 32px rgb(0 0 0 / 0.12)', '8 / 32px, 12%']
            ].map(([name, boxShadow, value]) => (
              <div
                key={name}
                className="w-40 rounded-card border border-line bg-canvas p-4 text-ui-body"
                style={{ boxShadow }}
              >
                {name}
                <div className="text-ui-caption text-muted">{value}</div>
              </div>
            ))}
          </div>
        </Section>

        <Section id="motion">
          <p>
            배치와 색이 바뀌는 움직임은 곡선 하나(<code>--ease-ui</code>)를 쓴다. 빠르게 출발해
            부드럽게 멈춘다. 값은 <code>{light['--ease-ui']}</code>이다.
          </p>
          <Table
            head={['움직임', '시간', '이름']}
            rows={[
              ['색과 테두리 바꾸기', light['--duration-ui'], <code key="c">--duration-ui</code>],
              [
                '패널과 검색 바 열기',
                light['--duration-slide'],
                <code key="c">--duration-slide</code>
              ],
              [
                '테마 바꾸기. 새 테마가 왼쪽에서 밀려 들어온다.',
                light['--duration-theme'],
                <code key="c">--duration-theme</code>
              ],
              ['툴팁 나타나기', '100ms', '450ms 기다린 뒤 시작한다.'],
              ['도착한 줄 빛나기', '1.1s', '되풀이하지 않는다.'],
              ['자리 표시 위로 빛 지나가기', '1.3s', '읽는 동안 되풀이한다.'],
              ['글자 위로 빛 지나가기', '2s', 'AI가 일하는 동안 되풀이한다.']
            ]}
          />
          <List
            items={[
              <>
                빛이 지나가거나 잠깐 밝아지는 표시에는 <code>--ease-ui</code>를 쓰지 않는다.
                처음부터 끝까지 고른 속도로 움직이거나 천천히 밝아졌다 어두워지게 한다.
              </>,
              '시스템에서 움직임 줄이기를 켜면 움직임을 없애거나 멈춘 표시로 바꾼다.',
              'Windows에서는 탭 막대와 문서를 서로 다른 화면이 그린다. 테마를 바꿀 때는 창 전체를 덮는 화면 하나만 움직인다. 패널을 여닫을 때는 탭 막대가 문서와 같은 시각에 움직이기 시작한다.'
            ]}
          />
        </Section>

        <Section id="icons">
          <p>
            아이콘은 16px 격자에 대부분 1.3~1.5px 두께의 선으로 그리고 끝을 둥글게 한다. 색은 옆
            글자를 따른다. 창 버튼의 아이콘은 10px 격자에 1px 선으로 그린다. 모두 {icons.length}
            개이다.
          </p>
          <div className="ds-icons">
            {icons.map(([name, Icon]) => (
              <div key={name}>
                <Icon />
                <span className="ds-tag">{name.replace('Icon', '')}</span>
              </div>
            ))}
          </div>
          <List
            items={[
              <>
                <code>components/ui/Icons.tsx</code>에 있는 것을 쓴다. 특수 문자를 아이콘 대신 쓰지
                않는다.
              </>,
              '한 화면에서 같은 아이콘을 서로 다른 두 동작에 쓰지 않는다. 문서에서 찾기는 돋보기(Search), 빠르게 열기는 쪽 위의 돋보기(FileSearch)이다.',
              'Bookmark는 북마크한 자리에서 안을 채운다.'
            ]}
          />
        </Section>

        <Section id="buttons">
          <h3>종류</h3>
          <Both>
            {() => (
              <>
                <Row tag="primary">
                  <Button variant="primary" size="lg">
                    파일 열기 <Kbd onAccent>Ctrl+O</Kbd>
                  </Button>
                </Row>
                <Row tag="secondary">
                  <Button variant="secondary">기본값 복원</Button>
                </Row>
                <Row tag="ghost">
                  <Button>모두 지우기</Button>
                </Row>
                <Row tag="row">
                  <div className="min-w-0 flex-1">
                    <Button variant="row">목록의 한 줄</Button>
                  </div>
                </Row>
              </>
            )}
          </Both>
          <Table
            head={['종류', '쓰는 때']}
            rows={[
              [
                <code key="c">primary</code>,
                '그 자리에서 가장 중요한 동작. 나란히 두 개를 놓지 않는다.'
              ],
              [
                <code key="c">secondary</code>,
                '설정의 기본값 복원처럼 테두리로 구별해야 하는 동작'
              ],
              [<code key="c">ghost</code>, '막대와 목록에 있는 대부분의 동작. 기본값이다.'],
              [<code key="c">row</code>, '너비를 채우는 48px 높이의 목록 항목']
            ]}
          />
          <h3>크기</h3>
          <Both>
            {() => (
              <div className="ds-row">
                <Button variant="secondary" size="sm">
                  sm 28px
                </Button>
                <Button variant="secondary" size="md">
                  md 36px
                </Button>
                <Button variant="secondary" size="lg">
                  lg 44px
                </Button>
              </div>
            )}
          </Both>
          <h3>아이콘 버튼과 상태</h3>
          <Both>
            {() => (
              <>
                <Row tag="평소">
                  <IconButton label="문서에서 찾기">
                    <Icons.SearchIcon />
                  </IconButton>
                  <IconButton size="sm" label="닫기">
                    <Icons.CloseIcon />
                  </IconButton>
                </Row>
                <Row tag="마우스 올림">
                  <IconButton label="문서에서 찾기" className="ds-hover">
                    <Icons.SearchIcon />
                  </IconButton>
                </Row>
                <Row tag="켜짐">
                  <IconButton label="두 페이지씩" aria-pressed>
                    <Icons.SpreadIcon />
                  </IconButton>
                </Row>
                <Row tag="포커스">
                  <IconButton label="문서에서 찾기" className="ds-focus">
                    <Icons.SearchIcon />
                  </IconButton>
                </Row>
                <Row tag="못 씀">
                  <IconButton label="뒤로 가기" disabled>
                    <Icons.ChevronLeftIcon />
                  </IconButton>
                </Row>
              </>
            )}
          </Both>
          <List
            items={[
              '막대의 버튼은 28px, 검색 바와 사이드바처럼 좁은 곳의 버튼은 24px이다.',
              <>
                아이콘만 있는 버튼에는 이름(<code>label</code>)을 반드시 넣는다. 켜고 끄는 버튼에는{' '}
                <code>aria-pressed</code>를 넣는다.
              </>
            ]}
          />
        </Section>

        <Section id="inputs">
          <h3>글 입력</h3>
          <Both>
            {() => (
              <>
                <Row tag="평소">
                  <TextInput placeholder="설정 검색" aria-label="보기" />
                </Row>
                <Row tag="포커스">
                  <TextInput defaultValue="글꼴" aria-label="보기" className="ds-focus" />
                </Row>
                <Row tag="못 씀">
                  <TextInput placeholder="설정 검색" aria-label="보기" disabled />
                </Row>
              </>
            )}
          </Both>
          <p>
            값을 적어 넣는 칸은 상자로 그린다. 바로 아래 목록을 추리는 칸은 상자 없이{' '}
            <a href="#sidebar" className="underline">
              사이드바의 찾기 줄
            </a>
            로 그린다.
          </p>
          <h3>선택 목록</h3>
          <Both>
            {() => (
              <div className="flex items-start gap-8">
                <Select value="standard" onChange={noop}>
                  <option value="standard">기본</option>
                </Select>
                <ul className="ui-select-list ds-inflow" style={{ width: 112 }}>
                  {['좁게', '기본', '넓게'].map((name) => (
                    <li
                      key={name}
                      className="ui-select-option"
                      aria-selected={name === '기본'}
                      data-active={name === '기본' || undefined}
                    >
                      {name}
                      {name === '기본' && <Icons.CheckIcon className="h-3.5 w-3.5 shrink-0" />}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Both>
          <p>
            목록은 앱이 직접 그린다. 아래에 자리가 없으면 위로 열린다. 고른 항목은 글자가 굵어지고
            체크가 붙는다.
          </p>
          <h3>스위치, 막대, 카드</h3>
          <Both>
            {(theme) => (
              <>
                <Row tag="Switch">
                  <Switch checked onCheckedChange={noop} aria-label="켜짐" />
                  <Switch checked={false} onCheckedChange={noop} aria-label="꺼짐" />
                  <Switch checked disabled onCheckedChange={noop} aria-label="못 씀" />
                </Row>
                <Row tag="Slider">
                  <div className="w-40">
                    <Slider defaultValue={70} aria-label="보기" />
                  </div>
                </Row>
                <Row tag="RadioCard">
                  <RadioCard
                    name={`card-${theme}`}
                    label="라이트"
                    defaultChecked
                    preview={<span className="mb-2 block h-10 w-20 rounded-md bg-hover" />}
                  />
                  <RadioCard
                    name={`card-${theme}`}
                    label="다크"
                    preview={<span className="mb-2 block h-10 w-20 rounded-md bg-hover" />}
                  />
                </Row>
              </>
            )}
          </Both>
          <h3>설정의 한 줄</h3>
          <Both>
            {(theme) => (
              <div className="space-y-6">
                <SettingsRow
                  label="기본 확대 배율"
                  description="새로 여는 문서에 적용돼요."
                  controlId={`zoom-${theme}`}
                >
                  <Select id={`zoom-${theme}`} value="1" onChange={noop} className="w-28">
                    <option value="1">100%</option>
                  </Select>
                </SettingsRow>
                <SettingsRow label="목차 표시" controlId={`toc-${theme}`}>
                  <Switch id={`toc-${theme}`} checked onCheckedChange={noop} />
                </SettingsRow>
              </div>
            )}
          </Both>
          <p>
            이름과 설명은 왼쪽, 컨트롤은 오른쪽에 둔다. 묶음의 제목에는 <code>SettingsSection</code>
            을 쓴다.
          </p>
          <h3>단축키와 파일 종류</h3>
          <Both>
            {() => (
              <div className="ds-row">
                <Kbd>Ctrl+F</Kbd>
                <Badge>PDF</Badge>
                <Badge>DOCX</Badge>
              </div>
            )}
          </Both>
        </Section>

        <Section id="menus">
          <Both>
            {() => (
              <div className="flex items-start gap-6">
                <div className="ui-menu ds-inflow" style={{ width: 208 }}>
                  {[
                    ['오늘', ['측정을 왜 두 번 했어?', '표 1과 같은 자료야?']],
                    ['어제', ['식 (1)을 설명해 줘']]
                  ].map(([group, items], i) => (
                    <div key={i} className="ui-menu-group">
                      <span className="ui-menu-heading">{group}</span>
                      {(items as string[]).map((name, j) => (
                        <div
                          key={name}
                          className="ui-select-option"
                          data-active={(!i && !j) || undefined}
                        >
                          <span className="truncate">{name}</span>
                          {!i && !j && (
                            <Icons.CheckIcon className="h-3.5 w-3.5 shrink-0 text-muted" />
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                <div className="ui-tooltip ds-inflow" style={{ width: 'auto' }}>
                  북마크 추가 (Ctrl+D)
                </div>
              </div>
            )}
          </Both>
          <List
            items={[
              '메뉴는 묶음 사이에 가는 선을 두고 묶음 이름은 작은 회색 글자로 적는다.',
              '문서 우클릭 메뉴와 앱 메뉴는 운영체제의 메뉴를 쓴다.',
              '툴팁에는 동작 이름과 단축키를 한 줄로 적는다. 아이콘 버튼의 이름과 같은 말을 쓴다.',
              '툴팁은 마우스를 올리고 450ms 뒤에, 키보드 포커스에서는 바로 나온다. 버튼 아래 6px에 놓고 자리가 없으면 위에 놓는다.',
              <>
                툴팁은 <code>title</code> 속성을 <code>Button</code>에 넘기면 된다. Windows의 탭
                막대에서는 문서에 가려지지 않도록 시스템 툴팁을 쓴다.
              </>
            ]}
          />
        </Section>

        <Section id="bars">
          <Both flush>
            {() => (
              <>
                <div className="flex h-10 items-stretch bg-chrome">
                  <span className="flex w-10 items-center justify-center text-brand">
                    <span className="block h-[18px] w-[18px] bg-current" style={markStyle} />
                  </span>
                  <span className="flex items-center">
                    <IconButton label="사이드바">
                      <Icons.SidebarIcon active />
                    </IconButton>
                  </span>
                  <div className="flex min-w-0 flex-1 items-center gap-1 pl-1">
                    <Tab name="관측 보고서.pdf" active />
                    <IconButton label="새 탭">
                      <Icons.PlusIcon />
                    </IconButton>
                  </div>
                  <WindowControls
                    maximized={false}
                    labels={{
                      minimize: '최소화',
                      maximize: '최대화',
                      restore: '이전 크기로 복원',
                      close: '닫기'
                    }}
                    onCommand={noop}
                  />
                </div>
                <div className="relative flex h-10 items-center gap-3 border-b border-line px-2">
                  <span className="pl-2 text-ui-caption tabular-nums text-subtle">
                    약 12분 남음
                  </span>
                  <span className="absolute left-1/2 -translate-x-1/2 text-ui-caption text-subtle">
                    관측 보고서.pdf
                  </span>
                  <div className="ml-auto flex shrink-0 items-center rounded-control border border-control-line px-0.5">
                    <IconButton size="sm" label="축소">
                      <Icons.MinusIcon />
                    </IconButton>
                    <Button size="none" className="h-6 w-12 text-ui-caption tabular-nums">
                      100%
                    </Button>
                    <IconButton size="sm" label="확대">
                      <Icons.PlusIcon />
                    </IconButton>
                  </div>
                  <IconButton label="문서에서 찾기">
                    <Icons.SearchIcon />
                  </IconButton>
                  <IconButton label="북마크">
                    <Icons.BookmarkPlusIcon />
                  </IconButton>
                </div>
                <div className="h-14" />
              </>
            )}
          </Both>
          <List
            items={[
              <>
                탭 막대는 <code>chrome</code>, 문서와 도구 막대는 <code>canvas</code>이다. 두 막대는
                바탕색으로 나누고 도구 막대와 PDF의 쪽 막대 아래에는 선을 긋는다.
              </>,
              '파일 이름은 도구 막대의 가운데에 고정한다. 버튼이 늘어도 이름의 자리는 옮기지 않는다. 자리가 좁으면 이름을 줄이거나 감춘다.',
              <>
                창 버튼은 너비 46px로 막대의 높이를 채운다. 닫기 버튼은 마우스를 올리면 바탕이{' '}
                <code>#C42B1C</code>가 된다.
              </>,
              'Windows 탭 막대의 왼쪽 칸은 열려 있는 사이드바와 너비가 같다.'
            ]}
          />
        </Section>

        <Section id="sidebar">
          <Both flush>
            {() => (
              <div className="flex bg-chrome">
                <div className="flex w-11 shrink-0 flex-col items-center gap-1 pt-1">
                  <IconButton label="파일">
                    <Icons.FolderIcon />
                  </IconButton>
                  <IconButton label="목차" aria-pressed>
                    <Icons.OutlineIcon />
                  </IconButton>
                  <IconButton label="북마크">
                    <Icons.BookmarkIcon />
                  </IconButton>
                </div>
                <div className="min-w-0 flex-1 pt-1" style={{ maxWidth: 240 }}>
                  <div className="sidebar-toolbar">
                    <span className="sidebar-title">목차</span>
                  </div>
                  <div className="sidebar-field">
                    <div className="sidebar-field-line">
                      <Icons.SearchIcon className="shrink-0" />
                      <TextInput type="search" placeholder="목차에서 찾기" aria-label="보기" />
                    </div>
                    <IconButton size="sm" label="모두 접기">
                      <Icons.FoldAllIcon />
                    </IconButton>
                  </div>
                  <div className="sidebar-list">
                    {OUTLINE.map(([name, guides, state]) => (
                      <Button
                        key={name}
                        size="none"
                        className="sidebar-row"
                        aria-current={state ? 'location' : undefined}
                        style={{ paddingLeft: 12 + guides.length * 16 }}
                      >
                        <span className="tree-guides">
                          {guides.map((guide, i) => (
                            <span key={i} className={guide} />
                          ))}
                        </span>
                        <span className="block truncate">{name}</span>
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="flex-1 rounded-tl-xl bg-canvas" />
              </div>
            )}
          </Both>
          <p>목록을 보여주는 탭은 위에서부터 제목 줄, 찾기 줄, 목록을 둔다.</p>
          <Table
            head={['층', '클래스', '규칙']}
            rows={[
              [
                '제목 줄',
                <code key="c">sidebar-toolbar</code>,
                '높이 28px. 왼쪽에 굵은 제목, 오른쪽에 24px 버튼을 둔다. 버튼이 없어도 높이가 같다.'
              ],
              [
                '찾기 줄',
                <code key="c">SidebarField</code>,
                '높이 32px. 상자 없이 아래에 선만 긋는다. 입력 중에는 선이 진해진다. 목록이 길 때만 둔다.'
              ],
              [
                '목록의 줄',
                <code key="c">sidebar-row</code>,
                '좌우 12px, 위아래 4px. 한 줄을 넘으면 줄인다. 한 단계마다 16px 들여 쓴다.'
              ],
              [
                '안내 문구',
                <code key="c">sidebar-note</code>,
                '목록이 비었거나 결과가 없을 때 목록 자리에 적는다.'
              ]
            ]}
          />
        </Section>

        <Section id="search">
          <Both>
            {() => (
              <>
                <div
                  className="document-search flex min-h-8 w-full min-w-0 flex-wrap items-center gap-x-1 rounded-field border border-control-line/40 bg-canvas px-1 text-muted shadow-sm"
                  style={{ maxWidth: 392 }}
                >
                  <Icons.SearchIcon className="ml-1 shrink-0" />
                  <TextInput
                    className="document-search-input"
                    defaultValue="간격"
                    aria-label="보기"
                  />
                  <IconButton size="sm" label="대소문자 구분">
                    <Icons.MatchCaseIcon />
                  </IconButton>
                  <IconButton size="sm" label="단어 단위로" aria-pressed>
                    <Icons.WholeWordIcon />
                  </IconButton>
                  <span className="document-search-status text-center text-ui-caption tabular-nums">
                    1 / 34
                  </span>
                  <IconButton size="sm" label="이전">
                    <Icons.ChevronLeftIcon className="rotate-90" />
                  </IconButton>
                  <IconButton size="sm" label="다음">
                    <Icons.ChevronLeftIcon className="-rotate-90" />
                  </IconButton>
                  <IconButton size="sm" label="닫기">
                    <Icons.CloseIcon />
                  </IconButton>
                </div>
                <div className="search-matches p-1" style={{ maxWidth: 392 }}>
                  {['물결의 ', '얕은 곳에서는 '].map((before, i) => (
                    <div
                      key={before}
                      className="search-match py-1"
                      style={{ position: 'relative', inset: 'auto' }}
                      aria-selected={!i}
                    >
                      <span>
                        {before}
                        <mark>간격</mark>
                        {i ? '이 줄어듭니다.' : '은 바람에 따라 달라집니다.'}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Both>
          <Both>
            {() => (
              <div className="quick-open" style={{ margin: 0, width: '100%' }}>
                <div className="quick-open-field">
                  <Icons.SearchIcon className="shrink-0 text-muted" />
                  <TextInput
                    className="quick-open-input"
                    placeholder="최근·고정 파일 검색"
                    aria-label="보기"
                  />
                  <IconButton size="sm" label="닫기">
                    <Icons.CloseIcon />
                  </IconButton>
                </div>
                <div className="quick-open-results">
                  <div className="quick-open-group">최근 파일</div>
                  {['관측 보고서.pdf', '용어 모음.md'].map((name, i) => (
                    <div key={name} className="quick-open-option" aria-selected={!i}>
                      <div className="text-ui-body">{name}</div>
                      <div className="text-ui-caption text-muted">D:\문서\{name}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Both>
          <List
            items={[
              '검색 바는 문서 오른쪽 위에 띄우고 본문을 밀지 않는다.',
              '빠르게 열기와 문서 정보는 화면 위에서 64px 아래, 가운데에 띄운다. 뒤쪽은 검은색 12%로 어둡게 한다.',
              <>
                상자 전체가 입력 칸이면 안쪽 입력에는 포커스 테두리를 그리지 않는다. 바깥 테두리를
                조금 진하게 해서 알린다.
              </>,
              '긴 경로는 앞쪽을 줄여 파일이 있는 폴더가 보이게 한다.'
            ]}
          />
        </Section>

        <Section id="ask">
          <Both>
            {() => (
              <div className="flex flex-col gap-6">
                <div className="flex max-w-[85%] flex-col gap-2 self-end rounded-[1.25rem] bg-ink/[0.08] px-4 py-2 text-ui-chat">
                  <blockquote className="flex min-w-0 gap-2 border-l-2 border-control-line pl-2 text-ui-caption text-muted">
                    <span className="truncate">측정은 아침과 저녁에 한 번씩 했고</span>
                    <span className="shrink-0">67자</span>
                  </blockquote>
                  <p>왜 두 번 쟀어?</p>
                </div>
                <div className="flex flex-col gap-2 text-ui-chat">
                  <p className="text-shimmer w-fit">답변을 쓰는 중…</p>
                  <p>시각에 따른 차이를 나누어 보려던 것으로 읽힙니다.</p>
                  <div className="overflow-hidden rounded-card border border-line text-ui-body">
                    <div className="px-3 py-2">
                      이 글은 <del className="bg-danger/10 text-danger">직접 쓴 문서입니다.</del>
                      <ins className="bg-emerald-500/15 text-emerald-700 no-underline dark:text-emerald-300">
                        시험용 문서입니다.
                      </ins>
                    </div>
                    <div className="flex items-center gap-2 border-t border-line py-1.5 pl-3 pr-1.5">
                      <span className="flex-1 text-ui-caption text-muted">고칠 내용</span>
                      <Button variant="primary" size="sm">
                        적용
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-2 rounded-xl border border-control-line/50 bg-ink/[0.03] p-2">
                  <span className="px-1 text-ui-chat text-muted">이 문서에 대해 질문하기</span>
                  <div className="flex items-center gap-1">
                    <Select value="opus" onChange={noop}>
                      <option value="opus">Opus</option>
                    </Select>
                    <IconButton label="영역 골라 질문하기">
                      <Icons.RegionIcon />
                    </IconButton>
                    <span className="flex-1" />
                    <button
                      type="button"
                      aria-label="보내기"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-canvas"
                    >
                      <Icons.SendIcon />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </Both>
          <List
            items={[
              '질문은 오른쪽의 둥근 말풍선에 적는다. 답변은 말풍선 없이 패널의 너비를 다 쓴다.',
              '질문과 답변은 14px로 적는다. 걸린 시간과 작업 단계는 더 작고 흐린 글자로 적는다.',
              '일하는 동안에는 상태를 알리는 글 위로 빛이 지나간다. 도는 원은 쓰지 않는다.',
              '지울 글은 빨강, 넣을 글은 초록으로 칠한다. 색을 구별하기 어려운 사람도 알 수 있게 지울 글에는 줄을 긋는다.'
            ]}
          />
        </Section>

        <Section id="document">
          <h3>바뀐 부분</h3>
          <Both>
            {() => (
              <div className="space-y-3 pl-4">
                {[
                  ['added', '새로 쓴 곳은 초록 줄로 표시한다.'],
                  ['changed', '고친 곳은 파란 줄로 표시한다.'],
                  ['removed', '지운 곳은 빨간 세모로 표시한다.']
                ].map(([kind, text]) => (
                  <div key={kind} className="relative">
                    <span
                      className="change-mark"
                      data-kind={kind}
                      style={{
                        left: -14,
                        top: kind === 'removed' ? 9 : 0,
                        height: kind === 'removed' ? undefined : '100%'
                      }}
                    />
                    {text}
                  </div>
                ))}
              </div>
            )}
          </Both>
          <h3>코드 블록</h3>
          <Both>
            {() => (
              <div className="code-block" style={{ margin: 0 }}>
                <div className="code-block-toolbar">
                  <span>TypeScript</span>
                  <span className="flex">
                    <IconButton
                      size="sm"
                      label="긴 줄 줄바꿈"
                      className="code-block-tool code-block-tool--visible"
                    >
                      <Icons.WrapIcon />
                    </IconButton>
                    <IconButton
                      size="sm"
                      label="코드 복사"
                      className="code-block-tool code-block-tool--visible"
                    >
                      <Icons.CopyIcon />
                    </IconButton>
                  </span>
                </div>
                <pre className="px-4 pb-3 pt-2">
                  <code>const gap = speed * period</code>
                </pre>
              </div>
            )}
          </Both>
          <List
            items={[
              '코드의 색은 라이트에서 VS Code의 Light+, 다크에서 Dark+를 쓴다.',
              '글 속 코드 블록의 버튼은 마우스를 올리거나 키보드로 들어왔을 때만 보인다.',
              <>
                이동해서 도착한 줄은 <code>ink</code>를 옅게 깔아 잠깐 빛나게 한다. 라이트는 13%,
                다크는 20%이다.
              </>,
              '인쇄와 PDF 내보내기에는 앱의 표시와 버튼을 넣지 않는다. 바탕은 항상 흰색이다.'
            ]}
          />
        </Section>

        <Section id="notes">
          <Both>
            {() => (
              <>
                <Row tag="떠 있는 안내">
                  <span className="rounded-field border border-line bg-panel px-3 py-1.5 text-ui-caption leading-ui-text text-muted shadow-md">
                    파일이 삭제되었거나 옮겨졌습니다.
                  </span>
                </Row>
                <Row tag="바뀐 수">
                  <span className="flex h-8 items-center gap-0.5 rounded-field border border-control-line/40 bg-canvas pl-3 pr-1 text-ui-caption tabular-nums text-muted shadow-sm">
                    3곳 바뀜
                    <IconButton size="sm" label="닫기">
                      <Icons.CloseIcon />
                    </IconButton>
                  </span>
                </Row>
                <Row tag="자리 표시">
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="skeleton block h-3 w-full" />
                    <span className="skeleton block h-3 w-2/3" />
                  </span>
                </Row>
                <Row tag="일하는 중">
                  <span className="text-shimmer">문서를 읽는 중…</span>
                </Row>
              </>
            )}
          </Both>
          <List
            items={[
              '사용자가 답하지 않아도 되는 안내는 문서 위에 작게 띄우고 문서를 밀지 않는다.',
              '문서를 읽는 동안에는 글이 놓일 자리를 옅은 띠로 보여준다. 150ms 안에 끝나면 띠를 보여주지 않는다.',
              '시간이 걸릴 수도 있는 작업의 안내는 700ms가 지나야 나온다.',
              '설정의 기본값을 복원하기 전에는 운영체제의 확인 창으로 묻는다.'
            ]}
          />
          <h3>문장</h3>
          <Table
            head={['상황', '쓰는 방법', '보기']}
            rows={[
              ['버튼과 메뉴', '동작을 이름으로 적는다.', '폴더 닫기'],
              ['다른 창이 열릴 때', '이름 끝에 …를 붙인다.', '줄로 이동…'],
              [
                '실패했을 때',
                '무슨 일이 있었는지와 할 수 있는 일을 적는다.',
                '암호가 맞지 않아요. 다시 입력해 주세요.'
              ]
            ]}
          />
        </Section>

        <Section id="access">
          <List
            items={[
              <>
                키보드로 들어온 모든 버튼과 입력에 포커스를 표시한다. 기본은 <code>focus</code> 색의
                2px 테두리이다.
              </>,
              '마우스로 버튼을 눌러도 포커스는 문서에 남는다. 그래서 화살표 키로 계속 문서를 움직일 수 있다.',
              <>
                못 쓰는 컨트롤에는 실제 <code>disabled</code>를 넣는다. 흐린 색만 입히지 않는다.
              </>,
              <>
                상태가 바뀐 것을 알리는 글에는 <code>role=&quot;status&quot;</code>, 실패에는{' '}
                <code>role=&quot;alert&quot;</code>를 넣는다.
              </>,
              <>
                지금 위치는 <code>aria-current</code>로, 켜진 상태는 <code>aria-pressed</code>로
                알린다. 화면의 모양도 이 속성을 따른다.
              </>,
              '창을 닫으면 창을 열기 전의 자리로 포커스를 돌려준다.',
              '시스템의 움직임 줄이기 설정을 따른다.'
            ]}
          />
        </Section>

        <Section id="source">
          <Table
            head={['고칠 것', '파일']}
            rows={(
              [
                ['색, 글꼴, 모서리, 시간, 간격', 'src/renderer/src/styles/tokens.css'],
                ['종이 색', 'src/renderer/src/styles/paper.css'],
                ['글자 크기', 'tailwind.config.js'],
                ['부품의 모양과 상태', 'src/renderer/src/styles/ui.css'],
                ['부품과 아이콘', 'src/renderer/src/components/ui/'],
                ['이 문서의 설명과 보기', 'design/design-system.tsx']
              ] as const
            ).map(([what, file]) => [
              <Fragment key="w">{what}</Fragment>,
              <code key="f">{file}</code>
            ])}
          />
          <p>
            색, 글자 크기, 모서리, 간격, 부품의 모양은 토큰이나 부품을 고친 뒤{' '}
            <code>npm run build:design</code>을 실행하면 새 값으로 바뀐다. 부품의 높이, 영역의 너비,
            그림자, 이름이 없는 시간은 설명에 직접 적은 값이므로 design/design-system.tsx에서도
            고쳐야 한다. 동작에 대한 자세한 규칙은 <code>design/design-system.md</code>에 있다.
          </p>
        </Section>
      </main>
    </div>
  )
}
