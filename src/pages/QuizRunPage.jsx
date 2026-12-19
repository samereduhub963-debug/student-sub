import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { startQuiz } from '@/store/quizSlice';
import { Skeleton } from '@/components/ui/feedback';

const QuizRunner = lazy(() => import('@/components/quiz/QuizRunner'));

/** Hands a freshly generated quiz from the generator to the persisted Redux runner. */
export default function QuizRunPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    // Guard against React StrictMode double-invoking effects in development.
    // The sessionStorage payload is removed on first read, so a second run must not redirect away.
    if (startedRef.current) return;
    startedRef.current = true;
    try {
      const raw = sessionStorage.getItem('monostudy:startQuiz');
      sessionStorage.removeItem('monostudy:startQuiz');
      const payload = raw ? JSON.parse(raw) : null;
      if (payload?.questions?.length) {
        dispatch(startQuiz(payload));
        setReady(true);
      } else {
        navigate('/quizzes', { replace: true });
      }
    } catch {
      navigate('/quizzes', { replace: true });
    }
  }, [dispatch, navigate]);

  if (!ready) {
    return (
      <div className="mx-auto max-w-4xl">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="mt-4 h-[520px] w-full rounded-xl" />
      </div>
    );
  }
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl"><Skeleton className="h-[520px] w-full rounded-xl" /></div>}>
      <QuizRunner />
    </Suspense>
  );
}
