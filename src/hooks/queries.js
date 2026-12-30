import { useCallback, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { notify } from '@/lib/notify';
import { setProfile, addOptimisticXp, patchProfile } from '@/store/profileSlice';
import { selectProfile } from '@/store/profileSlice';
import { PAGE_SIZE } from '@/lib/constants';

export const QK = {
  profile: ['profile'],
  subjects: ['subjects'],
  subject: (id) => ['subject', id],
  notes: (subjectId) => ['notes', subjectId],
  files: (subjectId) => ['files', subjectId],
  thread: (subjectId) => ['thread', subjectId],
  messages: (threadId) => ['messages', threadId],
  flashcards: (subjectId) => ['flashcards', subjectId],
  quizzes: (params = {}) => ['quizzes', params],
  quiz: (id) => ['quiz', id],
  attempts: (params = {}) => ['attempts', params],
  mistakes: (params = {}) => ['mistakes', params],
  schedule: ['schedule'],
  quests: ['quests'],
  xp: ['xp'],
  achievements: ['achievements'],
  logs: ['logs'],
  analytics: ['analytics'],
  usage: ['usage'],
  storage: ['storage'],
};

function useInvalidate() {
  const qc = useQueryClient();
  return useCallback(
    (...keys) => {
      keys.flat().forEach((key) => {
        qc.invalidateQueries({ queryKey: Array.isArray(key) ? key : [key] });
      });
    },
    [qc],
  );
}

/** Refresh profile, rewards, quests and analytics after an XP-producing action. */
export function useProgressInvalidate() {
  const qc = useQueryClient();
  const dispatch = useDispatch();
  return useCallback(
    (result, extraKeys = []) => {
      if (result?.xp_awarded) dispatch(addOptimisticXp(result.xp_awarded));
      ['profile', 'quests', 'analytics', 'xp', 'achievements', ...extraKeys].forEach((key) => {
        qc.invalidateQueries({ queryKey: [key] });
      });
      if (result?.level_up) notify.success(`Level up! Level ${result.level}`, { toastId: 'level-up' });
      if (result?.freeze_used) notify.info('A freeze token protected your streak.', { toastId: 'freeze-used' });
    },
    [qc, dispatch],
  );
}

export function useProfile() {
  const dispatch = useDispatch();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: QK.profile,
    queryFn: async () => {
      const profile = await api.getProfile();
      if (api.mode === 'supabase' && profile) {
        // Keep only display preferences in sync with the server profile.
        dispatch(patchProfile(profile));
      }
      return profile;
    },
    staleTime: 30_000,
  });
  useEffect(() => {
    if (query.data) dispatch(setProfile(query.data));
  }, [query.data, dispatch]);
  useEffect(() => {
    if (query.error) notify.error(query.error, { toastId: 'profile-load-error' });
  }, [query.error]);
  const profile = useSelector(selectProfile);
  return { ...query, profile: profile || query.data || null };
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  const dispatch = useDispatch();
  return useMutation({
    mutationFn: (patch) => api.updateProfile(patch),
    onSuccess: (profile) => {
      dispatch(patchProfile(profile));
      qc.setQueryData(QK.profile, profile);
      qc.invalidateQueries({ queryKey: QK.profile });
    },
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Subjects ---------------- */
export function useSubjects() {
  return useQuery({ queryKey: QK.subjects, queryFn: () => api.listSubjects(), staleTime: 30_000 });
}

export function useSubject(id) {
  return useQuery({ queryKey: QK.subject(id), queryFn: () => api.getSubject(id), enabled: Boolean(id), staleTime: 30_000 });
}

export function useCreateSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data) => api.createSubject(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.subjects });
      qc.invalidateQueries({ queryKey: ['analytics'] });
    },
    onError: (e) => notify.error(e),
  });
}

export function useUpdateSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }) => api.updateSubject(id, patch),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: QK.subjects });
      qc.invalidateQueries({ queryKey: QK.subject(data.id) });
    },
    onError: (e) => notify.error(e),
  });
}

export function useDeleteSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.deleteSubject(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.subjects });
      qc.invalidateQueries({ queryKey: ['analytics'] });
      qc.invalidateQueries({ queryKey: QK.mistakes({}) });
      qc.invalidateQueries({ queryKey: QK.attempts({}) });
      qc.invalidateQueries({ queryKey: QK.storage });
    },
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Notes ---------------- */
export function useNotes(subjectId) {
  return useQuery({ queryKey: QK.notes(subjectId), queryFn: () => api.listNotes(subjectId), enabled: Boolean(subjectId), staleTime: 20_000 });
}

