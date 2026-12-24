import { useMemo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { answerMath } from '../markdown/answer-math'
import { rehypePageLinks } from '../markdown/page-links'

/** The original behind a link to a folder file's text copy, or null when it isn't one. */
function folderFile(folder: string, href: string): string | null {
  const copy = /^folder\/(.+)\.txt$/.exec(href)?.[1]
  if (!copy) return null
  try {
    const path = decodeURIComponent(copy)
    return path.split(/[\\/]/).includes('..') ? null : `${folder}/${path}`
  } catch {
    return null
  }
}

function answerComponents(folder?: string, onPage?: (page: number) => void): Components {
  return {
    // The page never navigates: main opens web links in the browser and files in this tab.
    a: ({ node: _node, href, children }) => {
      const page = /^#page=(\d+)$/.exec(href ?? '')?.[1]
      const file = folder ? folderFile(folder, href ?? '') : null
      // Other links stay text after a folder search: a prompt hidden in one file could
      // have the model write an address that carries another file's contents.
      if (folder && !page && !file) return <span>{children}</span>
      return (
        <a
          href={href}
          title={page ? undefined : (file ?? href)}
          className={page ? 'whitespace-nowrap' : undefined}
          onClick={(e) => {
            e.preventDefault()
            if (page) onPage?.(Number(page))
            else if (file) void window.marky.openPath(file)
            else if (href) void window.marky.openDocumentLink(href)
          }}
        >
          {children}
        </a>
      )
    }
  }
}

/** A model's answer, its Markdown rendered for the Ask panel. */
export default function AgentAnswer({
  text,
  folder,
  onPage
}: {
  text: string
  /** The folder that was searched: links to its files open them. */
  folder?: string
  /** Set for a PDF: page citations become links. */
  onPage?: (page: number) => void
}): JSX.Element {
  const components = useMemo(() => answerComponents(folder, onPage), [folder, onPage])
  return (
    <div className="prose prose-sm prose-neutral max-w-none break-words dark:prose-invert prose-code:before:content-none prose-code:after:content-none prose-headings:mb-2 prose-headings:mt-5 prose-headings:text-ui-chat prose-p:my-3 prose-pre:bg-ink/[0.06] prose-pre:text-ink prose-ul:my-3 prose-li:my-1.5 [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_table]:block [&_table]:overflow-x-auto [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[
          [rehypeKatex, { strict: false, throwOnError: false }],
          ...(onPage ? [rehypePageLinks] : [])
        ]}
        // An image loads by itself: a prompt hidden in a document could have the model
        // write one whose address carries the document's text to someone else's server.
        disallowedElements={['img']}
        components={components}
      >
        {answerMath(text)}
      </Markdown>
    </div>
  )
}
