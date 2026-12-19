import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

export function Logo({ className, compact = false, to = '/dashboard' }) {
  return (
    <Link to={to} className={cn('inline-flex items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)} aria-label="MonoStudy AI">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-[13px] font-extrabold tracking-tighter text-primary-foreground">
        M
      </span>
      {!compact ? (
        <span className="text-[15px] font-bold tracking-tight">
          MonoStudy<span className="ms-1 align-super text-[9px] font-semibold uppercase tracking-widest text-muted-foreground">AI</span>
        </span>
      ) : null}
    </Link>
  );
}

export default Logo;
