import { AppError } from '@/lib/errors';
import { addDays, clamp, startOfWeek, todayISO, uid } from '@/lib/utils';

const AR_STOP = new Set([
  'في', 'من', 'على', 'إلى', 'عن', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'الذين', 'مع', 'هو', 'هي', 'هم', 'كان', 'كانت',
  'يكون', 'أن', 'إن', 'أو', 'ثم', 'حيث', 'بين', 'كل', 'بعض', 'ما', 'لا', 'لم', 'لن', 'قد', 'عند', 'عندما', 'حتى', 'إذا',
  'كما', 'أي', 'هناك', 'هنا', 'بعد', 'قبل', 'أثناء', 'داخل', 'خارج', 'نحو', 'حول', 'ضد', 'منذ', 'خلال', 'لكن', 'بل', 'إلا',
  'أنه', 'أنها', 'فيه', 'فيها', 'عليه', 'عليها', 'إليه', 'إليها', 'به', 'بها', 'له', 'لها', 'مثل', 'غير', 'سوى', 'جميع',
]);
const EN_STOP = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'your', 'with', 'that', 'this', 'from', 'have', 'has', 'was', 'were',
  'will', 'would', 'can', 'could', 'into', 'onto', 'than', 'then', 'them', 'they', 'their', 'there', 'here', 'when', 'where',
  'which', 'while', 'what', 'who', 'whom', 'whose', 'why', 'how', 'its', 'it', 'is', 'be', 'been', 'being', 'of', 'to', 'in',
  'on', 'at', 'by', 'as', 'or', 'an', 'a', 'do', 'does', 'did', 'done', 'also', 'more', 'most', 'some', 'such', 'only', 'very',
  'each', 'other', 'about', 'after', 'before', 'between', 'through', 'during', 'because', 'used', 'using', 'called', 'known',
]);

function isArabic(text = '') {
  return /[\u0600-\u06FF]/.test(text);
}

