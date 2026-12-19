import { normalizeText } from './utils';

const strip = (s) => normalizeText(s).replace(/[.!؟?،,;:؛'"“”()\-_/\\]/g, '').trim();

export function isAnswerCorrect(question, answer) {
  const user = normalizeText(answer ?? '');
  if (!user) return false;
  const type = question.type;
  const expected = normalizeText(question.correctAnswer ?? '');
  if (type === 'mcq' || type === 'true_false') return user === expected;
  if (type === 'fill_blank') {
    const accepted = [question.correctAnswer, ...(question.acceptedAnswers || [])].map(strip).filter(Boolean);
    return accepted.some((a) => strip(user) === a);
  }
  const accepted = [question.correctAnswer, ...(question.acceptedAnswers || [])].map(normalizeText).filter(Boolean);
  if (accepted.some((a) => a === user || (a.length > 3 && (user.includes(a) || a.includes(user))))) return true;
  const words = user.split(' ').filter((w) => w.length > 2);
  const targetWords = new Set(expected.split(' ').filter((w) => w.length > 2));
  const hits = words.filter((w) => targetWords.has(w)).length;
  return words.length >= 3 && hits / Math.max(1, Math.min(words.length, targetWords.size)) >= 0.5;
}

/** Normalize AI output into the strict question shape used by the runner. */
export function normalizeQuestions(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.questions) ? raw.questions : [];
  const allowed = ['mcq', 'true_false', 'short_answer', 'fill_blank'];
  const out = [];
  list.forEach((q, i) => {
    if (!q || typeof q !== 'object') return;
    const type = allowed.includes(q.type) ? q.type : null;
    const question = String(q.question || q.prompt || '').trim();
    if (!type || !question) return;
    let options = Array.isArray(q.options) ? q.options.map((o) => String(o ?? '').trim()).filter(Boolean) : [];
    let correct = q.correctAnswer ?? q.answer ?? q.correct_answer;
    if (typeof correct === 'boolean') correct = correct ? 'true' : 'false';
    correct = String(correct ?? '').trim();
    if (!correct) return;
    if (type === 'true_false') {
      const c = correct.toLowerCase();
      const isTrue = ['true', 'صح', 'صحيح', 'yes', 'نعم'].includes(c);
      const isFalse = ['false', 'خطأ', 'غير صحيح', 'no', 'لا'].includes(c);
      if (!isTrue && !isFalse) return;
      correct = isTrue ? 'true' : 'false';
      options = ['True', 'False'];
    }
    if (type === 'mcq') {
      options = [...new Set(options)];
      if (options.length < 2 || options.length > 6) return;
      const match = options.find((o) => normalizeText(o) === normalizeText(correct));
      if (!match) return;
      correct = match;
    }
    if (type === 'fill_blank' || type === 'short_answer') options = [];
    const accepted = Array.isArray(q.acceptedAnswers ?? q.accepted_answers)
      ? (q.acceptedAnswers ?? q.accepted_answers).map((a) => String(a ?? '').trim()).filter(Boolean)
      : [];
    out.push({
      id: String(q.id || `q${i + 1}`),
      type,
      question,
      options,
      correctAnswer: correct,
      explanation: String(q.explanation || '').trim(),
      acceptedAnswers: accepted,
    });
  });
  return out;
}

export function scoreAttempt(questions = [], graded = []) {
  const map = new Map((graded || []).map((g) => [Number(g.index), Boolean(g.correct)]));
  return questions.map((q, i) => ({ index: i, correct: map.has(i) ? map.get(i) : false }));
}
