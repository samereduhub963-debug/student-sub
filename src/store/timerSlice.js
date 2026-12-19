import { createSlice } from '@reduxjs/toolkit';
import { localGet, uid } from '@/lib/utils';

const saved = localGet('monostudy:timer', null);

const defaults = {
  mode: 'focus', // focus | shortBreak | longBreak
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  remaining: 25 * 60,
  running: false,
  endsAt: null,
  round: 1,
  subjectId: null,
  completedFocus: 0,
  pendingCompletion: null,
};

function durationFor(mode, s) {
  if (mode === 'focus') return s.focusMinutes * 60;
  if (mode === 'longBreak') return s.longBreakMinutes * 60;
  return s.breakMinutes * 60;
}

const initialState = saved
  ? {
      ...defaults,
      ...saved,
      // If the app was closed while running, keep the end time so the timer can finish on return.
      remaining: saved.running && saved.endsAt ? Math.max(0, Math.ceil((saved.endsAt - Date.now()) / 1000)) : saved.remaining,
    }
  : defaults;

const timerSlice = createSlice({
  name: 'timer',
  initialState,
  reducers: {
    startTimer(state, action) {
      if (state.running) return;
      if (state.remaining <= 0) state.remaining = durationFor(state.mode, state);
      state.subjectId = action.payload?.subjectId ?? state.subjectId;
      state.running = true;
      state.endsAt = Date.now() + state.remaining * 1000;
    },
    pauseTimer(state) {
      if (!state.running) return;
      state.remaining = Math.max(0, Math.ceil(((state.endsAt || Date.now()) - Date.now()) / 1000));
      state.running = false;
      state.endsAt = null;
    },
    resumeTimer(state) {
      if (state.running || state.remaining <= 0) return;
      state.running = true;
      state.endsAt = Date.now() + state.remaining * 1000;
    },
    resetTimer(state) {
      state.running = false;
      state.endsAt = null;
      state.remaining = durationFor(state.mode, state);
    },
    setTimerMode(state, action) {
      const mode = ['focus', 'shortBreak', 'longBreak'].includes(action.payload) ? action.payload : 'focus';
      state.mode = mode;
      state.running = false;
      state.endsAt = null;
      state.remaining = durationFor(mode, state);
    },
    setDurations(state, action) {
      const { focusMinutes, breakMinutes, longBreakMinutes } = action.payload || {};
      if (focusMinutes) state.focusMinutes = Math.min(90, Math.max(5, Number(focusMinutes)));
      if (breakMinutes) state.breakMinutes = Math.min(30, Math.max(1, Number(breakMinutes)));
      if (longBreakMinutes) state.longBreakMinutes = Math.min(60, Math.max(5, Number(longBreakMinutes)));
      if (!state.running) state.remaining = durationFor(state.mode, state);
    },
    setTimerSubject(state, action) {
      state.subjectId = action.payload || null;
    },
    tick(state) {
      if (!state.running || !state.endsAt) return;
      const left = Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
      state.remaining = left;
      if (left <= 0) {
        state.running = false;
        state.endsAt = null;
        state.pendingCompletion = {
          id: uid('focus'),
          mode: state.mode,
          minutes: Math.round(durationFor(state.mode, state) / 60),
          subjectId: state.subjectId,
          at: Date.now(),
        };
      }
    },
    acknowledgeCompletion(state) {
      const done = state.pendingCompletion;
      state.pendingCompletion = null;
      if (!done) return;
      if (done.mode === 'focus') {
        state.completedFocus += 1;
        state.round = (state.round % 4) + 1;
        state.mode = state.round === 1 ? 'longBreak' : 'shortBreak';
      } else {
        state.mode = 'focus';
      }
      state.remaining = durationFor(state.mode, state);
      state.running = false;
      state.endsAt = null;
    },
    skipTimer(state) {
      state.pendingCompletion = null;
      state.running = false;
      state.endsAt = null;
      if (state.mode === 'focus') {
        state.mode = state.round === 4 ? 'longBreak' : 'shortBreak';
      } else {
        state.mode = 'focus';
      }
      state.remaining = durationFor(state.mode, state);
    },
  },
});

export const {
  startTimer,
  pauseTimer,
  resumeTimer,
  resetTimer,
  setTimerMode,
  setDurations,
  setTimerSubject,
  tick,
  acknowledgeCompletion,
  skipTimer,
} = timerSlice.actions;

export const selectTimer = (state) => state.timer;
export default timerSlice.reducer;
