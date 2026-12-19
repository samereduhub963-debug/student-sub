import { configureStore } from '@reduxjs/toolkit';
import uiReducer from './uiSlice';
import quizReducer from './quizSlice';
import timerReducer from './timerSlice';
import profileReducer from './profileSlice';
import { localSet } from '@/lib/utils';

export const store = configureStore({
  reducer: {
    ui: uiReducer,
    quiz: quizReducer,
    timer: timerReducer,
    profile: profileReducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActionPaths: ['meta.arg', 'payload.timestamp'],
        ignoredPaths: ['quiz.startedAt', 'timer.endsAt', 'timer.pendingCompletion.at'],
      },
    }),
});

let saveTimer = null;
store.subscribe(() => {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const state = store.getState();
    localSet('monostudy:ui', {
      theme: state.ui.theme,
      colorMode: state.ui.colorMode,
      themePalette: state.ui.themePalette,
      language: state.ui.language,
      sidebarCollapsed: state.ui.sidebarCollapsed,
    });
    localSet('monostudy:quiz', state.quiz);
    localSet('monostudy:timer', state.timer);
  }, 120);
});

export default store;
