import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { selectTimer, tick, acknowledgeCompletion } from '@/store/timerSlice';
import { useLogStudySession } from '@/hooks/queries';
import { notify } from '@/lib/notify';

/**
 * Client-side Pomodoro engine. No polling, no server calls while ticking.
 * Exactly one compact DB row is written when a focus session completes.
 */
export function useTimerEngine() {
  const dispatch = useDispatch();
  const { t } = useTranslation();
  const timer = useSelector(selectTimer);
  const logSession = useLogStudySession();
  const handledRef = useRef(null);

  useEffect(() => {
    if (!timer.running) return undefined;
    dispatch(tick());
    const id = setInterval(() => dispatch(tick()), 500);
    return () => clearInterval(id);
  }, [timer.running, dispatch]);

  const pending = timer.pendingCompletion;

  useEffect(() => {
    if (!pending?.id || handledRef.current === pending.id) return;
    handledRef.current = pending.id;
    let cancelled = false;
    (async () => {
      if (pending.mode === 'focus') {
        try {
          const result = await logSession.mutateAsync({
            subjectId: pending.subjectId || null,
            minutes: pending.minutes,
            kind: 'focus',
            refId: `focus:${pending.id}`,
          });
          if (!cancelled) {
            notify.success(t('timer.focusComplete', { xp: result?.xp_awarded ?? 15 }), { toastId: 'focus-done' });
          }
        } catch (error) {
          if (!cancelled) notify.error(error, { toastId: 'focus-log-error' });
        }
      } else if (!cancelled) {
        notify.info(t('timer.breakComplete'), { toastId: 'break-done', autoClose: 2500 });
      }
      if (!cancelled) dispatch(acknowledgeCompletion());
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.id]);
}
