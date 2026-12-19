import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bot, Sparkles, Send, Square, Trash2, Check, X, Loader2, FilePlus2, BookOpen, Pencil, FileText,
  CalendarDays, ListChecks, Layers, Palette, Snowflake, HardDrive,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { Input, Field } from '@/components/ui/form-fields';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/radix';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Markdown } from '@/components/Markdown';
import { useCreateNote, useSubjects } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { selectProfile } from '@/store/profileSlice';
import { selectUi, setAssistantOpen } from '@/store/uiSlice';
import { runAi } from '@/services/ai';
import { isDemoMode } from '@/services/api';
import { collectDemoWorkspace, executeAssistantAction } from '@/services/assistant';
import { parseAssistantResponse } from '@/lib/assistantActions';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { localGet, localSet, uid, truncate, cn } from '@/lib/utils';

const ACTION_ICONS = {
  create_subject: BookOpen,
  update_subject: Pencil,
  delete_subject: Trash2,
  create_note: FilePlus2,
  update_note: FileText,
  delete_note: Trash2,
  create_study_block: CalendarDays,
  reschedule_study_block: CalendarDays,
  generate_quiz: ListChecks,
  generate_flashcards: Layers,
  change_appearance: Palette,
  purchase_freeze: Snowflake,
  storage_cleanup: HardDrive,
};

function storageKeyFor(profileId) {
  return `monostudy:assistant:v1:${profileId || 'local'}`;
}

function firstLineTitle(content) {
  const line = String(content || '')
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').replace(/[*_`]/g, '').trim())
    .find(Boolean) || 'AI reply';
  return truncate(line, 80);
}

