import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FolderSort } from '../../../shared/folder'
import { IconButton, Menu, SortIcon } from './ui'

interface Props {
  sort: FolderSort
  onSort: (sort: FolderSort) => void
}

/** The folder's order: by name, or the latest change first. */
export default function FolderSortButton({ sort, onSort }: Props): JSX.Element {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // A press on the button closes the menu first; its click must not open it again.
  const closedAt = useRef(0)
  const close = (focus: boolean): void => {
    closedAt.current = performance.now()
    setOpen(false)
    if (focus) button.current?.focus()
  }
  return (
    <div className="relative flex">
      <IconButton
        ref={button}
        size="sm"
        label={t('viewer.sortFolder')}
        title={t('viewer.sortFolder')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => performance.now() - closedAt.current > 250 && setOpen(true)}
      >
        <SortIcon />
      </IconButton>
      {open && (
        <Menu
          label={t('viewer.sortFolder')}
          items={[
            { id: 'name', label: t('viewer.sortFolderName'), checked: sort === 'name' },
            { id: 'date', label: t('viewer.sortFolderDate'), checked: sort === 'date' }
          ]}
          empty=""
          className="right-0 top-full mt-1"
          onSelect={(item) => {
            close(true)
            onSort(item.id as FolderSort)
          }}
          onClose={close}
        />
      )}
    </div>
  )
}
