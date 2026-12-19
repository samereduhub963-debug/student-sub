import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  UploadCloud, FileText, FileImage, Trash2, Eye, EyeOff, Sparkles, Loader2, CheckCircle2, ChevronDown, HardDrive,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton, Spinner } from '@/components/ui/feedback';
import { EmptyState } from '@/components/EmptyState';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { UploadPromptDialog } from '@/components/UploadPromptDialog';
import { useCreateFile, useDeleteFile, useFiles, useProfile } from '@/hooks/queries';
import { useCooldown } from '@/hooks/useCooldown';
import {
  extractTextFromFile, getPdfPageCount, isSupportedTextFile, isSupportedImageFile, compressImage, blobToBase64, acceptForUpload,
} from '@/lib/media';
import { api } from '@/services/api';
import { runAi } from '@/services/ai';
import { AppError } from '@/lib/errors';
import { notify } from '@/lib/notify';
import { MAX_FILE_MB } from '@/lib/constants';
import { formatBytes, formatDate, formatNumber, truncate, cn, uid } from '@/lib/utils';

export default function FilesTab({ subjectId }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const navigate = useNavigate();
  const { profile } = useProfile();
  const { data: files = [], isLoading } = useFiles(subjectId);
  const createFile = useCreateFile();
  const deleteFile = useDeleteFile();
  const [, startCooldown] = useCooldown(3500);

  const inputRef = useRef(null);
  const dragDepth = useRef(0);
  const pickContextRef = useRef({ source: null, type: null });
  const [dragOver, setDragOver] = useState(false);
  // { file: File|null, pageCount, initialSource, initialType }
  const [prompt, setPrompt] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState('');
  const [deleting, setDeleting] = useState(null);
  const [expanded, setExpanded] = useState({});

  const inspectFile = async (file) => {
    if (!file) return null;
    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      notify.error(new AppError('fileTooLarge'));
      return null;
    }
    const image = isSupportedImageFile(file);
    if (!image && !isSupportedTextFile(file)) {
      notify.error(new AppError(image ? 'unsupportedImage' : 'unsupportedFile'));
      return null;
    }
    if (file.size === 0) {
      notify.error(new AppError('emptyFile'));
      return null;
    }
    let pageCount = 0;
    if (!image && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
      setProgress(t('files.processing'));
      try {
        pageCount = await getPdfPageCount(file);
      } catch (error) {
        setProgress('');
        notify.error(error);
        return null;
      }
      setProgress('');
    }
    return { file, pageCount, image };
  };

  const openPrompt = () => {
    pickContextRef.current = { source: null, type: null };
    setPrompt({ file: null, pageCount: 0, initialSource: null, initialType: null });
  };

  const onDrop = async (e) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const info = await inspectFile(file);
    if (!info) return;
    pickContextRef.current = { source: 'files', type: null };
    setPrompt({ file: info.file, pageCount: info.pageCount, initialSource: 'files', initialType: null });
  };

  const onPickRequest = (source, type) => {
    pickContextRef.current = { source, type };
    const input = inputRef.current;
    if (!input) return;
    input.accept = acceptForUpload(source, type);
    if (source === 'camera') input.setAttribute('capture', 'environment');
    else input.removeAttribute('capture');
    input.click();
  };

  const onFilePicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ctx = pickContextRef.current || {};
    if ((ctx.source === 'gallery' || ctx.source === 'camera') && !isSupportedImageFile(file)) {
      notify.error(new AppError('unsupportedImage'));
      return;
    }
    const info = await inspectFile(file);
    if (!info) return;
    setPrompt((prev) => (prev
      ? { ...prev, file: info.file, pageCount: info.pageCount }
      : { file: info.file, pageCount: info.pageCount, initialSource: ctx.source || 'files', initialType: ctx.type || null }));
  };

  const processTextFile = async (info, decision) => {
    if (!info?.file || processing) return;
    const { file, pageCount } = info;
    const image = isSupportedImageFile(file);
    const { keepRaw, from, to } = decision;
    setProcessing(true);
    let uploadedPath = null;
    try {
      let text = '';
      let pages = pageCount;
      let rangeLabel = '';
      let mime = file.type || 'application/octet-stream';
      let rawBlob = file;
      let rawName = file.name;

      if (image) {
        setProgress(t('notes.processing'));
        const compressed = await compressImage(file);
        rawBlob = compressed.blob;
        mime = 'image/webp';
        rawName = `${file.name.replace(/\.[^.]+$/, '')}.webp`;
        const base64 = await blobToBase64(compressed.blob);
        const result = await runAi(
          'transcribe_or_ocr',
          { kind: 'image', image_base64: base64, mime_type: 'image/webp', mode: 'ocr' },
          { language: lang },
        );
        if (result.fallbackTriggered) notify.fallback(result.modelUsed);
        text = String(result.data?.text || '').trim();
        if (!text) throw new AppError('emptyFile');
        pages = 0;
        startCooldown();
      } else {
        if (pageCount > 1) {
          const f = Number(from);
          const tt = Number(to);
          if (!Number.isFinite(f) || !Number.isFinite(tt) || f < 1 || tt > pageCount || f > tt) {
            throw new AppError('invalidRange');
          }
        }
        setProgress(t('files.extracting'));
        const result = await extractTextFromFile(file, {
          range: pageCount > 1 ? { from: Number(from), to: Number(to) } : null,
          onProgress: (done, total) => setProgress(`${t('files.extracting')} ${done}/${total}`),
        });
        text = result.text;
        pages = result.pageCount;
        rangeLabel = result.range || '';
      }

      const fileId = uid('file');
      let storagePath = null;
      let sizeBytes = 0;
      if (keepRaw) {
        const ext = image ? 'webp' : (rawName.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
        storagePath = `${profile?.id || 'user'}/files/${fileId}.${ext}`;
        await api.uploadToStorage(storagePath, rawBlob, mime);
        uploadedPath = storagePath;
        sizeBytes = rawBlob.size;
      }
      const created = await createFile.mutateAsync({
        id: fileId,
        subject_id: subjectId,
        name: image ? rawName : file.name,
        mime_type: mime,
        size_bytes: sizeBytes,
        storage_path: storagePath,
        extracted_text: text,
        page_count: pages,
        page_range: rangeLabel,
        keep_raw: keepRaw,
      });
      notify.success(t('files.extracted', { name: created.name }));
    } catch (error) {
      if (uploadedPath) api.removeFromStorage([uploadedPath]).catch(() => {});
      if (error?.code !== 'cancelled') {
        notify.error(error);
        if (image) startCooldown();
      }
    } finally {
      setProcessing(false);
      setProgress('');
    }
  };

  const confirmPrompt = (decision) => {
    if (!prompt?.file || processing) return;
    const info = { file: prompt.file, pageCount: prompt.pageCount };
    setPrompt(null);
    processTextFile(info, decision);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await deleteFile.mutateAsync({ id: deleting.id, subjectId });
      notify.success(t('files.deleted'));
      setDeleting(null);
    } catch {
      /* handled in hook */
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-mono p-5">
        <div className="mb-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold"><UploadCloud className="h-4 w-4" strokeWidth={1.9} />{t('files.title')}</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('files.subtitle')}</p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={acceptForUpload(null, null)}
          className="hidden"
          onChange={onFilePicked}
          aria-label={t('files.browse')}
        />

        <div
          role="button"
          tabIndex={0}
          onClick={() => !processing && openPrompt()}
          onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !processing) { e.preventDefault(); openPrompt(); } }}
          onDragEnter={(e) => { e.preventDefault(); dragDepth.current += 1; setDragOver(true); }}
          onDragOver={(e) => e.preventDefault()}
          onDragLeave={(e) => { e.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (dragDepth.current === 0) setDragOver(false); }}
          onDrop={onDrop}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            dragOver ? 'border-foreground bg-muted/60' : 'hover:bg-muted/30',
            processing && 'pointer-events-none opacity-60',
          )}
        >
          <span className="mb-3 grid h-11 w-11 place-items-center rounded-full border bg-background"><UploadCloud className="h-5 w-5" strokeWidth={1.8} /></span>
          <p className="text-sm font-semibold">{t('files.drop')}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t('files.supported', { n: MAX_FILE_MB })}</p>
        </div>

        {processing ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {progress || t('common.processing')}
          </div>
        ) : null}

        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">{t('files.promptHint')}</p>
      </div>

      <UploadPromptDialog
        open={Boolean(prompt)}
        file={prompt?.file || null}
        pageCount={prompt?.pageCount || 0}
        initialSource={prompt?.initialSource || null}
        initialType={prompt?.initialType || null}
        busy={processing}
        onOpenChange={(open) => { if (!open && !processing) setPrompt(null); }}
        onPickRequest={onPickRequest}
        onConfirm={confirmPrompt}
      />

      {isLoading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}</div>
      ) : files.length ? (
        <div className="space-y-2.5">
          {files.map((f) => {
            const isImage = (f.mime_type || '').startsWith('image/');
            const open = Boolean(expanded[f.id]);
            return (
              <article key={f.id} className="card-mono overflow-hidden">
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border bg-background">
                    {isImage ? <FileImage className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{f.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {f.page_count ? <Badge variant="secondary">{t('files.pages', { n: formatNumber(f.page_count, lang) })}</Badge> : null}
                      {f.page_range ? <Badge variant="outline" dir="ltr">p. {f.page_range}</Badge> : null}
                      {f.storage_path ? (
                        <Badge variant="strong" className="gap-1"><HardDrive className="h-3 w-3" />{t('files.rawKept')}</Badge>
                      ) : (
                        <Badge variant="outline">{t('files.textOnly')}</Badge>
                      )}
                      <span className="text-[11px] text-muted-foreground">{formatNumber((f.extracted_text || '').length, lang)} {t('common.characters')}</span>
                      <span className="text-[11px] text-muted-foreground">{formatDate(f.created_at, lang, { year: false })}</span>
                    </div>
                    {!open ? <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground" dir="auto">{truncate((f.extracted_text || '').replace(/\s+/g, ' '), 220)}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => navigate(`/quizzes?new=1&subject=${subjectId}&source=file&file=${f.id}`)}>
                      <Sparkles className="h-3.5 w-3.5" />{t('files.useForQuiz')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setExpanded((e) => ({ ...e, [f.id]: !open }))}>
                      {open ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      {open ? t('files.hideText') : t('files.viewText')}
                    </Button>
                    <Button variant="ghost" size="iconSm" onClick={() => setDeleting(f)} aria-label={t('common.delete')} title={t('common.delete')}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                {open ? (
                  <div className="border-t bg-muted/30 px-4 py-3">
                    {f.extracted_text ? (
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-sans text-[13px] leading-6 text-foreground" dir="auto">{f.extracted_text}</pre>
                    ) : (
                      <p className="text-sm text-muted-foreground">{t('files.noText')}</p>
                    )}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={FileText} title={t('files.empty')} description={t('files.emptyHint')} />
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('common.delete')}
        description={t('files.deleteConfirm')}
        confirmLabel={t('common.delete')}
        onConfirm={confirmDelete}
        loading={deleteFile.isPending}
        dangerous
      />
    </div>
  );
}
