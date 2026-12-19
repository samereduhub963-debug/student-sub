import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FolderOpen, Images, Camera, FileText, ImageIcon, HardDrive, ScanText, Check, Loader2, ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Field } from '@/components/ui/form-fields';
import { Badge } from '@/components/ui/feedback';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/radix';
import { isHeicFile, isSupportedImageFile } from '@/lib/media';
import { formatBytes, formatNumber, cn } from '@/lib/utils';

export const UPLOAD_SOURCES = [
  { key: 'files', icon: FolderOpen, label: 'upload.sourceFiles', hint: 'upload.sourceFilesHint' },
  { key: 'gallery', icon: Images, label: 'upload.sourceGallery', hint: 'upload.sourceGalleryHint' },
  { key: 'camera', icon: Camera, label: 'upload.sourceCamera', hint: 'upload.sourceCameraHint' },
];

export const UPLOAD_TYPES = [
  { key: 'document', icon: FileText, label: 'upload.typeDocument', hint: 'upload.typeDocumentHint' },
  { key: 'image', icon: ImageIcon, label: 'upload.typeImage', hint: 'upload.typeImageHint' },
];

function ChoiceCard({ active, onClick, icon: Icon, title, hint, disabled, compact = false }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full items-start gap-2.5 rounded-xl border bg-background p-3 text-start transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50',
        compact && 'p-2.5',
        active && 'border-primary bg-accent/50 ring-2 ring-primary ring-offset-2 ring-offset-background',
      )}
    >
      <span className={cn('grid shrink-0 place-items-center rounded-lg border', compact ? 'h-7 w-7' : 'h-8 w-8', active && 'bg-primary text-primary-foreground')}>
        <Icon className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} strokeWidth={1.9} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold leading-tight">{title}</span>
        <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">{hint}</span>
      </span>
      {active ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={2.4} aria-hidden="true" /> : null}
    </button>
  );
}

/**
 * Mandatory pre-upload prompt shared by the Files tab and the image panel.
 * The user must choose a source, a type, and what to keep before anything
 * is extracted, compressed, or uploaded to Supabase Storage.
 */
