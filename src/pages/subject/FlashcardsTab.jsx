import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  Layers, Plus, Sparkles, Loader2, Trash2, RotateCcw, Check, ChevronRight, BrainCircuit, X, Play, Eye, Pencil,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Textarea, Field } from '@/components/ui/form-fields';
import { Badge, Skeleton, Spinner } from '@/components/ui/feedback';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/radix';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Segmented } from '@/components/Segmented';
import { EmptyState } from '@/components/EmptyState';
import { useCreateFlashcard, useCreateFlashcards, useDeleteFlashcard, useFiles, useFlashcards, useMistakes, useNotes, useReviewFlashcard, useUpdateFlashcard } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { runAi } from '@/services/ai';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { formatDate, formatNumber, todayISO, truncate, cn } from '@/lib/utils';

const QUALITY = { again: 0, hard: 3, good: 4, easy: 5 };

export default function FlashcardsTab({ subjectId, subject }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [params, setParams] = useSearchParams();
  const { data: cards = [], isLoading } = useFlashcards(subjectId);
  const { data: notes = [], isLoading: notesLoading } = useNotes(subjectId);
  const { data: files = [], isLoading: filesLoading } = useFiles(subjectId);
  const { data: mistakes = [], isLoading: mistakesLoading } = useMistakes({ unresolvedOnly: true, subjectId });
  const createFlashcards = useCreateFlashcards();
  const createFlashcard = useCreateFlashcard();
  const reviewFlashcard = useReviewFlashcard();
  const deleteFlashcard = useDeleteFlashcard();
  const updateFlashcard = useUpdateFlashcard();
  const [cooling, startCooldown] = useCooldown(3500);

  const [genOpen, setGenOpen] = useState(false);
  const [genSource, setGenSource] = useState('notes');
  const [genCount, setGenCount] = useState(10);
  const [generating, setGenerating] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({ front: '', back: '' });
  const [editingCard, setEditingCard] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [queue, setQueue] = useState(null);
  const [qIndex, setQIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [reviewDone, setReviewDone] = useState(false);
  const abortRef = useRef(null);
  const generatingRef = useRef(false);
  const autoRef = useRef(false);

  const today = todayISO();
  const dueCards = useMemo(() => cards.filter((c) => String(c.due_date) <= today), [cards, today]);
  const isReviewing = Boolean(queue) && !reviewDone;
  const currentCard = isReviewing ? queue[qIndex] : null;

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const buildContent = useCallback(
    (source, noteIds) => {
      if (source === 'notes') {
        const list = noteIds?.length ? notes.filter((n) => noteIds.includes(n.id)) : notes;
        return list
          .map((n) => `## ${n.title || 'Note'}\n${n.content || n.transcript || n.summary || ''}`.trim())
          .join('\n\n');
      }
      if (source === 'files') {
        return files.map((f) => `## ${f.name}\n${f.extracted_text || ''}`.trim()).join('\n\n');
      }
      if (source === 'mistakes') {
        return mistakes
          .map((m) => `Q: ${m.question?.question || ''}\nA: ${m.question?.correctAnswer || ''}\n${m.question?.explanation || ''}`.trim())
          .join('\n\n');
      }
      return '';
    },
    [notes, files, mistakes],
  );

  const generateFrom = useCallback(
    async (source, noteIds = null, count = 10) => {
      if (generatingRef.current) return;
      const content = buildContent(source, noteIds);
      if (!content.trim()) {
        if (source === 'notes') notify.warning(t('quizzes.noNotes'));
        else if (source === 'files') notify.warning(t('quizzes.noFiles'));
        else notify.warning(t('cards.noMistakes'));
        return;
      }
      generatingRef.current = true;
      setGenerating(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const res = await runAi(
          'generate_flashcards',
          { content: truncate(content, 14000), count: Math.max(3, Math.min(30, Number(count) || 10)), subject_title: subject?.title || '' },
          { signal: ctrl.signal, language: lang },
        );
        if (res.fallbackTriggered) notify.fallback(res.modelUsed);
        const raw = Array.isArray(res.data) ? res.data : res.data?.cards;
        const clean = (raw || [])
          .filter((c) => c && typeof c.front === 'string' && typeof c.back === 'string' && c.front.trim() && c.back.trim())
          .slice(0, 30)
          .map((c) => ({ front: c.front.trim(), back: c.back.trim() }));
        if (!clean.length) throw new AppError('invalidJson');
        await createFlashcards.mutateAsync({ subjectId, cards: clean });
        notify.success(t('cards.generated', { n: clean.length }));
        startCooldown();
        setGenOpen(false);
      } catch (error) {
        if (error?.code !== 'cancelled') {
          notify.error(error);
          startCooldown();
        }
      } finally {
        generatingRef.current = false;
        setGenerating(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildContent, subjectId, subject?.title, lang, t],
  );

  // Deep link from Notes Hub: ?tab=cards&generate=1&source=notes&notes=id1,id2
  useEffect(() => {
    if (autoRef.current || params.get('generate') !== '1') return;
    if (notesLoading || filesLoading || mistakesLoading) return;
    autoRef.current = true;
    const source = params.get('source') || 'notes';
    const ids = params.get('notes')?.split(',').filter(Boolean) || null;
    const next = new URLSearchParams(params);
    ['generate', 'source', 'notes'].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
    generateFrom(source, ids, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, notesLoading, filesLoading, mistakesLoading]);

  const openGenerate = (source = 'notes') => {
    setGenSource(source);
    setGenCount(10);
    setGenOpen(true);
  };

  const startReview = (all = false) => {
    const list = all ? cards : dueCards;
    if (!list.length) return;
    setQueue(list.map((c) => ({ ...c })));
    setQIndex(0);
    setFlipped(false);
    setReviewedCount(0);
    setReviewDone(false);
  };

  const rate = async (quality) => {
    if (!currentCard || reviewFlashcard.isPending) return;
    try {
      await reviewFlashcard.mutateAsync({ cardId: currentCard.id, quality, subjectId });
      setReviewedCount((n) => n + 1);
      setFlipped(false);
      if (qIndex + 1 >= queue.length) {
        setReviewDone(true);
      } else {
        setQIndex((i) => i + 1);
      }
    } catch {
      /* handled in hook */
    }
  };

  const exitReview = () => {
    setQueue(null);
    setReviewDone(false);
    setQIndex(0);
    setReviewedCount(0);
    setFlipped(false);
  };

  const openEdit = (card) => {
    setEditingCard(card);
    setManual({ front: card.front || '', back: card.back || '' });
    setManualOpen(true);
  };

  const openManual = () => {
    setEditingCard(null);
    setManual({ front: '', back: '' });
    setManualOpen(true);
  };

  const addManual = async () => {
    const front = manual.front.trim();
    const back = manual.back.trim();
    if (!front || !back) {
      notify.warning(t('errors.invalidInput'));
      return;
    }
    try {
      if (editingCard) {
        await updateFlashcard.mutateAsync({ id: editingCard.id, front, back, subjectId });
        notify.success(t('cards.updated'));
      } else {
        await createFlashcard.mutateAsync({ subjectId, front, back });
        notify.success(t('cards.manualAdded'));
      }
      setManual({ front: '', back: '' });
      setEditingCard(null);
      setManualOpen(false);
    } catch {
      /* handled */
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteFlashcard.mutateAsync({ id: deleting.id, subjectId });
      notify.success(t('cards.deleted'));
      setDeleting(null);
    } catch {
      /* handled */
    }
  };

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-36 w-full rounded-xl" />)}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card-mono flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4" strokeWidth={1.9} />{t('cards.title')}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('cards.subtitle')}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge variant={dueCards.length ? 'default' : 'outline'} className="tabular-nums">{t('cards.dueCount', { n: formatNumber(dueCards.length, lang) })}</Badge>
            <Badge variant="secondary" className="tabular-nums">{t('cards.totalCount', { n: formatNumber(cards.length, lang) })}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!isReviewing && dueCards.length ? (
            <Button size="sm" onClick={() => startReview(false)}><Play className="h-3.5 w-3.5" />{t('cards.review')}</Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={() => openGenerate('notes')} disabled={generating}>
            {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {generating ? t('cards.generating') : t('cards.generate')}
          </Button>
          <Button size="sm" variant="ghost" onClick={openManual}><Plus className="h-3.5 w-3.5" />{t('cards.createManual')}</Button>
        </div>
      </div>

      {generating ? (
        <div className="flex items-center gap-2 rounded-xl border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t('cards.generating')}
        </div>
      ) : null}

      {isReviewing && currentCard ? (
        <div className="mx-auto w-full max-w-2xl">
          <div className="mb-3 flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={exitReview}><X className="h-3.5 w-3.5" />{t('common.exit', { defaultValue: 'Exit' })}</Button>
            <span className="text-xs font-medium tabular-nums text-muted-foreground">{t('cards.cardOf', { current: qIndex + 1, total: queue.length })}</span>
            <Button variant="ghost" size="sm" onClick={exitReview}>{t('common.cancel')}</Button>
          </div>
          <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-transform duration-300" style={{ transform: `scaleX(${(qIndex) / queue.length})`, transformOrigin: 'left' }} />
          </div>

          <motion.div
            key={`${currentCard.id}-${flipped ? 'back' : 'front'}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex min-h-[320px] flex-col rounded-2xl border-2 border-foreground bg-card p-6 sm:p-8"
          >
            <div className="flex items-center justify-between gap-2">
              <Badge variant="outline">{flipped ? t('cards.answer') : t('cards.question')}</Badge>
              <span className="text-[11px] text-muted-foreground">{currentCard.due_date ? t('cards.dueOn', { date: formatDate(currentCard.due_date, lang, { year: false }) }) : ''}</span>
            </div>
            <div className="flex flex-1 items-center justify-center py-8 text-center">
              <p className={cn('mx-auto max-w-xl whitespace-pre-wrap', flipped ? 'text-base leading-8 sm:text-lg' : 'text-xl font-semibold leading-relaxed sm:text-2xl')} dir="auto">
                {flipped ? currentCard.back : currentCard.front}
              </p>
            </div>
            {!flipped ? (
              <Button size="lg" className="w-full" onClick={() => setFlipped(true)}>
                <Eye className="h-4 w-4" />{t('cards.showAnswer')}
              </Button>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button variant="outline" onClick={() => rate(QUALITY.again)} disabled={reviewFlashcard.isPending} className="border-2"><RotateCcw className="h-4 w-4" />{t('cards.again')}</Button>
                <Button variant="outline" onClick={() => rate(QUALITY.hard)} disabled={reviewFlashcard.isPending}>{t('cards.hard')}</Button>
                <Button variant="outline" onClick={() => rate(QUALITY.good)} disabled={reviewFlashcard.isPending}>{t('cards.good')}</Button>
                <Button onClick={() => rate(QUALITY.easy)} disabled={reviewFlashcard.isPending}><Check className="h-4 w-4" />{t('cards.easy')}</Button>
              </div>
            )}
          </motion.div>
          <p className="mt-3 text-center text-[11px] text-muted-foreground">SM-2 · {t('cards.again')} / {t('cards.hard')} / {t('cards.good')} / {t('cards.easy')}</p>
        </div>
      ) : reviewDone ? (
        <div className="card-mono mx-auto flex max-w-xl flex-col items-center p-8 text-center">
          <span className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-primary text-primary-foreground"><Check className="h-5 w-5" strokeWidth={2.2} /></span>
          <h3 className="text-lg font-bold">{t('cards.done')}</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('cards.doneHint', { n: formatNumber(reviewedCount, lang) })}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {cards.some((c) => String(c.due_date) <= today) ? <Button onClick={() => startReview(false)}>{t('cards.review')}</Button> : null}
            <Button variant="outline" onClick={exitReview}>{t('common.back')}</Button>
          </div>
        </div>
      ) : cards.length ? (
        <>
          {!dueCards.length ? (
            <div className="flex flex-col gap-3 rounded-xl border border-dashed p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <Check className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="text-sm font-semibold">{t('cards.allCaughtUp')}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t('cards.allCaughtUpHint')}</p>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => startReview(true)}><Play className="h-3.5 w-3.5" />{t('cards.reviewAll')}</Button>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cards.map((c) => {
              const due = String(c.due_date) <= today;
              return (
                <article key={c.id} className="card-mono flex flex-col p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <Badge variant={due ? 'default' : 'outline'}>{due ? t('cards.due') : t('cards.dueOn', { date: formatDate(c.due_date, lang, { year: false }) })}</Badge>
                    <span className="flex items-center gap-0.5">
                      <button type="button" onClick={() => openEdit(c)} aria-label={t('common.edit')} title={t('common.edit')} className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={() => setDeleting(c)} aria-label={t('common.delete')} title={t('common.delete')} className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  </div>
                  <p className="text-sm font-semibold leading-relaxed" dir="auto">{c.front}</p>
                  <p className="mt-2 line-clamp-4 flex-1 text-xs leading-6 text-muted-foreground" dir="auto">{c.back}</p>
                  {c.repetitions > 0 ? <p className="mt-3 border-t pt-2 text-[10px] text-muted-foreground">SM-2 · ×{c.repetitions} · {c.interval_days}d</p> : null}
                </article>
              );
            })}
          </div>
        </>
      ) : (
        <EmptyState
          icon={BrainCircuit}
          title={t('cards.empty')}
          description={t('cards.emptyHint')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => openGenerate('notes')} disabled={generating}><Sparkles className="h-4 w-4" />{t('cards.generate')}</Button>
              <Button variant="outline" onClick={openManual}><Plus className="h-4 w-4" />{t('cards.createManual')}</Button>
            </div>
          }
        />
      )}

      <Dialog open={genOpen} onOpenChange={(open) => !generating && setGenOpen(open)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('cards.generate')}</DialogTitle>
            <DialogDescription>{t('cards.emptyHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label={t('quizzes.source')}>
              <Segmented
                value={genSource}
                onChange={setGenSource}
                options={[
                  { value: 'notes', label: `${t('quizzes.sourceNotes')} (${formatNumber(notes.length, lang)})` },
                  { value: 'files', label: `${t('quizzes.sourceFile')} (${formatNumber(files.length, lang)})` },
                  { value: 'mistakes', label: `${t('quizzes.sourceMistakes')} (${formatNumber(mistakes.length, lang)})` },
                ]}
              />
            </Field>
            <Field label={t('quizzes.count')} htmlFor="card-count">
              <Input id="card-count" type="number" min={5} max={20} value={genCount} onChange={(e) => setGenCount(Math.max(5, Math.min(20, Number(e.target.value) || 5)))} dir="ltr" className="w-28" />
            </Field>
            {genSource === 'files' && !files.length ? <p className="text-xs text-muted-foreground">{t('quizzes.noFiles')}</p> : null}
            {genSource === 'notes' && !notes.length ? <p className="text-xs text-muted-foreground">{t('quizzes.noNotes')}</p> : null}
            {genSource === 'mistakes' && !mistakes.length ? <p className="text-xs text-muted-foreground">{t('cards.noMistakes')}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setGenOpen(false)} disabled={generating}>{t('common.cancel')}</Button>
            <Button onClick={() => generateFrom(genSource, null, genCount)} disabled={generating || cooling}>
              {generating ? <Spinner /> : <Sparkles className="h-4 w-4" />}
              {generating ? t('cards.generating') : t('cards.generate')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={manualOpen} onOpenChange={(open) => { if (!createFlashcard.isPending && !updateFlashcard.isPending) { setManualOpen(open); if (!open) setEditingCard(null); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingCard ? t('cards.editCard') : t('cards.createManual')}</DialogTitle>
            <DialogDescription>{editingCard ? t('cards.editCardHint') : t('cards.emptyHint')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field label={t('cards.front')} htmlFor="card-front">
              <Textarea id="card-front" rows={3} value={manual.front} onChange={(e) => setManual((m) => ({ ...m, front: e.target.value }))} placeholder={t('cards.frontPlaceholder')} />
            </Field>
            <Field label={t('cards.back')} htmlFor="card-back">
              <Textarea id="card-back" rows={3} value={manual.back} onChange={(e) => setManual((m) => ({ ...m, back: e.target.value }))} placeholder={t('cards.backPlaceholder')} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setManualOpen(false); setEditingCard(null); }} disabled={createFlashcard.isPending || updateFlashcard.isPending}>{t('common.cancel')}</Button>
            <Button onClick={addManual} disabled={createFlashcard.isPending || updateFlashcard.isPending}>
              {(createFlashcard.isPending || updateFlashcard.isPending) ? <Spinner /> : editingCard ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editingCard ? t('common.save') : t('cards.addCard')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('common.delete')}
        description={t('cards.deleteConfirm')}
        confirmLabel={t('common.delete')}
        onConfirm={confirmDelete}
        loading={deleteFlashcard.isPending}
        dangerous
      />
    </div>
  );
}
