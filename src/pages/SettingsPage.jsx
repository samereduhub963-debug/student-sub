import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Globe, SunMoon, Target, User, Bot, HardDrive, Image as ImageIcon, Mic, FileText, Trash2, Download, FileJson,
  AlertTriangle, RefreshCw, LogOut, Loader2, ShieldAlert, History, Database, RotateCcw, Check, Cpu, Sparkles,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/form-fields';
import { Badge, Skeleton, Spinner } from '@/components/ui/feedback';
import { Progress } from '@/components/ui/radix';
import { Segmented } from '@/components/Segmented';
import { PalettePicker } from '@/components/PalettePicker';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/radix';
import { useProfile, useUpdateProfile, useUsage, useStorageBreakdown, useCleanupAudio, useCleanupRawFiles, useExportData, useDeleteAccount, useResetDemo } from '@/hooks/queries';
import { selectUi, setLanguage, setColorMode, setThemePalette } from '@/store/uiSlice';
import { clearProfile } from '@/store/profileSlice';
import { AI_PRIMARY_MODEL, AI_FALLBACK_MODELS, AI_DAILY_LIMIT, STORAGE_SOFT_CAP_BYTES, APP_VERSION } from '@/lib/constants';
import { resolveThemeMode } from '@/lib/theme';
import { supabase, isSupabaseConfigured, isDemoMode, enterDemoMode, exitDemoMode } from '@/lib/supabase';
import { notify } from '@/lib/notify';
import { downloadFile, formatBytes, formatDate, formatDateTime, formatNumber, localGet, localSet, todayISO, cn } from '@/lib/utils';