function splitSentences(text = '') {
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`|]/g, ' ')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?؟۔])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 28 && s.length < 420);
}

function words(text = '') {
  return String(text)
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

function keywords(text = '') {
  const seen = new Set();
  const scored = new Map();
  words(text).forEach((raw, idx) => {
    const w = raw.toLowerCase().replace(/^[-]+|[-]+$/g, '');
    if (w.length < 3) return;
    if (AR_STOP.has(w) || EN_STOP.has(w)) return;
    const key = w;
    if (seen.has(key)) return;
    seen.add(key);
    const score = (idx < 12 ? 2 : 1) + (raw[0] === raw[0]?.toUpperCase() ? 0.5 : 0) + Math.min(2, w.length / 5);
    scored.set(key, score);
  });
  return [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
}

function displayWord(word, sentence) {
  if (!word) return word;
  const match = sentence.match(new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
  return match ? match[0] : word;
}

function shuffleStable(list, seed = 0) {
  const arr = [...list];
  let s = seed + 7;
  for (let i = arr.length - 1; i > 0; i -= 1) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function negate(sentence, lang) {
  if (lang === 'ar') {
    if (sentence.includes(' هو ')) return sentence.replace(' هو ', ' ليس ');
    if (sentence.includes(' هي ')) return sentence.replace(' هي ', ' ليست ');
    return `${lang === 'ar' ? 'العبارة غير صحيحة: ' : ''}${sentence.replace(/^./, (c) => c)}`;
  }
  if (/\bis\b/.test(sentence)) return sentence.replace(/\bis\b/, 'is not');
  if (/\bare\b/.test(sentence)) return sentence.replace(/\bare\b/, 'are not');
  if (/\bcan\b/.test(sentence)) return sentence.replace(/\bcan\b/, 'cannot');
  if (/\bproduces\b/.test(sentence)) return sentence.replace(/\bproduces\b/, 'does not produce');
  return `${sentence.replace(/[.!?]$/, '')} — this statement is false.`;
}

function pickTopic(payload) {
  return payload.topics || payload.subject_title || (payload.language === 'ar' ? 'الموضوع' : 'the topic');
}

function buildQuiz(payload) {
  const lang = payload.language === 'ar' ? 'ar' : 'en';
  const count = clamp(Number(payload.count) || 10, 5, 30);
  const types = (payload.types?.length ? payload.types : ['mcq', 'true_false', 'fill_blank', 'short_answer']).filter((t) =>
    ['mcq', 'true_false', 'fill_blank', 'short_answer'].includes(t),
  );
  const content = String(payload.content || payload.topics || '').trim();
  let sentences = splitSentences(content);
  const topic = pickTopic(payload);
  if (!sentences.length) {
    sentences = lang === 'ar'
      ? [
          `${topic} موضوع أساسي يحتاج إلى فهم المفاهيم الرئيسية والتفاصيل والأمثلة.`,
          `يمكن تلخيص ${topic} بمراجعة التعريفات ثم الأمثلة ثم التطبيقات.`,
          `يساعد التكرار المتباعد على تثبيت معلومات ${topic} في الذاكرة طويلة المدى.`,
        ]
      : [
          `${topic} is a core topic built from key concepts, definitions, and examples.`,
          `A strong understanding of ${topic} connects the main ideas, supporting details, and applications.`,
          `Spaced review of ${topic} helps move knowledge into long-term memory.`,
        ];
  }
  const allKeywords = keywords(content).filter((k) => k.length > 2);
  const fallbackPool = lang === 'ar'
    ? ['المفهوم الأساسي', 'التعريف العام', 'مثال تطبيقي', 'فكرة مرتبطة']
    : ['the main concept', 'a general definition', 'an applied example', 'a related idea'];
  const pool = allKeywords.length >= 4 ? allKeywords : [...allKeywords, ...fallbackPool].slice(0, 12);

  const questions = [];
  for (let i = 0; i < count; i += 1) {
    const type = types[i % types.length];
    const sentence = sentences[i % sentences.length];
    const kws = keywords(sentence);
    const answerWord = kws[0] || pool[i % pool.length] || topic;
    const display = /^\p{L}+$/u.test(answerWord) ? displayWord(answerWord, sentence) : answerWord;
    const blanked = /^\p{L}+$/u.test(answerWord) ? sentence.replace(new RegExp(answerWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '______') : null;
    const prefix = sentences.length < count ? `${lang === 'ar' ? 'سؤال' : 'Item'} ${Math.floor(i / sentences.length) + 1}: ` : '';

    if (type === 'mcq') {
      const distractors = shuffleStable(pool.filter((k) => k !== answerWord && k !== answerWord.toLowerCase()), i)
        .slice(0, 3)
        .map((d) => (lang === 'ar' ? d : displayWord(d, sentences[(i + 1) % sentences.length] || d)));
      while (distractors.length < 3) distractors.push(lang === 'ar' ? `بديل ${distractors.length + 1}` : `Option ${distractors.length + 1}`);
      const options = shuffleStable([display, ...distractors], i);
      questions.push({
        id: `q${i + 1}`,
        type: 'mcq',
        question: prefix + (blanked || sentence),
        options,
        correctAnswer: display,
        explanation: sentence,
        acceptedAnswers: [],
      });
    } else if (type === 'true_false') {
      const makeFalse = i % 2 === 1;
      const statement = makeFalse ? negate(sentence, lang) : sentence;
      questions.push({
        id: `q${i + 1}`,
        type: 'true_false',
        question: prefix + statement,
        options: ['True', 'False'],
        correctAnswer: makeFalse ? 'false' : 'true',
        explanation: makeFalse ? `The correct statement is: ${sentence}` : sentence,
        acceptedAnswers: [],
      });
    } else if (type === 'fill_blank') {
      questions.push({
        id: `q${i + 1}`,
        type: 'fill_blank',
        question: prefix + (blanked || `${lang === 'ar' ? 'أكمل العبارة التالية: ' : 'Complete the statement: '}${sentence.replace(/[.!?]$/, '')} — ______`),
        options: [],
        correctAnswer: display,
        explanation: sentence,
        acceptedAnswers: [answerWord],
      });
    } else {
      questions.push({
        id: `q${i + 1}`,
        type: 'short_answer',
        question: prefix + (lang === 'ar' ? `اشرح بإيجاز: ${sentence}` : `Briefly explain: ${sentence}`),
        options: [],
        correctAnswer: sentence,
        explanation: `A complete answer should include: ${sentence}`,
        acceptedAnswers: kws.slice(0, 4),
      });
    }
  }
  return { questions, title: payload.title || `${topic} ${lang === 'ar' ? 'اختبار' : 'Quiz'}` };
}

function buildCards(payload) {
  const lang = payload.language === 'ar' ? 'ar' : 'en';
  const count = clamp(Number(payload.count) || 12, 3, 30);
  const content = String(payload.content || payload.topics || '').trim();
  let sentences = splitSentences(content);
  const topic = pickTopic(payload);
  if (!sentences.length) {
    sentences = lang === 'ar'
      ? [`${topic} يحتاج إلى مراجعة التعريفات والأمثلة.`, `أفضل طريقة لتثبيت ${topic} هي الاختبار الذاتي اليومي.`]
      : [`${topic} becomes easier when you review definitions and examples.`, `Daily self-testing is the fastest way to retain ${topic}.`];
  }
  const cards = [];
  for (let i = 0; i < count; i += 1) {
    const sentence = sentences[i % sentences.length];
    const kws = keywords(sentence);
    const kw = kws[0];
    if (i % 2 === 0 && kw) {
      const display = displayWord(kw, sentence);
      const front = sentence.replace(new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '______');
      const q = lang === 'ar' ? `أكمل الفراغ: ${front}` : `Fill in the blank: ${front}`;
      cards.push({ front: q, back: `${display} — ${sentence}` });
    } else {
      cards.push({
        front: lang === 'ar' ? `صح أم خطأ: ${sentence}` : `True or False: ${sentence}`,
        back: lang === 'ar' ? `صحيح. ${sentence}` : `True. ${sentence}`,
      });
    }
  }
  return { cards };
}

function summarize(content, lang) {
  const sentences = splitSentences(content);
  if (!sentences.length) {
    return lang === 'ar'
      ? '- أضف نصًا أطول للحصول على ملخص أفضل.\n- راجع الملاحظات ثم لخّصها بكلماتك.'
      : '- Add more text for a richer summary.\n- Review the notes, then restate them in your own words.';
  }
  const picked = [];
  const seenWords = new Set();
  for (const s of sentences) {
    const ws = keywords(s).slice(0, 4);
    const overlap = ws.filter((w) => seenWords.has(w)).length;
    if (picked.length < 2 || overlap === 0) {
      picked.push(s);
      ws.forEach((w) => seenWords.add(w));
    }
    if (picked.length >= Math.min(6, Math.max(3, Math.ceil(sentences.length / 2)))) break;
  }
  const heading = lang === 'ar' ? '## ملخص سريع' : '## Quick summary';
  return `${heading}\n\n${picked.map((s) => `- ${s}`).join('\n')}`;
}

function demoChatTutor(payload) {
  const lang = payload.language === 'ar' || isArabic(payload.message || '') ? 'ar' : 'en';
  const message = String(payload.message || '');
  const lower = message.toLowerCase();
  const context = String(payload.context || payload.rolling_summary || '').trim();
  const sentences = splitSentences(context);
  const snippets = sentences.slice(0, 4);
  const kws = keywords(context).slice(0, 5);
  const topic = pickTopic(payload);

  const wants = (en, ar) => lower.includes(en) || message.includes(ar);

  if (wants('quiz', 'اختبر')) {
    const s = snippets[0] || `${topic} ${lang === 'ar' ? 'هو الموضوع الذي نراجعه.' : 'is the topic we are reviewing.'}`;
    const k = keywords(s)[0] || topic;
    if (lang === 'ar') {
      const blank = s.replace(new RegExp(k, 'i'), '______');
      return `سؤال سريع (١):\n\n**${blank}**\n\nاكتب إجابتك ثم قل «تحقق» لأصححها معك.`;
    }
    const blank = s.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '______');
    return `Quick question (1):\n\n**${blank}**\n\nWrite your answer, then say “check” and I will review it with you.`;
  }

  if (wants('summar', 'لخص')) {
    return summarize(context || message, lang);
  }

  if (wants('memory', 'trick', 'حيلة', 'احفظ')) {
    const letters = kws.map((w) => (lang === 'ar' ? w[0] : w[0].toUpperCase())).join(lang === 'ar' ? ' - ' : ' · ');
    if (lang === 'ar') {
      return `## حيلة حفظ\n\nخذ الأحرف الأولى من الكلمات المفتاحية: **${letters || 'ا · ع · م'}**.\n\nاربط كل حرف بصورة غريبة أو قصة قصيرة. الصور الغريبة تبقى في الذاكرة أطول من الكلمات المجردة.\n\nالكلمات: ${kws.join('، ') || topic}.`;
    }
    return `## Memory trick\n\nTake the first letters of the key words: **${letters || 'K · E · Y'}**.\n\nAttach each letter to a vivid picture or a tiny story. Strange images stick longer than plain words.\n\nKey words: ${kws.join(', ') || topic}.`;
  }

  if (wants('socratic', 'تلميح', 'hint')) {
    if (lang === 'ar') {
      return `## تلميح سقراطي\n\nاسأل نفسك: ما الذي تعرفه بالتأكيد عن **${topic}**؟ وما الخطوة الأولى التي تربط هذا التعريف بمثال من الواقع؟\n\nفكّر في: ${kws.slice(0, 3).join('، ') || topic}.\n\nحاول كتابة إجابة من سطرين، ثم اسألني مرة أخرى.`;
    }
    return `## Socratic hint\n\nAsk yourself: what do you already know for sure about **${topic}**? What is the first step that connects the definition to a real example?\n\nThink about: ${kws.slice(0, 3).join(', ') || topic}.\n\nTry a two-line answer, then ask me again.`;
  }

  if (lang === 'ar') {
    const points = (snippets.length ? snippets : [`${topic} موضوع يحتاج إلى مراجعة منظمة.`]).slice(0, 3).map((s) => `- ${s}`).join('\n');
    return `## شرح مبسط\n\n${points}\n\n**الفكرة الأساسية:** ابدأ بالتعريف، ثم اربطه بمثال واحد، ثم اختبر نفسك بدون النظر إلى الملاحظات.\n\nهل تريد أن أختبرك في **${topic}** الآن؟`;
  }
  const points = (snippets.length ? snippets : [`${topic} is a topic that benefits from structured review.`]).slice(0, 3).map((s) => `- ${s}`).join('\n');
  return `## Simple explanation\n\n${points}\n\n**Key idea:** Start with the definition, connect it to one concrete example, then test yourself without looking at your notes.\n\nWant me to quiz you on **${topic}** now?`;
}

