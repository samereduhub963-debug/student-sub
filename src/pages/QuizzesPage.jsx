import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';
import {
  Sparkles, Loader2, Clock3, BookOpen, FileText, StickyNote, ListChecks, Target, Trash2, Check, Eye, EyeOff,
  ChevronDown, RefreshCw, CheckCircle2, XCircle, Library, Plus, History as HistoryIcon, X, AlertTriangle,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState } from '@/components/EmptyState';
import { Button } from '@/components/ui/button';
import { Input, Textarea, Field } from '@/components/ui/form-fields';
import { Badge, Skeleton, Spinner } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Progress } from '@/components/ui/radix';
import { Segmented } from '@/components/Segmented';
import { Markdown } from '@/components/Markdown';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { selectQuiz } from '@/store/quizSlice';
import {
  useSubjects, useNotes, useFiles, useMistakes, useAttempts, useSaveQuiz, useResolveMistake, useDeleteMistake, useDeleteQuiz,
} from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { runAi } from '@/services/ai';
import { normalizeQuestions, isAnswerCorrect } from '@/lib/quiz';
import { QUIZ_TYPES, DIFFICULTIES } from '@/lib/constants';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { formatClock, formatDate, formatNumber, formatPercent, truncate, cn } from '@/lib/utils';

const QuizRunner = lazy(() => import('@/components/quiz/QuizRunner'));

const TYPE_LABEL = { mcq: 'mcq', true_false: 'trueFalse', short_answer: 'shortAnswer', fill_blank: 'fillBlank' };

function displayAnswer(q, value, t) {
  const v = String(value ?? '').trim();
  if (!v) return '—';
  if (q.type === 'true_false') return v === 'true' ? t('quizzes.true') : t('quizzes.false');
  return v;
}

export default function QuizzesPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const activeQuiz = useSelector(selectQuiz);
  const [params] = useSearchParams();
  const [view, setView] = useState('create');

  if (activeQuiz.status === 'active' || activeQuiz.status === 'submitted') {
    return (
      <Suspense fallback={<div className="mx-auto max-w-4xl"><Skeleton className="h-12 w-48" /><Skeleton className="mt-4 h-[520px] w-full rounded-xl" /></div>}>
        <QuizRunner />
      </Suspense>
    );
  }

  return <QuizHome view={view} setView={setView} params={params} lang={lang} navigate={navigate} t={t} i18n={i18n} />;
}

