import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 1000 * 60 * 60 * 24,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Never retry auth, validation, quota, or abort errors.
        if (['authExpired', 'rateLimit', 'dailyLimit', 'invalidJson', 'invalidQuiz', 'cancelled', 'notFound', 'forbidden', 'fileTooLarge', 'storageCap', 'offline'].includes(error?.code)) return false;
        return failureCount < 1;
      },
    },
    mutations: { retry: false },
  },
});

export const persister = createSyncStoragePersister({
  storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  key: 'monostudy:query-cache',
  throttleTime: 800,
});
