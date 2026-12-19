import { useEffect, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';

/**
 * Resolves a private storage path to a short-lived signed URL (or a local blob URL in demo mode).
 * Signed URLs are cached in component state to avoid repeated Storage requests.
 */
export function SignedImage({ path, alt = '', className, onClick }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    if (!path) {
      setUrl('');
      return () => {};
    }
    api.getSignedUrl(path).then((u) => {
      if (!cancelled) setUrl(u || '');
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!path || failed) {
    return (
      <div className={cn('grid place-items-center bg-muted text-muted-foreground', className)}>
        <ImageIcon className="h-6 w-6" strokeWidth={1.6} />
      </div>
    );
  }
  return (
    <img
      src={url || undefined}
      alt={alt}
      loading="lazy"
      decoding="async"
      onClick={onClick}
      className={cn('bg-muted object-cover', !url && 'opacity-0', onClick && 'cursor-zoom-in', className)}
    />
  );
}

export default SignedImage;