function detailLines(action, t, subjectMap) {
  const p = action.payload || {};
  const f = (key) => t(`assistant.fields.${key}`);
  const subj = (id) => subjectMap[id] || id || '-';
  const lines = [];
  const patchEntries = (patch) =>
    Object.entries(patch || {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${f(k) || k}: ${typeof v === 'boolean' ? String(v) : String(v)}`);

  switch (action.type) {
    case 'create_subject':
      lines.push(`${f('title')}: ${p.title}`);
      if (p.description) lines.push(`${f('description')}: ${truncate(p.description, 90)}`);
      if (p.exam_date) lines.push(`${f('examDate')}: ${p.exam_date}`);
      if (p.priority) lines.push(`${f('priority')}: ${p.priority}`);
      if (p.progress != null) lines.push(`${f('progress')}: ${p.progress}%`);
      break;
    case 'update_subject':
      lines.push(`${f('subject')}: ${subj(p.id)}`);
      lines.push(...patchEntries(p.patch));
      break;
    case 'delete_subject':
      lines.push(`${f('subject')}: ${subj(p.id)}`);
      break;
    case 'create_note':
      lines.push(`${f('subject')}: ${subj(p.subject_id)}`);
      if (p.title) lines.push(`${f('title')}: ${p.title}`);
      lines.push(`${f('content')}: ${(p.content || p.transcript || p.summary || '').length} ${t('common.characters')}`);
      break;
    case 'update_note':
      lines.push(`${f('note')}: ${p.id}`);
      lines.push(...patchEntries(p.patch));
      break;
    case 'delete_note':
      lines.push(`${f('note')}: ${p.id}`);
      break;
    case 'create_study_block':
      lines.push(`${f('date')}: ${p.date}`);
      lines.push(`${f('time')}: ${p.start} – ${p.end}`);
      lines.push(`${f('topic')}: ${p.topic}`);
      if (p.subject_id) lines.push(`${f('subject')}: ${subj(p.subject_id)}`);
      break;
    case 'reschedule_study_block':
      lines.push(`${f('block')}: ${p.block_id}`);
      lines.push(`${f('date')}: ${p.new_date}`);
      lines.push(`${f('time')}: ${p.new_start} – ${p.new_end}`);
      if (p.new_topic) lines.push(`${f('topic')}: ${p.new_topic}`);
      break;
    case 'generate_quiz':
      lines.push(`${f('subject')}: ${subj(p.subject_id)}`);
      if (p.title) lines.push(`${f('title')}: ${p.title}`);
      if (p.count) lines.push(`${f('count')}: ${p.count}`);
      if (p.difficulty) lines.push(`${f('difficulty')}: ${p.difficulty}`);
      if (p.mode) lines.push(`${f('mode')}: ${p.mode}`);
      break;
    case 'generate_flashcards':
      lines.push(`${f('subject')}: ${subj(p.subject_id)}`);
      if (p.title) lines.push(`${f('title')}: ${p.title}`);
      if (p.count) lines.push(`${f('count')}: ${p.count}`);
      break;
    case 'change_appearance':
      if (p.palette) lines.push(`${f('palette')}: ${t(`settings.palette${p.palette[0].toUpperCase()}${p.palette.slice(1)}`)}`);
      if (p.color_mode) lines.push(`${f('colorMode')}: ${t(`common.${p.color_mode}`)}`);
      if (p.language) lines.push(`${f('language')}: ${t(`common.${p.language === 'ar' ? 'arabic' : 'english'}`)}`);
      break;
    case 'purchase_freeze':
      lines.push(`${f('cost')}: 150 XP`);
      break;
    case 'storage_cleanup':
      lines.push(`${f('scope')}: ${p.scope}`);
      break;
    default:
      break;
  }
  return lines;
}

function ActionCard({ action, messageId, actingId, onConfirm, onCancel, t, subjectMap }) {
  const Icon = ACTION_ICONS[action.type] || Sparkles;
  const details = detailLines(action, t, subjectMap);
  const pending = action.status === 'pending';
  const done = action.status === 'done';
  const cancelled = action.status === 'cancelled';
  const failed = action.status === 'error';
  return (
    <div className={cn(
      'mt-3 rounded-xl border-2 p-3',
      pending ? 'border-foreground bg-background' : 'border-border bg-background/70',
      (cancelled || failed) && 'opacity-75',
    )}>
      <div className="flex items-start gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border bg-muted/50">
          <Icon className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('assistant.actionPreview')}</p>
          <p className="mt-0.5 text-xs font-semibold leading-snug">{t(`assistant.actions.${action.type}`)}</p>
          {action.summary ? <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground" dir="auto">{action.summary}</p> : null}
        </div>
        {done ? <Badge variant="strong" className="gap-1"><Check className="h-3 w-3" />{t('assistant.statusDone')}</Badge> : null}
        {cancelled ? <Badge variant="outline">{t('assistant.statusCancelled')}</Badge> : null}
        {failed ? <Badge variant="outline">{t('assistant.statusError')}</Badge> : null}
      </div>

      {details.length ? (
        <ul className="mt-2.5 space-y-1 rounded-lg border bg-muted/30 px-3 py-2 text-[11px] leading-relaxed">
          {details.map((line, i) => <li key={i} className="break-words" dir="auto">{line}</li>)}
        </ul>
      ) : null}

      {pending ? (
        <div className="mt-3 flex flex-col-reverse gap-2 min-[380px]:flex-row min-[380px]:justify-end">
          <Button variant="outline" size="sm" onClick={() => onCancel(messageId, action.id)} disabled={actingId === action.id}>
            <X className="h-3.5 w-3.5" />{t('assistant.cancel')}
          </Button>
          <Button size="sm" onClick={() => onConfirm(messageId, action)} disabled={Boolean(actingId)}>
            {actingId === action.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {t('assistant.confirm')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function AssistantLayer() {
  const { t, i18n } = useTranslation();
  const dispatch = useDispatch();
  const qc = useQueryClient();
  const ui = useSelector(selectUi);
  const profile = useSelector(selectProfile);
  const { data: subjects = [] } = useSubjects();
  const createNote = useCreateNote();
  const open = Boolean(ui.assistantOpen);

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooling, startCooldown] = useCooldown(2500);
  const [actingId, setActingId] = useState(null);
  const [saveTarget, setSaveTarget] = useState(null);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveSubject, setSaveSubject] = useState('');
  const [clearOpen, setClearOpen] = useState(false);
  const abortRef = useRef(null);
  const listRef = useRef(null);
  const textareaRef = useRef(null);
  const storageKey = storageKeyFor(profile?.id);

  const subjectMap = useMemo(() => Object.fromEntries(subjects.map((s) => [s.id, s.title])), [subjects]);

  // Load persisted local chat for the active user.
  useEffect(() => {
    abortRef.current?.abort();
    const saved = localGet(storageKey, []);
    setMessages(Array.isArray(saved) ? saved.filter((m) => m && (m.role === 'user' || m.role === 'assistant')).slice(-60) : []);
    setInput('');
    setLoading(false);
  }, [storageKey]);

  // Save chat locally whenever it changes.
  useEffect(() => {
    try {
      if (messages.length) localSet(storageKey, messages.slice(-60));
      else window.localStorage.removeItem(storageKey);
    } catch {
      /* storage may be unavailable in private mode */
    }
  }, [messages, storageKey]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) abortRef.current?.abort();
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const updateActionStatus = (messageId, actionId, status) => {
    setMessages((prev) => prev.map((m) => {
      if (m.id !== messageId) return m;
      return {
        ...m,
        actions: (m.actions || []).map((a) => (a.id === actionId ? { ...a, status } : a)),
      };
    }));
  };

  const sendMessage = async (rawText) => {
    const text = String(rawText ?? input).trim();
    if (!text || loading || cooling) return;
    if (!navigator.onLine) {
      notify.error(new AppError('offline'));
      return;
    }
    const history = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-12)
      .map((m) => ({ role: m.role, content: String(m.content || '').slice(0, 2000) }));
    const userMessage = { id: uid('amsg'), role: 'user', content: text, createdAt: new Date().toISOString() };
    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setLoading(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const payload = { message: text, history };
      if (isDemoMode()) payload.workspace = await collectDemoWorkspace();
      const res = await runAi('assistant_chat', payload, { signal: ctrl.signal, language: i18n.language });
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const parsed = parseAssistantResponse(res.data);
      const actions = parsed.actions.map((action, i) => ({ ...action, id: `act_${Date.now()}_${i}`, status: 'pending' }));
      setMessages((prev) => [...prev, {
        id: uid('amsg'),
        role: 'assistant',
        content: parsed.reply,
        actions,
        createdAt: new Date().toISOString(),
      }]);
    } catch (error) {
      if (error?.code !== 'cancelled' && error?.name !== 'AbortError') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setLoading(false);
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setLoading(false);
  };

  const confirmAction = async (messageId, action) => {
    if (actingId) return;
    setActingId(action.id);
    try {
      await executeAssistantAction({ type: action.type, payload: action.payload }, { dispatch, qc, i18n });
      updateActionStatus(messageId, action.id, 'done');
    } catch (error) {
      if (error?.code !== 'cancelled') notify.error(error);
      updateActionStatus(messageId, action.id, 'error');
    } finally {
      setActingId(null);
    }
  };

  const cancelAction = (messageId, actionId) => {
    updateActionStatus(messageId, actionId, 'cancelled');
    notify.info(t('assistant.actionCancelledToast'), { toastId: 'assistant-cancel' });
  };

  const clearChat = () => {
    stop();
    setMessages([]);
    setClearOpen(false);
    setActingId(null);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
    notify.info(t('assistant.cleared'), { toastId: 'assistant-cleared' });
  };

  const openSaveNote = (message) => {
    const active = subjects.filter((s) => !s.archived);
    setSaveTarget(message);
    setSaveTitle(firstLineTitle(message.content));
    setSaveSubject(active[0]?.id || subjects[0]?.id || '');
  };

  const saveAsNote = async () => {
    if (!saveTarget || !saveSubject || createNote.isPending) return;
    try {
      await createNote.mutateAsync({
        subject_id: saveSubject,
        type: 'written',
        title: saveTitle.trim() || firstLineTitle(saveTarget.content),
        content: saveTarget.content,
        transcript: '',
        summary: '',
        storage_path: null,
        mime_type: null,
        size_bytes: 0,
      });
      notify.success(t('assistant.savedNote'));
      setSaveTarget(null);
    } catch {
      /* handled by the mutation hook */
    }
  };

  const suggestions = ['suggestion1', 'suggestion2', 'suggestion3', 'suggestion4'];

  return (
    <>
      <button
        type="button"
        onClick={() => dispatch(setAssistantOpen(true))}
        aria-label={t('assistant.fab')}
        title={`${t('assistant.fab')} (Ctrl/⌘ K)`}
        className="no-print fixed bottom-[76px] end-4 z-40 inline-flex h-12 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-lg transition-transform hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95 md:bottom-6 md:end-6"
      >
        <Bot className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
        {t('assistant.fab')}
      </button>

      <Dialog open={open} onOpenChange={(next) => dispatch(setAssistantOpen(next))}>
        <DialogContent
          hideClose
          className="inset-y-0 end-0 left-auto top-0 flex h-dvh max-h-dvh w-full max-w-md translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-s p-0 shadow-2xl sm:rounded-s-2xl"
        >
          <DialogHeader className="shrink-0 space-y-0 border-b px-4 py-3 pe-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <DialogTitle className="flex items-center gap-2 text-sm">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-primary-foreground">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  {t('assistant.title')}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[11px] leading-relaxed">{t('assistant.subtitle')}</DialogDescription>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="iconSm"
                  onClick={() => setClearOpen(true)}
                  disabled={!messages.length}
                  aria-label={t('assistant.clear')}
                  title={t('assistant.clear')}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="iconSm"
                  onClick={() => dispatch(setAssistantOpen(false))}
                  aria-label={t('assistant.close')}
                  title={t('assistant.close')}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <p className="mt-1.5 rounded-md border bg-muted/40 px-2 py-1 text-[10px] leading-relaxed text-muted-foreground">
              {t('assistant.trustHint')}
            </p>
          </DialogHeader>

          <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
            {!messages.length ? (
              <div className="space-y-3">
                <div className="rounded-2xl border bg-muted/30 p-4">
                  <p className="text-sm font-semibold">{t('assistant.welcomeTitle')}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('assistant.welcomeBody')}</p>
                </div>
                <div className="grid gap-2">
                  {suggestions.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => sendMessage(t(`assistant.${key}`))}
                      disabled={loading || cooling}
                      className="rounded-xl border bg-background px-3 py-2.5 text-start text-xs font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {t(`assistant.${key}`)}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((m) => (
              m.role === 'user' ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-ee-sm bg-primary px-3.5 py-2.5 text-sm leading-relaxed text-primary-foreground" dir="auto">
                    {m.content}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="space-y-1.5">
                  <div className="max-w-[96%] rounded-2xl rounded-es-sm border bg-muted/35 px-3.5 py-3 text-sm">
                    <Markdown content={m.content} className="prose-sm text-[13px] leading-relaxed" />
                    {(m.actions || []).map((action) => (
                      <ActionCard
                        key={action.id}
                        action={action}
                        messageId={m.id}
                        actingId={actingId}
                        onConfirm={confirmAction}
                        onCancel={cancelAction}
                        t={t}
                        subjectMap={subjectMap}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openSaveNote(m)} className="h-7 px-2 text-[11px]">
                      <FilePlus2 className="h-3.5 w-3.5" />{t('assistant.saveNote')}
                    </Button>
                  </div>
                </div>
              )
            ))}

            {loading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />{t('assistant.sending')}
              </div>
            ) : null}
          </div>

          <div className="shrink-0 border-t bg-background p-3">
            <div className="flex items-end gap-2">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                rows={2}
                dir="auto"
                maxLength={4000}
                placeholder={t('assistant.placeholder')}
                aria-label={t('assistant.placeholder')}
                disabled={loading}
                className="min-h-[44px] max-h-32 flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-sm leading-relaxed placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              />
              {loading ? (
                <Button variant="outline" size="icon" onClick={stop} aria-label={t('assistant.stop')} title={t('assistant.stop')}>
                  <Square className="h-3.5 w-3.5" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() || cooling}
                  aria-label={t('assistant.send')}
                  title={t('assistant.send')}
                >
                  <Send className="h-4 w-4 rtl:-scale-x-100" />
                </Button>
              )}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">{t('assistant.composerHint')}</p>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(saveTarget)} onOpenChange={(next) => { if (!next) setSaveTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('assistant.saveNoteTitle')}</DialogTitle>
            <DialogDescription>{t('assistant.saveNoteHint')}</DialogDescription>
          </DialogHeader>
          {subjects.length ? (
            <div className="space-y-3">
              <Field label={t('assistant.saveNoteSubject')} htmlFor="assistant-save-subject">
                <select
                  id="assistant-save-subject"
                  value={saveSubject}
                  onChange={(e) => setSaveSubject(e.target.value)}
                  disabled={createNote.isPending}
                  className="h-10 w-full rounded-lg border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.title}{s.archived ? ` (${t('subjects.archived')})` : ''}</option>
                  ))}
                </select>
              </Field>
              <Field label={t('assistant.saveNoteTitleLabel')} htmlFor="assistant-save-title">
                <Input
                  id="assistant-save-title"
                  value={saveTitle}
                  onChange={(e) => setSaveTitle(e.target.value)}
                  maxLength={140}
                  disabled={createNote.isPending}
                />
              </Field>
            </div>
          ) : (
            <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">{t('assistant.noSubjects')}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveTarget(null)} disabled={createNote.isPending}>{t('assistant.cancel')}</Button>
            <Button onClick={saveAsNote} disabled={!subjects.length || !saveSubject || createNote.isPending}>
              {createNote.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}
              {t('assistant.saveNoteSave')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title={t('assistant.clear')}
        description={t('assistant.clearConfirm')}
        confirmLabel={t('assistant.clear')}
        onConfirm={clearChat}
        dangerous
      />
    </>
  );
}

export default AssistantLayer;
