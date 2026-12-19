import { cn } from '@/lib/utils';

export function StatCard({ icon: Icon, label, value, hint, className }) {
  return (
    <div className={cn('card-mono flex items-start gap-3 p-4', className)}>
      {Icon ? (
        <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-background">
          <Icon className="h-4 w-4" strokeWidth={1.8} />
        </span>
      ) : null}
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-0.5 truncate text-xl font-bold tracking-tight">{value}</p>
        {hint ? <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}

export default StatCard;
