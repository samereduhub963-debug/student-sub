export class AppError extends Error {
  constructor(code, message, { status = 0, cause = null, meta = {} } = {}) {
    super(message || code);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.cause = cause;
    this.meta = meta;
  }
}

const STATUS_MAP = {
  401: 'authExpired',
  403: 'forbidden',
  404: 'notFound',
  408: 'timeout',
  413: 'fileTooLarge',
  429: 'rateLimit',
  500: 'aiUnavailable',
  502: 'aiUnavailable',
  503: 'aiUnavailable',
  504: 'timeout',
};

/**
 * Convert any thrown value into a stable, bilingual-friendly error code.
 * The UI maps `code` to `errors.<code>` in i18n.
 */
export function toAppError(error) {
  if (error instanceof AppError) return error;
  if (!error) return new AppError('unknown', 'Unknown error');

  const status = Number(error.status || error.statusCode || error.context?.status || 0);
  const raw = String(error.code || error.message || error.error_description || error || '');
  const lower = raw.toLowerCase();

  if (error.name === 'AbortError' || lower.includes('aborted') || lower.includes('abort')) {
    return new AppError('cancelled', raw, { status, cause: error });
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed') || lower.includes('network request failed')) {
    return new AppError('network', raw, { status, cause: error });
  }
  if (lower.includes('freeze_max')) return new AppError('freezeMax', raw, { status: 400, cause: error });
  if (lower.includes('freeze_not_enough')) return new AppError('freezeNotEnough', raw, { status: 400, cause: error });
  if (lower.includes('not_authenticated')) return new AppError('authExpired', raw, { status: 401, cause: error });
  if (lower.includes('not_found')) return new AppError('notFound', raw, { status: 404, cause: error });
  if (lower.includes('invalid login credentials')) return new AppError('invalidCredentials', raw, { status: 400, cause: error });
  if (lower.includes('email not confirmed')) return new AppError('emailNotConfirmed', raw, { status: 400, cause: error });
  if (lower.includes('user already registered') || lower.includes('already been registered')) return new AppError('emailInUse', raw, { status: 400, cause: error });
  if (lower.includes('password should be at least')) return new AppError('weakPassword', raw, { status: 400, cause: error });
  if (lower.includes('jwt') || lower.includes('token') && (lower.includes('expired') || lower.includes('invalid'))) {
    return new AppError('authExpired', raw, { status: 401, cause: error });
  }
  if (lower.includes('over_email_send_rate_limit') || lower.includes('email rate limit') || lower.includes('email_send_rate_limit')) {
    return new AppError('emailRateLimited', raw, { status: 429, cause: error });
  }
  if (lower.includes('request rate limit') || lower.includes('too many requests')) {
    return new AppError('tooManyRequests', raw, { status: 429, cause: error });
  }
  if (lower.includes('rate limit') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return new AppError('rateLimit', raw, { status: 429, cause: error });
  }
  if (lower.includes('storage cap') || lower.includes('storage limit') || lower.includes('storage_cap')) {
    return new AppError('storageCap', raw, { status: 413, cause: error });
  }
  if (lower.includes('payload too large') || lower.includes('file too large') || lower.includes('exceeded the maximum allowed size')) {
    return new AppError('fileTooLarge', raw, { status: 413, cause: error });
  }
  if (lower.includes('invalid json') || lower.includes('unexpected token') || lower.includes('malformed')) {
    return new AppError('invalidQuiz', raw, { status: 422, cause: error });
  }
  if (lower.includes('offline') || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return new AppError('offline', raw, { status, cause: error });
  }
  if (lower.includes('permission') && (lower.includes('denied') || lower.includes('dismissed'))) {
    return new AppError('micDenied', raw, { status, cause: error });
  }
  if (lower.includes('daily ai limit') || lower.includes('daily_limit')) {
    return new AppError('dailyLimit', raw, { status: 429, cause: error });
  }
  if (STATUS_MAP[status]) return new AppError(STATUS_MAP[status], raw, { status, cause: error });
  return new AppError('unknown', raw, { status, cause: error });
}

export function errorMessageKey(error) {
  return `errors.${toAppError(error).code}`;
}
