import { AppError } from './errors';
import { MAX_IMAGE_MB, MAX_IMAGE_WIDTH, IMAGE_QUALITY } from './constants';

/* ------------------------------------------------------------------ */
/* Images                                                              */
/* ------------------------------------------------------------------ */

export const IMAGE_ACCEPT =
  '.png,.jpg,.jpeg,.webp,.heic,.heif,image/png,image/jpeg,image/webp,image/heic,image/heif,image/*';
export const DOCUMENT_ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.json';

/** Accept filter for the picker after the user answers source + type. */
export function acceptForUpload(source, type) {
  if (source === 'camera') return 'image/*';
  if (source === 'gallery') return IMAGE_ACCEPT;
  if (type === 'image') return IMAGE_ACCEPT;
  if (type === 'document') return DOCUMENT_ACCEPT;
  return `${DOCUMENT_ACCEPT},${IMAGE_ACCEPT}`;
}

export function isHeicFile(file) {
  const name = (file?.name || '').toLowerCase();
  const type = (file?.type || '').toLowerCase();
  return type.includes('heic') || type.includes('heif') || /\.(heic|heif)$/.test(name);
}

/** PNG, JPG/JPEG, WebP, HEIC/HEIF, and any other browser-readable image. */
export function isSupportedImageFile(file) {
  const name = (file?.name || '').toLowerCase();
  const type = (file?.type || '').toLowerCase();
  return Boolean(file) && (type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/.test(name));
}

export async function compressImage(file, { maxWidth = MAX_IMAGE_WIDTH, quality = IMAGE_QUALITY } = {}) {
  if (!isSupportedImageFile(file)) throw new AppError('unsupportedFile');
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) throw new AppError('fileTooLarge');
  let source;
  let width;
  let height;
  let revoke = null;
  const loadFromUrl = () =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      revoke = url;
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image decode failed'));
      img.src = url;
    });
  try {
    if ('createImageBitmap' in window) {
      try {
        source = await createImageBitmap(file);
      } catch {
        // Some formats (for example HEIC) decode only through the <img> path,
        // and only when the browser has a codec for them.
        source = await loadFromUrl();
      }
    } else {
      source = await loadFromUrl();
    }
  } catch (error) {
    if (revoke) URL.revokeObjectURL(revoke);
    throw new AppError('unsupportedImage', 'This image could not be decoded by your browser', { cause: error, meta: { heic: isHeicFile(file) } });
  }
  width = source.naturalWidth || source.width;
  height = source.naturalHeight || source.height;
  const scale = Math.min(1, maxWidth / Math.max(1, width));
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, targetW, targetH);
  if (source.close) source.close();
  if (revoke) URL.revokeObjectURL(revoke);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (!blob) throw new AppError('unsupportedImage');
  return { blob, width: targetW, height: targetH, mimeType: 'image/webp' };
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Read failed'));
    reader.readAsDataURL(blob);
  });
}

export async function blobToBase64(blob) {
  const dataUrl = await blobToDataUrl(blob);
  return String(dataUrl).split(',')[1] || '';
}

/* ------------------------------------------------------------------ */
/* PDF / DOCX / text extraction (lazy loaded)                          */
/* ------------------------------------------------------------------ */

async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}

export async function getPdfPageCount(file) {
  const pdfjs = await loadPdfJs();
  const buffer = await file.arrayBuffer();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: buffer }).promise;
    return doc.numPages;
  } catch (error) {
    throw new AppError('unsupportedFile', 'Could not read PDF', { cause: error });
  } finally {
    try {
      await doc?.destroy();
    } catch {
      /* ignore */
    }
  }
}

function normalizeRange(pageCount, range) {
  if (!range || range.all || (!range.from && !range.to)) return { from: 1, to: pageCount, all: true };
  const from = Math.max(1, Math.min(pageCount, Number(range.from) || 1));
  const to = Math.max(from, Math.min(pageCount, Number(range.to) || pageCount));
  return { from, to, all: from === 1 && to === pageCount };
}

async function extractPdf(file, range, onProgress) {
  const pdfjs = await loadPdfJs();
  const buffer = await file.arrayBuffer();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: buffer }).promise;
    const pageCount = doc.numPages;
    const { from, to, all } = normalizeRange(pageCount, range);
    const parts = [];
    for (let p = from; p <= to; p += 1) {
      onProgress?.(p - from + 1, to - from + 1);
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let text = '';
      let lastY = null;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const y = item.transform?.[5];
        if (lastY !== null && Math.abs(y - lastY) > 3) text += '\n';
        text += item.str;
        if (item.hasEOL) text += '\n';
        else text += ' ';
        lastY = y;
      }
      parts.push(`--- Page ${p} ---\n${text.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim()}`);
    }
    return { text: parts.join('\n\n').trim(), pageCount, pagesUsed: to - from + 1, range: `${from}-${to}`, allPages: all };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('unsupportedFile', 'Could not read PDF', { cause: error });
  } finally {
    try {
      await doc?.destroy();
    } catch {
      /* ignore */
    }
  }
}

async function extractDocx(file) {
  const mammoth = await import('mammoth');
  try {
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return { text: String(result.value || '').trim(), pageCount: 0, pagesUsed: 0, range: '', allPages: true };
  } catch (error) {
    throw new AppError('unsupportedFile', 'Could not read DOCX', { cause: error });
  }
}

/**
 * Extract readable text from PDF, DOCX, TXT, Markdown, CSV, or JSON in the browser.
 * PDF.js and Mammoth are loaded only when this function runs.
 */