function buildSchedule(payload) {
  const lang = payload.language === 'ar' ? 'ar' : 'en';
  const inputs = payload.inputs || {};
  const subjects = (payload.subjects || []).filter((s) => s && s.id);
  const days = Array.isArray(inputs.days) && inputs.days.length ? inputs.days : ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'];
  const dailyHours = clamp(Number(inputs.daily_hours) || 2, 1, 12);
  const sessionLength = clamp(Number(inputs.session_length) || 45, 15, 120);
  const breakLength = 10;
  const start = startOfWeek(inputs.start_date ? new Date(`${inputs.start_date}T00:00:00`) : new Date());
  const dayKeyByJs = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const weak = payload.weak_areas || [];
  const weakIds = new Set(weak.map((w) => w.subjectId || w.subject_id));
  const topics = {
    ar: ['المفاهيم الأساسية', 'مراجعة الأخطاء', 'حل تمارين', 'تلخيص واختبار ذاتي', 'مراجعة متباعدة'],
    en: ['Core concepts', 'Mistake review', 'Practice questions', 'Summary & self-test', 'Spaced review'],
  };
  const ordered = [...subjects].sort((a, b) => {
    const wa = (weakIds.has(a.id) ? 2 : 0) + (a.priority === 'high' ? 3 : a.priority === 'medium' ? 2 : 1);
    const wb = (weakIds.has(b.id) ? 2 : 0) + (b.priority === 'high' ? 3 : b.priority === 'medium' ? 2 : 1);
    if (wa !== wb) return wb - wa;
    if (a.exam_date && b.exam_date) return String(a.exam_date).localeCompare(String(b.exam_date));
    return 0;
  });
  if (!ordered.length) {
    ordered.push({ id: null, title: lang === 'ar' ? 'دراسة عامة' : 'General study', priority: 'medium' });
  }
  const studyCount = Math.max(1, Math.floor((dailyHours * 60 + breakLength) / (sessionLength + breakLength)));
  const outDays = [];
  let cursor = 0;
  let blockCounter = 0;
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(start, i);
    const key = dayKeyByJs[date.getDay()];
    const blocks = [];
    if (days.includes(key)) {
      let minutesFromStart = 16 * 60;
      for (let s = 0; s < studyCount; s += 1) {
        const subject = ordered[cursor % ordered.length];
        cursor += 1;
        const startH = Math.floor(minutesFromStart / 60);
        const startM = minutesFromStart % 60;
        const endTotal = minutesFromStart + sessionLength;
        const endH = Math.floor(endTotal / 60);
        const endM = endTotal % 60;
        blockCounter += 1;
        blocks.push({
          id: `blk_${date.getTime()}_${s}`,
          subjectId: subject.id,
          subjectTitle: subject.title,
          topic: (weakIds.has(subject.id) ? (lang === 'ar' ? 'علاج نقطة ضعف' : 'Weak-area repair') : topics[lang][blockCounter % topics[lang].length]),
          start: `${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`,
          end: `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`,
          minutes: sessionLength,
          type: 'study',
          done: false,
          completedAt: null,
          missed: false,
        });
        minutesFromStart = endTotal;
        if (s < studyCount - 1) {
          const bEnd = minutesFromStart + breakLength;
          blocks.push({
            id: `brk_${date.getTime()}_${s}`,
            subjectId: null,
            subjectTitle: lang === 'ar' ? 'استراحة' : 'Break',
            topic: lang === 'ar' ? 'تمدد وتنفس' : 'Stretch and breathe',
            start: `${String(Math.floor(minutesFromStart / 60)).padStart(2, '0')}:${String(minutesFromStart % 60).padStart(2, '0')}`,
            end: `${String(Math.floor(bEnd / 60)).padStart(2, '0')}:${String(bEnd % 60).padStart(2, '0')}`,
            minutes: breakLength,
            type: 'break',
            done: false,
            completedAt: null,
            missed: false,
          });
          minutesFromStart = bEnd;
        }
      }
    }
    outDays.push({ date: todayISO(date), blocks });
  }
  const tips = lang === 'ar'
    ? ['ابدأ بأصعب مادة وأنت في أفضل حالات تركيزك.', 'راجع الأخطاء قبل الجلسة الجديدة بعشر دقائق.', 'لا تفوّت الاستراحة: دماغك يثبّت المعلومات أثناءها.']
    : ['Start with your hardest subject while focus is highest.', 'Spend the first ten minutes reviewing yesterday’s mistakes.', 'Take the full break. Your brain consolidates while you rest.'];
  return { weekStart: todayISO(start), days: outDays, tips };
}

