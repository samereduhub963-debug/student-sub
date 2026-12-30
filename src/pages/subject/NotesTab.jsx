import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  NotebookPen, Mic, Image as ImageIcon, Plus, Trash2, CheckSquare, Square, Sparkles, Layers, FileText,
  Loader2, X, BookOpen, Check, Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-fields';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { EmptyState } from '@/components/EmptyState';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Segmented } from '@/components/Segmented';
import WrittenEditor from './WrittenEditor';
import VoicePanel from './VoicePanel';
import ImagePanel from './ImagePanel';
import { useCreateNote, useDeleteNote, useNotes } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { runAi } from '@/services/ai';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { formatDate, formatNumber, truncate, cn } from '@/lib/utils';

const VirtualList = lazy(() => import('./VirtualList'));

const TYPE_ICON = { written: NotebookPen, voice: Mic, image: ImageIcon };

export default function NotesTab({ subjectId }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: notes = [], isLoading } = useNotes(subjectId);
  const deleteNote = useDeleteNote();
  const createNote = useCreateNote();
  const [cooling, startCooldown] = useCooldown(3500);

  const [type, setType] = useState('written');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [isNewWritten, setIsNewWritten] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [deleting, setDeleting] = useState(null);
  const [summarizing, setSummarizing] = useState(false);
  const abortRef = useRef(null);
  const wantNew = params.get('new') === '1';

  const byType = useMemo(() => notes.filter((n) => n.type === type), [notes, type]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return byType;
    return byType.filter((n) => [n.title, n.content, n.transcript, n.summary].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [byType, search]);
  const selectedNote = useMemo(() => notes.find((n) => n.id === selectedId) || null, [notes, selectedId]);
  const counts = useMemo(
    () => ({
      written: notes.filter((n) => n.type === 'written').length,
      voice: notes.filter((n) => n.type === 'voice').length,
      image: notes.filter((n) => n.type === 'image').length,
    }),
    [notes],
  );

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Deep link: /subjects/:id?tab=notes&new=1 opens a fresh written note.
  useEffect(() => {
    if (!wantNew) return;
    setType('written');
    setSelectedId(null);
    setIsNewWritten(true);
    setEditorKey((k) => k + 1);
    const next = new URLSearchParams(params);
    next.delete('new');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantNew]);

  // Select the newest written note when none is active.
  useEffect(() => {
    if (type !== 'written' || isNewWritten || selectedId || wantNew) return;
    if (byType.length) {
      setSelectedId(byType[0].id);
      setEditorKey((k) => k + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, byType, selectedId, isNewWritten, wantNew]);

  // If the active note disappeared (deleted elsewhere), fall back cleanly.
  useEffect(() => {
    if (type === 'written' && selectedId && !selectedNote && !isNewWritten && byType.length) {
      setSelectedId(byType[0].id);
      setEditorKey((k) => k + 1);
    }
  }, [type, selectedId, selectedNote, isNewWritten, byType]);

  const changeType = (next) => {
    if (next === type) return;
    setType(next);
    setSelectedId(null);
    setIsNewWritten(false);
    setEditorKey((k) => k + 1);
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const selectNote = (note) => {
    setSelectedId(note.id);
    setIsNewWritten(false);
    setEditorKey((k) => k + 1);
  };

  const newWritten = () => {
    setType('written');
    setSelectedId(null);
    setIsNewWritten(true);
    setEditorKey((k) => k + 1);
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const newVoiceOrImage = () => {
    setSelectedId(null);
    setIsNewWritten(false);
    setEditorKey((k) => k + 1);
  };

  const onWrittenSaved = (note) => {
    setSelectedId(note.id);
    setIsNewWritten(false);
  };

  const onCreated = (note) => {
    setSelectedId(note.id);
    setIsNewWritten(false);
    setEditorKey((k) => k + 1);
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const stopSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const summarize = useCallback(
    async (targetNotes) => {
      if (summarizing || cooling) return;
      const source = targetNotes.filter((n) => (n.content || n.transcript || '').trim().length > 20);
      if (!source.length) {
        notify.error(new AppError('noContent'));
        return;
      }
      const content = source
        .map((n) => `## ${n.title || t('notes.untitled')}\n\n${(n.content || n.transcript || '').trim()}`)
        .join('\n\n')
        .slice(0, 24000);
      setSummarizing(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      try {
        const res = await runAi('summarize_notes', { content, title: source[0].title }, { signal: ctrl.signal, language: lang });
        if (res.fallbackTriggered) notify.fallback(res.modelUsed);
        const summary = String(res.data?.summary || '').trim();
        if (!summary) throw new AppError('invalidJson');
        const titleBase = source.length === 1 ? source[0].title || t('notes.untitled') : t('common.subjects');
        const created = await createNote.mutateAsync({
          subject_id: subjectId,
          type: 'written',
          title: `${t('notes.summary')}: ${titleBase}`.slice(0, 110),
          content: summary,
        });
        notify.success(t('notes.summaryAdded'));
        startCooldown();
        stopSelection();
        setType('written');
        setSelectedId(created.id);
        setIsNewWritten(false);
        setEditorKey((k) => k + 1);
      } catch (error) {
        if (error?.code !== 'cancelled') {
          notify.error(error);
          startCooldown();
        }
      } finally {
        setSummarizing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [summarizing, cooling, lang, subjectId, t],
  );

  const bridge = useCallback(
    (idsInput, action) => {
      const ids = (idsInput || []).filter(Boolean);
      if (!ids.length) {
        notify.warning(t('notes.selectAtLeastOne'));
        return;
      }
      if (action === 'quiz') {
        navigate(`/quizzes?new=1&subject=${subjectId}&source=notes&notes=${ids.join(',')}`);
        return;
      }
      if (action === 'cards') {
        navigate(`/subjects/${subjectId}?tab=cards&generate=1&source=notes&notes=${ids.join(',')}`);
        return;
      }
      summarize(notes.filter((n) => ids.includes(n.id)));
    },
    [navigate, notes, subjectId, summarize, t],
  );

  const confirmDelete = async () => {
    if (!deleting) return;
    const id = deleting.id;
    try {
      await deleteNote.mutateAsync({ id, subjectId });
      const remaining = byType.filter((n) => n.id !== id);
      if (selectedId === id) {
        if (type === 'written') {
          setSelectedId(remaining[0]?.id || null);
          setIsNewWritten(false);
          setEditorKey((k) => k + 1);
        } else {
          newVoiceOrImage();
        }
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      notify.success(t('notes.deletedToast'));
      setDeleting(null);
    } catch {
      /* handled in hook */
    }
  };

  if (isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[74px] w-full" />)}</div>
        <Skeleton className="h-[520px] w-full" />
      </div>
    );
  }

  const renderCard = (note) => {
    const active = note.id === selectedId && !isNewWritten;
    const Icon = TYPE_ICON[note.type] || NotebookPen;
    const selected = selectedIds.has(note.id);
    const snippetSource =
      note.type === 'written' ? (note.content || '').replace(/[#>*_`|-]/g, ' ') : note.type === 'voice' ? note.transcript || note.summary || '' : note.content || '';
    const snippet = truncate(snippetSource.replace(/\s+/g, ' ').trim(), 95);
    return (
      <div
        key={note.id}
        className={cn(
          'flex items-start gap-2 rounded-xl border p-3 transition-colors',
          active ? 'border-foreground bg-muted/50' : 'bg-card hover:bg-muted/30',
          selected && 'border-foreground',
        )}
      >
        {selectionMode ? (
          <button
            type="button"
            onClick={() => toggleSelect(note.id)}
            aria-label={t('notes.selectNotes')}
            aria-pressed={selected}
            className="mt-0.5 shrink-0 rounded p-0.5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {selected ? <CheckSquare className="h-[18px] w-[18px]" strokeWidth={1.9} /> : <Square className="h-[18px] w-[18px] text-muted-foreground" strokeWidth={1.7} />}
          </button>
        ) : null}
        <button
          type="button"
          className="min-w-0 flex-1 text-start focus-visible:outline-none"
          onClick={() => (selectionMode ? toggleSelect(note.id) : selectNote(note))}
        >
          <div className="flex items-center gap-1.5">
            <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.9} />
            <p className="truncate text-sm font-semibold">{note.title || t('notes.untitled')}</p>
          </div>
          <p className="mt-1 line-clamp-2 min-h-[2rem] text-xs leading-4 text-muted-foreground" dir="auto">
            {snippet || (note.type === 'voice' ? t('notes.noTranscript') : '—')}
          </p>
          <div className="mt-1.5 flex items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground">{formatDate(note.updated_at || note.created_at, lang, { year: false })}</span>
            {note.type === 'voice' && note.transcript && !note.storage_path ? <Badge variant="secondary" className="px-1.5 py-0 text-[9px]">{t('notes.transcriptOnlyNote')}</Badge> : null}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setDeleting(note)}
          aria-label={t('common.delete')}
          title={t('common.delete')}
          className="mt-0.5 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const selectedNotes = notes.filter((n) => selectedIds.has(n.id));
  const segments = [
    { value: 'written', label: `${t('notes.written')} (${formatNumber(counts.written, lang)})`, icon: NotebookPen },
    { value: 'voice', label: `${t('notes.voice')} (${formatNumber(counts.voice, lang)})`, icon: Mic },
    { value: 'image', label: `${t('notes.image')} (${formatNumber(counts.image, lang)})`, icon: ImageIcon },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Segmented value={type} onChange={changeType} options={segments} ariaLabel={t('subjects.tabs.notes')} />
        <div className="flex items-center gap-1.5">
          {byType.length ? (
            selectionMode ? (
              <Button variant="outline" size="sm" onClick={stopSelection}><X className="h-3.5 w-3.5" />{t('common.cancel')}</Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setSelectionMode(true)}><CheckSquare className="h-3.5 w-3.5" />{t('notes.selectNotes')}</Button>
            )
          ) : null}
          {type === 'written' ? (
            <Button size="sm" onClick={newWritten}><Plus className="h-3.5 w-3.5" />{t('notes.newNote')}</Button>
          ) : null}
        </div>
      </div>

      {selectedNotes.length ? (
        <div className="flex flex-col gap-2.5 rounded-xl border-2 border-foreground p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Badge variant="default" className="tabular-nums">{formatNumber(selectedNotes.length, lang)}</Badge>
            <span>{t('notes.selectedCount', { n: selectedNotes.length })}</span>
            <span className="hidden text-xs font-normal text-muted-foreground md:inline">· {t('notes.bridges')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => bridge([...selectedIds], 'quiz')} disabled={summarizing}>
              <Sparkles className="h-3.5 w-3.5" />{t('notes.makeQuiz')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => bridge([...selectedIds], 'cards')} disabled={summarizing}>
              <Layers className="h-3.5 w-3.5" />{t('notes.makeFlashcards')}
            </Button>
            <Button size="sm" onClick={() => bridge([...selectedIds], 'summary')} disabled={summarizing || cooling}>
              {summarizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              {summarizing ? t('notes.summarizing') : t('notes.makeSummary')}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="min-w-0">
          {byType.length ? (
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('notes.searchPlaceholder')} aria-label={t('notes.searchPlaceholder')} className="h-9 ps-8 text-xs" />
            </div>
          ) : null}
          {visible.length ? (
            visible.length > 25 ? (
              <Suspense fallback={<div className="space-y-2">{visible.slice(0, 6).map(renderCard)}</div>}>
                <VirtualList items={visible} estimateSize={92} renderItem={renderCard} className="h-[560px]" />
              </Suspense>
            ) : (
              <div className="max-h-[560px] space-y-2 overflow-y-auto pe-1">{visible.map(renderCard)}</div>
            )
          ) : search.trim() ? (
            <EmptyState compact icon={Search} title={t('notes.noSearchResults')} description={t('notes.noSearchResultsHint')} />
          ) : (
            <EmptyState
              compact
              icon={BookOpen}
              title={t('notes.empty')}
              description={t('notes.emptyHint')}
              action={type === 'written' ? <Button size="sm" onClick={newWritten}><Plus className="h-3.5 w-3.5" />{t('notes.newNote')}</Button> : null}
            />
          )}
          {selectionMode && visible.length ? (
            <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{t('notes.selectedCount', { n: selectedIds.size })}</span>
              <button type="button" onClick={() => setSelectedIds(new Set(visible.map((n) => n.id)))} className="font-semibold text-foreground underline underline-offset-2">
                {t('common.all')}
              </button>
            </div>
          ) : null}
        </aside>

        <section className="min-w-0">
          {type === 'written' ? (
            selectedNote || isNewWritten ? (
              <WrittenEditor
                key={editorKey}
                subjectId={subjectId}
                note={isNewWritten ? null : selectedNote}
                onSaved={onWrittenSaved}
                onBridge={bridge}
              />
            ) : (
              <div className="card-mono flex min-h-[520px] flex-col items-center justify-center p-8 text-center">
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-full border"><NotebookPen className="h-5 w-5" strokeWidth={1.7} /></span>
                <h3 className="text-sm font-semibold">{t('notes.empty')}</h3>
                <p className="mt-1 max-w-xs text-sm leading-relaxed text-muted-foreground">{t('notes.emptyHint')}</p>
                <Button className="mt-4" onClick={newWritten}><Plus className="h-4 w-4" />{t('notes.newNote')}</Button>
              </div>
            )
          ) : type === 'voice' ? (
            <VoicePanel key={editorKey} subjectId={subjectId} selectedNote={selectedNote} onCreated={onCreated} onNew={newVoiceOrImage} />
          ) : (
            <ImagePanel key={editorKey} subjectId={subjectId} selectedNote={selectedNote} onCreated={onCreated} onNew={newVoiceOrImage} />
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('common.delete')}
        description={t('notes.deleteConfirm')}
        confirmLabel={t('common.delete')}
        onConfirm={confirmDelete}
        loading={deleteNote.isPending}
        dangerous
      />
    </div>
  );
}
