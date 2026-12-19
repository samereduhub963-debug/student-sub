import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { Command } from 'cmdk';
import {
  LayoutDashboard, Library, ListChecks, ChartNoAxesColumn, CalendarDays, Trophy, Settings, Plus, FilePlus2, Sparkles,
  Moon, Languages, Search,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/radix';
import { selectUi, setCommandOpen, toggleTheme, toggleLanguage } from '@/store/uiSlice';

const PAGES = [
  { to: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  { to: '/subjects', key: 'subjects', icon: Library },
  { to: '/quizzes', key: 'quizzes', icon: ListChecks },
  { to: '/analytics', key: 'analytics', icon: ChartNoAxesColumn },
  { to: '/schedule', key: 'schedule', icon: CalendarDays },
  { to: '/rewards', key: 'rewards', icon: Trophy },
  { to: '/settings', key: 'settings', icon: Settings },
];

export function CommandPalette() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { commandOpen } = useSelector(selectUi);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!commandOpen) setSearch('');
  }, [commandOpen]);

  const run = (fn) => {
    dispatch(setCommandOpen(false));
    fn();
  };

  return (
    <Dialog open={commandOpen} onOpenChange={(open) => dispatch(setCommandOpen(open))}>
      <DialogContent className="top-[12%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 sm:top-[15%]" hideClose>
        <DialogTitle className="sr-only">{t('nav.commandPlaceholder')}</DialogTitle>
        <DialogDescription className="sr-only">{t('command.hint')}</DialogDescription>
        <Command label={t('nav.commandPlaceholder')} className="flex max-h-[70dvh] flex-col">
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Command.Input
              value={search}
              onValueChange={setSearch}
              autoFocus
              placeholder={t('command.placeholder')}
              className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            <kbd className="kbd hidden sm:inline-flex">Esc</kbd>
          </div>
          <Command.List className="overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-sm text-muted-foreground">{t('command.noResults')}</Command.Empty>
            <Command.Group heading={t('command.pages')} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground">
              {PAGES.map((p) => (
                <Command.Item
                  key={p.to}
                  value={`${t(`nav.${p.key}`)} ${p.to}`}
                  onSelect={() => run(() => navigate(p.to))}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground"
                >
                  <p.icon className="h-4 w-4" strokeWidth={1.8} />
                  {t(`nav.${p.key}`)}
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading={t('command.actions')} className="mt-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground">
              <Command.Item value="new subject create" onSelect={() => run(() => navigate('/subjects?new=1'))} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground">
                <Plus className="h-4 w-4" /> {t('nav.newSubject')}
              </Command.Item>
              <Command.Item value="new quiz generate" onSelect={() => run(() => navigate('/quizzes?new=1'))} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground">
                <Sparkles className="h-4 w-4" /> {t('nav.newQuiz')}
              </Command.Item>
              <Command.Item value="new note write" onSelect={() => run(() => navigate('/subjects'))} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground">
                <FilePlus2 className="h-4 w-4" /> {t('nav.newNote')}
              </Command.Item>
              <Command.Item value="toggle theme dark light" onSelect={() => run(() => dispatch(toggleTheme()))} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground">
                <Moon className="h-4 w-4" /> {t('nav.toggleTheme')}
              </Command.Item>
              <Command.Item value="toggle language arabic english" onSelect={() => run(() => dispatch(toggleLanguage()))} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[selected=true]:bg-primary data-[selected=true]:text-primary-foreground">
                <Languages className="h-4 w-4" /> {t('nav.toggleLanguage')}
              </Command.Item>
            </Command.Group>
          </Command.List>
          <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">{t('command.hint')}</div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

export default CommandPalette;
