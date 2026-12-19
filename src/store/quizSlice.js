import { createSlice } from '@reduxjs/toolkit';
import { localGet } from '@/lib/utils';

const emptyQuiz = {
  id: null,
  quizId: null,
  subjectId: null,
  subjectTitle: '',
  title: '',
  mode: 'practice',
  language: 'en',
  difficulty: 'mixed',
  questions: [],
  answers: [],
  flagged: [],
  index: 0,
  startedAt: null,
  durationSec: 0,
  status: 'idle', // idle | active | submitted
  result: null,
  source: null,
};

function loadQuiz() {
  const saved = localGet('monostudy:quiz', null);
  if (!saved || !Array.isArray(saved.questions) || saved.questions.length === 0) return emptyQuiz;
  if (saved.status !== 'active' && saved.status !== 'submitted') return emptyQuiz;
  return { ...emptyQuiz, ...saved };
}

const quizSlice = createSlice({
  name: 'quiz',
  initialState: loadQuiz(),
  reducers: {
    startQuiz(state, action) {
      const p = action.payload;
      return {
        ...emptyQuiz,
        id: p.id,
        quizId: p.quizId || null,
        subjectId: p.subjectId || null,
        subjectTitle: p.subjectTitle || '',
        title: p.title || 'Quiz',
        mode: p.mode === 'exam' ? 'exam' : 'practice',
        language: p.language === 'ar' ? 'ar' : 'en',
        difficulty: p.difficulty || 'mixed',
        questions: p.questions || [],
        answers: new Array((p.questions || []).length).fill(''),
        flagged: [],
        index: 0,
        startedAt: Date.now(),
        durationSec: Number(p.durationSec) || 0,
        status: 'active',
        result: null,
        source: p.source || null,
      };
    },
    setAnswer(state, action) {
      if (state.status !== 'active') return;
      const { index, value } = action.payload;
      if (index >= 0 && index < state.questions.length) state.answers[index] = value;
    },
    toggleFlag(state, action) {
      const i = action.payload;
      const at = state.flagged.indexOf(i);
      if (at >= 0) state.flagged.splice(at, 1);
      else state.flagged.push(i);
    },
    setIndex(state, action) {
      const i = Number(action.payload);
      if (i >= 0 && i < state.questions.length) state.index = i;
    },
    nextQuestion(state) {
      if (state.index < state.questions.length - 1) state.index += 1;
    },
    prevQuestion(state) {
      if (state.index > 0) state.index -= 1;
    },
    finishQuiz(state, action) {
      state.status = 'submitted';
      state.result = action.payload || null;
      state.answers = action.payload?.answers || state.answers;
    },
    clearQuiz() {
      return { ...emptyQuiz };
    },
  },
});

export const {
  startQuiz,
  setAnswer,
  toggleFlag,
  setIndex,
  nextQuestion,
  prevQuestion,
  finishQuiz,
  clearQuiz,
} = quizSlice.actions;

export const selectQuiz = (state) => state.quiz;
export default quizSlice.reducer;