export function UploadPromptDialog({
  open,
  file = null,
  pageCount = 0,
  initialSource = null,
  initialType = null,
  busy = false,
  onOpenChange,
  onCancel,
  onPickRequest,
  onConfirm,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [source, setSource] = useState(initialSource || null);
  const [type, setType] = useState(initialType || null);
  const [keepRaw, setKeepRaw] = useState(null);
  const [allPages, setAllPages] = useState(true);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(1);
  const [error, setError] = useState('');

  // Reset every time the prompt opens.
  useEffect(() => {
    if (!open) return;
    setSource(initialSource || null);
    setType(initialType || null);
    setKeepRaw(null);
    setAllPages(true);
    setFrom(1);
    setTo(pageCount || 1);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep the page range in sync when a PDF is chosen after the prompt opens.
  useEffect(() => {
    if (file) {
      setFrom(1);
      setTo(pageCount || 1);
      setAllPages(true);
      setError('');
    }
  }, [file, pageCount]);

  const imageFile = Boolean(file && isSupportedImageFile(file));
  const isPdf = Boolean(file && pageCount > 1);
  const readyFile = Boolean(file && source && type && keepRaw !== null);
  const canChoose = Boolean(!file && source && type);

  const pickSource = (key) => {
    setSource(key);
    setError('');
    if (key === 'camera' && !type) setType('image');
  };

  const handlePick = () => {
    if (!source || !type) return;
    setError('');
    onPickRequest?.(source, type);
  };

  const handleConfirm = () => {
    if (!readyFile) return;
    const expectsImage = type === 'image';
    if (expectsImage !== imageFile) {
      setError(t('upload.typeMismatch'));
      return;
    }
    if (type === 'document' && !isPdf && file && isSupportedImageFile(file)) {
      setError(t('upload.typeMismatch'));
      return;
    }
    let rangeFrom = 1;
    let rangeTo = pageCount;
    if (isPdf && !allPages) {
      const f = Number(from);
      const tt = Number(to);
      if (!Number.isFinite(f) || !Number.isFinite(tt) || f < 1 || tt > pageCount || f > tt) {
        setError(t('files.invalidRange'));
        return;
      }
      rangeFrom = Math.round(f);
      rangeTo = Math.round(tt);
    }
    setError('');
    onConfirm?.({ keepRaw, source, type, from: rangeFrom, to: rangeTo, allPages });
  };

  const close = () => {
    if (busy) return;
    if (onOpenChange) onOpenChange(false);
    else onCancel?.();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="max-h-[92dvh] max-w-lg overflow-y-auto p-0" hideClose={busy}>
        <div className="border-b p-5 pb-4">
          <DialogHeader className="pe-8">
            <DialogTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.9} aria-hidden="true" />
              {t('upload.title')}
            </DialogTitle>
            <DialogDescription>{t('upload.subtitle')}</DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-5 p-5">
          {/* 1) Source */}
          <section>
            <h3 className="mb-2 text-xs font-semibold">{t('upload.sourceQuestion')}</h3>
            <div role="radiogroup" aria-label={t('upload.sourceQuestion')} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
              {UPLOAD_SOURCES.map((item) => (
                <ChoiceCard
                  key={item.key}
                  compact
                  active={source === item.key}
                  onClick={() => pickSource(item.key)}
                  icon={item.icon}
                  title={t(item.label)}
                  hint={t(item.hint)}
                  disabled={busy}
                />
              ))}
            </div>
          </section>

          {/* 2) Type */}
          <section>
            <h3 className="mb-2 text-xs font-semibold">{t('upload.typeQuestion')}</h3>
            <div role="radiogroup" aria-label={t('upload.typeQuestion')} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              {UPLOAD_TYPES.map((item) => (
                <ChoiceCard
                  key={item.key}
                  compact
                  active={type === item.key}
                  onClick={() => { setType(item.key); setError(''); }}
                  icon={item.icon}
                  title={t(item.label)}
                  hint={t(item.hint)}
                  disabled={busy}
                />
              ))}
            </div>
          </section>

          {!file ? (
            <div className="space-y-3">
              <p className="rounded-lg border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                {type === 'image' ? `${t('upload.imageNote')} ${t('upload.heicNote')}` : t('upload.freeTierHint')}
              </p>
              <Button className="w-full" onClick={handlePick} disabled={!canChoose || busy}>
                <FolderOpen className="h-4 w-4" />
                {t('upload.chooseFile')}
              </Button>
              {!canChoose ? <p className="text-center text-[11px] text-muted-foreground">{t('upload.answerFirst')}</p> : null}
            </div>
          ) : (
            <>
              <div className="flex items-start gap-3 rounded-xl border bg-muted/30 p-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-background">
                  {imageFile ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" dir="auto">{file.name}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {formatBytes(file.size, lang)}
                    {pageCount ? ` · ${t('files.pages', { n: formatNumber(pageCount, lang) })}` : ''}
                  </p>
                </div>
              </div>

              {isPdf && type === 'document' ? (
                <section>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold">{t('files.pageRange')}</h3>
                    <Badge variant="secondary">{t('files.pages', { n: formatNumber(pageCount, lang) })}</Badge>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setAllPages(true); setError(''); }}
                    className={cn(
                      'mb-2 inline-flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors hover:bg-accent',
                      allPages && 'border-primary bg-accent/50',
                    )}
                    aria-pressed={allPages}
                  >
                    <span>{t('files.allPages')}</span>
                    {allPages ? <Check className="h-3.5 w-3.5 text-primary" strokeWidth={2.4} /> : null}
                  </button>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label={t('files.fromPage')} htmlFor="upload-page-from">
                      <Input
                        id="upload-page-from"
                        type="number"
                        min={1}
                        max={pageCount}
                        dir="ltr"
                        value={from}
                        disabled={busy || allPages}
                        onChange={(e) => { setAllPages(false); setFrom(e.target.value); setError(''); }}
                      />
                    </Field>
                    <Field label={t('files.toPage')} htmlFor="upload-page-to">
                      <Input
                        id="upload-page-to"
                        type="number"
                        min={1}
                        max={pageCount}
                        dir="ltr"
                        value={to}
                        disabled={busy || allPages}
                        onChange={(e) => { setAllPages(false); setTo(e.target.value); setError(''); }}
                      />
                    </Field>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{t('files.pageRangeHint')}</p>
                </section>
              ) : null}

              {/* 3) Keep or discard the original */}
              <section>
                <h3 className="mb-2 text-xs font-semibold">{t('upload.keepQuestion')}</h3>
                <div role="radiogroup" aria-label={t('upload.keepQuestion')} className="space-y-2">
                  <ChoiceCard
                    active={keepRaw === false}
                    onClick={() => { setKeepRaw(false); setError(''); }}
                    icon={ScanText}
                    title={t('upload.keepExtract')}
                    hint={imageFile ? t('upload.keepExtractImageHint') : t('upload.keepExtractDocHint')}
                    disabled={busy}
                  />
                  <ChoiceCard
                    active={keepRaw === true}
                    onClick={() => { setKeepRaw(true); setError(''); }}
                    icon={HardDrive}
                    title={imageFile ? t('upload.keepImageOriginal') : t('upload.keepOriginal')}
                    hint={t('upload.keepOriginalHint', { size: formatBytes(imageFile ? Math.min(file.size, 4 * 1024 * 1024) : file.size, lang) })}
                    disabled={busy}
                  />
                </div>
              </section>

              <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-[11px] leading-relaxed text-muted-foreground">
                {imageFile ? <p>{t('upload.imageNote')}</p> : null}
                {imageFile && isHeicFile(file) ? <p>{t('upload.heicNote')}</p> : null}
                {imageFile ? <p>{t('upload.ocrNote')}</p> : null}
                <p>{t('upload.freeTierHint')}</p>
              </div>

              {error ? <p role="alert" className="rounded-lg border-2 border-foreground px-3 py-2 text-xs font-medium">{error}</p> : null}
              {!error && (source === null || type === null || keepRaw === null) ? (
                <p className="text-center text-[11px] text-muted-foreground">{t('upload.answerFirst')}</p>
              ) : null}
            </>
          )}

          {!file && error ? <p role="alert" className="rounded-lg border-2 border-foreground px-3 py-2 text-xs font-medium">{error}</p> : null}
        </div>

        {file ? (
          <DialogFooter className="border-t p-4 sm:p-5">
            <Button variant="outline" onClick={close} disabled={busy}>{t('common.cancel')}</Button>
            <Button onClick={handleConfirm} disabled={!readyFile || busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : imageFile ? <ScanText className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
              {busy ? t('upload.working') : t('upload.confirm')}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default UploadPromptDialog;
