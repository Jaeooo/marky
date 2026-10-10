import {
  forwardRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes
} from 'react'
import { ChevronLeftIcon } from './Icons'

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className = '', ...props }, ref) {
    return <input {...props} ref={ref} className={`ui-input ${className}`} />
  }
)

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className = '', ...props }, ref) {
    return (
      <span className="ui-select-field">
        <select {...props} ref={ref} className={`ui-select ${className}`} />
        <ChevronLeftIcon className="ui-select-chevron" />
      </span>
    )
  }
)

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
