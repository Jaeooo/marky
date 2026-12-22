import {
  Children,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type OptionHTMLAttributes,
  type ReactNode
} from 'react'
import { CheckIcon, ChevronLeftIcon } from './Icons'

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className = '', ...props }, ref) {
    return <input {...props} ref={ref} className={`ui-input ${className}`} />
  }
)

interface SelectProps {
  id?: string
  className?: string
  value: string | number
  disabled?: boolean
  'aria-describedby'?: string
  /** Same shape as a native select's change event, so callers read `e.target.value`. */
  onChange: (event: { target: { value: string } }) => void
  /** `<option value>label</option>` elements, as for a native select. */
  children: ReactNode
}

/** Listbox drawn by the app: the OS list ignores the theme's colors and shape. */
export function Select({
  id,
  className = '',
  value,
  disabled,
  onChange,
  children,
  ...aria
}: SelectProps): JSX.Element {
  const options = Children.toArray(children)
    .filter(isValidElement<OptionHTMLAttributes<HTMLOptionElement>>)
    .map((option) => ({ value: String(option.props.value), label: option.props.children }))
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === String(value))
  )
  const [open, setOpen] = useState(false)
  // The list opens upward when there is no room for it below, e.g. at the window's bottom.
  const [up, setUp] = useState(false)
  const [active, setActive] = useState(selected)
  const field = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const listId = useId()

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent): void => {
      if (!field.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])

  const show = (): void => {
    const box = field.current?.getBoundingClientRect()
    // 288px is the list's max-h-72.
    setUp(
      box !== undefined && window.innerHeight - box.bottom < Math.min(288, options.length * 34 + 16)
    )
    setActive(selected)
    setOpen(true)
  }
  const choose = (index: number): void => {
    setOpen(false)
    button.current?.focus()
    if (index !== selected) onChange({ target: { value: options[index].value } })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const last = options.length - 1
    const step: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }
    if (event.key in step) {
      event.preventDefault()
      if (!open) show()
      else setActive((i) => Math.min(last, Math.max(0, i + step[event.key])))
    } else if (open && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault()
      setActive(event.key === 'Home' ? 0 : last)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (open) choose(active)
      else show()
    } else if (open && (event.key === 'Escape' || event.key === 'Tab')) {
      if (event.key === 'Escape') event.preventDefault()
      setOpen(false)
    }
  }

  return (
    <span ref={field} className="ui-select-field">
      <button
        {...aria}
        ref={button}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-labelledby={id ? `${id}-label ${id}` : undefined}
        className={`ui-select ${className}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className="truncate">{options[selected]?.label}</span>
      </button>
      <ChevronLeftIcon className="ui-select-chevron" />
      {open && (
        <ul id={listId} role="listbox" data-up={up || undefined} className="ui-select-list">
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === selected}
              data-active={index === active || undefined}
              className="ui-select-option"
              onPointerEnter={() => setActive(index)}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              <span className="truncate">{option.label}</span>
              {index === selected && <CheckIcon className="h-3.5 w-3.5 shrink-0" />}
            </li>
          ))}
        </ul>
      )}
    </span>
  )
}

export const Slider = forwardRef<
  HTMLInputElement,
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>
>(function Slider({ className = '', ...props }, ref) {
  return <input {...props} ref={ref} type="range" className={`ui-slider ${className}`} />
})

interface SwitchProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'onClick' | 'role' | 'aria-checked' | 'type'
> {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  { checked, onCheckedChange, className = '', ...props },
  ref
) {
  return (
    <button
      {...props}
      ref={ref}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={`ui-switch ${className}`}
    >
      <span aria-hidden="true" className="ui-switch-thumb" />
    </button>
  )
})

interface RadioCardProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'children'> {
  label: string
  preview?: ReactNode
}

export function RadioCard({
  label,
  preview,
  className = '',
  ...props
}: RadioCardProps): JSX.Element {
  return (
    <label className={`ui-radio-card-label cursor-pointer ${className}`}>
      <input {...props} type="radio" className="sr-only" />
      <span className="ui-radio-card">
        {preview}
        {label}
      </span>
    </label>
  )
}