function buildAnalysis(payload) {
  const lang = payload.language === 'ar' ? 'ar' : 'en';
  const metrics = payload.metrics || {};
  const subjects = metrics.subjects || [];
  const weakTopics = metrics.weak_topics || [];
  const totals = metrics.totals || {};
  const avg = Number(totals.average_score) || 0;
  const coverage = clamp(subjects.length * 20, 0, 100);
  const practice = clamp((Number(totals.quizzes) || 0) * 10, 0, 100);
  let readiness = Math.round(avg * 0.55 + coverage * 0.2 + practice * 0.25);
  if (Number(totals.mistakes_open) > 5) readiness = Math.max(20, readiness - 8);
  readiness = clamp(readiness, 0, 100);

  const weakestConcepts = weakTopics.slice(0, 5).map((w) => ({
    topic: w.topic,
    subject: w.subject || '',
    reason: lang === 'ar' ? `تكرر الخطأ ${w.wrong_count || 1} مرة في الاختبارات الأخيرة.` : `Missed ${w.wrong_count || 1} time(s) in recent quizzes.`,
  }));
  if (!weakestConcepts.length && subjects.length) {
    const lowest = [...subjects].sort((a, b) => a.accuracy - b.accuracy)[0];
    weakestConcepts.push({
      topic: lowest.subject_title,
      subject: lowest.subject_title,
      reason: lang === 'ar' ? `أقل مادة في الدقة (${lowest.accuracy}٪).` : `Lowest accuracy subject (${lowest.accuracy}%).`,
    });
  }
  const focusOrder = weakestConcepts.map((c, i) => ({
    order: i + 1,
    topic: c.topic,
    subject: c.subject,
    minutes: i === 0 ? 45 : 30,
    reason: lang === 'ar' ? 'ابدأ بها لأنها الأكثر تأثيرًا في درجتك.' : 'Start here: it has the highest impact on your score.',
  }));

  let paceWarning = '';
  const deadlines = payload.exam_deadlines || [];
  const now = new Date();
  for (const d of deadlines) {
    if (!d?.date) continue;
    const days = Math.ceil((new Date(`${d.date}T00:00:00`) - now) / 86400000);
    if (days >= 0 && days <= 14) {
      if (lang === 'ar') {
        paceWarning = `امتحان «${d.title || 'المادة'}» بعد ${days} يومًا. خصص جلستين إضافيتين هذا الأسبوع وراجع الأخطاء أولًا.`;
      } else {
        paceWarning = `“${d.title || 'Your exam'}” is in ${days} day(s). Add two extra sessions this week and review mistakes first.`;
      }
      if (readiness < 65) readiness = Math.max(10, readiness - 5);
      break;
    }
  }

  const summary = lang === 'ar'
    ? `دقتك الحالية ${avg}٪. ركّز أولًا على ${weakestConcepts[0]?.topic || 'المفاهيم الأساسية'}، ثم أعد الاختبار على الأخطاء. الجاهزية المتوقعة ${readiness}٪.`
    : `Your current accuracy is ${avg}%. Focus first on ${weakestConcepts[0]?.topic || 'the core concepts'}, then retry your mistakes. Estimated readiness: ${readiness}%.`;

  return {
    readiness,
    summary,
    weakestConcepts,
    focusOrder,
    paceWarning,
    studyTip: lang === 'ar'
      ? 'اختبر نفسك بدل إعادة القراءة. استدعاء المعلومة من الذاكرة يقويها أكثر.'
      : 'Test yourself instead of rereading. Pulling an idea from memory strengthens it more.',
  };
}

