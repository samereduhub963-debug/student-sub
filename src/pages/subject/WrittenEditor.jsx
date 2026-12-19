import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CloudOff, Loader2, Sparkles, Layers, FileText, Clock3 } from 'lucide-react';
import { Input, Textarea } from '@/components/ui/form-fields';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { useCreateNote, useUpdateNote } from '@/hooks/queries';
import { localGet, localSet, readingTime, formatDate } from '@/lib/utils';
import { notify } from '@/lib/notify';

const DRAFT_TTL = 3 * 24 * 60 * 60 * 1000;

/**
 * Distraction-free written note editor.
 * - Local draft is saved on every keystroke (localStorage).
 * - Cloud sync runs after 2.6s of idle time or on blur / manual save.
 * - Never creates duplicate rows when both blur and the timer fire together.
 */
export default function WrittenEditor({ subjectId, note, onSaved, onBridge }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const createNote = useCreateNote();
  const updateNote = useUpdateNote();

  const draftKey = `monostudy:draft:${subjectId}:${note?.id || 'new'}`;
  const initial = useMemo(() => {
    const local = localGet(draftKey, null);
    if (local && typeof local === 'object') {
      if (!local.updatedAt || Date.now() - local.updatedAt < DRAFT_TTL) {
        return { title: local.title || '', content: local.content || '' };
      }
    }
    return { title: note?.title || '', content: note?.content || '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content);
  const [noteId, setNoteId] = useState(note?.id || null);
  const [status, setStatus] = useState('idle'); // idle | draft | saving | saved
  const noteIdRef = useRef(note?.id || null);
  const savingRef = useRef(false);
  const lastSavedRef = useRef(JSON.stringify({ title: note?.title || '', content: note?.content || '', id: note?.id || null }));
  const timerRef = useRef(null);
  const mountedRef = useRef(true);
  const stateRef = useRef({ title, content });
  stateRef.current = { title, content };

  useEffect(() => {
    noteIdRef.current = noteId;
  }, [noteId]);

  const persistLocal = useCallback(
    (nextTitle, nextContent) => {
      localSet(draftKey, { title: nextTitle, content: nextContent, updatedAt: Date.now() });
    },
    [draftKey],
  );

  const saveNow = useCallback(async () => {
    const { title: curTitle, content: curContent } = stateRef.current;
    const cleanTitle = curTitle.trim() || t('notes.untitled');
    const signature = JSON.stringify({ title: cleanTitle, content: curContent, id: noteIdRef.current });
    if (savingRef.current) return;
    if (signature === lastSavedRef.current && (curTitle.trim() || curContent.trim())) return;
    if (!curTitle.trim() && !curContent.trim()) return;
    savingRef.current = true;
    if (mountedRef.current) setStatus('saving');
    try {
      let saved;
      if (noteIdRef.current) {
        saved = await updateNote.mutateAsync({ id: noteIdRef.current, subjectId, title: cleanTitle, content: curContent });
      } else {
        saved = await createNote.mutateAsync({ subject_id: subjectId, type: 'written', title: cleanTitle, content: curContent });
        noteIdRef.current = saved.id;
        setNoteId(saved.id);
      }
      lastSavedRef.current = signature;
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* ignore */
      }
      if (mountedRef.current) {
        setStatus('saved');
        onSaved?.(saved);
      }
    } catch {
      if (mountedRef.current) setStatus('draft');
    } finally {
      savingRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey, subjectId]);

  // Save local draft immediately, then schedule cloud sync after idle time.
  useEffect(() => {
    const signature = JSON.stringify({ title: title.trim() || t('notes.untitled'), content, id: noteId });
    const hasContent = Boolean(title.trim() || content.trim());
    persistLocal(title, content);
    if (!hasContent || signature === lastSavedRef.current) {
      if (status === 'saved' && !hasContent) setStatus('idle');
      return undefined;
    }
    setStatus('draft');
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      saveNow();
    }, 2600);
    return () => clearTimeout(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, persistLocal]);

  // Flush on unmount (e.g. switching notes) so nothing is lost.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimeout(timerRef.current);
      if (stateRef.current.title.trim() || stateRef.current.content.trim()) {
        saveNow();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusMeta = useMemo(() => {
    if (status === 'saving') return { icon: Loader2, label: t('notes.saving'), spin: true };
    if (status === 'saved') return { icon: Check, label: t('notes.saved') };
    if (status === 'draft') return { icon: CloudOff, label: t('notes.draft') };
    return { icon: Check, label: t('common.saved') };
  }, [status, t]);
  const StatusIcon = statusMeta.icon;
  const words = content.trim() ? content.trim().split(/\s+/).length : 0;

  return (
    <div className="card-mono flex min-h-[520px] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="gap-1">
            <StatusIcon className={`h-3 w-3 ${statusMeta.spin ? 'animate-spin' : ''}`} />
            {statusMeta.label}
          </Badge>
          {noteId ? <span className="text-[11px] text-muted-foreground">{formatDate(note?.updated_at || new Date(), lang, { year: false })}</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => onBridge?.([noteId], 'quiz')} disabled={!noteId} title={t('notes.makeQuiz')}>
            <Sparkles className="h-3.5 w-3.5" />{t('notes.makeQuiz')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onBridge?.([noteId], 'cards')} disabled={!noteId} title={t('notes.makeFlashcards')}>
            <Layers className="h-3.5 w-3.5" />{t('notes.makeFlashcards')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onBridge?.([noteId], 'summary')} disabled={!noteId}>
            <FileText className="h-3.5 w-3.5" />{t('notes.makeSummary')}
          </Button>
          <Button size="sm" variant="outline" onClick={saveNow} disabled={status === 'saving'}>
            {t('common.save')}
          </Button>
        </div>
      </div>

      <div className="flex flex-1 flex-col px-4 py-4 sm:px-6">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveNow}
          placeholder={t('notes.titlePlaceholder')}
          aria-label={t('common.title')}
          className="h-auto border-0 bg-transparent px-0 py-1 text-2xl font-bold tracking-tight shadow-none focus-visible:border-transparent focus-visible:ring-0"
        />
        <Textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onBlur={saveNow}
          placeholder={t('notes.editorPlaceholder')}
          aria-label={t('notes.content')}
          className="mt-3 min-h-[360px] flex-1 resize-none border-0 bg-transparent px-0 py-1 font-mono text-[13.5px] leading-7 shadow-none focus-visible:border-transparent focus-visible:ring-0"
          dir="auto"
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-2.5 text-[11px] text-muted-foreground sm:px-6">
        <span>{t('files.charsCount', { n: content.length })}</span>
        <span>{words} {t('common.words')}</span>
        <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3" />{readingTime(content)} {t('common.min')}</span>
        <span className="ms-auto hidden sm:inline">{t('notes.autoSaved')}</span>
      </div>
    </div>
  );
}
