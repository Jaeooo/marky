import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { CheckIcon } from './Icons'

export interface MenuItem {
  id: string | number
  label: string
  checked: boolean
  /** Neighbors with the same heading are shown under it, set off by a line. */
  group?: string
}

interface Props {
  label: string
  items: MenuItem[]
  /** Shown in place of the items when there are none. */
  empty: string
  /** Where the menu sits in its positioned parent. */
  className?: string
  onSelect: (item: MenuItem) => void
  /** Closed without a choice; `escaped` when by Escape, so the caller places the focus. */
  onClose: (escaped: boolean) => void
}

/** Pop-up menu drawn by the app, in the select list's style. Mount it to open it. */
export function Menu({
  label,
  items,
  empty,
  className = '',
  onSelect,
  onClose
}: Props): JSX.Element {
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      items.findIndex((item) => item.checked)
    )
  )
  const menu = useRef<HTMLUListElement>(null)
  const id = useId()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    menu.current?.focus({ preventScroll: true })
    const outside = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) close.current(false)
    }
    // On Windows the tab bar is another page: a click there only takes the focus away.
    const blur = (): void => close.current(false)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('blur', blur)
    }
  }, [])
  useEffect(() => {
    document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, id])

  const onKeyDown = (event: KeyboardEvent): void => {
    const last = items.length - 1
    const to: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: last
    }
    if (event.key in to) setActive(to[event.key])
    else if (event.key === 'Enter' || event.key === ' ') {
      if (items[active]) onSelect(items[active])
    } else if (event.key === 'Escape' || event.key === 'Tab') onClose(true)
    else return
    // The document's own keys, such as arrows that turn pages, stay out of it.
    event.preventDefault()
    event.stopPropagation()
  }

  const groups: { name?: string; items: { item: MenuItem; index: number }[] }[] = []
  items.forEach((item, index) => {
    if (!groups.length || groups[groups.length - 1].name !== item.group)
      groups.push({ name: item.group, items: [] })
    groups[groups.length - 1].items.push({ item, index })
  })

  return (
    <ul
      ref={menu}
      role="menu"
      tabIndex={-1}
      aria-label={label}
      aria-activedescendant={items.length ? `${id}-${active}` : undefined}
      className={`ui-menu ${className}`}
      onKeyDown={onKeyDown}
    >
      {groups.map((group) => (
        <li key={group.name} role="none" className="ui-menu-group">
          {group.name && <span className="ui-menu-heading">{group.name}</span>}
          <ul role="group" aria-label={group.name}>
            {group.items.map(({ item, index }) => (
              <li
                key={item.id}
                id={`${id}-${index}`}
                role="menuitemradio"
                aria-checked={item.checked}
                data-active={index === active || undefined}
                className="ui-select-option"
                onPointerEnter={() => setActive(index)}
                onClick={() => onSelect(item)}
              >
                <span className="truncate">{item.label}</span>
                {item.checked && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-muted" />}
              </li>
            ))}
          </ul>
        </li>
      ))}
      {!items.length && <li className="px-3.5 py-2.5 text-muted">{empty}</li>}
    </ul>
  )
}
