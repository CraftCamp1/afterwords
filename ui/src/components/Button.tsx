import type { ButtonHTMLAttributes, Ref } from 'react'
import { cx } from '../lib/cx'
import styles from './Button.module.css'

type Variant = 'primary' | 'secondary' | 'ghost' | 'accent' | 'danger'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md'
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'secondary', size = 'md', className, children, type, ...rest }: Props) {
  return (
    <button
      type={type === 'submit' ? 'submit' : 'button'}
      className={cx(styles.button, styles[variant], size === 'sm' && styles.sm, 'press', className)}
      {...rest}
    >
      {children}
    </button>
  )
}
