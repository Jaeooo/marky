import { useMemo } from 'react'
import { unfence } from '../code/lines'
import CodeBlock from './CodeBlock'
import CodeLines from './CodeLines'
import HighlightedCode from './HighlightedCode'

/** A code file. Its one block needs no Markdown parser, which takes seconds for a big log. */
export default function CodeFile({ source }: { source: string }): JSX.Element {
  const block = useMemo(() => unfence(source), [source])
  return (
    <CodeBlock {...block} file>
      <HighlightedCode
        {...block}
        render={(tokens) => <CodeLines text={block.text} tokens={tokens} />}
      />
    </CodeBlock>
  )
}
