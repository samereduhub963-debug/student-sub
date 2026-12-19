import React from 'react';
import { toast } from 'react-toastify';
import { CircleAlert, CircleCheck, Info, TriangleAlert, RefreshCw, HardDrive } from 'lucide-react';
import i18n from '@/i18n';
import { toAppError } from './errors';

const ICONS = {
  success: CircleCheck,
  error: CircleAlert,
  warning: TriangleAlert,
  info: Info,
};

const BASE = {
  autoClose: 3500,
  closeOnClick: false,
  pauseOnHover: true,
  draggable: false,
  icon: false,
};

function iconFor(type, strokeWidth = 1.9) {
  const Icon = ICONS[type] || Info;
  return React.createElement(Icon, { size: 18, strokeWidth, 'aria-hidden': true });
}

function withAction(content, action) {
  if (!action || !action.label) return content;
  const Icon = action.icon === 'storage' ? HardDrive : action.icon === 'retry' ? RefreshCw : null;
  return React.createElement(
    'div',
    null,
    React.createElement('div', null, content),
    React.createElement(
      'button',
      {
        type: 'button',
        className: 'toast-action',
        onClick: (e) => {
          e.stopPropagation();
          action.onClick?.();
        },
      },
      Icon ? React.createElement(Icon, { size: 13, 'aria-hidden': true }) : null,
      action.label,
    ),
  );
}

function show(type, message, opts = {}) {
  const { action, toastId, ...rest } = opts;
  return toast[type](withAction(message, action), {
    ...BASE,
    ...rest,
    toastId,
    icon: iconFor(type, type === 'error' ? 2.1 : 1.8),
  });
}

export const notify = {
  success(message, opts) {
    return show('success', message, opts);
  },
  info(message, opts) {
    return show('info', message, opts);
  },
  warning(message, opts) {
    return show('warning', message, opts);
  },
  /**
   * Show a friendly, mapped error. Accepts an Error, AppError, or a raw string.
   * Options: { action: { label, onClick, icon }, toastId, autoClose, raw }
   */
  error(error, opts = {}) {
    const appError = toAppError(error);
    const key = `errors.${appError.code}`;
    const translated = i18n.t(key, { defaultValue: '' });
    const message = opts.raw ? String(error?.message || error) : translated || i18n.t('errors.unknown');

    let action = opts.action;
    if (!action && appError.code === 'storageCap') {
      action = {
        label: i18n.t('errors.openStorageSaver'),
        icon: 'storage',
        onClick: () => {
          window.location.assign('/settings#storage');
        },
      };
    }
    if (appError.code === 'cancelled') return null;
    return show('error', message, { ...opts, action, autoClose: opts.autoClose ?? 5000 });
  },
  /** Subtle monochrome pill when the AI gateway switched to a fallback model. */
  fallback(modelUsed) {
    return show('info', i18n.t('ai.fallbackUsed', { model: modelUsed || 'fallback' }), {
      toastId: 'ai-fallback',
      autoClose: 3000,
    });
  },
  dismiss(id) {
    toast.dismiss(id);
  },
  dismissAll() {
    toast.dismiss();
  },
};

export default notify;