export default function SettingsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { language, theme, themePalette, colorMode } = useSelector(selectUi);

  const { profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();
  const { data: usage } = useUsage();
  const { data: breakdown } = useStorageBreakdown();
  const cleanupAudio = useCleanupAudio();
  const cleanupRaw = useCleanupRawFiles();
  const exportData = useExportData();
  const deleteAccount = useDeleteAccount();
  const resetDemo = useResetDemo();

  const [synced, setSynced] = useState(false);
  const [goal, setGoal] = useState(30);
  const [fullName, setFullName] = useState('');
  const [modelPref, setModelPref] = useState('auto');
  const [email, setEmail] = useState('');
  const [cleanupKind, setCleanupKind] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const demo = isDemoMode();

  useEffect(() => {
    if (location.hash === '#storage') {
      const id = setTimeout(() => document.getElementById('storage')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [location.hash]);

  useEffect(() => {
    if (!profile || synced) return;
    setSynced(true);
    setGoal(Number(profile.daily_goal_minutes) || 30);
    setFullName(profile.full_name || '');
    const pref = profile.ai_model_preference || localGet('monostudy:aiModel', 'auto') || 'auto';
    setModelPref(pref);
  }, [profile, synced]);

  useEffect(() => {
    let cancelled = false;
    if (demo) {
      setEmail('demo@monostudy.local');
      return () => {};
    }
    supabase?.auth.getUser().then(({ data }) => {
      if (!cancelled) setEmail(data?.user?.email || profile?.email || '');
    });
    return () => {
      cancelled = true;
    };
  }, [demo, profile?.email]);

  const changeLanguage = (v) => {
    dispatch(setLanguage(v));
    updateProfile.mutate({ language: v });
  };
  const changeColorMode = (v) => {
    dispatch(setColorMode(v));
    updateProfile.mutate({ color_mode: v, theme: resolveThemeMode(v) });
  };
  const changePalette = (v) => {
    dispatch(setThemePalette(v));
    updateProfile.mutate({ theme_palette: v }, { onSuccess: () => notify.success(t('toasts.themeChanged'), { toastId: 'palette-changed' }) });
  };
  const saveGoal = () => {
    const value = Math.max(10, Math.min(240, Math.round(Number(goal) || 30)));
    setGoal(value);
    updateProfile.mutate({ daily_goal_minutes: value }, { onSuccess: () => notify.success(t('settings.goalSaved')) });
  };
  const saveName = () => {
    const name = fullName.trim();
    if (name.length < 2) { notify.warning(t('errors.invalidInput')); return; }
    updateProfile.mutate({ full_name: name }, { onSuccess: () => notify.success(t('toasts.profileUpdated')) });
  };
  const changeModel = (v) => {
    setModelPref(v);
    localSet('monostudy:aiModel', v);
    updateProfile.mutate({ ai_model_preference: v }, { onSuccess: () => notify.success(t('settings.modelUpdated')) });
  };

  const runCleanup = async () => {
    const kind = cleanupKind;
    try {
      const result = kind === 'audio' ? await cleanupAudio.mutateAsync() : await cleanupRaw.mutateAsync();
      if (!result?.count) notify.info(t('settings.cleanupNothing'));
      else notify.success(t(kind === 'audio' ? 'settings.cleanupAudioDone' : 'settings.cleanupPdfsDone', { n: formatNumber(result.count, lang), size: formatBytes(result.freed || 0, lang) }));
      setCleanupKind(null);
    } catch {
      /* handled in hook */
    }
  };

  const exportJson = async () => {
    try {
      const data = await exportData.mutateAsync();
      downloadFile(`monostudy-backup-${todayISO()}.json`, JSON.stringify(data, null, 2), 'application/json');
      notify.success(t('settings.exportDone'));
    } catch {
      /* handled */
    }
  };

  const exportMarkdown = async () => {
    try {
      const data = await exportData.mutateAsync();
      const notes = data.notes || [];
      if (!notes.length) { notify.info(t('settings.exportEmpty')); return; }
      const subjects = data.subjects || [];
      const lines = [`# ${t('common.appName')} — ${t('notes.titlePlaceholder')}`, '', `Exported: ${new Date().toISOString()}`, ''];
      const known = new Set(subjects.map((s) => s.id));
      for (const s of subjects) {
        const list = notes.filter((n) => n.subject_id === s.id);
        if (!list.length) continue;
        lines.push(`## ${s.title}`, '');
        for (const n of list) {
          lines.push(`### ${n.title || t('notes.untitled')}`, '');
          if (n.type === 'voice' && n.transcript) lines.push(n.transcript, '');
          if (n.summary) lines.push(`**${t('notes.summary')}**`, '', n.summary, '');
          if (n.content) lines.push(n.content, '');
        }
      }
      const orphans = notes.filter((n) => !known.has(n.subject_id));
      if (orphans.length) {
        lines.push(`## ${t('common.subjects')}`, '');
        for (const n of orphans) lines.push(`### ${n.title || t('notes.untitled')}`, '', n.content || n.transcript || '', '');
      }
      downloadFile(`monostudy-notes-${todayISO()}.md`, lines.join('\n'), 'text/markdown');
      notify.success(t('settings.exportDone'));
    } catch {
      /* handled */
    }
  };

  const signOut = async () => {
    try {
      if (isSupabaseConfigured && supabase) await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
    if (demo) exitDemoMode();
    dispatch(clearProfile());
    qc.clear();
    navigate('/');
  };

  const exitDemo = async () => {
    try {
      if (isSupabaseConfigured && supabase) await supabase.auth.signOut();
    } catch {
      /* ignore */
    }
    exitDemoMode();
    dispatch(clearProfile());
    qc.clear();
    navigate('/');
  };

  const doResetDemo = async () => {
    try {
      await resetDemo.mutateAsync();
      dispatch(clearProfile());
      qc.clear();
      try {
        sessionStorage.removeItem('monostudy:startQuiz');
      } catch {
        /* ignore */
      }
      window.location.assign('/dashboard');
    } catch {
      /* handled */
    }
  };

  const confirmDeleteAccount = async () => {
    if (deleteText.trim() !== 'DELETE') {
      notify.warning(t('settings.deleteTypeMismatch'));
      return;
    }
    setDeleting(true);
    try {
      await deleteAccount.mutateAsync();
      notify.success(t('settings.accountDeleted'));
      exitDemoMode();
      dispatch(clearProfile());
      qc.clear();
      setDeleteOpen(false);
      navigate('/');
    } catch {
      /* handled in hook */
    } finally {
      setDeleting(false);
    }
  };

  if (isLoading && !profile) {
    return (
      <div>
        <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
        <div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-64 w-full rounded-xl" /><Skeleton className="h-64 w-full rounded-xl" /></div>
      </div>
    );
  }

  const used = Number(profile?.storage_used_bytes ?? breakdown?.total ?? 0);
  const cap = Number(profile?.storage_cap_bytes) || STORAGE_SOFT_CAP_BYTES;
  const usedPct = cap ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const nearCap = usedPct >= 80;
  const requestsUsed = Number(usage?.ai_requests) || 0;
  const requestsLimit = Number(usage?.limit) || AI_DAILY_LIMIT;
  const fallbackLog = Array.isArray(profile?.ai_fallback_log) ? profile.ai_fallback_log : [];
  const modelOptions = [...new Set(['auto', AI_PRIMARY_MODEL, ...AI_FALLBACK_MODELS])];

  return (
    <div>
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Preferences */}
        <section className="card-mono p-5">
          <h2 className="mb-4 text-sm font-semibold">{t('settings.preferences')}</h2>
          <div className="space-y-4">
            <Field label={<span className="inline-flex items-center gap-1.5"><Globe className="h-3.5 w-3.5" />{t('settings.language')}</span>} hint={t('settings.languageHint')}>
              <Segmented value={language} onChange={changeLanguage} options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]} ariaLabel={t('settings.language')} />
            </Field>
            <Field label={<span className="inline-flex items-center gap-1.5"><SunMoon className="h-3.5 w-3.5" />{t('settings.theme')}</span>} hint={t('settings.themeHint')}>
              <Segmented value={colorMode} onChange={changeColorMode} options={[{ value: 'light', label: t('common.light') }, { value: 'dark', label: t('common.dark') }, { value: 'system', label: t('settings.system') }]} ariaLabel={t('settings.theme')} />
            </Field>
            <Field hint={t('settings.paletteHint')}>
              <span className="mb-1 block text-xs font-medium text-muted-foreground">{t('settings.palette')}</span>
              <PalettePicker value={themePalette} onChange={changePalette} mode={theme} />
            </Field>
            <Field label={<span className="inline-flex items-center gap-1.5"><Target className="h-3.5 w-3.5" />{t('settings.dailyGoal')}</span>} hint={t('settings.dailyGoalHint')} htmlFor="daily-goal">
              <div className="flex items-center gap-2">
                <Input id="daily-goal" type="number" min={10} max={240} step={5} value={goal} onChange={(e) => setGoal(e.target.value)} className="w-28" dir="ltr" />
                <span className="text-xs text-muted-foreground">{t('common.minutes')}</span>
                <Button size="sm" className="ms-auto" onClick={saveGoal} disabled={updateProfile.isPending || Number(goal) === Number(profile?.daily_goal_minutes)}>
                  {t('common.save')}
                </Button>
              </div>
            </Field>
          </div>
        </section>

        {/* Account */}
        <section className="card-mono p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold"><User className="h-4 w-4" strokeWidth={1.9} />{t('settings.account')}</h2>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.email')}</p>
                <p className="mt-1 truncate text-sm font-medium" dir="ltr">{email || '—'}</p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.memberSince')}</p>
                <p className="mt-1 text-sm font-medium">{profile?.created_at ? formatDate(profile.created_at, lang) : '—'}</p>
              </div>
            </div>
            <Field label={t('auth.fullName')} htmlFor="account-name">
              <div className="flex items-center gap-2">
                <Input id="account-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={80} />
                <Button size="sm" variant="outline" onClick={saveName} disabled={updateProfile.isPending || !fullName.trim() || fullName.trim() === (profile?.full_name || '')}>
                  {t('common.save')}
                </Button>
              </div>
            </Field>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={signOut}><LogOut className="h-3.5 w-3.5" />{t('common.logout')}</Button>
              {demo ? <Badge variant="secondary">{t('common.demoMode')}</Badge> : null}
            </div>
          </div>
        </section>

        {/* AI status */}
        <section className="card-mono p-5 lg:col-span-2">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground"><Bot className="h-4 w-4" strokeWidth={1.9} /></span>
              <div>
                <h2 className="text-sm font-semibold">{t('settings.aiStatus')}</h2>
                <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">{t('settings.aiStatusHint')}</p>
              </div>
            </div>
            <Badge variant="outline" className="w-fit shrink-0 gap-1">{demo ? t('ai.demoAi') : t('ai.poweredBy')}</Badge>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-xl border p-4">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.primaryModel')}</p>
              <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-sm font-semibold" dir="ltr"><Cpu className="h-3.5 w-3.5" />{AI_PRIMARY_MODEL}</p>
              <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.fallbackOrder')}</p>
              <ol className="mt-1.5 space-y-1">
                {AI_FALLBACK_MODELS.map((m, i) => (
                  <li key={m} className="flex items-center gap-2 font-mono text-xs" dir="ltr"><span className="text-muted-foreground">{i + 2}.</span>{m}</li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl border p-4">
              <Field label={t('settings.modelPreference')} hint={t('settings.autoHint')} htmlFor="model-pref">
                <Select value={modelPref} onValueChange={changeModel}>
                  <SelectTrigger id="model-pref" className="font-mono text-xs" dir="ltr"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {modelOptions.map((m) => <SelectItem key={m} value={m} className="font-mono text-xs">{m === 'auto' ? t('settings.auto') : m}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-muted-foreground">{t('settings.dailyRequests')}</span>
                  {requestsLimit > 0 ? (
                    <span className="font-bold tabular-nums">{t('settings.dailyRequestsValue', { used: formatNumber(requestsUsed, lang), limit: formatNumber(requestsLimit, lang) })}</span>
                  ) : (
                    <span className="font-bold tabular-nums">{t('settings.dailyRequestsUnlimited', { used: formatNumber(requestsUsed, lang) })}</span>
                  )}
                </div>
                {requestsLimit > 0 ? (
                  <>
                    <Progress value={(requestsUsed / requestsLimit) * 100} className="h-1.5" />
                    <p className="mt-1.5 text-[11px] text-muted-foreground">{t('settings.dailyLimitHint')}</p>
                  </>
                ) : (
                  <p className="mt-1.5 text-[11px] text-muted-foreground">{t('settings.noDailyLimitHint')}</p>
                )}
              </div>
            </div>

            <div className="rounded-xl border p-4">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground"><History className="h-3.5 w-3.5" />{t('settings.recentFallbacks')}</p>
              {fallbackLog.length ? (
                <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto">
                  {fallbackLog.slice(0, 8).map((f, i) => (
                    <li key={`${f.at}-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2.5 py-1.5 text-xs">
                      <span className="truncate font-mono" dir="ltr">{f.model}</span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">{formatDateTime(f.at, lang)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 rounded-lg border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">{t('settings.noFallbacks')}</p>
              )}
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">{t('settings.fallbackNote')}</p>
            </div>
          </div>
        </section>

        {/* Storage saver */}
        <section id="storage" className="card-mono scroll-mt-6 p-5 lg:col-span-2">
          <div className="mb-4 flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border"><HardDrive className="h-4 w-4" strokeWidth={1.9} /></span>
            <div>
              <h2 className="text-sm font-semibold">{t('settings.storageSaver')}</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('settings.storageSaverHint')}</p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">{t('settings.storageUsage')}</span>
                <span className="font-bold tabular-nums">{t('settings.ofCap', { used: formatBytes(used, lang), cap: formatBytes(cap, lang) })}</span>
              </div>
              <Progress value={usedPct} className={cn('h-2.5', nearCap && 'ring-1 ring-foreground ring-offset-2 ring-offset-background')} />
              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{t('settings.storageCapNote', { cap: formatBytes(cap, lang) })}</p>
              {nearCap ? <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg border-2 border-foreground px-3 py-2 text-xs font-medium"><AlertTriangle className="h-3.5 w-3.5" />{t('settings.storageOver')}</p> : null}

              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {[
                  { icon: ImageIcon, label: t('settings.images'), value: breakdown?.images },
                  { icon: Mic, label: t('settings.audio'), value: breakdown?.audio },
                  { icon: FileText, label: t('settings.rawFiles'), value: breakdown?.rawFiles },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border p-3">
                    <item.icon className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.8} />
                    <p className="mt-1.5 text-sm font-bold tabular-nums">{formatBytes(item.value || 0, lang)}</p>
                    <p className="text-[10px] text-muted-foreground">{item.label}</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">{t('settings.storageBreakdownHint')}</p>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('settings.cleanup')}</h3>
              <div className="space-y-2.5">
                <div className="flex flex-col gap-2 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <Mic className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">{t('settings.cleanupAudio')}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('settings.cleanupAudioHint')}</p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => setCleanupKind('audio')} disabled={cleanupAudio.isPending || cleanupRaw.isPending}>
                    {cleanupAudio.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{t('common.delete')}
                  </Button>
                </div>
                <div className="flex flex-col gap-2 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5">
                    <FileText className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="text-sm font-medium">{t('settings.cleanupPdfs')}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('settings.cleanupPdfsHint')}</p>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => setCleanupKind('pdfs')} disabled={cleanupAudio.isPending || cleanupRaw.isPending}>
                    {cleanupRaw.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{t('common.delete')}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Export */}
        <section className="card-mono p-5">
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Download className="h-4 w-4" strokeWidth={1.9} />{t('settings.export')}</h2>
          <p className="mb-4 text-xs leading-relaxed text-muted-foreground">{t('settings.exportHint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={exportJson} disabled={exportData.isPending}>
              {exportData.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileJson className="h-4 w-4" />}{t('settings.exportJson')}
            </Button>
            <Button variant="outline" onClick={exportMarkdown} disabled={exportData.isPending}>
              {exportData.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}{t('settings.exportMarkdown')}
            </Button>
          </div>
        </section>

        {/* Demo / about */}
        <section className="card-mono flex flex-col p-5">
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Database className="h-4 w-4" strokeWidth={1.9} />{t('settings.about')}</h2>
          <p className="text-xs text-muted-foreground">{t('common.appName')} · {t('settings.version')} {APP_VERSION}</p>
          {demo ? (
            <>
              <div className="mt-4 rounded-lg border bg-muted/40 p-3.5">
                <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4" />{t('settings.demoMode')}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('settings.demoModeHint')}</p>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={doResetDemo} disabled={resetDemo.isPending}>
                  {resetDemo.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}{t('settings.demoReset')}
                </Button>
                <Button variant="ghost" size="sm" onClick={exitDemo}>{t('settings.exitDemo')}</Button>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">{t('settings.demoResetHint')}</p>
            </>
          ) : (
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{t('settings.aiStatusHint')}</p>
          )}
        </section>

        {/* Danger zone */}
        <section className="card-mono border-2 border-foreground p-5 lg:col-span-2">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border-2 border-foreground"><ShieldAlert className="h-4 w-4" strokeWidth={1.9} /></span>
              <div>
                <h2 className="text-sm font-semibold">{t('settings.dangerZone')}</h2>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">{t('settings.deleteAccountHint')}</p>
              </div>
            </div>
            <Button variant="destructive" className="shrink-0" onClick={() => { setDeleteText(''); setDeleteOpen(true); }}><Trash2 className="h-4 w-4" />{t('settings.deleteAccount')}</Button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(cleanupKind)}
        onOpenChange={(open) => !open && setCleanupKind(null)}
        title={cleanupKind === 'audio' ? t('settings.cleanupAudio') : t('settings.cleanupPdfs')}
        description={t('settings.cleanupConfirm')}
        confirmLabel={t('common.delete')}
        onConfirm={runCleanup}
        loading={cleanupAudio.isPending || cleanupRaw.isPending}
        dangerous
      />

      <Dialog open={deleteOpen} onOpenChange={(open) => !deleting && setDeleteOpen(open)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('settings.deleteAccount')}</DialogTitle>
            <DialogDescription>{t('settings.deleteConfirm')}</DialogDescription>
          </DialogHeader>
          <Field label={t('settings.deleteConfirmWord')} htmlFor="delete-confirm" error={deleteText && deleteText.trim() !== 'DELETE' ? t('settings.deleteTypeMismatch') : undefined}>
            <Input id="delete-confirm" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} placeholder="DELETE" dir="ltr" autoComplete="off" disabled={deleting} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)} disabled={deleting}>{t('common.cancel')}</Button>
            <Button variant="destructive" onClick={confirmDeleteAccount} disabled={deleting || deleteText.trim() !== 'DELETE'}>
              {deleting ? <Spinner /> : <Trash2 className="h-4 w-4" />}
              {deleting ? t('settings.deleting') : t('settings.deleteAccountButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
