import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Camera, ImagePlus, ScanText, Sparkles, Loader2, Save, X, Plus, ZoomIn, ZoomOut, Maximize2, ImageIcon, FileText,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Textarea, Field } from '@/components/ui/form-fields';
import { Badge } from '@/components/ui/feedback';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/radix';
import { SignedImage } from '@/components/SignedImage';
import { Markdown } from '@/components/Markdown';
import { UploadPromptDialog } from '@/components/UploadPromptDialog';
import { useCreateNote, useProfile, useUpdateNote } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import { compressImage, blobToBase64, isSupportedImageFile, IMAGE_ACCEPT } from '@/lib/media';
import { api } from '@/services/api';
import { runAi } from '@/services/ai';
import { notify } from '@/lib/notify';
import { AppError } from '@/lib/errors';
import { formatDate, uid, clamp, cn } from '@/lib/utils';

export default function ImagePanel({ subjectId, selectedNote, onCreated, onNew }) {
  if (selectedNote) return <ImageDetail subjectId={subjectId} note={selectedNote} onNew={onNew} />;
  return <ImageUploader subjectId={subjectId} onCreated={onCreated} />;
}

function ImageUploader({ subjectId, onCreated }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { profile } = useProfile();
  const createNote = useCreateNote();
  const [fileInfo, setFileInfo] = useState(null);
  const [caption, setCaption] = useState('');
  const [extracted, setExtracted] = useState('');
  const [busyAction, setBusyAction] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [cooling, startCooldown] = useCooldown(3500);
  const filesRef = useRef(null);
  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const fileInfoRef = useRef(null);
  const abortRef = useRef(null);
  const cooldownRef = useRef(null);
  const pickContextRef = useRef({ source: null });
  fileInfoRef.current = fileInfo;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      clearTimeout(cooldownRef.current);
      if (fileInfoRef.current?.url) URL.revokeObjectURL(fileInfoRef.current.url);
    };
  }, []);

  const promptFromButton = (source) => {
    if (busyAction) return;
    pickContextRef.current = { source };
    setPrompt({ file: null, initialSource: source, initialType: null });
  };

  const onPickRequest = (source) => {
    pickContextRef.current = { source };
    const ref = source === 'camera' ? cameraRef : source === 'gallery' ? galleryRef : filesRef;
    ref.current?.click();
  };

  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      notify.error(new AppError('unsupportedImage'));
      return;
    }
    setPrompt((prev) => (prev ? { ...prev, file } : { file, initialSource: pickContextRef.current?.source || 'files', initialType: null }));
  };

  const requestOcr = async (blob, mime) => {
    const base64 = await blobToBase64(blob);
    const result = await runAi(
      'transcribe_or_ocr',
      { kind: 'image', image_base64: base64, mime_type: mime, mode: 'ocr' },
      { language: lang },
    );
    if (result.fallbackTriggered) notify.fallback(result.modelUsed);
    const text = String(result.data?.text || '').trim();
    if (!text) throw new AppError('emptyFile');
    return text;
  };

  const confirmPick = async ({ keepRaw }) => {
    const file = prompt?.file;
    if (!file || busyAction) return;
    setPrompt(null);
    setBusyAction('compress');
    try {
      const result = await compressImage(file);
      if (fileInfoRef.current?.url) URL.revokeObjectURL(fileInfoRef.current.url);
      const info = { blob: result.blob, url: URL.createObjectURL(result.blob), width: result.width, height: result.height, originalName: file.name, keepRaw };
      fileInfoRef.current = info;
      setFileInfo(info);
      setExtracted('');
      setCaption('');
      if (!keepRaw) {
        setBusyAction('ocr');
        try {
          const text = await requestOcr(result.blob, 'image/webp');
          setExtracted(text);
          notify.success(t('notes.ocrDone'));
        } catch (error) {
          if (error?.code !== 'cancelled') notify.error(error);
        } finally {
          startCooldown();
        }
      } else {
        notify.info(t('files.imageCompressed'), { toastId: 'img-compressed', autoClose: 2500 });
      }
    } catch (error) {
      notify.error(error);
    } finally {
      setBusyAction(null);
    }
  };

  const clear = () => {
    if (fileInfo?.url) URL.revokeObjectURL(fileInfo.url);
    setFileInfo(null);
    setExtracted('');
    setCaption('');
  };

  const runImageAi = async (mode) => {
    if (!fileInfo || busyAction) return;
    setBusyAction(mode);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const base64 = await blobToBase64(fileInfo.blob);
      const result = await runAi(
        'transcribe_or_ocr',
        { kind: 'image', image_base64: base64, mime_type: fileInfo.blob.type || 'image/webp', mode, caption: caption.trim() },
        { signal: ctrl.signal, language: lang },
      );
      if (result.fallbackTriggered) notify.fallback(result.modelUsed);
      const text = String(result.data?.text || result.data?.explanation || '').trim();
      if (!text) throw new AppError('invalidJson');
      setExtracted(text);
      notify.success(t('notes.ocrDone'));
      startCooldown();
    } catch (error) {
      if (error?.code !== 'cancelled') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setBusyAction(null);
    }
  };

  const save = async () => {
    if (!fileInfo || busyAction) return;
    const keepRaw = fileInfo.keepRaw !== false;
    const contentText = extracted.trim() || caption.trim();
    if (!keepRaw && !contentText) {
      notify.warning(t('notes.imageContentRequired'));
      return;
    }
    setBusyAction('save');
    let uploadedPath = null;
    try {
      const noteId = uid('note');
      let path = null;
      if (keepRaw) {
        path = `${profile?.id || 'user'}/images/${noteId}.webp`;
        await api.uploadToStorage(path, fileInfo.blob, 'image/webp');
        uploadedPath = path;
      }
      const created = await createNote.mutateAsync({
        id: noteId,
        subject_id: subjectId,
        type: 'image',
        title: caption.trim() || `${t('notes.imageUntitled')} · ${formatDate(new Date(), lang, { year: false })}`,
        content: contentText,
        transcript: '',
        summary: '',
        storage_path: path,
        mime_type: keepRaw ? 'image/webp' : null,
        size_bytes: keepRaw ? fileInfo.blob.size : 0,
      });
      notify.success(keepRaw ? t('notes.imageAdded') : t('notes.textOnlySaved'));
      if (fileInfo.url) URL.revokeObjectURL(fileInfo.url);
      fileInfoRef.current = null;
      onCreated?.(created);
    } catch (error) {
      if (uploadedPath) api.removeFromStorage([uploadedPath]).catch(() => {});
      if (error?.code === 'storageCap' || error?.code === 'fileTooLarge' || error?.code === 'authExpired' || error?.code === 'unknown') {
        // The mutation hook already reports DB errors; report storage errors that happen before insert.
        if (!createNote.isError) notify.error(error);
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="card-mono flex min-h-[520px] flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold"><ImagePlus className="h-4 w-4" strokeWidth={1.9} />{t('notes.imageUpload')}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('notes.keepTranscriptHint')}</p>
        </div>
        {fileInfo ? <Badge variant="secondary">{fileInfo.width} × {fileInfo.height}</Badge> : null}
      </div>

      <input ref={filesRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={pick} aria-label={t('upload.sourceFiles')} />
      <input ref={galleryRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={pick} aria-label={t('notes.chooseImage')} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} aria-label={t('notes.takePhoto')} />

      {!fileInfo ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <div className="mono-grid mb-4 grid h-24 w-24 place-items-center rounded-2xl border">
            <ImageIcon className="h-8 w-8" strokeWidth={1.5} />
          </div>
          <p className="text-sm font-semibold">{t('notes.imageUpload')}</p>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{t('files.imageCompressed')}</p>
          <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-muted-foreground">{t('upload.questionHint')}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button onClick={() => promptFromButton('gallery')} disabled={busyAction === 'compress'}>
              {busyAction === 'compress' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
              {t('notes.chooseImage')}
            </Button>
            <Button variant="outline" onClick={() => promptFromButton('camera')} disabled={busyAction === 'compress'}>
              <Camera className="h-4 w-4" />
              {t('notes.takePhoto')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex-1 space-y-4 p-4 sm:p-5">
          <div className="relative overflow-hidden rounded-xl border bg-muted/40">
            <img src={fileInfo.url} alt={t('notes.preview')} loading="lazy" decoding="async" className="mx-auto max-h-72 w-auto object-contain" />
            <Button variant="secondary" size="iconSm" onClick={clear} className="absolute end-2 top-2" aria-label={t('notes.removeImage')} title={t('notes.removeImage')} disabled={Boolean(busyAction)}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          <Field label={t('notes.caption')} htmlFor="image-caption">
            <Input id="image-caption" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={t('notes.captionPlaceholder')} maxLength={140} />
          </Field>

          {fileInfo.keepRaw === false ? (
            <p className="rounded-lg border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
              {t('notes.imageDiscardMode')}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => runImageAi('ocr')} disabled={Boolean(busyAction) || cooling}>
              {busyAction === 'ocr' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanText className="h-3.5 w-3.5" />}
              {busyAction === 'ocr' ? t('notes.processing') : t('notes.extractText')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => runImageAi('explain')} disabled={Boolean(busyAction) || cooling}>
              {busyAction === 'explain' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {busyAction === 'explain' ? t('notes.processing') : t('notes.explainDiagram')}
            </Button>
          </div>

          {(extracted || busyAction === 'ocr' || busyAction === 'explain' || fileInfo.keepRaw === false) ? (
            <Field label={t('notes.content')} htmlFor="image-extracted">
              <Textarea
                id="image-extracted"
                value={extracted}
                onChange={(e) => setExtracted(e.target.value)}
                rows={6}
                className="font-mono text-xs leading-6"
                placeholder={busyAction ? t('notes.processing') : t('notes.imageTextPlaceholder')}
              />
            </Field>
          ) : null}

          <Button
            className="w-full"
            onClick={save}
            disabled={Boolean(busyAction) || (fileInfo.keepRaw !== false && cooling) || (fileInfo.keepRaw === false && !(extracted.trim() || caption.trim()))}
          >
            {busyAction === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {fileInfo.keepRaw === false ? t('notes.saveTextOnly') : t('common.save')}
          </Button>
        </div>
      )}

      <UploadPromptDialog
        open={Boolean(prompt)}
        file={prompt?.file || null}
        initialSource={prompt?.initialSource || null}
        initialType={prompt?.initialType || null}
        busy={Boolean(busyAction)}
        onOpenChange={(open) => { if (!open && !busyAction) setPrompt(null); }}
        onPickRequest={onPickRequest}
        onConfirm={confirmPick}
      />
    </div>
  );
}

function ImageDetail({ subjectId, note, onNew }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const updateNote = useUpdateNote();
  const [lightbox, setLightbox] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [explaining, setExplaining] = useState(false);
  const [cooling, startCooldown] = useCooldown(3500);
  const abortRef = useRef(null);
  const touchRef = useRef({ dist: 0, zoom: 1 });

  useEffect(() => {
    abortRef.current?.abort();
    setZoom(1);
  }, [note.id]);

  const explainDiagram = async () => {
    if (!note.storage_path) return;
    setExplaining(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const url = await api.getSignedUrl(note.storage_path);
      if (!url) throw new AppError('notFound');
      const blob = await (await fetch(url)).blob();
      const base64 = await blobToBase64(blob);
      const result = await runAi(
        'transcribe_or_ocr',
        { kind: 'image', image_base64: base64, mime_type: note.mime_type || blob.type || 'image/webp', mode: 'explain', caption: note.title },
        { signal: ctrl.signal, language: lang },
      );
      if (result.fallbackTriggered) notify.fallback(result.modelUsed);
      const text = String(result.data?.text || result.data?.explanation || '').trim();
      if (!text) throw new AppError('invalidJson');
      const nextContent = note.content ? `${note.content}\n\n---\n\n${text}` : text;
      await updateNote.mutateAsync({ id: note.id, subjectId, content: nextContent });
      notify.success(t('notes.summaryAdded'));
      startCooldown();
    } catch (error) {
      if (error?.code !== 'cancelled') {
        notify.error(error);
        startCooldown();
      }
    } finally {
      setExplaining(false);
    }
  };

  const onTouchStart = (e) => {
    if (e.touches.length === 2) {
      const [a, b] = e.touches;
      touchRef.current = { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom };
    }
  };
  const onTouchMove = (e) => {
    if (e.touches.length === 2 && touchRef.current.dist > 0) {
      const [a, b] = e.touches;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setZoom(clamp(touchRef.current.zoom * (dist / touchRef.current.dist), 1, 4));
    }
  };

  return (
    <div className="card-mono flex min-h-[520px] flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{note.title || t('notes.imageUntitled')}</h3>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{formatDate(note.updated_at || note.created_at, lang)}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={explainDiagram} disabled={explaining || cooling || updateNote.isPending || !note.storage_path}>
            {explaining ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {explaining ? t('notes.processing') : t('notes.explainDiagram')}
          </Button>
          <Button size="sm" onClick={onNew}><Plus className="h-3.5 w-3.5" />{t('notes.imageUpload')}</Button>
        </div>
      </div>

      <div className="flex-1 space-y-5 p-4 sm:p-5">
        {note.storage_path ? (
          <div className="relative mx-auto max-w-2xl overflow-hidden rounded-xl border bg-muted/40">
            <SignedImage
              path={note.storage_path}
              alt={note.title || t('notes.imageAlt')}
              className="mx-auto max-h-[380px] w-full object-contain"
              onClick={() => { setZoom(1); setLightbox(true); }}
            />
            <button type="button" onClick={() => { setZoom(1); setLightbox(true); }} className="absolute bottom-2 end-2 inline-flex items-center gap-1 rounded-md border bg-background/95 px-2 py-1 text-[11px] font-medium shadow-sm">
              <Maximize2 className="h-3 w-3" />{t('notes.preview')}
            </button>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">{t('notes.imageDiscardedHint')}</p>
        )}

        <section>
          <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{t('notes.content')}</h4>
          {note.content ? <Markdown content={note.content} /> : <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('notes.noTranscript')}</p>}
        </section>
      </div>

      <Dialog open={lightbox} onOpenChange={setLightbox}>
        <DialogContent className="max-w-4xl gap-3 p-3 sm:p-4">
          <DialogTitle className="sr-only">{t('notes.preview')}</DialogTitle>
          <DialogDescription className="sr-only">{note.title}</DialogDescription>
          <div
            className="relative flex max-h-[70dvh] min-h-[240px] touch-none items-center justify-center overflow-hidden rounded-lg bg-muted"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
          >
            <div className="transition-transform duration-150" style={{ transform: `scale(${zoom})` }}>
              <SignedImage path={note.storage_path} alt={note.title || t('notes.imageAlt')} className="max-h-[68dvh] w-auto max-w-full object-contain" onClick={() => setZoom((z) => (z >= 2 ? 1 : 2))} />
            </div>
          </div>
          <div className="flex items-center justify-center gap-1.5">
            <Button variant="outline" size="iconSm" onClick={() => setZoom((z) => clamp(z - 0.5, 1, 4))} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></Button>
            <span className="w-14 text-center font-mono text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <Button variant="outline" size="iconSm" onClick={() => setZoom((z) => clamp(z + 0.5, 1, 4))} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></Button>
            <Button variant="ghost" size="sm" onClick={() => setZoom(1)}>{t('common.reset')}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
