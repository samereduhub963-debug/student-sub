import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Lightweight Markdown renderer. `marked` and `dompurify` are loaded on demand
 * so the parser never sits in the main bundle.
 */
export function Markdown({ content = '', className }) {
  const [html, setHtml] = useState('');

  useEffect(() => {
    let cancelled = false;
    const text = String(content || '');
    if (!text) {
      setHtml('');
      return () => {};
    }
    (async () => {
      try {
        const [{ marked }, { default: DOMPurify }] = await Promise.all([import('marked'), import('dompurify')]);
        const raw = marked.parse(text, { gfm: true, breaks: true, async: false });
        const clean = DOMPurify.sanitize(typeof raw === 'string' ? raw : text, {
          USE_PROFILES: { html: true },
          FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'input'],
          FORBID_ATTR: ['style', 'onerror', 'onclick'],
        });
        if (!cancelled) setHtml(clean);
      } catch {
        if (!cancelled) setHtml('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [content]);

  if (!content) return null;
  if (!html) {
    return <div className={cn('prose-mono whitespace-pre-wrap', className)}>{content}</div>;
  }
  return <div className={cn('prose-mono', className)} dangerouslySetInnerHTML={{ __html: html }} />;
}

export default Markdown;
