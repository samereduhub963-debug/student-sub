import { NavLink, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard, Library, ListChecks, ChartNoAxesColumn, CalendarDays, Trophy, Settings, PanelLeftClose, PanelLeftOpen,
  LogOut, Timer as TimerIcon,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { selectUi, toggleSidebar, setLanguage, setTheme } from '@/store/uiSlice';
import { selectProfile, clearProfile } from '@/store/profileSlice';
import { selectTimer } from '@/store/timerSlice';
import { supabase, exitDemoMode, enterDemoMode, isSupabaseConfigured } from '@/lib/supabase';
import { formatClock } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';

export const NAV_ITEMS = [
  { to: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  { to: '/subjects', key: 'subjects', icon: Library },
  { to: '/quizzes', key: 'quizzes', icon: ListChecks },
  { to: '/analytics', key: 'analytics', icon: ChartNoAxesColumn },
  { to: '/schedule', key: 'schedule', icon: CalendarDays },
  { to: '/rewards', key: 'rewards', icon: Trophy },
];

export function Sidebar() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { sidebarCollapsed } = useSelector(selectUi);
  const profile = useSelector(selectProfile);
  const timer = useSelector(selectTimer);

  const signOut = async () => {
    try {
      if (isSupabaseConfigured && supabase) await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
    if (isSupabaseConfigured) exitDemoMode();
    else enterDemoMode();
    dispatch(clearProfile());
    qc.clear();
    navigate('/');
  };

  const collapsed = sidebarCollapsed;
  const initials = (profile?.full_name || 'S').trim().slice(0, 1).toUpperCase();

  return (
    <aside
      className={cn(
        'fixed inset-y-0 start-0 z-30 hidden flex-col border-e bg-card md:flex',
        collapsed ? 'w-[68px]' : 'w-60',
      )}
    >
      <div className={cn('flex h-16 items-center border-b px-4', collapsed && 'justify-center px-2')}>
        <Logo compact={collapsed} />
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label={t('nav.navigation')}>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={collapsed ? t(`nav.${item.key}`) : undefined}
            className={({ isActive }) =>
              cn(
                'flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                collapsed && 'justify-center px-0',
                isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
              )
            }
          >
            <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
            {!collapsed ? <span className="truncate">{t(`nav.${item.key}`)}</span> : null}
          </NavLink>
        ))}
      </nav>

      {timer.running && !collapsed ? (
        <NavLink to="/schedule" className="mx-3 mb-2 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-accent">
          <TimerIcon className="h-3.5 w-3.5" />
          <span className="flex-1 truncate">{t(`timer.${timer.mode}`)}</span>
          <span className="font-mono tabular-nums">{formatClock(timer.remaining)}</span>
        </NavLink>
      ) : null}

      <div className="border-t p-3">
        <NavLink
          to="/settings"
          title={collapsed ? t('nav.settings') : undefined}
          className={({ isActive }) =>
            cn(
              'mb-2 flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
              collapsed && 'justify-center px-0',
              isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )
          }
        >
          <Settings className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
          {!collapsed ? <span>{t('nav.settings')}</span> : null}
        </NavLink>

        {!collapsed ? (
          <div className="mb-2 flex items-center gap-2.5 rounded-lg border p-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">{profile?.full_name || t('common.profile')}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {t('common.level')} {profile?.level || 1} · {profile?.xp || 0} {t('common.xp')}
              </p>
            </div>
            <button type="button" onClick={signOut} title={t('common.logout')} aria-label={t('common.logout')} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <button type="button" onClick={signOut} title={t('common.logout')} aria-label={t('common.logout')} className="mb-2 flex h-10 w-full items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground">
            <LogOut className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => dispatch(toggleSidebar())}
          aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
          title={collapsed ? t('nav.expand') : t('nav.collapse')}
          className={cn('flex h-9 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground', collapsed && 'justify-center px-0')}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" /> : <PanelLeftClose className="h-4 w-4 rtl:rotate-180" />}
          {!collapsed ? <span>{t('nav.collapse')}</span> : null}
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;
