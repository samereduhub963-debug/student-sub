import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Mic, Square, Pause, Play, Sparkles, Loader2, FileText, Plus, AudioLines, Keyboard, Save, RotateCcw, Clock3, Volume2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Spinner } from '@/components/ui/feedback';
import { Switch } from '@/components/ui/radix';
import { Markdown } from '@/components/Markdown';
import { useCreateNote, useProfile, useUpdateNote } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { AudioRecorder, blobToBase64, createDictation, getSpeechRecognition, isRecordingSupported } from '@/lib/media';
import { MAX_AUDIO_SECONDS } from '@/lib/constants';
import { runAi } from '@/services/ai';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { formatClock, formatDate, uid, cn } from '@/lib/utils';

const WAVE_BARS = Array.from({ length: 26 });

export default function VoicePanel({ subjectId, selectedNote, onCreated, onNew }) {
  if (selectedNote) return <VoiceDetail subjectId={subjectId} note={selectedNote} onNew={onNew} />;
  return <VoiceRecorder subjectId={subjectId} onCreated={onCreated} />;
}

function VoiceRecorder({ subjectId, onCreated }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { profile } = useProfile();
  const createNote = useCreateNote();
  const [phase, setPhase] = useState('idle'); // idle | recording | paused | review | saving
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState(null);
  const [keepOnly, setKeepOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cooling, startCooldown] = useCooldown(3500);
  const recorderRef = useRef(null);
  const timerRef = useRef(null);
  const clipRef = useRef(null);
  const stopRef = useRef(null);
  const abortRef = useRef(null);
  const dictRef = useRef(null);
  const dictTextRef = useRef('');
  const [dictOn, setDictOn] = useState(false);
  const [dictText, setDictText] = useState('');
  const [dictFinal, setDictFinal] = useState('');
  const [dictInterim, setDictInterim] = useState('');
  const supported = isRecordingSupported();
  const speechSupported = Boolean(getSpeechRecognition());

  const clearTimer = () => {
    clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const stopRecording = useCallback(async () => {
    const rec = recorderRef.current;
    if (!rec) return;
    clearTimer();
    try {
      const result = await rec.stop();
      recorderRef.current = null;
      if (result.durationSec < 1 || result.blob.size < 800) {
        setPhase('idle');
        setElapsed(0);
        notify.warning(t('notes.tooShort'));
        return;
      }
      if (clipRef.current?.url) URL.revokeObjectURL(clipRef.current.url);
      const next = { ...result, url: URL.createObjectURL(result.blob) };
      clipRef.current = next;
      setClip(next);
      setElapsed(result.durationSec);
      setPhase('review');
    } catch (error) {
      recorderRef.current = null;
      setPhase('idle');
      notify.error(error);
    }
  }, [t]);
  stopRef.current = stopRecording;

  const startRecording = async () => {
    if (!supported) {
      notify.error(new AppError('unsupportedFile'));
      return;
    }
    try {
      const rec = new AudioRecorder();
      await rec.start();
      recorderRef.current = rec;
      setElapsed(0);
      setPhase('recording');
      clearTimer();
      timerRef.current = setInterval(() => {
        const sec = rec.elapsedSeconds();
        setElapsed(sec);
        if (sec >= MAX_AUDIO_SECONDS) stopRef.current?.();
      }, 300);
    } catch (error) {
      notify.error(error);
    }
  };

  const pause = () => {
    recorderRef.current?.pause();
    setPhase('paused');
  };
  const resume = () => {
    recorderRef.current?.resume();
    setPhase('recording');
  };
  const discardClip = () => {
    if (clipRef.current?.url) URL.revokeObjectURL(clipRef.current.url);
    clipRef.current = null;
    setClip(null);
    setElapsed(0);
    setPhase('idle');
  };

  useEffect(() => {
    return () => {
      clearTimer();
      abortRef.current?.abort();
      dictRef.current?.abort?.();
      recorderRef.current?.cancel();
      if (clipRef.current?.url) URL.revokeObjectURL(clipRef.current.url);
    };
  }, []);

  const saveClip = async (withTranscript) => {
    if (!clip) return;
    setBusy(true);
    setPhase('saving');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let transcript = '';
      let summary = '';
      if (withTranscript) {
        const base64 = await blobToBase64(clip.blob);
        const result = await runAi(
          'transcribe_or_ocr',
          { kind: 'audio', audio_base64: base64, mime_type: clip.mimeType, duration_sec: clip.durationSec },
          { signal: controller.signal, language: lang },
        );
        if (result.fallbackTriggered) notify.fallback(result.modelUsed);
        transcript = String(result.data?.transcript || result.data?.text || '').trim();
        summary = String(result.data?.summary || '').trim();
        if (!transcript) throw new AppError('emptyFile');
      }
      const noteId = uid('note');
      let storagePath = null;
      let size = 0;
      if (!keepOnly) {
        const ext = clip.mimeType.includes('mp4') ? 'm4a' : clip.mimeType.includes('aac') ? 'aac' : 'webm';
        storagePath = `${profile?.id || 'user'}/audio/${noteId}.${ext}`;
        await apiUpload(storagePath, clip.blob, clip.mimeType);
        size = clip.blob.size;
      }
      const created = await createNote.mutateAsync({
        id: noteId,
        subject_id: subjectId,
        type: 'voice',
        title: `${t('notes.voiceUntitled')} · ${formatDate(new Date(), lang, { year: false })}`,
        content: '',
        transcript,
        summary,
        storage_path: storagePath,
        mime_type: clip.mimeType,
        size_bytes: size,
      });
      if (withTranscript) {
        notify.success(t('notes.transcriptAdded'));
        if (keepOnly) notify.info(t('notes.discardAudioDone'), { toastId: 'discard-audio' });
      } else {
        notify.success(t('notes.savedToast'));
      }
      startCooldown();
      discardClip();
      onCreated?.(created);
    } catch (error) {
      setPhase('review');
      notify.error(error);
      if (withTranscript) startCooldown();
    } finally {
      setBusy(false);
    }
  };

  /* ------- dictation (free Web Speech API) ------- */
  const startDictation = () => {
    if (!speechSupported) {
      notify.warning(t('notes.dictationUnsupported'));
      return;
    }
    try {
      dictTextRef.current = '';
      setDictFinal('');
      setDictInterim('');
      setDictText('');
      const ctrl = createDictation({
        lang,
        onUpdate: ({ finalText, interimText }) => {
          setDictFinal(finalText);
          setDictInterim(interimText);
          const combined = `${finalText} ${interimText}`.trim();
          dictTextRef.current = combined;
          setDictText(combined);
        },
        onError: (err) => {
          notify.warning(t('errors.micDenied'));
          setDictOn(false);
          if (err) console.warn('[dictation]', err);
        },
        onEnd: (text) => {
          setDictOn(false);
          const combined = (text || dictTextRef.current || '').trim();
          dictTextRef.current = combined;
          setDictText(combined);
          setDictInterim('');
        },
      });
      dictRef.current = ctrl;
      setDictOn(true);
    } catch (error) {
      notify.error(error);
    }
  };
  const stopDictation = () => {
    dictRef.current?.stop?.();
    setDictOn(false);
  };
  const saveDictation = async () => {
    const text = (dictTextRef.current || dictText || '').trim();
    if (!text) return;
    setBusy(true);
    try {
      const created = await createNote.mutateAsync({
        id: uid('note'),
        subject_id: subjectId,
        type: 'voice',
        title: `${t('notes.dictation')} · ${formatDate(new Date(), lang, { year: false })}`,
        content: '',
        transcript: text,
        summary: '',
        storage_path: null,
        mime_type: null,
        size_bytes: 0,
      });
      notify.success(t('notes.savedToast'));
      dictTextRef.current = '';
      setDictText('');
      setDictFinal('');
      setDictInterim('');
      onCreated?.(created);
    } catch {
      /* handled */
    } finally {
      setBusy(false);
    }
  };

  const recording = phase === 'recording' || phase === 'paused';
  const elapsedRef = formatClock(elapsed);

  return (
    <div className="space-y-4">
      <div className="card-mono p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Mic className="h-4 w-4" strokeWidth={1.9} />{t('notes.voiceTitle')}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('notes.keepTranscriptHint')}</p>
          </div>
          <Badge variant="outline" className="shrink-0 gap-1"><Clock3 className="h-3 w-3" />{t('notes.maxDuration', { n: MAX_AUDIO_SECONDS / 60 })}</Badge>
        </div>

        {!supported ? (
          <div className="mt-4 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('notes.recorderUnsupported')}</div>
        ) : recording ? (
          <div className="mt-6 flex flex-col items-center rounded-xl border-2 border-foreground px-4 py-6">
            <div className="flex h-14 items-end gap-[3px]" aria-hidden="true">
              {WAVE_BARS.map((_, i) => (
                <span
                  key={i}
                  className={cn('wave-bar w-[3px] rounded-full bg-foreground', phase === 'paused' && '!animate-none opacity-30')}
                  style={{ height: `${16 + ((i * 7) % 34)}px`, animationDelay: `${(i % 9) * 0.07}s`, animationDuration: `${0.62 + (i % 5) * 0.08}s` }}
                />
              ))}
            </div>
            <p className="mt-4 font-mono text-2xl font-semibold tabular-nums">{elapsedRef}</p>
            <p className="mt-1 text-xs text-muted-foreground">{phase === 'paused' ? t('notes.paused') : t('notes.recording')}</p>
            <div className="mt-5 flex items-center gap-2">
              {phase === 'recording' ? (
                <Button variant="outline" size="icon" onClick={pause} aria-label={t('notes.pause')} title={t('notes.pause')}><Pause className="h-4 w-4" /></Button>
              ) : (
                <Button variant="outline" size="icon" onClick={resume} aria-label={t('notes.resume')} title={t('notes.resume')}><Play className="h-4 w-4" /></Button>
              )}
              <Button onClick={stopRecording} className="px-6">
                <Square className="h-4 w-4" />
                {t('notes.stop')}
              </Button>
            </div>
          </div>
        ) : clip ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border p-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Volume2 className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t('notes.recordedClip', { defaultValue: 'Recorded clip' })}</p>
                  <p className="text-xs text-muted-foreground">{formatClock(clip.durationSec)} · {Math.round(clip.blob.size / 1024)} KB</p>
                </div>
                <Button variant="ghost" size="iconSm" onClick={discardClip} aria-label={t('common.remove')} title={t('common.remove')} disabled={busy}>
                  <RotateCcw className="h-4 w-4" />
                </Button>
              </div>
              <audio controls src={clip.url} className="mt-3 h-10 w-full" preload="metadata" />
            </div>

            <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3.5">
              <Switch id="keep-transcript" checked={keepOnly} onCheckedChange={setKeepOnly} disabled={busy} />
              <label htmlFor="keep-transcript" className="cursor-pointer">
                <span className="block text-sm font-medium">{t('notes.keepTranscriptOnly')}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t('notes.keepTranscriptHint')}</span>
              </label>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="flex-1" onClick={() => saveClip(true)} disabled={busy || cooling || phase === 'saving'}>
                {busy ? <Spinner /> : <Sparkles className="h-4 w-4" />}
                {busy ? t('notes.transcribing') : t('notes.transcribe')}
              </Button>
              {!keepOnly ? (
                <Button variant="outline" onClick={() => saveClip(false)} disabled={busy || cooling}>
                  <Save className="h-4 w-4" />
                  {t('notes.saveAudioOnly', { defaultValue: 'Save audio only' })}
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-5 flex flex-col items-center rounded-xl border border-dashed px-4 py-7 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-full border-2 border-foreground"><Mic className="h-5 w-5" strokeWidth={1.9} /></span>
            <p className="mt-3 text-sm font-semibold">{t('notes.record')}</p>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{t('notes.keepTranscriptHint')}</p>
            <Button size="lg" className="mt-4" onClick={startRecording}>
              <Mic className="h-4 w-4" />
              {t('notes.record')}
            </Button>
          </div>
        )}
      </div>

      <div className="card-mono p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Keyboard className="h-4 w-4" strokeWidth={1.9} />{t('notes.dictation')}</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{speechSupported ? t('notes.dictationHint') : t('notes.dictationUnsupported')}</p>
          </div>
          {dictOn ? (
            <Button variant="destructive" size="sm" onClick={stopDictation}><Square className="h-3.5 w-3.5" />{t('notes.stopDictation')}</Button>
          ) : (
            <Button variant="outline" size="sm" onClick={startDictation} disabled={!speechSupported || busy || recording}><AudioLines className="h-3.5 w-3.5" />{t('notes.startDictation')}</Button>
          )}
        </div>
        {(dictText || dictOn) ? (
          <>
            <div className="mt-3 min-h-[96px] rounded-lg border bg-muted/30 p-3 text-sm leading-7" dir="auto">
              {dictFinal ? <span>{dictFinal} </span> : null}
              {dictInterim ? <span className="text-muted-foreground">{dictInterim}</span> : null}
              {!dictText && dictOn ? <span className="text-muted-foreground">…</span> : null}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={saveDictation} disabled={!dictText.trim() || busy || dictOn}>
                {busy ? <Spinner /> : <Save className="h-3.5 w-3.5" />}
                {t('notes.saveTranscriptOnly', { defaultValue: 'Save transcript as voice note' })}
              </Button>
              {dictOn ? <span className="text-xs text-muted-foreground">{t('notes.recording')}…</span> : null}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function VoiceDetail({ subjectId, note, onNew }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const updateNote = useUpdateNote();
  const [audioUrl, setAudioUrl] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [cooling, startCooldown] = useCooldown(3000);
  const abortRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setAudioUrl('');
    if (note.storage_path) {
      apiSignedUrl(note.storage_path).then((u) => {
        if (!cancelled) setAudioUrl(u || '');
      }).catch(() => {});
    }
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [note.storage_path]);

  const summarize = async () => {
    if (!note.transcript?.trim()) return;
    setSummarizing(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await runAi('summarize_notes', { content: note.transcript, title: note.title }, { signal: ctrl.signal, language: lang });
      if (res.fallbackTriggered) notify.fallback(res.modelUsed);
      const summary = String(res.data?.summary || '').trim();
      if (!summary) throw new AppError('invalidJson');
      await updateNote.mutateAsync({ id: note.id, subjectId, summary });
      notify.success(t('notes.summaryAdded'));
      startCooldown();
    } catch (error) {
      if (error?.code !== 'cancelled') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setSummarizing(false);
    }
  };

  return (
    <div className="card-mono flex min-h-[520px] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{note.title || t('notes.voiceUntitled')}</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{formatDate(note.updated_at || note.created_at, lang)}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {note.storage_path ? <Badge variant="secondary" className="gap-1"><Headphones className="h-3 w-3" />{t('notes.audioNote')}</Badge> : <Badge variant="outline">{t('notes.transcriptOnlyNote')}</Badge>}
          <Button size="sm" variant="outline" onClick={onNew}><Plus className="h-3.5 w-3.5" />{t('notes.record')}</Button>
        </div>
      </div>

      <div className="flex-1 space-y-5 p-4 sm:p-5">
        {note.storage_path ? (
          audioUrl ? (
            <audio controls src={audioUrl} className="h-10 w-full" preload="metadata" />
          ) : (
            <div className="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />{t('common.loading')}</div>
          )
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
            <AudioLines className="h-4 w-4" />
            {t('notes.discardAudioDone')}
          </div>
        )}

        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('notes.transcript')}</h4>
            {note.transcript ? (
              <Button size="sm" variant="ghost" onClick={summarize} disabled={summarizing || cooling || updateNote.isPending}>
                {summarizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                {summarizing ? t('notes.summarizing') : note.summary ? t('notes.generateSummary') : t('notes.generateSummary')}
              </Button>
            ) : null}
          </div>
          {note.transcript ? (
            <p className="whitespace-pre-wrap text-sm leading-7" dir="auto">{note.transcript}</p>
          ) : (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('notes.noTranscript')}</p>
          )}
        </section>

        <section>
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('notes.summary')}</h4>
          {note.summary ? <Markdown content={note.summary} /> : <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('notes.noSummary')}</p>}
        </section>
      </div>
    </div>
  );
}

// Small wrappers keep dynamic service imports easy to mock in tests.
async function apiUpload(path, blob, mimeType) {
  const { api } = await import('@/services/api');
  return api.uploadToStorage(path, blob, mimeType);
}
async function apiSignedUrl(path) {
  const { api } = await import('@/services/api');
  return api.getSignedUrl(path);
}
