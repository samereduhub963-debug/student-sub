import { isDemoMode } from '@/lib/supabase';
import { localApi } from './localApi';
import { remoteApi } from './remoteApi';

export function getApi() {
  return isDemoMode() ? localApi : remoteApi;
}

/**
 * Unified data API. Every method delegates to the browser demo adapter
 * or the Supabase adapter, depending on the active mode.
 */
export const api = new Proxy(
  {},
  {
    get(_target, prop) {
      const target = getApi();
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  },
);

export { isDemoMode };
