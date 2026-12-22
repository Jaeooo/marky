import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'

const components: Components = {
  // The page never navigates: main opens web links in the browser and files in this tab.
  a: ({ node: _node, href, children }) => (
    <a
      href={href}
      title={href}
      onClick={(e) => {
        e.preventDefault()
        if (href) void window.marky.openDocumentLink(href)
      }}
    >
      {children}
    </a>
  )
}

/** A model's answer, its Markdown rendered for the Ask panel. */
export default function AgentAnswer({ text }: { text: string }): JSX.Element {
  return (
    <div className="prose prose-sm prose-neutral max-w-none break-words dark:prose-invert prose-headings:mb-2 prose-headings:mt-5 prose-headings:text-sm prose-p:my-3 prose-pre:bg-ink/[0.06] prose-pre:text-ink prose-ul:my-3 prose-li:my-1.5 [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_table]:block [&_table]:overflow-x-auto">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        // An image loads by itself: a prompt hidden in a document could have the model
        // write one whose address carries the document's text to someone else's server.
        disallowedElements={['img']}
        components={components}
      >
        {text}
      </Markdown>
    </div>
  )
}
