import { useEffect, useMemo, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import Markdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeRaw from 'rehype-raw'
import rehypeKatex from 'rehype-katex'
import rehypeSlug from 'rehype-slug'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import Mermaid from './Mermaid'
import CodeBlock from './CodeBlock'
import HighlightedCode from './HighlightedCode'
import PreviewImage from './PreviewImage'
import { rehypeCodeBlocks } from '../markdown/code-blocks'
import { rehypeMediaImages } from '../markdown/media-images'
import { rehypeStripActiveHtml } from '../markdown/strip-active-html'
import { rehypeFoldButtons } from '../folding/fold-buttons'
import { useSectionFolds } from '../folding/useSectionFolds'
import type { OpenMediaPreview } from '../media/media-preview'
import type { Heading } from './Sidebar'
import type { LineSpacing, ReadingWidth } from '../../../shared/settings'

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
  [rehypeAutolinkHeadings, { behavior: 'wrap' }]
] as const

function markdownComponents(codeTools: boolean, onPreview?: OpenMediaPreview): Components {
  return {
    code({ node, children, ...props }) {
      const block = node?.data?.markyCodeBlock
      return block ? (
        <HighlightedCode {...props} {...block}>
          {children}
        </HighlightedCode>
      ) : (
        <code {...props}>{children}</code>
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
        return <Mermaid chart={block.text.trim()} onPreview={onPreview} />
      if (!codeTools || !block) return <pre {...props}>{children}</pre>
      return (
        <CodeBlock {...props} {...block}>
          {children}
        </CodeBlock>
      )
    }
  }
}

interface Props {
  source: string
  articleRef: RefObject<HTMLElement>
  onHeadings?: (headings: Heading[]) => void
  zoom: number
  readingWidth: ReadingWidth
  lineSpacing: LineSpacing
  baseUrl?: string
  codeTools?: boolean
  onPreview?: OpenMediaPreview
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
  baseUrl,
  codeTools = true,
  onPreview,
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
            ...(foldLabel ? [[rehypeFoldButtons, { label: foldLabel }]] : [])
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ] as any
        }
        components={components}
        urlTransform={(url, key) => {
          // File links are handled by the document API, never by browser navigation.
          const safeUrl = key === 'href' && /^file:/i.test(url) ? url : defaultUrlTransform(url)
          if (baseUrl && (key === 'src' || (key === 'href' && safeUrl))) {
            try {
              return new URL(key === 'src' ? url : safeUrl, baseUrl).href
            } catch {
              return ''
            }
          }
          return safeUrl
        }}
      >
        {source}
      </Markdown>
    ),
    [source, baseUrl, components, foldLabel]
  )
  useSectionFolds(articleRef, foldPath, tree)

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
      style={{
        zoom,
        maxWidth: `calc(var(--document-width-${readingWidth}) * 1rem)`,
        lineHeight: `var(--document-line-height-${lineSpacing})`
      }}
      className="prose prose-neutral mx-auto px-8 py-10 outline-none dark:prose-invert prose-h1:text-[2rem] prose-h1:font-bold prose-h1:leading-[1.3] prose-pre:bg-panel"
    >
      {tree}
    </article>
  )
}