export async function extractTextFromFile(file, { range = null, onProgress = null } = {}) {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  if (!file || file.size === 0) throw new AppError('emptyFile');

  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    const result = await extractPdf(file, range, onProgress);
    if (!result.text.trim()) throw new AppError('emptyFile');
    return result;
  }
  if (type.includes('wordprocessingml') || name.endsWith('.docx')) {
    const result = await extractDocx(file);
    if (!result.text.trim()) throw new AppError('emptyFile');
    return result;
  }
  if (type.startsWith('text/') || /\.(txt|md|markdown|csv|json|rtf)$/.test(name)) {
    const text = (await file.text()).trim();
    if (!text) throw new AppError('emptyFile');
    return { text, pageCount: 0, pagesUsed: 0, range: '', allPages: true };
  }
  throw new AppError('unsupportedFile');
}

export function isSupportedTextFile(file) {
  const name = (file?.name || '').toLowerCase();
  const type = (file?.type || '').toLowerCase();
  return (
    type === 'application/pdf' ||
    name.endsWith('.pdf') ||
    type.includes('wordprocessingml') ||
    name.endsWith('.docx') ||
    type.startsWith('text/') ||
    /\.(txt|md|markdown|csv|json)$/.test(name)
  );
}

/* ------------------------------------------------------------------ */
/* Audio recording                                                     */
/* ------------------------------------------------------------------ */

export function pickAudioMimeType() {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/aac',
  ];
  return candidates.find((m) => {
    try {
      return MediaRecorder.isTypeSupported(m);
    } catch {
      return false;
    }
  }) || '';
}

export function isRecordingSupported() {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';
}

export class AudioRecorder {
  constructor() {
    this.recorder = null;
    this.stream = null;
    this.chunks = [];
    this.mimeType = '';
    this.startedAt = 0;
    this.pausedAt = 0;
    this.pausedTotal = 0;
    this.state = 'idle';
    this.onStop = null;
  }

  async start() {
    if (!isRecordingSupported()) throw new AppError('unsupportedFile', 'Recording is not supported');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      throw new AppError('micDenied', 'Microphone access denied', { cause: error });
    }
    const mimeType = pickAudioMimeType();
    const options = {};
    if (mimeType) options.mimeType = mimeType;
    options.audioBitsPerSecond = 24000;
    try {
      this.recorder = new MediaRecorder(this.stream, options);
    } catch {
      this.recorder = new MediaRecorder(this.stream);
    }
    this.mimeType = this.recorder.mimeType || mimeType || 'audio/webm';
    this.chunks = [];
    this.pausedTotal = 0;
    this.pausedAt = 0;
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.start(250);
    this.startedAt = Date.now();
    this.state = 'recording';
  }

  pause() {
    if (this.recorder?.state === 'recording') {
      this.recorder.pause();
      this.pausedAt = Date.now();
      this.state = 'paused';
    }
  }

  resume() {
    if (this.recorder?.state === 'paused') {
      this.recorder.resume();
      if (this.pausedAt) this.pausedTotal += Date.now() - this.pausedAt;
      this.pausedAt = 0;
      this.state = 'recording';
    }
  }

  elapsedSeconds() {
    if (!this.startedAt) return 0;
    const now = this.pausedAt || Date.now();
    return Math.max(0, Math.round((now - this.startedAt - this.pausedTotal) / 1000));
  }

  stop() {
    return new Promise((resolve, reject) => {
      if (!this.recorder || this.state === 'idle') {
        reject(new AppError('unknown', 'Recorder is not active'));
        return;
      }
      const durationSec = this.elapsedSeconds();
      const mimeType = this.mimeType;
      this.recorder.onerror = (e) => reject(e.error || new AppError('unknown', 'Recorder error'));
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: mimeType });
        this.cleanup();
        resolve({ blob, mimeType, durationSec });
      };
      try {
        this.recorder.stop();
      } catch (error) {
        this.cleanup();
        reject(error);
      }
    });
  }

  cancel() {
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* ignore */
    }
    this.cleanup();
  }

  cleanup() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.recorder = null;
    this.state = 'idle';
    this.startedAt = 0;
    this.pausedAt = 0;
    this.pausedTotal = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Web Speech API dictation (free, browser-side)                       */
/* ------------------------------------------------------------------ */

export function getSpeechRecognition() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function createDictation({ lang = 'en', onUpdate, onError, onEnd }) {
  const Recognition = getSpeechRecognition();
  if (!Recognition) throw new AppError('unsupportedFile', 'Speech recognition unsupported');
  const recognition = new Recognition();
  recognition.lang = lang === 'ar' ? 'ar-SA' : 'en-US';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  let finalText = '';
  let stopped = false;

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const text = result[0]?.transcript || '';
      if (result.isFinal) finalText += `${text} `;
      else interim += text;
    }
    onUpdate?.({ finalText: finalText.replace(/\s+/g, ' ').trim(), interimText: interim });
  };
  recognition.onerror = (event) => {
    if (event.error === 'aborted' || event.error === 'no-speech') return;
    onError?.(event.error || 'speech-error');
  };
  recognition.onend = () => {
    if (!stopped) {
      try {
        recognition.start();
      } catch {
        onEnd?.(finalText.trim());
      }
    } else {
      onEnd?.(finalText.trim());
    }
  };

  recognition.start();
  return {
    stop() {
      stopped = true;
      try {
        recognition.stop();
      } catch {
        onEnd?.(finalText.trim());
      }
    },
    abort() {
      stopped = true;
      try {
        recognition.abort();
      } catch {
        /* ignore */
      }
    },
  };
}
