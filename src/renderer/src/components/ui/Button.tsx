import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { tooltipProps } from './Tooltip'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'row'
  size?: 'sm' | 'md' | 'lg' | 'none'
}

// Keep complete class names visible to Tailwind's content scanner.
const variantClasses = {
  primary: 'ui-button--primary',
  secondary: 'ui-button--secondary',
  ghost: 'ui-button--ghost',
  row: 'ui-button--row'
}
const sizeClasses = {
  sm: 'ui-button--sm',
  md: 'ui-button--md',
  lg: 'ui-button--lg',
  none: ''
}
const iconSizeClasses = { sm: 'ui-icon-button--sm', md: 'ui-icon-button--md' }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'ghost', size = 'md', type = 'button', className = '', title, ...props },
  ref
) {
  return (
    <button
      {...props}
      {...tooltipProps(title)}
      ref={ref}
      type={type}
      className={`ui-button ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
    />
  )
})

interface IconButtonProps extends Omit<ButtonProps, 'size' | 'variant' | 'aria-label'> {
  label: string
  size?: 'sm' | 'md'
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = 'md', className = '', ...props },
  ref
) {
  return (
    <Button
      {...props}
      ref={ref}
      size="none"
      aria-label={label}
      className={`${iconSizeClasses[size]} ${className}`}
    />
  )
})
