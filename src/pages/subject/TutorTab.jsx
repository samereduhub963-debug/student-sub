import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Send, Square, Loader2, BookmarkPlus, Trash2, GraduationCap, ChevronUp, Sparkles, Info, Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/form-fields';
import { Badge, Skeleton } from '@/components/ui/feedback';
import { EmptyState } from '@/components/EmptyState';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Markdown } from '@/components/Markdown';
import { useAddMessage, useCreateNote, useFiles, useMessages, useNotes, useThread, QK } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { api } from '@/services/api';
import { runAi } from '@/services/ai';
import { CHAT_PROMPTS } from '@/lib/constants';
import { notify } from '@/lib/notify';
import { truncate, todayISO, cn } from '@/lib/utils';

const VirtualList = lazy(() => import('./VirtualList'));

function buildContext({ subject, notes, files, rollingSummary }) {
  const parts = [];
  if (rollingSummary) parts.push(`[Earlier conversation summary]\n${rollingSummary}`);
  parts.push(`[Subject] ${subject.title}. ${subject.description || ''}`);
  let budget = 13000;
  const push = (label, text, max) => {
    const clean = String(text || '').trim();
    if (!clean || budget <= 200) return;
    const piece = `[${label}]\n${truncate(clean, Math.min(max, budget))}`;
    parts.push(piece);
    budget -= piece.length;
  };
  notes.forEach((n) => {
    push(`${n.type} note: ${n.title || 'Untitled'}`, [n.content, n.transcript, n.summary].filter(Boolean).join('\n\n'), 1600);
  });
  files.forEach((f) => {
    push(`file: ${f.name}`, f.extracted_text, 3800);
  });
  return parts.join('\n\n');
}

