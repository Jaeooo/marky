import { type InputHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { CloseIcon, IconButton, SearchIcon, TextInput } from './ui'

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  inputRef: RefObject<HTMLInputElement>
  label: string
  value: string
  onChange: (value: string) => void
  /** Buttons at the end of the line. */
  children?: ReactNode
}

/** Finds in the list below it: a line of that list with a rule under it, not a box. */
export default function SidebarField({
  inputRef,
  label,
  value,
  onChange,
  children,
  ...props
}: Props): JSX.Element {
  const { t } = useTranslation()
  return (
    <div className="sidebar-field">
      <label className="sidebar-field-line">
        <SearchIcon className="shrink-0" />
        <TextInput
          {...props}
          ref={inputRef}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={label}
          aria-label={label}
        />
      </label>
      {value && (
        <IconButton
          size="sm"
          label={t('viewer.clearField')}
          title={t('viewer.clearField')}
          onClick={() => {
            onChange('')
            inputRef.current?.focus()
          }}
        >
          <CloseIcon />
        </IconButton>
      )}
      {children}
    </div>
  )
}
