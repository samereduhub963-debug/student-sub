export const APP_VERSION = '1.0.0';

export const STORAGE_SOFT_CAP_BYTES =
  Number(import.meta.env.VITE_STORAGE_SOFT_CAP_MB || 200) * 1024 * 1024;
// 0 = no daily limit. Set VITE_AI_DAILY_LIMIT to a positive number to show/enable a limit.
export const AI_DAILY_LIMIT = Number(import.meta.env.VITE_AI_DAILY_LIMIT || 0);
// Google sign-in stays hidden until Supabase has a Google Client ID and Secret.
// Set VITE_ENABLE_GOOGLE_AUTH=true to show the button again.
export const GOOGLE_AUTH_ENABLED = import.meta.env.VITE_ENABLE_GOOGLE_AUTH === 'true';

export const AI_PRIMARY_MODEL = import.meta.env.VITE_AI_PRIMARY_MODEL || 'gemini-3.5-flash-lite';
export const AI_FALLBACK_MODELS = (
  import.meta.env.VITE_AI_FALLBACK_MODELS || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export const MAX_FILE_MB = 20;
export const MAX_IMAGE_MB = 15;
export const MAX_AUDIO_SECONDS = 300;
export const MAX_IMAGE_WIDTH = 1280;
export const IMAGE_QUALITY = 0.74;

export const SUBJECT_ICONS = [
  'BookOpen',
  'FlaskConical',
  'Calculator',
  'Globe2',
  'Code2',
  'Languages',
  'HeartPulse',
  'Scale',
  'Palette',
  'Music',
  'Atom',
  'Brain',
  'Landmark',
  'Leaf',
  'Cpu',
  'GraduationCap',
];

export const PRIORITIES = ['low', 'medium', 'high'];

export const QUIZ_TYPES = ['mcq', 'true_false', 'short_answer', 'fill_blank'];
export const DIFFICULTIES = ['easy', 'medium', 'hard', 'mixed'];

export const WEEK_DAYS = [
  { key: 'mon', jsDay: 1 },
  { key: 'tue', jsDay: 2 },
  { key: 'wed', jsDay: 3 },
  { key: 'thu', jsDay: 4 },
  { key: 'fri', jsDay: 5 },
  { key: 'sat', jsDay: 6 },
  { key: 'sun', jsDay: 0 },
];

export const XP_RULES = {
  quizComplete: 20,
  quizHighScore: 15,
  quizPerfect: 25,
  focusSession: 15,
  scheduleSession: 15,
  flashcardReview: 2,
  noteWritten: 5,
  dailyQuest: 20,
  mistakeMastered: 5,
};

export const FREEZE_COST = 150;
export const MAX_FREEZE_TOKENS = 3;

export const PAGE_SIZE = {
  notes: 20,
  chat: 15,
  attempts: 10,
  xp: 20,
  mistakes: 20,
};

export const CHAT_PROMPTS = [
  { key: 'chipExplain', prompt: 'Explain the most important idea in this subject as simply as possible, with one example.' },
  { key: 'chipQuiz', prompt: 'Quiz me verbally on this subject. Ask one question at a time and wait for my answer.' },
  { key: 'chipSummarize', prompt: 'Summarize the key points of this subject in a short, structured list.' },
  { key: 'chipMemory', prompt: 'Give me a memorable trick or analogy for the hardest concept in this subject.' },
  { key: 'chipSocratic', prompt: 'Give me a Socratic hint for the topic I am studying. Do not reveal the answer at once.' },
];
