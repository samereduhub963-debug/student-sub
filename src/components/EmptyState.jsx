import { Inbox } from 'lucide-react';
import { cn } from '@/lib/utils';

export function EmptyState({ icon: Icon = Inbox, title, description, action, className, compact = false }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-xl border border-dashed px-5 text-center', compact ? 'py-8' : 'py-12', className)}>
      <div className="mb-3 grid h-10 w-10 place-items-center rounded-full border bg-background">
        <Icon className="h-4.5 w-4.5" strokeWidth={1.7} />
      </div>
      <h3 className="text-sm font-semibold">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export default EmptyState;