function demoAssistant(payload) {
  const lang = payload.language === 'ar' ? 'ar' : 'en';
  const ws = payload.workspace && typeof payload.workspace === 'object' ? payload.workspace : {};
  const message = String(payload.message || '').trim();
  const lower = message.toLowerCase();
  const subjects = Array.isArray(ws.subjects) ? ws.subjects : [];
  const notes = Array.isArray(ws.notes) ? ws.notes : [];
  const files = Array.isArray(ws.files) ? ws.files : [];
  const quizzes = Array.isArray(ws.quizzes) ? ws.quizzes : [];
  const profile = ws.profile || {};
  const actions = [];
  const ar = lang === 'ar';

  // Appearance changes
  const palette = ['purple', 'blue', 'orange', 'monochrome'].find((p) => lower.includes(p) || (p === 'monochrome' && (lower.includes('black and white') || message.includes('أبيض وأسود'))));
  const mode = /\bdark\b|داكن|ليلي/.test(lower) ? 'dark' : /\bsystem\b|النظام/.test(lower) ? 'system' : /\blight\b|فاتح/.test(lower) ? 'light' : null;
  const langReq = /\barabic\b|العربية|عربي/.test(lower) ? 'ar' : /\benglish\b|الإنجليزية|إنجليزي/.test(lower) ? 'en' : null;
  const appearance = {};
  if (palette && /(theme|palette|color|لون|ألوان|لوحة|مظهر)/.test(lower)) appearance.palette = palette;
  if (mode && /(mode|theme|appearance|dark|light|system|مظهر|وضع|داكن|فاتح|النظام)/.test(lower)) appearance.color_mode = mode;
  if (langReq && /(language|english|arabic|لغة|العربية|الإنجليزية|عربي|إنجليزي)/.test(lower)) appearance.language = langReq;
  if (Object.keys(appearance).length) {
    actions.push({ type: 'change_appearance', summary: ar ? 'تغيير إعدادات المظهر أو اللغة' : 'Change appearance or language settings', payload: appearance });
  }

  // Create subject
  if (!actions.length) {
    const m = message.match(/(?:create|add|new)\s+(?:a\s+)?subject(?:\s+(?:called|named))?\s*[:\-]?\s*(.+)/i) || message.match(/(?:أنشئ|أضف|اضف)\s+(?:مادة|مقرر)\s*(?:باسم|اسمها)?\s*[:\-]?\s*(.+)/);
    if (m && m[1]) {
      const title = m[1].trim().replace(/^["']|["']$/g, '').slice(0, 80);
      if (title) actions.push({ type: 'create_subject', summary: ar ? `إنشاء مادة: ${title}` : `Create subject: ${title}`, payload: { title } });
    }
  }

  // Create note linked to a known subject name
  if (!actions.length && /(note|ملاحظة)/.test(lower) && !/delete|احذف/.test(lower)) {
    const subject = subjects.find((s) => lower.includes(String(s.title || '').toLowerCase()) || message.includes(s.title || '__'));
    if (subject) {
      const bodyText = message.replace(/^.*?[:：]/, '').trim() || message;
      actions.push({
        type: 'create_note',
        summary: ar ? `إضافة ملاحظة إلى ${subject.title}` : `Add a note to ${subject.title}`,
        payload: { subject_id: subject.id, type: 'written', title: (ar ? 'ملاحظة من المساعد' : 'Assistant note').slice(0, 80), content: bodyText.slice(0, 4000) },
      });
    }
  }

  if (!actions.length && /(freeze|تجميد)/.test(lower) && /(buy|purchase|use|شراء|اشتر|استخدم)/.test(lower)) {
    actions.push({ type: 'purchase_freeze', summary: ar ? 'شراء رمز تجميد' : 'Buy a streak freeze token', payload: {} });
  }
  if (!actions.length && /(clean|cleanup|free).*(storage|space)|تنظيف.*تخزين|فرغ.*مساحة/.test(lower + ' ' + message)) {
    actions.push({ type: 'storage_cleanup', summary: ar ? 'تنظيف الملفات الخام لتوفير المساحة' : 'Clean raw files to free Storage', payload: { scope: 'all' } });
  }

  const lines = [];
  if (ar) {
    lines.push(`مرحبًا${profile.full_name ? ` ${profile.full_name}` : ''}! هذه لمحة سريعة عن مساحتك:`);
    lines.push(`- المواد: ${subjects.length} · الملاحظات: ${notes.length} · الملفات: ${files.length} · الاختبارات: ${quizzes.length}`);
    lines.push(`- نقاط الخبرة: ${profile.xp || 0} · المستوى: ${profile.level || 1} · السلسلة: ${profile.streak || 0}`);
    if (subjects.length) lines.push(`- المواد: ${subjects.slice(0, 5).map((s) => s.title).join('، ')}`);
    lines.push(actions.length ? '\nجهزت بطاقة تأكيد للتغيير المطلوب. راجعها واضغط تأكيد أو إلغاء.' : '\nاسألني عن أي شيء في دراستك أو عن التطبيق.');
  } else {
    lines.push(`Hi${profile.full_name ? ` ${profile.full_name}` : ''}! Here is a quick look at your workspace:`);
    lines.push(`- Subjects: ${subjects.length} · Notes: ${notes.length} · Files: ${files.length} · Quizzes: ${quizzes.length}`);
    lines.push(`- XP: ${profile.xp || 0} · Level: ${profile.level || 1} · Streak: ${profile.streak || 0}`);
    if (subjects.length) lines.push(`- Subjects: ${subjects.slice(0, 5).map((s) => s.title).join(', ')}`);
    lines.push(actions.length ? '\nI prepared a confirmation card for that change. Review it, then press Confirm or Cancel.' : '\nAsk me anything about your studies or how to use the app.');
  }
  return { reply: lines.join('\n'), actions };
}

export async function runDemoAi(action, payload, { signal } = {}) {
  await new Promise((resolve, reject) => {
    const t = setTimeout(resolve, 420);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(t);
        reject(new AppError('cancelled', 'Aborted'));
        return;
      }
      signal.addEventListener('abort', () => {
        clearTimeout(t);
        reject(new AppError('cancelled', 'Aborted'));
      }, { once: true });
    }
  });
  if (signal?.aborted) throw new AppError('cancelled', 'Aborted');

  switch (action) {
    case 'generate_quiz':
      return buildQuiz(payload);
    case 'generate_flashcards':
      return buildCards(payload);
    case 'chat_tutor':
      return { reply: demoChatTutor(payload) };
    case 'summarize_notes': {
      const lang = payload.language === 'ar' ? 'ar' : 'en';
      const summary = summarize(payload.content || payload.text || '', lang);
      return { summary, keyPoints: splitSentences(payload.content || '').slice(0, 5) };
    }
    case 'analyze_performance':
      return buildAnalysis(payload);
    case 'generate_schedule':
      return buildSchedule(payload);
    case 'transcribe_or_ocr':
      throw new AppError('demoOnly', 'Transcription and OCR need the Supabase Edge Function.');
    case 'assistant_chat':
      return demoAssistant(payload);
    case 'assistant_chat':
      return demoAssistant(payload);
    default:
      throw new AppError('unknown', `Unknown AI action: ${action}`);
  }
}
