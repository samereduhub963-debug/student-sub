import { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CalendarDays, FileText, GraduationCap, Layers, NotebookPen, Archive } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { SubjectIcon } from '@/components/SubjectIcon';
import { EmptyState } from '@/components/EmptyState';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { Tabs, TabsContent, TabsList, TabsTrigger, Progress } from '@/components/ui/radix';
import { Button } from '@/components/ui/button';
import { useSubject, useUpdateSubject } from '@/hooks/queries';
import { formatDate, formatPercent, cn } from '@/lib/utils';

const NotesTab = lazy(() => import('./subject/NotesTab'));
const FilesTab = lazy(() => import('./subject/FilesTab'));
const TutorTab = lazy(() => import('./subject/TutorTab'));
const FlashcardsTab = lazy(() => import('./subject/FlashcardsTab'));

function TabSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
      </div>
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

export default function SubjectDetailPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'notes';
  const { data: subject, isLoading } = useSubject(id);
  const updateSubject = useUpdateSubject();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (subject) setProgress(Number(subject.progress) || 0);
  }, [subject?.id, subject?.progress]);

  const setTab = (value) => {
    const next = new URLSearchParams(params);
    next.set('tab', value);
    setParams(next, { replace: true });
  };

  const commitProgress = () => {
    const value = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
    if (subject && value !== Number(subject.progress)) {
      updateSubject.mutate({ id: subject.id, progress: value });
    }
  };

  if (isLoading) {
    return (
      <div>
        <Skeleton className="mb-6 h-36 w-full rounded-xl" />
        <Skeleton className="mb-5 h-10 w-80" />
        <TabSkeleton />
      </div>
    );
  }

  if (!subject) {
    return (
      <div>
        <PageHeader title={t('subjects.notFound')} backTo="/subjects" backLabel={t('subjects.backToSubjects')} />
        <EmptyState
          icon={GraduationCap}
          title={t('subjects.notFound')}
          description={t('subjects.notFoundHint')}
          action={<Button onClick={() => navigate('/subjects')}>{t('subjects.backToSubjects')}</Button>}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader backTo="/subjects" backLabel={t('subjects.backToSubjects')} title={subject.title} subtitle={subject.description || undefined} />

      <section className="card-mono mb-5 p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
              <SubjectIcon name={subject.icon} className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{t(`subjects.${subject.priority}`)}</Badge>
              <Badge variant="secondary" className="gap-1">
                <CalendarDays className="h-3 w-3" />
                {subject.exam_date ? formatDate(subject.exam_date, lang) : t('subjects.noExamDate')}
              </Badge>
              {subject.archived ? (
                <Badge variant="strong" className="gap-1"><Archive className="h-3 w-3" />{t('subjects.archived')}</Badge>
              ) : null}
            </div>
          </div>
          <div className="w-full sm:w-64">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium">
              <span className="text-muted-foreground">{t('subjects.progress')}</span>
              <span className="font-bold tabular-nums">{formatPercent(progress, lang)}</span>
            </div>
            <Progress value={progress} className="h-2" />
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={progress}
              onChange={(e) => setProgress(Number(e.target.value))}
              onMouseUp={commitProgress}
              onTouchEnd={commitProgress}
              onKeyUp={commitProgress}
              onBlur={commitProgress}
              aria-label={t('subjects.progress')}
              className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground"
            />
          </div>
        </div>
      </section>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="notes"><NotebookPen className="h-3.5 w-3.5" />{t('subjects.tabs.notes')}</TabsTrigger>
          <TabsTrigger value="files"><FileText className="h-3.5 w-3.5" />{t('subjects.tabs.files')}</TabsTrigger>
          <TabsTrigger value="tutor"><GraduationCap className="h-3.5 w-3.5" />{t('subjects.tabs.tutor')}</TabsTrigger>
          <TabsTrigger value="cards"><Layers className="h-3.5 w-3.5" />{t('subjects.tabs.cards')}</TabsTrigger>
        </TabsList>

        <TabsContent value="notes" className={cn(tab !== 'notes' && 'hidden')}>
          <ErrorBoundary label={t('subjects.tabs.notes')}>
            <Suspense fallback={<TabSkeleton />}>
              <NotesTab subjectId={subject.id} subject={subject} />
            </Suspense>
          </ErrorBoundary>
        </TabsContent>
        <TabsContent value="files" className={cn(tab !== 'files' && 'hidden')}>
          <ErrorBoundary label={t('subjects.tabs.files')}>
            <Suspense fallback={<TabSkeleton />}>
              <FilesTab subjectId={subject.id} subject={subject} />
            </Suspense>
          </ErrorBoundary>
        </TabsContent>
        <TabsContent value="tutor" className={cn(tab !== 'tutor' && 'hidden')}>
          <ErrorBoundary label={t('subjects.tabs.tutor')}>
            <Suspense fallback={<TabSkeleton />}>
              <TutorTab subjectId={subject.id} subject={subject} />
            </Suspense>
          </ErrorBoundary>
        </TabsContent>
        <TabsContent value="cards" className={cn(tab !== 'cards' && 'hidden')}>
          <ErrorBoundary label={t('subjects.tabs.cards')}>
            <Suspense fallback={<TabSkeleton />}>
              <FlashcardsTab subjectId={subject.id} subject={subject} />
            </Suspense>
          </ErrorBoundary>
        </TabsContent>
      </Tabs>
    </div>
  );
}
