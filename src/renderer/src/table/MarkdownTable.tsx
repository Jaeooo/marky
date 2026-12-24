import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import type { Element as HastElement } from 'hast'
import { sortedOrder } from './sort-values'
import { columnWidths, readTable } from './table-model'
import { watchTable } from './watch-table'
import './table.css'

type Props = ComponentPropsWithoutRef<'table'> & { node?: HastElement }
type Child = ReactElement<ComponentPropsWithoutRef<'th'>>

interface Sort {
  column: number
  descending: boolean
  /** The header it was chosen in: another table in its place starts unsorted. */
  header: string
}

/** A table up to this width fits nearly everywhere: no container query, which costs time to open. */
const NARROW_EM = 30

const Nested = createContext(false)

const childrenOf = (node: ReactNode, ...tags: string[]): Child[] =>
  Children.toArray(node).filter(
    (child): child is Child => isValidElement(child) && tags.includes(String(child.type))
  )

/** A table of a Markdown document: scrolls sideways on its own, keeps its header, can be sorted. */
export default function MarkdownTable({ node, children, ...props }: Props): JSX.Element {
  const { t } = useTranslation()
  const nested = useContext(Nested)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [chosen, setChosen] = useState<Sort | null>(null)
  const table = useMemo(() => (node ? readTable(node) : null), [node])
  const widths = useMemo(() => (table ? columnWidths(table) : []), [table])
  const total = widths.reduce((sum, width) => sum + width, 0)
  const headerKey = table?.header.join('\n') ?? ''
  const sort = chosen?.header === headerKey ? chosen : null
  const column = sort?.column
  const descending = sort?.descending
  const order = useMemo(
    () =>
      table && column !== undefined
        ? sortedOrder(
            table.rows.map((row) => row[column]),
            descending === true
          )
        : null,
    [table, column, descending]
  )
  // Text flows around a table that the author put to one side.
  const plain = nested || props.align === 'left' || props.align === 'right'
  useLayoutEffect(() => {
    if (!plain && scrollRef.current) return watchTable(scrollRef.current)
  }, [plain])
  if (plain) return <table {...props}>{children}</table>

  const press = (event: MouseEvent, index: number): void => {
    const target = event.target as Element
    if (target.closest('a, [role="button"]')) return
    // The end of a drag over the header's text.
    if (!target.closest('.table-sort') && !window.getSelection()?.isCollapsed) return
    setChosen(
      column !== index
        ? { column: index, descending: false, header: headerKey }
        : descending
          ? null
          : { column: index, descending: true, header: headerKey }
    )
  }

  const sortable = table !== null && table.rows.length > 1
  const headerCell = (cell: Child, index: number): ReactElement => {
    const state = column !== index ? 'none' : descending ? 'descending' : 'ascending'
    return cloneElement(
      cell,
      {
        style: { ...cell.props.style, '--column': `${widths[index]}em` } as CSSProperties,
        ...(sortable && {
          'aria-sort': state,
          onClick: (event: MouseEvent) => press(event, index)
        })
      },
      cell.props.children,
      sortable && (
        <button
          type="button"
          className="table-sort"
          data-document-ui="true"
          aria-label={t('viewer.sortColumn')}
        />
      )
    )
  }
  const part = (child: ReactNode): ReactNode => {
    if (!table || !isValidElement<{ children?: ReactNode }>(child)) return child
    const rows = childrenOf(child.props.children, 'tr')
    if (child.type === 'thead')
      return cloneElement(
        child,
        {},
        rows.map((row) =>
          cloneElement(row, {}, childrenOf(row.props.children, 'th', 'td').map(headerCell))
        )
      )
    // React moves the rows that it made, so they stay the same elements.
    return child.type === 'tbody' && order
      ? cloneElement(
          child,
          {},
          order.map((i) => rows[i])
        )
      : child
  }

  return (
    <Nested.Provider value={true}>
      <div
        ref={scrollRef}
        className="table-scroll"
        data-columns={total > NARROW_EM || undefined}
        style={{ '--columns': `${total}em` } as CSSProperties}
      >
        <table {...props}>{Children.map(children, part)}</table>
      </div>
    </Nested.Provider>
  )
}