function QuizHome({ view, setView, params, lang, navigate, t, i18n }) {
  const { data: subjects = [], isLoading: subjectsLoading } = useSubjects();
  const { data: allMistakes = [] } = useMistakes({ unresolvedOnly: true, limit: 100 });
  const { data: attempts = [], isLoading: attemptsLoading } = useAttempts({ limit: 25 });
  const saveQuiz = useSaveQuiz();
  const resolveMistake = useResolveMistake();
  const deleteMistake = useDeleteMistake();
  const deleteQuiz = useDeleteQuiz();
  const [cooling, startCooldown] = useCooldown(3500);

  const [generating, setGenerating] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState(() => new Set());
  const [expandedAttempt, setExpandedAttempt] = useState(null);
  const [deletingQuiz, setDeletingQuiz] = useState(null);
  const abortRef = useRef(null);
  const hydratedRef = useRef(false);

  const schema = useMemo(
    () =>
      z
        .object({
          subjectId: z.string().optional().default(''),
          source: z.enum(['file', 'notes', 'topics', 'mistakes']).default('notes'),
          fileId: z.string().optional().default(''),
          topics: z.string().optional().default(''),
          count: z.coerce.number().min(5).max(30),
          difficulty: z.enum(DIFFICULTIES).default('mixed'),
          types: z.array(z.enum(QUIZ_TYPES)).min(1, t('quizzes.noSources')),
          language: z.enum(['en', 'ar']).default('en'),
          mode: z.enum(['practice', 'exam']).default('practice'),
        })
        .superRefine((d, ctx) => {
          if (d.source !== 'mistakes' && !d.subjectId) ctx.addIssue({ code: 'custom', path: ['subjectId'], message: t('quizzes.noSubject') });
          if (d.source === 'file' && !d.fileId) ctx.addIssue({ code: 'custom', path: ['fileId'], message: t('quizzes.selectFile') });
          if (d.source === 'topics' && !d.topics.trim()) ctx.addIssue({ code: 'custom', path: ['topics'], message: t('quizzes.noContent') });
        }),
    [t],
  );

  const {
    register, handleSubmit, watch, setValue, setError, clearErrors, formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      subjectId: '', source: 'notes', fileId: '', topics: '', count: 10, difficulty: 'mixed',
      types: [...QUIZ_TYPES], language: i18n.language === 'ar' ? 'ar' : 'en', mode: 'practice',
    },
  });

  const subjectId = watch('subjectId');
  const source = watch('source');
  const fileId = watch('fileId');
  const topicsVal = watch('topics');
  const count = watch('count');
  const difficulty = watch('difficulty');
  const types = watch('types') || [];
  const quizLang = watch('language');
  const mode = watch('mode');

  const activeSubjects = useMemo(() => subjects.filter((s) => !s.archived), [subjects]);
  const subject = activeSubjects.find((s) => s.id === subjectId) || null;
  const { data: notes = [] } = useNotes(subjectId);
  const { data: files = [] } = useFiles(subjectId);
  const textFiles = useMemo(() => files.filter((f) => (f.extracted_text || '').trim().length > 0), [files]);

  // Hydrate the generator from deep links once the subject list is ready.
  useEffect(() => {
    if (hydratedRef.current || subjectsLoading) return;
    hydratedRef.current = true;
    const qSubject = params.get('subject');
    const qSource = params.get('source');
    const qFile = params.get('file');
    const qNotes = params.get('notes');
    const validSubject = activeSubjects.find((s) => s.id === qSubject)?.id;
    const fallbackSubject = activeSubjects[0]?.id || '';
    const sid = qSource === 'mistakes' && !validSubject ? fallbackSubject : validSubject || fallbackSubject;
    if (sid) setValue('subjectId', sid);
    if (qSource && ['file', 'notes', 'topics', 'mistakes'].includes(qSource)) setValue('source', qSource, { shouldValidate: true });
    if (qFile) setValue('fileId', qFile);
    if (qNotes) setSelectedNoteIds(new Set(qNotes.split(',').filter(Boolean)));
    if (qSource === 'mistakes' || params.get('new') === '1') setView('create');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectsLoading, activeSubjects, params]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const changeSubject = (value) => {
    setValue('subjectId', value, { shouldValidate: true });
    setValue('fileId', '', { shouldValidate: true });
    setSelectedNoteIds(new Set());
    clearErrors('root');
  };

  const toggleNote = (id) => {
    setSelectedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleType = (type) => {
    const next = types.includes(type) ? types.filter((x) => x !== type) : [...types, type];
    setValue('types', next, { shouldValidate: true });
  };

  const buildSourceContent = useCallback(
    (src, sid, fid) => {
      if (src === 'file') {
        const f = files.find((x) => x.id === fid);
        return { content: f?.extracted_text || '', label: f?.name || '', title: f?.name || '' };
      }
      if (src === 'notes') {
        const list = selectedNoteIds.size ? notes.filter((n) => selectedNoteIds.has(n.id)) : notes;
        const content = list
          .map((n) => `## ${n.title || 'Note'}\n${n.content || n.transcript || n.summary || ''}`.trim())
          .join('\n\n');
        const label = selectedNoteIds.size ? `${list.length} note(s)` : `${notes.length} note(s)`;
        return { content, label, title: list[0]?.title || '' };
      }
      if (src === 'topics') {
        return { content: String(topicsVal || '').trim(), label: truncate(String(topicsVal || '').trim(), 48), title: '' };
      }
      if (src === 'mistakes') {
        const content = allMistakes
          .map((m) => `Q: ${m.question?.question || ''}\nA: ${m.question?.correctAnswer || ''}\n${m.question?.explanation || ''}`.trim())
          .join('\n\n');
        return { content, label: `${allMistakes.length} mistake(s)`, title: t('quizzes.mistakeBank') };
      }
      return { content: '', label: '', title: '' };
    },
    [files, notes, selectedNoteIds, topicsVal, allMistakes, t],
  );

  const onGenerate = async (values) => {
    if (generating || cooling) return;
    clearErrors('root');
    const { content, label, title } = buildSourceContent(values.source, values.subjectId, values.fileId);
    if (!content || content.trim().length < 12) {
      if (values.source === 'mistakes' && !allMistakes.length) {
        setError('root', { message: t('quizzes.noMistakes') });
      } else if (values.source === 'file') {
        setError('fileId', { message: t('quizzes.noFiles') });
      } else if (values.source === 'notes') {
        setError('root', { message: t('quizzes.noNotes') });
      } else {
        setError('topics', { message: t('quizzes.noContent') });
      }
      return;
    }
    setGenerating(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await runAi(
        'generate_quiz',
        {
          content: truncate(content, 16000),
          count: Number(values.count),
          difficulty: values.difficulty,
          types: values.types,
          topics: values.source === 'topics' ? values.topics : '',
          subject_title: subject?.title || '',
          title: title || '',
        },
        { signal: ctrl.signal, language: values.language },
      );
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const questions = normalizeQuestions(res.data);
      if (!questions.length) throw new AppError('invalidQuiz');
      const aiTitle = typeof res.data?.title === 'string' && res.data.title.trim() ? res.data.title.trim() : '';
      const finalTitle = truncate(aiTitle || `${subject?.title || t('quizzes.mistakeBank')} — ${t('quizzes.newQuiz')}`, 100);
      const saved = await saveQuiz.mutateAsync({
        subject_id: values.subjectId || null,
        title: finalTitle,
        difficulty: values.difficulty,
        mode: values.mode,
        source_type: values.source,
        source_label: label,
        questions,
      });
      sessionStorage.setItem(
        'monostudy:startQuiz',
        JSON.stringify({
          id: `${saved.id}-${Date.now()}`,
          quizId: saved.id,
          subjectId: saved.subject_id,
          subjectTitle: subject?.title || '',
          title: saved.title,
          mode: values.mode,
          language: values.language,
          difficulty: values.difficulty,
          questions,
          durationSec: values.mode === 'exam' ? questions.length * 60 : 0,
          source: values.source,
        }),
      );
      startCooldown();
      notify.success(t('quizzes.generated', { n: questions.length }));
      navigate('/quizzes/run');
    } catch (error) {
      if (error?.code !== 'cancelled') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setGenerating(false);
    }
  };

  const openMistakeQuiz = () => {
    setValue('source', 'mistakes', { shouldValidate: true });
    setView('create');
  };

  const onResolve = async (id) => {
    try {
      const result = await resolveMistake.mutateAsync(id);
      notify.success(t('rewards.xpAmount', { n: result?.xp_awarded ?? 5 }), { toastId: 'mistake-resolved' });
    } catch {
      /* handled in hook */
    }
  };

  if (subjectsLoading) {
    return (
      <div>
        <PageHeader title={t('quizzes.title')} subtitle={t('quizzes.subtitle')} />
        <Skeleton className="mb-4 h-10 w-80" />
        <Skeleton className="h-[520px] w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t('quizzes.title')} subtitle={t('quizzes.subtitle')} />

      <Tabs value={view} onValueChange={setView}>
        <TabsList>
          <TabsTrigger value="create"><Sparkles className="h-3.5 w-3.5" />{t('quizzes.newQuiz')}</TabsTrigger>
          <TabsTrigger value="mistakes">
            <AlertTriangle className="h-3.5 w-3.5" />{t('quizzes.mistakeBank')}
            {allMistakes.length ? <span className="ms-0.5 rounded-full bg-foreground px-1.5 py-0.5 text-[9px] font-bold text-background">{allMistakes.length}</span> : null}
          </TabsTrigger>
          <TabsTrigger value="history"><HistoryIcon className="h-3.5 w-3.5" />{t('quizzes.history')}</TabsTrigger>
        </TabsList>

        <TabsContent value="create">
          {!activeSubjects.length ? (
            <EmptyState
              icon={Library}
              title={t('dashboard.noSubjects')}
              description={t('quizzes.noSubject')}
              action={<Button onClick={() => navigate('/subjects?new=1')}><Plus className="h-4 w-4" />{t('dashboard.createFirst')}</Button>}
            />
          ) : (
            <form onSubmit={handleSubmit(onGenerate)} className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]" noValidate>
              <div className="space-y-5">
                <section className="card-mono p-5">
                  <h2 className="mb-4 text-sm font-semibold">{t('quizzes.source')}</h2>
                  <Segmented
                    value={source}
                    onChange={(v) => { setValue('source', v, { shouldValidate: true }); clearErrors('root'); }}
                    options={[
                      { value: 'file', label: t('quizzes.sourceFile'), icon: FileText },
                      { value: 'notes', label: t('quizzes.sourceNotes'), icon: StickyNote },
                      { value: 'topics', label: t('quizzes.sourceTopics'), icon: Sparkles },
                      { value: 'mistakes', label: `${t('quizzes.sourceMistakes')} (${allMistakes.length})`, icon: AlertTriangle },
                    ]}
                    className="mb-4"
                    ariaLabel={t('quizzes.source')}
                  />

                  <div className="space-y-4">
                    <Field label={t('quizzes.selectSubject')} htmlFor="quiz-subject" error={errors.subjectId?.message} hint={source === 'mistakes' ? t('quizzes.sourceMistakesHint') : undefined}>
                      <Select value={subjectId || undefined} onValueChange={changeSubject}>
                        <SelectTrigger id="quiz-subject"><SelectValue placeholder={t('quizzes.selectSubjectPlaceholder')} /></SelectTrigger>
                        <SelectContent>
                          {activeSubjects.map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </Field>

                    {source === 'file' ? (
                      <Field label={t('quizzes.selectFile')} htmlFor="quiz-file" error={errors.fileId?.message}>
                        <Select value={fileId || undefined} onValueChange={(v) => setValue('fileId', v, { shouldValidate: true })} disabled={!textFiles.length}>
                          <SelectTrigger id="quiz-file"><SelectValue placeholder={t('quizzes.selectFilePlaceholder')} /></SelectTrigger>
                          <SelectContent>
                            {textFiles.map((f) => (
                              <SelectItem key={f.id} value={f.id}>
                                {truncate(f.name, 42)} · {formatNumber((f.extracted_text || '').length, lang)} {t('common.characters')}{f.page_range ? ` · p.${f.page_range}` : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {!textFiles.length ? <p className="mt-1.5 text-xs text-muted-foreground">{t('quizzes.noFiles')}</p> : null}
                      </Field>
                    ) : null}

                    {source === 'notes' ? (
                      <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.selectNotes')}</span>
                          {selectedNoteIds.size ? (
                            <button type="button" onClick={() => setSelectedNoteIds(new Set())} className="text-[11px] font-semibold underline underline-offset-2">{t('notes.clearSelection')}</button>
                          ) : null}
                        </div>
                        {notes.length ? (
                          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border p-2">
                            {notes.map((n) => {
                              const on = selectedNoteIds.has(n.id);
                              return (
                                <button
                                  key={n.id}
                                  type="button"
                                  onClick={() => toggleNote(n.id)}
                                  aria-pressed={on}
                                  className={cn('flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-start text-sm transition-colors', on ? 'border-foreground bg-muted' : 'border-transparent hover:bg-accent')}
                                >
                                  <span className={cn('grid h-4 w-4 shrink-0 place-items-center rounded border', on ? 'border-foreground bg-primary text-primary-foreground' : 'border-input')}>
                                    {on ? <Check className="h-3 w-3" strokeWidth={2.8} /> : null}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate">{n.title || t('notes.untitled')}</span>
                                  <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[9px]">{t(`notes.${n.type}`)}</Badge>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{t('quizzes.noNotes')}</p>
                        )}
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{t('quizzes.selectNotesHint')}</p>
                      </div>
                    ) : null}

                    {source === 'topics' ? (
                      <Field label={t('quizzes.topicsLabel')} htmlFor="quiz-topics" error={errors.topics?.message}>
                        <Textarea id="quiz-topics" rows={5} placeholder={t('quizzes.topicsPlaceholder')} {...register('topics')} dir="auto" />
                      </Field>
                    ) : null}

                    {source === 'mistakes' ? (
                      allMistakes.length ? (
                        <div className="rounded-lg border bg-muted/40 p-3.5 text-sm">
                          <p className="font-medium">{t('quizzes.sourceMistakesHint')}</p>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {formatNumber(allMistakes.length, lang)} {t('common.questions')} · {allMistakes.slice(0, 3).map((m) => truncate(m.question?.question || '', 44)).join(' · ')}
                          </p>
                        </div>
                      ) : (
                        <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{t('quizzes.noMistakes')}</p>
                      )
                    ) : null}
                  </div>
                </section>

                <section className="card-mono p-5">
                  <h2 className="mb-4 text-sm font-semibold">{t('quizzes.types')}</h2>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {QUIZ_TYPES.map((type) => {
                      const on = types.includes(type);
                      return (
                        <button
                          key={type}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleType(type)}
                          className={cn(
                            'flex items-center gap-2 rounded-lg border px-3 py-2.5 text-start text-xs font-medium transition-colors',
                            on ? 'border-2 border-foreground bg-muted' : 'text-muted-foreground hover:bg-accent',
                          )}
                        >
                          <span className={cn('grid h-4 w-4 shrink-0 place-items-center rounded border', on ? 'border-foreground bg-primary text-primary-foreground' : 'border-input')}>
                            {on ? <Check className="h-3 w-3" strokeWidth={2.8} /> : null}
                          </span>
                          {t(`quizzes.${TYPE_LABEL[type]}`)}
                        </button>
                      );
                    })}
                  </div>
                  {errors.types ? <p className="mt-2 text-xs font-medium">{t('quizzes.noSources')}</p> : null}
                </section>
              </div>

              <aside className="space-y-5">
                <section className="card-mono space-y-4 p-5">
                  <h2 className="text-sm font-semibold">{t('quizzes.newQuiz')}</h2>
                  <Field label={`${t('quizzes.count')} (5–30)`} htmlFor="quiz-count" error={errors.count?.message}>
                    <Input id="quiz-count" type="number" min={5} max={30} dir="ltr" className="w-28" {...register('count', { valueAsNumber: true })} />
                  </Field>
                  <Field label={t('quizzes.difficulty')}>
                    <Segmented
                      value={difficulty}
                      onChange={(v) => setValue('difficulty', v)}
                      options={[
                        { value: 'easy', label: t('quizzes.easy') },
                        { value: 'medium', label: t('quizzes.medium') },
                        { value: 'hard', label: t('quizzes.hard') },
                        { value: 'mixed', label: t('quizzes.mixed') },
                      ]}
                    />
                  </Field>
                  <Field label={t('quizzes.language')}>
                    <Segmented
                      value={quizLang}
                      onChange={(v) => setValue('language', v)}
                      options={[{ value: 'en', label: 'English' }, { value: 'ar', label: 'العربية' }]}
                    />
                  </Field>
                  <Field label={t('quizzes.mode')}>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setValue('mode', 'practice')} className={cn('rounded-lg border p-3 text-start transition-colors', mode === 'practice' ? 'border-2 border-foreground bg-muted' : 'hover:bg-accent')}>
                        <span className="flex items-center gap-1.5 text-xs font-bold"><BookOpen className="h-3.5 w-3.5" />{t('quizzes.practice')}</span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">{t('quizzes.practiceHint')}</span>
                      </button>
                      <button type="button" onClick={() => setValue('mode', 'exam')} className={cn('rounded-lg border p-3 text-start transition-colors', mode === 'exam' ? 'border-2 border-foreground bg-muted' : 'hover:bg-accent')}>
                        <span className="flex items-center gap-1.5 text-xs font-bold"><Clock3 className="h-3.5 w-3.5" />{t('quizzes.exam')}</span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">{t('quizzes.examHint')}</span>
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {mode === 'exam' ? t('quizzes.examMinutes', { n: formatNumber((Number(count) || 10), lang) }) : t('quizzes.practiceNoTimer')}
                    </p>
                  </Field>

                  {errors.root ? (
                    <div className="flex items-start gap-2 rounded-lg border-2 border-foreground p-3 text-xs font-medium">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{errors.root.message}
                    </div>
                  ) : null}

                  {generating ? (
                    <>
                      <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />{t('quizzes.generating')}
                      </div>
                      <Button type="button" variant="outline" className="w-full" onClick={() => abortRef.current?.abort()}><X className="h-4 w-4" />{t('quizzes.cancel')}</Button>
                    </>
                  ) : (
                    <Button type="submit" size="lg" className="w-full" disabled={generating || cooling}>
                      {cooling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      {t('quizzes.generate')}
                    </Button>
                  )}
                  <p className="text-center text-[11px] leading-relaxed text-muted-foreground">{t('quizzes.generatingHint')}</p>
                </section>

                {attempts.length ? (
                  <section className="card-mono p-4">
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.history')}</h3>
                    <ul className="space-y-2">
                      {attempts.slice(0, 4).map((a) => (
                        <li key={a.id} className="flex items-center gap-2 text-xs">
                          <span className="grid h-8 w-10 shrink-0 place-items-center rounded-md border font-bold tabular-nums">{formatPercent(Math.round((a.score / Math.max(1, a.total)) * 100), lang)}</span>
                          <span className="min-w-0 flex-1 truncate">{a.quiz_title}</span>
                          <span className="shrink-0 text-[10px] text-muted-foreground">{formatDate(a.completed_at, lang, { year: false })}</span>
                        </li>
                      ))}
                    </ul>
                    {attempts.length > 4 ? (
                      <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => setView('history')}>{t('common.viewAll')}</Button>
                    ) : null}
                  </section>
                ) : null}
              </aside>
            </form>
          )}
        </TabsContent>

        <TabsContent value="mistakes">
          <div className="space-y-4">
            <div className="card-mono flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div>
                <h2 className="text-sm font-semibold">{t('quizzes.mistakeBank')}</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('quizzes.mistakeBankHint')}</p>
              </div>
              <Button size="sm" onClick={openMistakeQuiz} disabled={!allMistakes.length}><Target className="h-3.5 w-3.5" />{t('quizzes.reviewMistakes')}</Button>
            </div>
            {allMistakes.length ? (
              <div className="space-y-3">
                {allMistakes.map((m) => (
                  <article key={m.id} className="card-mono p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">{m.subject_title || t('common.subjects')}</Badge>
                      <Badge variant="outline">{t(`quizzes.${TYPE_LABEL[m.question?.type] || 'mcq'}`)}</Badge>
                      <Badge variant="strong">×{formatNumber(m.wrong_count || 1, lang)}</Badge>
                      <span className="ms-auto text-[11px] text-muted-foreground">{formatDate(m.last_wrong_at, lang, { year: false })}</span>
                    </div>
                    <p className="mt-3 text-sm font-semibold leading-relaxed" dir="auto">{m.question?.question}</p>
                    <div className="mt-3 rounded-lg border bg-muted/40 p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.correctAnswer')}</p>
                      <p className="mt-0.5 text-sm font-medium" dir="auto">{displayAnswer(m.question || {}, m.question?.correctAnswer, t)}</p>
                      {m.question?.explanation ? <div className="mt-2 border-t pt-2"><Markdown content={m.question.explanation} className="text-sm" /></div> : null}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={() => onResolve(m.id)} disabled={resolveMistake.isPending}><CheckCircle2 className="h-3.5 w-3.5" />{t('quizzes.resolve')}</Button>
                      <Button size="sm" variant="ghost" onClick={() => deleteMistake.mutate(m.id)} disabled={deleteMistake.isPending}><Trash2 className="h-3.5 w-3.5" />{t('quizzes.remove')}</Button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={CheckCircle2}
                title={t('quizzes.noMistakesTitle')}
                description={t('quizzes.noMistakesHint')}
                action={<Button variant="outline" onClick={() => setView('create')}><Sparkles className="h-4 w-4" />{t('quizzes.newQuiz')}</Button>}
              />
            )}
          </div>
        </TabsContent>

        <TabsContent value="history">
          {attemptsLoading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}</div>
          ) : attempts.length ? (
            <div className="space-y-3">
              {attempts.map((a) => {
                const percent = Math.round((a.score / Math.max(1, a.total)) * 100);
                const open = expandedAttempt === a.id;
                const questions = a.quiz_questions || [];
                return (
                  <article key={a.id} className="card-mono overflow-hidden">
                    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="grid h-12 w-14 shrink-0 place-items-center rounded-lg border text-sm font-bold tabular-nums">{formatPercent(percent, lang)}</span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{a.quiz_title}</p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {formatDate(a.completed_at, lang, { year: false })} · {formatNumber(a.score, lang)}/{formatNumber(a.total, lang)} · {formatClock(a.duration_seconds || 0)} · {a.quiz_mode === 'exam' ? t('quizzes.exam') : t('quizzes.practice')}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="hidden w-28 sm:block"><Progress value={percent} className="h-1.5" /></div>
                        <Button variant="outline" size="sm" onClick={() => setExpandedAttempt(open ? null : a.id)} disabled={!questions.length}>
                          {open ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          {open ? t('quizzes.hideDetails') : t('quizzes.viewDetails')}
                        </Button>
                        <Button variant="ghost" size="iconSm" onClick={() => setDeletingQuiz(a)} aria-label={t('quizzes.deleteQuiz')} title={t('quizzes.deleteQuiz')}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {open ? (
                      <div className="space-y-3 border-t bg-muted/20 p-4 sm:p-5">
                        {questions.map((q, i) => {
                          const userAnswer = a.answers?.[i] ?? '';
                          const correct = isAnswerCorrect(q, userAnswer);
                          return (
                            <div key={i} className="rounded-lg border bg-background p-3.5">
                              <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-semibold text-muted-foreground">Q{formatNumber(i + 1, lang)}</span>
                                <Badge variant={correct ? 'default' : 'strong'}>{correct ? t('quizzes.correct') : t('quizzes.incorrect')}</Badge>
                              </div>
                              <p className="text-sm font-medium leading-relaxed" dir="auto">{q.question}</p>
                              {!correct ? (
                                <p className="mt-2 text-xs"><span className="text-muted-foreground">{t('quizzes.yourAnswer')}: </span><span className="font-medium">{displayAnswer(q, userAnswer, t)}</span></p>
                              ) : null}
                              <p className="mt-1 text-xs"><span className="text-muted-foreground">{t('quizzes.correctAnswer')}: </span><span className="font-semibold">{displayAnswer(q, q.correctAnswer, t)}</span></p>
                              {q.explanation ? <p className="mt-2 border-t pt-2 text-xs leading-relaxed text-muted-foreground" dir="auto">{q.explanation}</p> : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={HistoryIcon} title={t('quizzes.noAttempts')} description={t('quizzes.subtitle')} action={<Button onClick={() => setView('create')}><Sparkles className="h-4 w-4" />{t('quizzes.newQuiz')}</Button>} />
          )}
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={Boolean(deletingQuiz)}
        onOpenChange={(next) => { if (!next && !deleteQuiz.isPending) setDeletingQuiz(null); }}
        title={t('quizzes.deleteQuiz')}
        description={t('quizzes.deleteConfirm')}
        confirmLabel={t('common.delete')}
        onConfirm={async () => {
          if (!deletingQuiz?.quiz_id) return;
          try {
            await deleteQuiz.mutateAsync(deletingQuiz.quiz_id);
            notify.success(t('quizzes.deleted'));
            setDeletingQuiz(null);
          } catch {
            /* handled by hook */
          }
        }}
        loading={deleteQuiz.isPending}
        dangerous
      />
    </div>
  );
}
