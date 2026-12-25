import { useEffect, useMemo, type RefObject } from 'react'
import type { Root } from 'hast'
import { useTranslation } from 'react-i18next'
import Markdown, { defaultUrlTransform, type Components } from 'react-markdown'
import type { Element } from 'hast'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeKatex from 'rehype-katex'
import rehypeSlug from 'rehype-slug'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import Mermaid from './Mermaid'
import CodeBlock from './CodeBlock'
import CodeFile from './CodeFile'
import HighlightedCode from './HighlightedCode'
import PreviewImage from './PreviewImage'
import MarkdownTable from '../table/MarkdownTable'
import { rehypeCodeBlocks } from '../markdown/code-blocks'
import { fenceFrontMatter } from '../markdown/front-matter'
import { rehypeMediaImages } from '../markdown/media-images'
import { rehypeSourceLines } from '../markdown/source-lines'
import { rehypeStripActiveHtml } from '../markdown/strip-active-html'
import { rehypeFoldButtons } from '../folding/fold-buttons'
import { useSectionFolds } from '../folding/useSectionFolds'
import type { OpenMediaPreview } from '../media/media-preview'
import type { Heading } from './Sidebar'
import { useReadingFont } from '../reading/reading-font'
import type {
  LineSpacing,
  ReadingFont,
  ReadingWidth,
  TextAlignment
} from '../../../shared/settings'
import './MarkdownView.css'

// rehype-raw keeps author HTML for layout; rehypeStripActiveHtml then removes anything
// that could run code (a downloaded .md is not trusted).
const remarkPlugins = [remarkGfm, remarkMath]
const rehypePlugins = [
  rehypeRaw,
  rehypeStripActiveHtml,
  // KaTeX: render $…$ / $$…$$; show broken math in red instead of throwing
  [rehypeKatex, { errorColor: '#ef4444', strict: false, throwOnError: false }],
  rehypeCodeBlocks,
  rehypeMediaImages,
  rehypeSlug,
  [rehypeAutolinkHeadings, { behavior: 'wrap' }],
  rehypeSourceLines
] as const

/** An address or a name in code that Chromium will not break, so it can leave half a line empty. */
const hasLongWord = (node?: Element): true | undefined =>
  node?.children.some((child) => child.type === 'text' && /[!-~]{20}/.test(child.value)) ||
  undefined

function markdownComponents(codeTools: boolean, onPreview?: OpenMediaPreview): Components {
  return {
    a({ node, children, ...props }) {
      return (
        <a {...props} data-long-word={hasLongWord(node)}>
          {children}
        </a>
      )
    },
    code({ node, children, ...props }) {
      const block = node?.data?.markyCodeBlock
      return block ? (
        <HighlightedCode {...props} {...block}>
          {children}
        </HighlightedCode>
      ) : (
        <code {...props} data-long-word={hasLongWord(node)}>
          {children}
        </code>
      )
    },
    img({ node, ...props }) {
      return onPreview && node?.data?.markyPreviewImage ? (
        <PreviewImage {...props} onPreview={onPreview} />
      ) : (
        <img {...props} />
      )
    },
    pre({ node, children, ...props }) {
      const block = node?.data?.markyCodeBlock
      if (block?.language === 'mermaid')
        return (
          <Mermaid
            chart={block.text.trim()}
            sourceLines={node?.properties.dataSourceLines}
            onPreview={onPreview}
          />
        )
      if (!codeTools || !block) return <pre {...props}>{children}</pre>
      return (
        <CodeBlock {...props} {...block}>
          {children}
        </CodeBlock>
      )
    },
    // Print shows the table as it is written.
    ...(codeTools && { table: MarkdownTable })
  }
}

interface Props {
  source: string
  articleRef: RefObject<HTMLElement>
  onHeadings?: (headings: Heading[]) => void
  zoom: number
  readingWidth: ReadingWidth
  lineSpacing: LineSpacing
  readingFont: ReadingFont
  textAlignment: TextAlignment
  baseUrl?: string
  /** The source is a code file in one fence. */
  codeFile?: boolean
  codeTools?: boolean
  onPreview?: OpenMediaPreview
  /** Runs after the others, on the finished tree. */
  lastPlugin?: () => (tree: Root) => void
  /** Whose sections can be folded; none when printing. */
  foldPath?: string
}

export default function MarkdownView({
  source,
  articleRef,
  onHeadings,
  zoom,
  readingWidth,
  lineSpacing,
  readingFont,
  textAlignment,
  baseUrl,
  codeFile = false,
  codeTools = true,
  onPreview,
  lastPlugin,
  foldPath
}: Props): JSX.Element {
  const { t } = useTranslation()
  const foldLabel = foldPath && t('viewer.foldSection')
  const components = useMemo(() => markdownComponents(codeTools, onPreview), [codeTools, onPreview])
  const tree = useMemo(
    () => (
      <Markdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={
          [
            ...rehypePlugins,
            ...(foldLabel ? [[rehypeFoldButtons, { label: foldLabel }]] : []),
            ...(lastPlugin ? [lastPlugin] : [])
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ] as any
        }
        components={components}
        urlTransform={(url, key) => {
          // File links are handled by the document API, never by browser navigation.
          const safeUrl = key === 'href' && /^file:/i.test(url) ? url : defaultUrlTransform(url)
          if (baseUrl && (key === 'src' || (key === 'href' && safeUrl))) {
            try {
              if (key === 'src') return window.marky.fileSource(new URL(url, baseUrl).href)
              return new URL(safeUrl, baseUrl).href
            } catch {
              return ''
            }
          }
          return safeUrl
        }}
      >
        {fenceFrontMatter(source)}
      </Markdown>
    ),
    [source, baseUrl, components, lastPlugin, foldLabel]
  )
  useSectionFolds(articleRef, foldPath, tree)

  const font = useReadingFont(readingFont, source)

  // rehype-slug assigns ids to h1–h6 as they render; read them back off the
  // DOM after paint rather than re-deriving slugs ourselves, so the sidebar
  // always links to exactly what's on screen.
  useEffect(() => {
    if (!onHeadings) return
    const article = articleRef.current
    if (!article) return
    const headings: Heading[] = Array.from(article.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(
      (el) => ({
        id: el.id,
        text: el.textContent ?? '',
        level: Number(el.tagName[1])
      })
    )
    onHeadings(headings)
  }, [tree, onHeadings, articleRef])

  return (
    <article
      ref={articleRef}
      tabIndex={-1}
      data-font={font}
      data-align={textAlignment}
      style={{
        // Laid out once, in the right font, instead of first in another one.
        display: font ? undefined : 'none',
        zoom,
        maxWidth: `calc(var(--document-width-${readingWidth}) * 1rem)`,
        lineHeight: `var(--document-line-height-${lineSpacing})`
      }}
      className="prose prose-neutral mx-auto px-8 py-10 outline-none dark:prose-invert prose-h1:text-[2rem] prose-h1:font-bold prose-h1:leading-[1.3] prose-pre:bg-panel"
    >
      {codeFile ? <CodeFile source={source} /> : tree}
    </article>
  )
}
