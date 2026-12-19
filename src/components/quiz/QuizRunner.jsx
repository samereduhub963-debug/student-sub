import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, ArrowRight, Flag, Check, X, CheckCircle2, XCircle, Clock3, Printer, RotateCcw, Plus, Send, Loader2,
  BookOpenCheck, Sparkles, Trophy, AlertTriangle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/form-fields';
import { Badge } from '@/components/ui/feedback';
import { Progress } from '@/components/ui/radix';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Markdown } from '@/components/Markdown';
import {
  selectQuiz, setAnswer, toggleFlag, setIndex, nextQuestion, prevQuestion, finishQuiz, clearQuiz, startQuiz,
} from '@/store/quizSlice';
import { useSubmitQuiz, useSaveQuiz } from '@/hooks/queries';
import { isAnswerCorrect, scoreAttempt } from '@/lib/quiz';
import { notify } from '@/lib/notify';
import { formatClock, formatDate, formatNumber, formatPercent, normalizeText, cn } from '@/lib/utils';

const TYPE_KEY = { mcq: 'mcq', true_false: 'trueFalse', short_answer: 'shortAnswer', fill_blank: 'fillBlank' };

function optionValues(q) {
  return q.type === 'true_false' ? ['true', 'false'] : q.options || [];
}

function optionLabel(q, value, t) {
  if (q.type === 'true_false') return value === 'true' ? t('quizzes.true') : t('quizzes.false');
  return value;
}

function displayAnswer(q, value, t) {
  const v = String(value ?? '').trim();
  if (!v) return '—';
  if (q.type === 'true_false') return v === 'true' ? t('quizzes.true') : t('quizzes.false');
  return v;
}