export function useCreateNote() {
  const qc = useQueryClient();
  const invalidateProgress = useProgressInvalidate();
  return useMutation({
    mutationFn: (data) => api.createNote(data),
    onSuccess: (note, vars, ctx) => {
      qc.invalidateQueries({ queryKey: QK.notes(note.subject_id) });
      qc.invalidateQueries({ queryKey: QK.storage });
      invalidateProgress({ xp_awarded: 5 });
      ctx?.onSuccess?.(note);
    },
    onError: (e) => notify.error(e),
  });
}

export function useUpdateNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, subjectId, ...patch }) => api.updateNote(id, patch),
    onSuccess: (note, vars) => {
      qc.invalidateQueries({ queryKey: QK.notes(note.subject_id || vars.subjectId) });
      qc.invalidateQueries({ queryKey: QK.storage });
      qc.invalidateQueries({ queryKey: QK.profile });
    },
    onError: (e) => notify.error(e),
  });
}

export function useDeleteNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => api.deleteNote(id),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: QK.notes(vars.subjectId) });
      qc.invalidateQueries({ queryKey: QK.storage });
      qc.invalidateQueries({ queryKey: QK.profile });
    },
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Files ---------------- */
export function useFiles(subjectId) {
  return useQuery({ queryKey: QK.files(subjectId), queryFn: () => api.listFiles(subjectId), enabled: Boolean(subjectId), staleTime: 20_000 });
}

export function useCreateFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data) => api.createFile(data),
    onSuccess: (file) => {
      qc.invalidateQueries({ queryKey: QK.files(file.subject_id) });
      qc.invalidateQueries({ queryKey: QK.storage });
      qc.invalidateQueries({ queryKey: QK.profile });
    },
    onError: (e) => notify.error(e),
  });
}

export function useDeleteFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => api.deleteFile(id),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: QK.files(vars.subjectId) });
      qc.invalidateQueries({ queryKey: QK.storage });
      qc.invalidateQueries({ queryKey: QK.profile });
    },
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Tutor chat ---------------- */
export function useThread(subjectId) {
  return useQuery({ queryKey: QK.thread(subjectId), queryFn: () => api.getOrCreateThread(subjectId), enabled: Boolean(subjectId), staleTime: 60_000 });
}

export function useMessages(threadId) {
  return useInfiniteQuery({
    queryKey: QK.messages(threadId),
    queryFn: ({ pageParam }) => api.listMessages(threadId, { before: pageParam, limit: PAGE_SIZE.chat }),
    initialPageParam: null,
    getNextPageParam: (lastPage) => (lastPage.hasMore && lastPage.messages.length ? lastPage.messages[0].created_at : undefined),
    enabled: Boolean(threadId),
    staleTime: 10_000,
  });
}

export function useAddMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api.addMessage(payload),
    onSuccess: (msg) => {
      qc.invalidateQueries({ queryKey: QK.messages(msg.thread_id) });
    },
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Flashcards ---------------- */
export function useFlashcards(subjectId) {
  return useQuery({ queryKey: QK.flashcards(subjectId), queryFn: () => api.listFlashcards(subjectId), enabled: Boolean(subjectId), staleTime: 20_000 });
}

export function useCreateFlashcards() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ subjectId, cards }) => api.createFlashcards(subjectId, cards),
    onSuccess: (_rows, vars) => {
      qc.invalidateQueries({ queryKey: QK.flashcards(vars.subjectId) });
    },
    onError: (e) => notify.error(e),
  });
}

export function useCreateFlashcard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ subjectId, front, back }) => api.createFlashcard(subjectId, { front, back }),
    onSuccess: (_row, vars) => {
      qc.invalidateQueries({ queryKey: QK.flashcards(vars.subjectId) });
    },
    onError: (e) => notify.error(e),
  });
}

export function useReviewFlashcard() {
  const qc = useQueryClient();
  const invalidateProgress = useProgressInvalidate();
  return useMutation({
    mutationFn: ({ cardId, quality }) => api.reviewFlashcard(cardId, quality),
    onSuccess: (result, vars) => {
      qc.invalidateQueries({ queryKey: QK.flashcards(vars.subjectId) });
      invalidateProgress({ xp_awarded: result?.xp_awarded || 0 });
    },
    onError: (e) => notify.error(e),
  });
}

export function useUpdateFlashcard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, front, back }) => api.updateFlashcard(id, { front, back }),
    onSuccess: (_d, vars) => qc.invalidateQueries({ queryKey: QK.flashcards(vars.subjectId) }),
    onError: (e) => notify.error(e),
  });
}

export function useDeleteFlashcard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => api.deleteFlashcard(id),
    onSuccess: (_d, vars) => qc.invalidateQueries({ queryKey: QK.flashcards(vars.subjectId) }),
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Quizzes ---------------- */
export function useQuizzes(params = {}) {
  return useQuery({ queryKey: QK.quizzes(params), queryFn: () => api.listQuizzes(params), staleTime: 20_000 });
}

export function useSaveQuiz() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data) => api.saveQuiz(data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quizzes'] }),
    onError: (e) => notify.error(e),
  });
}

