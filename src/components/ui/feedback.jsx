import * as React from 'react';
import { cva } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-none tracking-wide',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        outline: 'border-border bg-background text-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        strong: 'border-foreground bg-background text-foreground',
      },
    },
    defaultVariants: { variant: 'outline' },
  },
);

function Badge({ className, variant, ...props }) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

function Skeleton({ className, ...props }) {
  return <div className={cn('skeleton', className)} {...props} />;
}

function Separator({ className, ...props }) {
  return <div role="separator" className={cn('h-px w-full bg-border', className)} {...props} />;
}

function Spinner({ className }) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)}
    />
  );
}

export { Badge, badgeVariants, Skeleton, Separator, Spinner };