export default function QuizRunner() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const quiz = useSelector(selectQuiz);
  const submitQuiz = useSubmitQuiz();
  const saveQuiz = useSaveQuiz();

  const [checked, setChecked] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [timeUp, setTimeUp] = useState(false);
  const lockRef = useRef(false);
  const submitRef = useRef(null);

  useEffect(() => {
    setChecked({});
    setSubmitting(false);
    setConfirmOpen(false);
    setExitOpen(false);
    setTimeUp(false);
    lockRef.current = false;
    setNow(Date.now());
  }, [quiz.id]);

  const isActive = quiz.status === 'active';
  const isPractice = quiz.mode === 'practice';
  const q = isActive ? quiz.questions[quiz.index] : null;
  const answer = isActive ? quiz.answers[quiz.index] || '' : '';
  const checkedNow = isActive ? Boolean(checked[quiz.index]) || (isPractice && ['mcq', 'true_false'].includes(q?.type) && Boolean(String(answer).trim())) : false;
  const answeredCount = useMemo(() => quiz.answers.filter((a) => String(a ?? '').trim() !== '').length, [quiz.answers]);

  /* ---------------- exam timer ---------------- */
  useEffect(() => {
    if (!isActive || quiz.mode !== 'exam' || !quiz.durationSec) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [isActive, quiz.mode, quiz.durationSec, quiz.id]);

  const secondsLeft = isActive && quiz.mode === 'exam' && quiz.durationSec ? Math.max(0, Math.ceil((quiz.startedAt + quiz.durationSec * 1000 - now) / 1000)) : null;

  const handleSubmit = useCallback(
    async (auto = false) => {
      if (lockRef.current || !quiz.quizId) return;
      lockRef.current = true;
      setSubmitting(true);
      if (auto) setTimeUp(true);
      try {
        const result = await submitQuiz.mutateAsync({
          quiz_id: quiz.quizId,
          answers: quiz.answers,
          duration_seconds: Math.max(0, Math.round((Date.now() - quiz.startedAt) / 1000)),
        });
        const graded = scoreAttempt(quiz.questions, result.graded || []);
        const enriched = quiz.questions.map((question, i) => ({
          ...question,
          userAnswer: quiz.answers[i] || '',
          correct: Boolean(graded[i]?.correct),
        }));
        dispatch(
          finishQuiz({
            ...result,
            graded,
            questions: enriched,
            answers: quiz.answers,
            submittedAt: Date.now(),
            auto,
          }),
        );
        notify.success(t('quizzes.submitted'));
        if (auto) notify.info(t('quizzes.timeUp'), { toastId: 'time-up' });
      } catch {
        lockRef.current = false;
      } finally {
        setSubmitting(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quiz.quizId, quiz.questions, quiz.answers, quiz.startedAt, t],
  );
  submitRef.current = handleSubmit;

  useEffect(() => {
    if (isActive && quiz.mode === 'exam' && secondsLeft === 0 && !lockRef.current) {
      submitRef.current?.(true);
    }
  }, [secondsLeft, isActive, quiz.mode]);

  /* ---------------- keyboard shortcuts ---------------- */
  useEffect(() => {
    if (!isActive) return undefined;
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const question = quiz.questions[quiz.index];
      if (!question) return;
      const key = e.key.toLowerCase();
      if (key === 'enter') {
        e.preventDefault();
        if (quiz.index < quiz.questions.length - 1) dispatch(nextQuestion());
        else setConfirmOpen(true);
        return;
      }
      if (key === 'f') {
        e.preventDefault();
        dispatch(toggleFlag(quiz.index));
        return;
      }
      if (/^[1-4]$/.test(key) && (question.type === 'mcq' || question.type === 'true_false')) {
        const values = optionValues(question);
        const idx = Number(key) - 1;
        if (idx < values.length) {
          e.preventDefault();
          if (quiz.mode === 'practice' && checkedNow) return;
          dispatch(setAnswer({ index: quiz.index, value: values[idx] }));
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, quiz.index, quiz.questions, quiz.mode, checkedNow, dispatch]);

  const exitQuiz = () => {
    dispatch(clearQuiz());
    setExitOpen(false);
    navigate('/quizzes');
  };

  const retryWrong = async () => {
    const result = quiz.result;
    const review = result?.questions || [];
    const wrong = review.filter((r) => !r.correct);
    if (!wrong.length) return;
    const questions = wrong.map(({ userAnswer, correct, ...rest }) => rest);
    try {
      const saved = await saveQuiz.mutateAsync({
        subject_id: quiz.subjectId || null,
        title: `${quiz.title} · ${t('quizzes.retryWrong')}`.slice(0, 120),
        difficulty: quiz.difficulty,
        mode: quiz.mode,
        source_type: 'retry_wrong',
        source_label: quiz.title,
        questions,
      });
      lockRef.current = false;
      dispatch(
        startQuiz({
          id: `${saved.id}-${Date.now()}`,
          quizId: saved.id,
          subjectId: saved.subject_id,
          subjectTitle: quiz.subjectTitle,
          title: saved.title,
          mode: quiz.mode,
          language: quiz.language,
          difficulty: quiz.difficulty,
          questions,
          durationSec: quiz.mode === 'exam' ? questions.length * 60 : 0,
          source: 'retry_wrong',
        }),
      );
    } catch {
      /* handled in hook */
    }
  };

  /* ================= RESULT VIEW ================= */
  if (quiz.status === 'submitted') {
    const result = quiz.result || {};
    const review = result.questions || quiz.questions.map((question, i) => ({ ...question, userAnswer: quiz.answers[i] || '', correct: false }));
    const total = Number(result.total) || review.length;
    const score = Number(result.score) || 0;
    const percent = total ? Math.round((score / total) * 100) : 0;
    const wrong = review.filter((r) => !r.correct);
    const xpEarned = Number(result.xp_awarded) || 0;
    const duration = Number(result.duration_seconds) || (result.submittedAt && quiz.startedAt ? Math.round((result.submittedAt - quiz.startedAt) / 1000) : 0);

    return (
      <div className="print-area mx-auto w-full max-w-4xl">
        <div className="mb-6 hidden print:block">
          <h1 className="text-2xl font-bold">{t('quizzes.printTitle')}</h1>
          <p className="mt-1 text-sm">{quiz.title}{quiz.subjectTitle ? ` · ${quiz.subjectTitle}` : ''} · {t('quizzes.resultSubtitle', { score: formatNumber(score, lang), total: formatNumber(total, lang) })}</p>
        </div>

        <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => { dispatch(clearQuiz()); navigate('/quizzes'); }}>
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t('quizzes.backToQuizzes')}
          </Button>
          <div className="flex flex-wrap items-center gap-1.5">
            {wrong.length ? (
              <Button variant="outline" size="sm" onClick={retryWrong} disabled={saveQuiz.isPending}>
                {saveQuiz.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                {t('quizzes.retryWrong')}
              </Button>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" />{t('quizzes.print')}</Button>
            <Button size="sm" onClick={() => { dispatch(clearQuiz()); navigate('/quizzes?new=1'); }}><Plus className="h-3.5 w-3.5" />{t('quizzes.newQuiz')}</Button>
          </div>
        </div>

        <section className="card-mono p-6 text-center sm:p-8">
          <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full border-2 border-foreground">
            {percent === 100 ? <Trophy className="h-6 w-6" strokeWidth={1.8} /> : <BookOpenCheck className="h-6 w-6" strokeWidth={1.8} />}
          </div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">{quiz.mode === 'exam' ? t('quizzes.exam') : t('quizzes.practice')}{quiz.subjectTitle ? ` · ${quiz.subjectTitle}` : ''}</p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{percent === 100 ? t('quizzes.perfect') : t('quizzes.resultTitle')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('quizzes.resultSubtitle', { score: formatNumber(score, lang), total: formatNumber(total, lang) })}</p>
          <p className="mt-5 text-6xl font-extrabold tracking-tighter tabular-nums sm:text-7xl">{formatPercent(percent, lang)}</p>
          <div className="mx-auto mt-4 max-w-md"><Progress value={percent} className="h-2" /></div>

          <div className="mx-auto mt-6 grid max-w-xl grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.score')}</p><p className="mt-0.5 text-lg font-bold tabular-nums">{formatNumber(score, lang)}/{formatNumber(total, lang)}</p></div>
            <div className="rounded-lg border p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('common.xp')}</p><p className="mt-0.5 text-lg font-bold tabular-nums">+{formatNumber(xpEarned, lang)}</p></div>
            <div className="rounded-lg border p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.duration')}</p><p className="mt-0.5 text-lg font-bold tabular-nums">{formatClock(duration)}</p></div>
            <div className="rounded-lg border p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.mistakeBank')}</p><p className="mt-0.5 text-lg font-bold tabular-nums">+{formatNumber(result.mistakes_added || 0, lang)}</p></div>
          </div>

          {result.mistakes_added > 0 ? (
            <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"><AlertTriangle className="h-3.5 w-3.5" />{t('quizzes.mistakesAdded')}</p>
          ) : null}
          {result.unlocked_achievements?.length ? (
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {result.unlocked_achievements.map((key) => (
                <Badge key={key} variant="strong" className="gap-1"><Sparkles className="h-3 w-3" />{t(`badges.${key}.name`)}</Badge>
              ))}
            </div>
          ) : null}
          {result.freeze_used ? <p className="mt-3 text-xs text-muted-foreground">{t('rewards.freezeUsed')}</p> : null}
        </section>

        <section className="mt-6">
          <h2 className="mb-3 text-sm font-semibold">{t('quizzes.reviewTitle')}</h2>
          <div className="space-y-3">
            {review.map((item, i) => (
              <article key={`${item.id || i}`} className={cn('print-break card-mono p-4 sm:p-5')}>
                <div className="flex items-start gap-3">
                  <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-bold', item.correct ? 'bg-primary text-primary-foreground' : 'border-2 border-foreground')}>
                    {item.correct ? <Check className="h-3.5 w-3.5" strokeWidth={2.6} /> : <X className="h-3.5 w-3.5" strokeWidth={2.4} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-muted-foreground">Q{formatNumber(i + 1, lang)}</span>
                      <Badge variant="outline">{t(`quizzes.${TYPE_KEY[item.type] || 'mcq'}`)}</Badge>
                      <Badge variant={item.correct ? 'default' : 'strong'}>{item.correct ? t('quizzes.correct') : t('quizzes.incorrect')}</Badge>
                    </div>
                    <p className="text-sm font-semibold leading-relaxed" dir="auto">{item.question}</p>
                    <dl className="mt-3 space-y-1.5 text-sm">
                      {!item.correct ? (
                        <div className="flex flex-wrap gap-x-2"><dt className="shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.yourAnswer')}:</dt><dd className="font-medium" dir="auto">{displayAnswer(item, item.userAnswer, t)}</dd></div>
                      ) : null}
                      <div className="flex flex-wrap gap-x-2"><dt className="shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.correctAnswer')}:</dt><dd className="font-semibold" dir="auto">{displayAnswer(item, item.correctAnswer, t)}</dd></div>
                    </dl>
                    {item.explanation ? (
                      <div className="mt-3 rounded-lg border bg-muted/40 p-3">
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.explanation')}</p>
                        <Markdown content={item.explanation} className="text-sm" />
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <p className="no-print mt-5 text-center text-[11px] text-muted-foreground">{t('quizzes.printHint')}</p>
      </div>
    );
  }

  /* ================= ACTIVE VIEW ================= */
  if (!isActive || !q) return null;

  const currentChecked = isPractice && checkedNow;
  const currentCorrect = currentChecked && isAnswerCorrect(q, answer);
  const values = optionValues(q);
  const flagged = quiz.flagged.includes(quiz.index);
  const isLast = quiz.index === quiz.questions.length - 1;
  const progress = quiz.questions.length ? Math.round((answeredCount / quiz.questions.length) * 100) : 0;
  const lowTime = secondsLeft !== null && secondsLeft <= 60;

  const selectOption = (value) => {
    if (isPractice && currentChecked) return;
    dispatch(setAnswer({ index: quiz.index, value }));
  };

  return (
    <div className="mx-auto w-full max-w-4xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => setExitOpen(true)}><ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t('quizzes.exit')}</Button>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={quiz.mode === 'exam' ? 'default' : 'outline'}>{quiz.mode === 'exam' ? t('quizzes.exam') : t('quizzes.practice')}</Badge>
          {quiz.subjectTitle ? <Badge variant="secondary" className="max-w-[160px] truncate">{quiz.subjectTitle}</Badge> : null}
          {secondsLeft !== null ? (
            <Badge variant={lowTime ? 'default' : 'strong'} className={cn('gap-1 font-mono tabular-nums', lowTime && 'animate-pulse')}>
              <Clock3 className="h-3 w-3" />{formatClock(secondsLeft)}
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="card-mono overflow-hidden">
        <div className="border-b p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold tracking-tight">{quiz.title}</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">{t('quizzes.questionOf', { current: formatNumber(quiz.index + 1, lang), total: formatNumber(quiz.questions.length, lang) })} · {t('quizzes.answered', { n: formatNumber(answeredCount, lang) })}</p>
            </div>
            <Button variant={flagged ? 'default' : 'outline'} size="sm" onClick={() => dispatch(toggleFlag(quiz.index))} aria-pressed={flagged}>
              <Flag className="h-3.5 w-3.5" fill={flagged ? 'currentColor' : 'none'} />
              {flagged ? t('quizzes.unflag') : t('quizzes.flag')}
            </Button>
          </div>
          <Progress value={progress} className="mt-3 h-1.5" />
        </div>

        <div className="p-4 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <Badge variant="outline">{t(`quizzes.${TYPE_KEY[q.type] || 'mcq'}`)}</Badge>
            <span className="text-[11px] text-muted-foreground">{t('quizzes.question')} {formatNumber(quiz.index + 1, lang)}</span>
          </div>
          <h2 className="text-lg font-semibold leading-relaxed sm:text-xl" dir="auto">{q.question}</h2>

          {(q.type === 'mcq' || q.type === 'true_false') ? (
            <div className="mt-5 space-y-2.5" role="group" aria-label={t('quizzes.question')}>
              {values.map((value, i) => {
                const selected = answer === value;
                const correctOption = normalizeText(value) === normalizeText(q.correctAnswer);
                let tone = 'border bg-background hover:bg-accent';
                if (currentChecked) {
                  if (correctOption) tone = 'border-2 border-foreground bg-primary text-primary-foreground';
                  else if (selected) tone = 'border-2 border-foreground bg-muted text-foreground';
                  else tone = 'border bg-background opacity-50';
                } else if (selected) {
                  tone = 'border-2 border-foreground bg-muted text-foreground';
                }
                return (
                  <button
                    key={`${value}-${i}`}
                    type="button"
                    onClick={() => selectOption(value)}
                    disabled={currentChecked}
                    aria-pressed={selected}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-start text-sm leading-relaxed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                      tone,
                    )}
                  >
                    <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-md border text-[11px] font-bold', selected || (currentChecked && correctOption) ? 'border-current' : 'text-muted-foreground')}>
                      {formatNumber(i + 1, lang)}
                    </span>
                    <span className="min-w-0 flex-1" dir="auto">{optionLabel(q, value, t)}</span>
                    {currentChecked && correctOption ? <Check className="h-4 w-4 shrink-0" strokeWidth={2.6} /> : null}
                    {currentChecked && selected && !correctOption ? <X className="h-4 w-4 shrink-0" strokeWidth={2.4} /> : null}
                  </button>
                );
              })}
            </div>
          ) : q.type === 'fill_blank' ? (
            <div className="mt-5">
              <Input
                value={answer}
                onChange={(e) => dispatch(setAnswer({ index: quiz.index, value: e.target.value }))}
                onKeyDown={(e) => { if (e.key === 'Enter' && isPractice && !currentChecked && answer.trim()) { e.preventDefault(); setChecked((c) => ({ ...c, [quiz.index]: true })); } }}
                disabled={currentChecked}
                placeholder={t('quizzes.typeAnswer')}
                aria-label={t('quizzes.fillBlank')}
                className="h-12 text-base"
                dir="auto"
              />
              <p className="mt-1.5 text-xs text-muted-foreground">{t('quizzes.fillBlankHint')}</p>
            </div>
          ) : (
            <div className="mt-5">
              <Textarea
                value={answer}
                onChange={(e) => dispatch(setAnswer({ index: quiz.index, value: e.target.value }))}
                disabled={currentChecked}
                rows={3}
                placeholder={t('quizzes.typeAnswer')}
                aria-label={t('quizzes.shortAnswer')}
                className="text-base leading-7"
                dir="auto"
              />
              <p className="mt-1.5 text-xs text-muted-foreground">{t('quizzes.shortHint')}</p>
            </div>
          )}

          {isPractice && !['mcq', 'true_false'].includes(q.type) && !currentChecked ? (
            <Button className="mt-3" size="sm" onClick={() => answer.trim() && setChecked((c) => ({ ...c, [quiz.index]: true }))} disabled={!answer.trim()}>
              <Check className="h-3.5 w-3.5" />{t('quizzes.check')}
            </Button>
          ) : null}

          {currentChecked ? (
            <div className="mt-5 rounded-xl border-2 border-foreground p-4">
              <div className="flex items-center gap-2">
                {currentCorrect ? <CheckCircle2 className="h-5 w-5" strokeWidth={2} /> : <XCircle className="h-5 w-5" strokeWidth={2} />}
                <p className="text-sm font-bold">{currentCorrect ? t('quizzes.correct') : t('quizzes.incorrect')}</p>
                {!currentCorrect ? (
                  <span className="ms-auto text-xs font-medium" dir="auto">
                    {t('quizzes.correctAnswer')}: <span className="font-bold">{displayAnswer(q, q.correctAnswer, t)}</span>
                  </span>
                ) : null}
              </div>
              {q.explanation ? (
                <div className="mt-2.5 border-t pt-2.5">
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{t('quizzes.explanation')}</p>
                  <Markdown content={q.explanation} className="text-sm" />
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-col gap-3 border-t p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <Button variant="outline" onClick={() => dispatch(prevQuestion())} disabled={quiz.index === 0}>
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t('quizzes.prev')}
          </Button>
          <div className="hidden flex-wrap items-center justify-center gap-1.5 md:flex">
            {quiz.questions.map((_, i) => {
              const isAnswered = String(quiz.answers[i] ?? '').trim() !== '';
              const isFlagged = quiz.flagged.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => dispatch(setIndex(i))}
                  aria-label={`${t('quizzes.question')} ${i + 1}`}
                  aria-current={i === quiz.index}
                  className={cn(
                    'relative grid h-8 w-8 place-items-center rounded-md border text-[11px] font-semibold tabular-nums transition-colors',
                    i === quiz.index ? 'border-2 border-foreground' : 'border-border',
                    isAnswered ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-accent',
                  )}
                >
                  {formatNumber(i + 1, lang)}
                  {isFlagged ? <span className="absolute -end-0.5 -top-0.5 h-2 w-2 rounded-full border border-background bg-foreground ring-1 ring-foreground" /> : null}
                </button>
              );
            })}
          </div>
          {isLast ? (
            <Button onClick={() => setConfirmOpen(true)} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 rtl:rotate-180" />}
              {submitting ? t('quizzes.submitting') : t('quizzes.submit')}
            </Button>
          ) : (
            <Button onClick={() => dispatch(nextQuestion())}>
              {t('quizzes.next')}<ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </Button>
          )}
        </div>
      </div>

      <p className="no-print mt-3 text-center text-[11px] text-muted-foreground">{t('quizzes.keyboardHint')}</p>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('quizzes.submit')}
        description={t('quizzes.submitConfirm', { n: formatNumber(quiz.questions.length - answeredCount, lang) })}
        confirmLabel={submitting ? t('quizzes.submitting') : t('quizzes.submit')}
        onConfirm={() => { setConfirmOpen(false); handleSubmit(false); }}
        loading={submitting}
      />
      <ConfirmDialog
        open={exitOpen}
        onOpenChange={setExitOpen}
        title={t('quizzes.exit')}
        description={t('quizzes.exitConfirm')}
        confirmLabel={t('quizzes.exit')}
        onConfirm={exitQuiz}
        dangerous
      />
    </div>
  );
}