export function useDeleteQuiz() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.deleteQuiz(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['quizzes'] });
      qc.invalidateQueries({ queryKey: ['attempts'] });
      qc.invalidateQueries({ queryKey: ['subjects'] });
    },
    onError: (e) => notify.error(e),
  });
}

export function useAttempts(params = {}) {
  return useQuery({ queryKey: QK.attempts(params), queryFn: () => api.listAttempts(params), staleTime: 20_000 });
}

export function useSubmitQuiz() {
  const qc = useQueryClient();
  const invalidateProgress = useProgressInvalidate();
  return useMutation({
    mutationFn: (payload) => api.submitQuizAttempt(payload),
    onSuccess: (result) => {
      invalidateProgress(result, ['attempts', 'mistakes', 'quizzes', 'subjects', 'schedule']);
    },
    onError: (e) => notify.error(e),
  });
}

export function useMistakes(params = {}) {
  return useQuery({ queryKey: QK.mistakes(params), queryFn: () => api.listMistakes(params), staleTime: 20_000 });
}

export function useResolveMistake() {
  const qc = useQueryClient();
  const invalidateProgress = useProgressInvalidate();
  return useMutation({
    mutationFn: (id) => api.resolveMistake(id),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['mistakes'] });
      invalidateProgress(result);
    },
    onError: (e) => notify.error(e),
  });
}

export function useDeleteMistake() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.deleteMistake(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['mistakes'] }),
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Schedule ---------------- */
export function useSchedule() {
  return useQuery({ queryKey: QK.schedule, queryFn: () => api.getSchedule(), staleTime: 20_000 });
}

export function useSaveSchedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api.saveSchedule(payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: QK.schedule }),
    onError: (e) => notify.error(e),
  });
}

export function useCompleteScheduleSession() {
  const qc = useQueryClient();
  const invalidateProgress = useProgressInvalidate();
  return useMutation({
    mutationFn: (payload) => api.completeScheduleSession(payload),
    onSuccess: (result) => {
      qc.setQueryData(QK.schedule, (old) => (old ? { ...old, schedule: result.schedule || old.schedule } : old));
      qc.invalidateQueries({ queryKey: QK.schedule });
      invalidateProgress(result, ['logs', 'subjects']);
    },
    onError: (e) => notify.error(e),
  });
}

/* ---------------- Rewards / focus / stats ---------------- */
export function useLogStudySession() {
  const invalidateProgress = useProgressInvalidate();
  return useMutation({
    mutationFn: (payload) => api.logStudySession(payload),
    onSuccess: (result) => invalidateProgress(result, ['logs']),
    onError: (e) => notify.error(e),
  });
}

export function usePurchaseFreeze() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.purchaseFreeze(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.profile });
      qc.invalidateQueries({ queryKey: QK.xp });
    },
    onError: (e) => notify.error(e),
  });
}

export function useXpEvents(limit = 20) {
  return useQuery({ queryKey: [...QK.xp, limit], queryFn: () => api.listXpEvents(limit), staleTime: 20_000 });
}

export function useAchievements() {
  return useQuery({ queryKey: QK.achievements, queryFn: () => api.listAchievements(), staleTime: 30_000 });
}

export function useDailyQuests() {
  return useQuery({ queryKey: QK.quests, queryFn: () => api.getDailyQuests(), staleTime: 20_000 });
}

export function useStudyLogs() {
  return useQuery({ queryKey: QK.logs, queryFn: () => api.listStudyLogs({ limit: 300 }), staleTime: 30_000 });
}

export function useAnalytics() {
  return useQuery({ queryKey: QK.analytics, queryFn: () => api.getAnalytics(), staleTime: 30_000 });
}

export function useUsage() {
  return useQuery({ queryKey: QK.usage, queryFn: () => api.getUsage(), staleTime: 15_000 });
}

export function useStorageBreakdown() {
  return useQuery({ queryKey: QK.storage, queryFn: () => api.getStorageBreakdown(), staleTime: 15_000 });
}

export function useCleanupAudio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.cleanupAudio(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.storage });
      qc.invalidateQueries({ queryKey: QK.profile });
    },
    onError: (e) => notify.error(e),
  });
}

export function useCleanupRawFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.cleanupRawFiles(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QK.storage });
      qc.invalidateQueries({ queryKey: QK.profile });
      qc.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (e) => notify.error(e),
  });
}

export function useExportData() {
  return useMutation({ mutationFn: () => api.exportData(), onError: (e) => notify.error(e) });
}

export function useDeleteAccount() {
  return useMutation({ mutationFn: () => api.deleteAccount(), onError: (e) => notify.error(e) });
}

export function useResetDemo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.resetDemo(),
    onSuccess: () => qc.clear(),
    onError: (e) => notify.error(e),
  });
}

export function useInvalidateQueries() {
  return useInvalidate();
}
