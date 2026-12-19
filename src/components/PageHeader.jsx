import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

export function PageHeader({ title, subtitle, actions, backTo = null, backLabel, className, children }) {
  const { t, i18n } = useTranslation();
  const BackIcon = i18n.dir() === 'rtl' ? ArrowRight : ArrowLeft;
  return (
    <header className={cn('mb-6 flex flex-col gap-3 sm:mb-8', className)}>
      {backTo ? (
        <Link to={backTo} className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
          <BackIcon className="h-3.5 w-3.5 rtl:rotate-180" />
          {backLabel || t('common.back')}
        </Link>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-[28px]">{title}</h1>
          {subtitle ? <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </header>
  );
}

export default PageHeader;
