import {
  Button as UIButton,
  buttonVariants,
} from '@/client/components/ui/button'
import type { VariantProps } from 'class-variance-authority'
import { forwardRef } from 'react'

type ShadcnVariant = VariantProps<typeof buttonVariants>['variant']
type ShadcnSize = VariantProps<typeof buttonVariants>['size']

type OldVariant = 'primary' | 'secondary' | 'danger' | 'ghost'
type OldSize = 'sm' | 'md' | 'lg'

const VAR_MAP: Record<OldVariant, ShadcnVariant> = {
  primary: 'default',
  secondary: 'secondary',
  danger: 'destructive',
  ghost: 'ghost',
}

const SIZE_MAP: Record<OldSize, ShadcnSize> = {
  sm: 'sm',
  md: 'default',
  lg: 'lg',
}

interface Props extends Omit<React.ComponentProps<typeof UIButton>, 'variant' | 'size'> {
  variant?: OldVariant
  size?: OldSize
}

export const Button = forwardRef<HTMLButtonElement, Props>(
  ({ variant = 'primary', size = 'md', ...props }, ref) => (
    <UIButton ref={ref} variant={VAR_MAP[variant]} size={SIZE_MAP[size]} {...props} />
  )
)
Button.displayName = 'Button'
