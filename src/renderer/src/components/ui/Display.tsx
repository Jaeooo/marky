import type { HTMLAttributes } from 'react'

interface KbdProps extends HTMLAttributes<HTMLElement> {
  onAccent?: boolean
}

export function Kbd({ onAccent = false, className = '', ...props }: KbdProps): JSX.Element {
  return <kbd {...props} className={`ui-kbd ${onAccent ? 'ui-kbd--on-accent' : ''} ${className}`} />
}

export function Badge({ className = '', ...props }: HTMLAttributes<HTMLSpanElement>): JSX.Element {
  return <span {...props} className={`ui-badge ${className}`} />
}