export default function TutorTab({ subjectId, subject }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const qc = useQueryClient();
  const { data: notes = [] } = useNotes(subjectId);
  const { data: files = [] } = useFiles(subjectId);
  const { data: thread, isLoading: threadLoading } = useThread(subjectId);
  const { data: messageData, isLoading: messagesLoading, hasNextPage, fetchNextPage, isFetchingNextPage } = useMessages(thread?.id);
  const addMessage = useAddMessage();
  const createNote = useCreateNote();
  const [cooling, startCooldown] = useCooldown(3500);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const abortRef = useRef(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  const allMessages = useMemo(() => {
    if (!messageData?.pages) return [];
    return [...messageData.pages].reverse().flatMap((p) => p.messages || []);
  }, [messageData]);

  const context = useMemo(
    () => buildContext({ subject, notes, files, rollingSummary: thread?.rolling_summary || '' }),
    [subject, notes, files, thread?.rolling_summary],
  );
  const sourcesCount = notes.length + files.length;

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (allMessages.length > 30) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [allMessages.length, sending, thread?.id]);

  const send = async (rawText) => {
    const text = String(rawText ?? input).trim();
    if (!text || sending || cooling || !thread) return;
    setInput('');
    setSending(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await addMessage.mutateAsync({ thread_id: thread.id, role: 'user', content: text });
      const history = allMessages.slice(-6).map((m) => ({ role: m.role, content: truncate(m.content, 700) }));
      const result = await runAi(
        'chat_tutor',
        { message: text, context, rolling_summary: thread.rolling_summary || '', subject_title: subject.title, history },
        { signal: controller.signal, language: lang },
      );
      if (result.fallbackTriggered) notify.fallback(result.modelUsed);
      const reply = String(result.data?.reply || result.data?.text || '').trim();
      if (!reply) throw new Error('Empty tutor reply');
      await addMessage.mutateAsync({ thread_id: thread.id, role: 'assistant', content: reply });
      const total = allMessages.length + 2;
      if (total > 10) {
        const prev = thread.rolling_summary ? `${thread.rolling_summary}\n` : '';
        const nextSummary = `${prev}User asked: ${truncate(text, 220)}\nTutor covered: ${truncate(reply.replace(/[#*_`>-]/g, ' '), 420)}`.slice(-1600);
        await api.updateThreadSummary(thread.id, nextSummary);
        qc.invalidateQueries({ queryKey: QK.thread(subjectId) });
      }
      startCooldown();
    } catch (error) {
      if (error?.code === 'cancelled' || error?.name === 'AbortError') {
        notify.info(t('tutor.stopped'), { toastId: 'tutor-stop', autoClose: 2000 });
      } else {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setSending(false);
    }
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  const loadOlder = async () => {
    if (!hasNextPage || isFetchingNextPage) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight || 0;
    try {
      await fetchNextPage();
      if (el && prevHeight) {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight - prevHeight;
        });
      }
    } finally {
      setLoadingOlder(false);
    }
  };

  const saveAsNote = async (msg) => {
    setSavingId(msg.id);
    try {
      const firstLine = (msg.content || '').split('\n').find((l) => l.trim()) || t('notes.untitled');
      await createNote.mutateAsync({
        subject_id: subjectId,
        type: 'written',
        title: t('tutor.savedNoteTitle', { title: truncate(firstLine.replace(/[#*_`>-]/g, ''), 48) }),
        content: msg.content || '',
      });
      notify.success(t('tutor.savedAsNote'));
    } catch {
      /* handled in hook */
    } finally {
      setSavingId(null);
    }
  };

  const clearChat = async () => {
    if (!thread) return;
    stop();
    try {
      await api.clearThread(thread.id);
      qc.invalidateQueries({ queryKey: QK.messages(thread.id) });
      qc.invalidateQueries({ queryKey: QK.thread(subjectId) });
      setConfirmClear(false);
      notify.success(t('tutor.clear'), { toastId: 'chat-cleared', autoClose: 1800 });
    } catch (error) {
      notify.error(error);
    }
  };

  const renderMessage = (m) => {
    const mine = m.role === 'user';
    return (
      <div className={cn('flex flex-col gap-1.5', mine ? 'items-end' : 'items-start')}>
        <div
          className={cn(
            'max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[80%]',
            mine ? 'rounded-ee-md bg-primary text-primary-foreground' : 'rounded-es-md border bg-muted/50 text-foreground',
          )}
        >
          {mine ? (
            <p className="whitespace-pre-wrap" dir="auto">{m.content}</p>
          ) : (
            <Markdown content={m.content} />
          )}
        </div>
        {!mine ? (
          <button
            type="button"
            onClick={() => saveAsNote(m)}
            disabled={savingId === m.id}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            {savingId === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <BookmarkPlus className="h-3 w-3" />}
            {t('tutor.saveAsNote')}
          </button>
        ) : null}
      </div>
    );
  };

  if (threadLoading) {
    return (
      <div className="card-mono p-5">
        <Skeleton className="mb-4 h-10 w-56" />
        <Skeleton className="h-[420px] w-full" />
      </div>
    );
  }

  const virtual = allMessages.length > 30;

  return (
    <div className="card-mono flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><GraduationCap className="h-4 w-4" strokeWidth={1.9} />{t('tutor.title')}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('tutor.subtitle')}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant="secondary" className="gap-1"><Info className="h-3 w-3" />{t('tutor.contextNote', { n: sourcesCount })}</Badge>
          <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)} disabled={!allMessages.length}><Trash2 className="h-3.5 w-3.5" />{t('tutor.clear')}</Button>
        </div>
      </div>

      {!sourcesCount ? (
        <div className="flex items-start gap-2 border-b bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('tutor.errorNoContext')}
        </div>
      ) : null}

      {messagesLoading && !allMessages.length ? (
        <div className="h-[420px] space-y-4 p-5">
          <Skeleton className="h-14 w-2/3" />
          <Skeleton className="ms-auto h-20 w-3/4" />
        </div>
      ) : allMessages.length ? (
        virtual ? (
          <Suspense fallback={<div className="h-[420px] p-5 text-sm text-muted-foreground">{t('common.loading')}</div>}>
            <VirtualList items={allMessages} estimateSize={150} renderItem={renderMessage} className="h-[420px] px-4 py-4 sm:px-5" />
          </Suspense>
        ) : (
          <div ref={scrollRef} className="h-[420px] space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
            {hasNextPage ? (
              <div className="flex justify-center">
                <Button variant="outline" size="sm" onClick={loadOlder} disabled={loadingOlder || isFetchingNextPage}>
                  {loadingOlder || isFetchingNextPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ChevronUp className="h-3.5 w-3.5" />}
                  {t('tutor.loadOlder')}
                </Button>
              </div>
            ) : allMessages.length > 15 ? (
              <p className="text-center text-[11px] text-muted-foreground">{t('tutor.noMore')}</p>
            ) : null}
            {allMessages.map((m) => <div key={m.id}>{renderMessage(m)}</div>)}
            {sending ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="flex gap-1 rounded-full border bg-background px-3 py-2">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-foreground" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-foreground" style={{ animationDelay: '150ms' }} />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-foreground" style={{ animationDelay: '300ms' }} />
                </span>
                {t('tutor.thinking')}
              </div>
            ) : null}
          </div>
        )
      ) : (
        <div className="flex h-[420px] items-center justify-center px-4">
          <EmptyState
            className="w-full border-0"
            icon={GraduationCap}
            title={t('tutor.emptyTitle')}
            description={t('tutor.emptyHint')}
          />
        </div>
      )}

      {virtual && hasNextPage ? (
        <div className="flex justify-center border-t px-4 py-2">
          <Button variant="ghost" size="sm" onClick={loadOlder} disabled={loadingOlder || isFetchingNextPage}>
            {loadingOlder || isFetchingNextPage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ChevronUp className="h-3.5 w-3.5" />}
            {t('tutor.loadOlder')}
          </Button>
        </div>
      ) : null}

      <div className="border-t p-3 sm:p-4">
        <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1">
          {CHAT_PROMPTS.map((p) => (
            <button
              key={p.key}
              type="button"
              disabled={sending || cooling}
              onClick={() => send(p.prompt)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3" />
              {t(`tutor.${p.key}`)}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2">
          <Textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            placeholder={t('tutor.placeholder')}
            aria-label={t('tutor.placeholder')}
            className="max-h-40 min-h-[52px] flex-1 resize-none"
            dir="auto"
          />
          {sending ? (
            <Button variant="outline" onClick={stop} className="h-[52px] shrink-0"><Square className="h-4 w-4" />{t('tutor.stop')}</Button>
          ) : (
            <Button onClick={() => send()} disabled={!input.trim() || cooling || !thread} className="h-[52px] shrink-0 px-4">
              {cooling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 rtl:rotate-180" />}
              <span className="hidden sm:inline">{t('tutor.send')}</span>
            </Button>
          )}
        </div>
        {cooling && !sending ? <p className="mt-1.5 text-[11px] text-muted-foreground">{t('ai.cooldown')}</p> : null}
      </div>

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t('tutor.clear')}
        description={t('tutor.clearConfirm')}
        confirmLabel={t('common.confirm')}
        onConfirm={clearChat}
        dangerous
      />
    </div>
  );
}
