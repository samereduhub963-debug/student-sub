import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import {
  Plus, Search, MoreHorizontal, Pencil, Archive, ArchiveRestore, Trash2, ArrowRight, BookOpen, CalendarDays, FileText,
  ListChecks, Layers,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';
import { SubjectIcon, SUBJECT_ICON_NAMES } from '@/components/SubjectIcon';
import { Button } from '@/components/ui/button';
import { Input, Textarea, Field } from '@/components/ui/form-fields';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Progress, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/radix';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Segmented } from '@/components/Segmented';
import { useSubjects, useCreateSubject, useUpdateSubject, useDeleteSubject } from '@/hooks/queries';
import { notify } from '@/lib/notify';
import { formatDate, formatNumber, formatPercent, cn } from '@/lib/utils';

const schema = z.object({
  title: z.string().trim().min(2, 'Title is too short').max(100),
  description: z.string().trim().max(320).optional().default(''),
  icon: z.string().default('BookOpen'),
  exam_date: z.string().optional().default(''),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  progress: z.coerce.number().min(0).max(100).default(0),
});

const DEFAULTS = { title: '', description: '', icon: 'BookOpen', exam_date: '', priority: 'medium', progress: 0 };

export default function SubjectsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: subjects = [], isLoading } = useSubjects();
  const createSubject = useCreateSubject();
  const updateSubject = useUpdateSubject();
  const deleteSubject = useDeleteSubject();

  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: DEFAULTS });

  useEffect(() => {
    if (params.get('new') === '1') {
      setEditing(null);
      reset(DEFAULTS);
      setDialogOpen(true);
    }
  }, [params, reset]);

  const closeDialog = (open) => {
    setDialogOpen(open);
    if (!open) {
      setEditing(null);
      if (params.get('new')) {
        const next = new URLSearchParams(params);
        next.delete('new');
        setParams(next, { replace: true });
      }
    }
  };

  const openEdit = (subject) => {
    setEditing(subject);
    reset({
      title: subject.title || '',
      description: subject.description || '',
      icon: subject.icon || 'BookOpen',
      exam_date: subject.exam_date || '',
      priority: subject.priority || 'medium',
      progress: subject.progress || 0,
    });
    setDialogOpen(true);
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return subjects.filter((s) => {
      if (showArchived ? false : s.archived) return false;
      if (showArchived && !s.archived) return false;
      if (!q) return true;
      return `${s.title} ${s.description || ''}`.toLowerCase().includes(q);
    });
  }, [subjects, query, showArchived]);

  const archivedCount = subjects.filter((s) => s.archived).length;

  const onSubmit = async (values) => {
    const payload = {
      title: values.title.trim(),
      description: (values.description || '').trim(),
      icon: values.icon || 'BookOpen',
      exam_date: values.exam_date || null,
      priority: values.priority,
      progress: Math.round(Number(values.progress) || 0),
    };
    try {
      if (editing) {
        await updateSubject.mutateAsync({ id: editing.id, ...payload });
        notify.success(t('subjects.updated'));
        closeDialog(false);
      } else {
        const created = await createSubject.mutateAsync(payload);
        notify.success(t('subjects.created'));
        closeDialog(false);
        navigate(`/subjects/${created.id}`);
      }
    } catch {
      /* handled in hook */
    }
  };

  const toggleArchive = async (subject) => {
    const archived = !subject.archived;
    try {
      await updateSubject.mutateAsync({ id: subject.id, archived });
      notify.success(archived ? t('subjects.archivedToast') : t('subjects.restoredToast'));
    } catch {
      /* handled */
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteSubject.mutateAsync(deleting.id);
      notify.success(t('subjects.deleted'));
      setDeleting(null);
    } catch {
      /* handled */
    }
  };

  const selectedIcon = watch('icon');
  const progressVal = watch('progress');
  const priorityVal = watch('priority');

  return (
    <div>
      <PageHeader
        title={t('subjects.title')}
        subtitle={t('subjects.subtitle')}
        actions={
          <Button onClick={() => { setEditing(null); reset(DEFAULTS); setDialogOpen(true); }}>
            <Plus className="h-4 w-4" />
            {t('subjects.new')}
          </Button>
        }
      />

      <div className="mb-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('subjects.searchPlaceholder')} className="ps-9" />
        </div>
        <Segmented
          value={showArchived ? 'archived' : 'active'}
          onChange={(v) => setShowArchived(v === 'archived')}
          options={[
            { value: 'active', label: `${t('subjects.active')} (${formatNumber(subjects.length - archivedCount, lang)})` },
            { value: 'archived', label: `${t('subjects.archived')} (${formatNumber(archivedCount, lang)})` },
          ]}
        />
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-52 w-full rounded-xl" />)}
        </div>
      ) : filtered.length ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((s) => (
            <article key={s.id} className="card-mono flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <span className="grid h-10 w-10 place-items-center rounded-lg border bg-background">
                  <SubjectIcon name={s.icon} className="h-[18px] w-[18px]" />
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="iconSm" aria-label={t('common.actions')}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => navigate(`/subjects/${s.id}`)}>
                      <ArrowRight className="h-4 w-4 rtl:rotate-180" /> {t('subjects.open')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openEdit(s)}>
                      <Pencil className="h-4 w-4" /> {t('common.edit')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => toggleArchive(s)}>
                      {s.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                      {s.archived ? t('subjects.unarchive') : t('subjects.archive')}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setDeleting(s)} className="font-semibold">
                      <Trash2 className="h-4 w-4" /> {t('common.delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <Link to={`/subjects/${s.id}`} className="group mt-3 block focus-visible:outline-none">
                <h2 className="truncate text-base font-semibold group-hover:underline group-hover:underline-offset-4">{s.title}</h2>
                <p className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm leading-relaxed text-muted-foreground">{s.description || '—'}</p>
              </Link>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge variant="outline">{t(`subjects.${s.priority}`)}</Badge>
                <Badge variant="secondary" className="gap-1">
                  <CalendarDays className="h-3 w-3" />
                  {s.exam_date ? formatDate(s.exam_date, lang, { year: false }) : t('subjects.noExamDate')}
                </Badge>
                {s.archived ? <Badge variant="strong">{t('subjects.archived')}</Badge> : null}
              </div>

              <div className="mt-4">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span>{t('subjects.progress')}</span>
                  <span className="tabular-nums">{formatPercent(s.progress || 0, lang)}</span>
                </div>
                <Progress value={s.progress || 0} className="h-1.5" />
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" />{formatNumber(s._counts?.notes || 0, lang)}</span>
                <span className="inline-flex items-center gap-1"><Layers className="h-3.5 w-3.5" />{formatNumber(s._counts?.files || 0, lang)}</span>
                <span className="inline-flex items-center gap-1"><ListChecks className="h-3.5 w-3.5" />{formatNumber(s._counts?.quizzes || 0, lang)}</span>
                <Link to={`/subjects/${s.id}`} className="ms-auto inline-flex items-center gap-1 font-semibold text-foreground hover:underline">
                  {t('common.open')} <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={BookOpen}
          title={showArchived ? t('subjects.archived') : t('subjects.empty')}
          description={showArchived ? t('subjects.emptyHint') : t('subjects.emptyHint')}
          action={!showArchived ? <Button onClick={() => { setEditing(null); reset(DEFAULTS); setDialogOpen(true); }}><Plus className="h-4 w-4" />{t('subjects.new')}</Button> : null}
        />
      )}

      <Dialog open={dialogOpen} onOpenChange={closeDialog}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? t('subjects.edit') : t('subjects.new')}</DialogTitle>
            <DialogDescription>{t('subjects.descriptionPlaceholder')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Field label={t('subjects.titleLabel')} htmlFor="subject-title" error={errors.title?.message}>
              <Input id="subject-title" placeholder={t('subjects.titlePlaceholder')} {...register('title')} />
            </Field>
            <Field label={t('common.description')} htmlFor="subject-desc" error={errors.description?.message}>
              <Textarea id="subject-desc" rows={3} placeholder={t('subjects.descriptionPlaceholder')} {...register('description')} />
            </Field>
            <Field label={t('subjects.icon')}>
              <div className="grid grid-cols-8 gap-1.5">
                {SUBJECT_ICON_NAMES.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setValue('icon', name)}
                    aria-label={name}
                    aria-pressed={selectedIcon === name}
                    className={cn(
                      'grid aspect-square place-items-center rounded-lg border transition-colors',
                      selectedIcon === name ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-accent',
                    )}
                  >
                    <SubjectIcon name={name} className="h-4 w-4" />
                  </button>
                ))}
              </div>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('subjects.examDate')} htmlFor="subject-date">
                <Input id="subject-date" type="date" dir="ltr" {...register('exam_date')} />
              </Field>
              <Field label={t('subjects.priority')}>
                <Segmented
                  value={priorityVal}
                  onChange={(v) => setValue('priority', v)}
                  options={[
                    { value: 'low', label: t('subjects.low') },
                    { value: 'medium', label: t('subjects.medium') },
                    { value: 'high', label: t('subjects.high') },
                  ]}
                />
              </Field>
            </div>
            <Field label={`${t('subjects.progress')} — ${formatPercent(progressVal, lang)}`} hint={t('subjects.progressHint')}>
              <input type="range" min="0" max="100" step="5" className="h-2 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground" {...register('progress')} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => closeDialog(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={createSubject.isPending || updateSubject.isPending}>
                {editing ? t('common.save') : t('common.create')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('subjects.delete')}
        description={deleting ? t('subjects.deleteConfirm', { title: deleting.title }) : ''}
        confirmLabel={t('common.delete')}
        onConfirm={confirmDelete}
        loading={deleteSubject.isPending}
        dangerous
      />
    </div>
  );
}
