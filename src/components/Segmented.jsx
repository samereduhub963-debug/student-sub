import { cn } from '@/lib/utils';

export function Segmented({ options = [], value, onChange, className, size = 'default', ariaLabel }) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border bg-muted/50 p-1', className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const Icon = opt.icon;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange?.(opt.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              size === 'sm' ? 'h-7 px-2.5 text-[11px]' : 'h-8 px-3 text-xs',
              active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-background hover:text-foreground',
            )}
          >
            {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={1.9} /> : null}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export default Segmented;
