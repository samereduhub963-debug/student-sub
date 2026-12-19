import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard, Library, ListChecks, ChartNoAxesColumn, MoreHorizontal, CalendarDays, Trophy, Settings, Flame,
  Search, BookOpen, Timer as TimerIcon,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { ThemeToggle, LanguageToggle } from '@/components/PreferenceToggles';
import { PaletteMenu } from '@/components/PalettePicker';
import { selectProfile } from '@/store/profileSlice';
import { selectTimer } from '@/store/timerSlice';
import { selectUi, setCommandOpen } from '@/store/uiSlice';
import { useSubjects } from '@/hooks/queries';
import { SubjectIcon } from '@/components/SubjectIcon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/radix';
import { formatClock, formatNumber, cn } from '@/lib/utils';
import { useDispatch } from 'react-redux';

const MOBILE_PRIMARY = [
  { to: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  { to: '/subjects', key: 'subjects', icon: Library },
  { to: '/quizzes', key: 'quizzes', icon: ListChecks },
  { to: '/analytics', key: 'analytics', icon: ChartNoAxesColumn },
];

const MOBILE_MORE = [
  { to: '/schedule', key: 'schedule', icon: CalendarDays },
  { to: '/rewards', key: 'rewards', icon: Trophy },
  { to: '/settings', key: 'settings', icon: Settings },
];

export function MobileHeader() {
  const { t, i18n } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const profile = useSelector(selectProfile);
  const { language } = useSelector(selectUi);
  const { data: subjects = [] } = useSubjects();
  const active = subjects.filter((s) => !s.archived);

  return (
    <header className="app-header sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background px-3 md:hidden">
      <Logo compact />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('common.subjects')}
            className="inline-flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-accent"
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
            <span className="truncate">{active.length ? t('common.subjects') : t('subjects.new')}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel>{t('common.subjects')}</DropdownMenuLabel>
          {active.length ? (
            active.slice(0, 10).map((s) => (
              <DropdownMenuItem key={s.id} onSelect={() => navigate(`/subjects/${s.id}`)}>
                <SubjectIcon name={s.icon} className="h-4 w-4" />
                <span className="truncate">{s.title}</span>
              </DropdownMenuItem>
            ))
          ) : (
            <DropdownMenuItem onSelect={() => navigate('/subjects?new=1')}>
              <BookOpen className="h-4 w-4" />
              {t('subjects.new')}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('/subjects')}>
            <Library className="h-4 w-4" />
            {t('common.viewAll')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        type="button"
        onClick={() => dispatch(setCommandOpen(true))}
        aria-label={t('common.search')}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-background hover:bg-accent"
      >
        <Search className="h-4 w-4" strokeWidth={1.8} />
      </button>

      <span className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border bg-background px-2 text-xs font-semibold" title={t('nav.streakChip')}>
        <Flame className="h-3.5 w-3.5" strokeWidth={1.9} />
        {formatNumber(profile?.streak || 0, language)}
      </span>
      <PaletteMenu className="h-9 w-9 shrink-0 px-0" />
      <ThemeToggle className="h-9 w-9 shrink-0 px-0" />
      <LanguageToggle className="h-9 w-9 shrink-0 px-0" />
    </header>
  );
}

export function MobileNav() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const moreActive = MOBILE_MORE.some((m) => location.pathname.startsWith(m.to));
  const timer = useSelector(selectTimer);

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label={t('nav.navigation')}
    >
      <div className="grid h-[60px] grid-cols-5">
        {MOBILE_PRIMARY.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors',
                isActive ? 'text-foreground' : 'text-muted-foreground',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className={cn('grid h-7 w-10 place-items-center rounded-full', isActive && 'bg-primary text-primary-foreground')}>
                  <item.icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2.1 : 1.8} />
                </span>
                <span>{t(`nav.${item.key}`)}</span>
              </>
            )}
          </NavLink>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn(
                'flex min-h-[44px] flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors',
                moreActive ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span className={cn('grid h-7 w-10 place-items-center rounded-full', moreActive && 'bg-primary text-primary-foreground')}>
                <MoreHorizontal className="h-[18px] w-[18px]" strokeWidth={moreActive ? 2.1 : 1.8} />
              </span>
              <span>{t('common.more')}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="mb-2 w-52">
            {MOBILE_MORE.map((item) => (
              <DropdownMenuItem key={item.to} asChild>
                <Link to={item.to} className="flex w-full items-center gap-2">
                  <item.icon className="h-4 w-4" />
                  {t(`nav.${item.key}`)}
                  {item.key === 'schedule' && timer.running ? (
                    <span className="ms-auto font-mono text-[11px] tabular-nums">{formatClock(timer.remaining)}</span>
                  ) : null}
                </Link>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}

/** Floating timer bar shown when a focus session runs on another page. */
export function TimerDock() {
  const { t } = useTranslation();
  const timer = useSelector(selectTimer);
  const location = useLocation();
  const timerActive = timer.running || timer.remaining < (timer.mode === 'focus' ? timer.focusMinutes * 60 : timer.mode === 'longBreak' ? timer.longBreakMinutes * 60 : timer.breakMinutes * 60);
  if (!timerActive || location.pathname === '/schedule') return null;
  return (
    <Link
      to="/schedule"
      className="no-print fixed bottom-[132px] end-4 z-20 flex items-center gap-2 rounded-full border-2 border-foreground bg-background px-4 py-2.5 text-xs font-semibold shadow-lg md:bottom-24 md:end-6"
    >
      <TimerIcon className="h-4 w-4" strokeWidth={2} />
      <span>{t(`timer.${timer.mode}`)}</span>
      <span className="font-mono tabular-nums">{formatClock(timer.remaining)}</span>
    </Link>
  );
}
