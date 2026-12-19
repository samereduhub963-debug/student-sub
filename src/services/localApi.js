import { localGet, localSet, uid, todayISO, addDays, startOfWeek, normalizeText, clamp } from '@/lib/utils';
import { levelFromXp, questsForDay, FREEZE_COST, MAX_FREEZE_TOKENS } from '@/lib/gamification';
import { AI_DAILY_LIMIT, STORAGE_SOFT_CAP_BYTES, MAX_AUDIO_SECONDS, XP_RULES } from '@/lib/constants';
import { AppError } from '@/lib/errors';

const DB_KEY = 'monostudy:demoDb:v3';
const DEMO_USER = 'demo-user';

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const delay = (ms = 160) => new Promise((r) => setTimeout(r, ms));
const iso = (d) => new Date(d).toISOString();
const dateOnly = (offsetDays = 0) => todayISO(addDays(new Date(), offsetDays));

function createSeed() {
  const now = new Date();
  const createdAt = iso(addDays(now, -24));
  const subjBio = 'subj_bio';
  const subjChem = 'subj_chem';
  const subjHist = 'subj_hist';
  const weekStart = todayISO(startOfWeek(now));

  const q = (id, type, question, options, correctAnswer, explanation, acceptedAnswers = []) => ({
    id,
    type,
    question,
    options,
    correctAnswer,
    explanation,
    acceptedAnswers,
  });

  const bioQuestions = [
    q('q1', 'mcq', 'Which organelle is known as the powerhouse of the cell?', ['Mitochondrion', 'Ribosome', 'Golgi apparatus', 'Lysosome'], 'Mitochondrion', 'Mitochondria produce most of the cell’s ATP through cellular respiration.'),
    q('q2', 'true_false', 'Mitosis produces two genetically identical daughter cells.', ['True', 'False'], 'true', 'Mitosis is an equational division: two daughter cells get the same chromosome set as the parent cell.'),
    q('q3', 'fill_blank', 'The process by which a cell divides its nucleus is called ______.', [], 'mitosis', 'Mitosis is nuclear division that produces two identical nuclei.', ['mitosis']),
    q('q4', 'short_answer', 'Name one difference between mitosis and meiosis.', [], 'Mitosis produces two identical diploid cells; meiosis produces four genetically different haploid cells.', 'Mitosis keeps the chromosome number (diploid → diploid). Meiosis halves it and creates genetic variation.', ['diploid', 'haploid', 'genetically different', 'four cells', 'two identical']),
    q('q5', 'mcq', 'What is the main product of photosynthesis?', ['Glucose', 'Carbon dioxide', 'Water', 'ATP'], 'Glucose', 'Photosynthesis uses light, water, and CO₂ to make glucose and release oxygen.'),
  ];

  const bioReviewQuestions = [
    q('r1', 'mcq', 'Where does translation occur?', ['Ribosome', 'Nucleus', 'Mitochondrion', 'Vacuole'], 'Ribosome', 'Ribosomes read mRNA and assemble amino acids into proteins.'),
    q('r2', 'true_false', 'Diffusion requires ATP energy.', ['True', 'False'], 'false', 'Diffusion is passive transport: molecules move down their concentration gradient without ATP.'),
    q('r3', 'fill_blank', 'The movement of water across a membrane is called ______.', [], 'osmosis', 'Osmosis is the diffusion of water through a selectively permeable membrane.', ['osmosis']),
    q('r4', 'mcq', 'In which phase of mitosis do chromosomes line up at the cell equator?', ['Metaphase', 'Prophase', 'Anaphase', 'Telophase'], 'Metaphase', 'Metaphase is the “middle” stage: chromosomes align on the metaphase plate.'),
    q('r5', 'short_answer', 'What is the main function of the Golgi apparatus?', [], 'It modifies, sorts, and packages proteins and lipids for transport.', 'The Golgi receives vesicles from the ER, modifies their contents, and sends them to their destination.', ['modify', 'package', 'sort', 'protein']),
  ];

  const chemQuestions = [
    q('c1', 'mcq', 'Which functional group is found in alcohols?', ['Hydroxyl (–OH)', 'Carboxyl (–COOH)', 'Carbonyl (C=O)', 'Amino (–NH₂)'], 'Hydroxyl (–OH)', 'Alcohols contain a hydroxyl group bonded to a saturated carbon.'),
    q('c2', 'mcq', 'What is the general formula of alkanes?', ['CnH2n+2', 'CnH2n', 'CnH2n−2', 'CnH2nO'], 'CnH2n+2', 'Alkanes are saturated hydrocarbons with the general formula CnH2n+2.'),
    q('c3', 'true_false', 'Alkenes contain at least one carbon–carbon double bond.', ['True', 'False'], 'true', 'The double bond is what makes an alkene unsaturated.'),
    q('c4', 'fill_blank', 'A benzene ring has ______ delocalised electrons.', [], '6', 'Six π electrons are delocalised above and below the planar benzene ring.', ['6', 'six']),
  ];

  const notes = [
    {
      id: 'note_bio_membrane',
      user_id: DEMO_USER,
      subject_id: subjBio,
      type: 'written',
      title: 'Cell Membrane & Transport',
      content: `## The fluid mosaic model\n\nThe cell membrane is a **phospholipid bilayer** with proteins, cholesterol, and carbohydrates floating in it.\n\n### Transport types\n- **Passive transport** — no ATP needed: diffusion, osmosis, facilitated diffusion.\n- **Active transport** — uses ATP to move substances against a gradient.\n- **Endocytosis / exocytosis** — bulk transport in vesicles.\n\n> Memory hook: *Passive = downhill. Active = uphill and pays the ATP bill.*`,
      transcript: '',
      summary: '',
      storage_path: null,
      mime_type: null,
      size_bytes: 0,
      created_at: iso(addDays(now, -6)),
      updated_at: iso(addDays(now, -2)),
    },
    {
      id: 'note_bio_mitosis',
      user_id: DEMO_USER,
      subject_id: subjBio,
      type: 'written',
      title: 'Mitosis vs Meiosis',
      content: `## Mitosis\n- One division → **two identical diploid** cells.\n- Used for growth and repair.\n- Stages: **PMAT** — Prophase, Metaphase, Anaphase, Telophase.\n\n## Meiosis\n- Two divisions → **four genetically different haploid** cells.\n- Used for gametes (sperm and egg).\n- Crossing over in prophase I creates variation.\n\n| Feature | Mitosis | Meiosis |\n| --- | --- | --- |\n| Daughter cells | 2 | 4 |\n| Ploidy | Diploid | Haploid |\n| Genetic result | Identical | Different |`,
      transcript: '',
      summary: '',
      storage_path: null,
      mime_type: null,
      size_bytes: 0,
      created_at: iso(addDays(now, -5)),
      updated_at: iso(addDays(now, -3)),
    },
    {
      id: 'note_bio_voice',
      user_id: DEMO_USER,
      subject_id: subjBio,
      type: 'voice',
      title: 'Photosynthesis quick recap',
      content: '',
      transcript:
        'Photosynthesis happens in the chloroplast. The light reactions happen in the thylakoid membranes and make ATP and NADPH. The Calvin cycle happens in the stroma and uses that energy to turn carbon dioxide into glucose. Oxygen is released as a by-product when water is split.',
      summary:
        '- Chloroplast: thylakoids (light reactions) and stroma (Calvin cycle).\n- Light reactions make ATP and NADPH.\n- Calvin cycle fixes CO₂ into glucose; O₂ is released.',
      storage_path: null,
      mime_type: 'audio/webm',
      size_bytes: 0,
      created_at: iso(addDays(now, -4)),
      updated_at: iso(addDays(now, -4)),
    },
    {
      id: 'note_chem_groups',
      user_id: DEMO_USER,
      subject_id: subjChem,
      type: 'written',
      title: 'Functional Groups Cheat Sheet',
      content: `## Common functional groups\n\n- **Hydroxyl (–OH):** alcohols\n- **Carboxyl (–COOH):** carboxylic acids\n- **Carbonyl (C=O):** aldehydes and ketones\n- **Amino (–NH₂):** amines\n\n### Naming tip\nFind the longest carbon chain, then give the functional group the lowest possible number.`,
      transcript: '',
      summary: '',
      storage_path: null,
      mime_type: null,
      size_bytes: 0,
      created_at: iso(addDays(now, -7)),
      updated_at: iso(addDays(now, -4)),
    },
    {
      id: 'note_hist_revolution',
      user_id: DEMO_USER,
      subject_id: subjHist,
      type: 'written',
      title: 'Industrial Revolution: Causes',
      content: `## Why Britain first?\n- **Coal and iron** were close to each other.\n- **Capital** from trade and colonial markets.\n- **Agricultural revolution** freed up labor.\n- **Stable political system** protected property and patents.\n\n### Key invention\nThe steam engine turned coal into reliable power for factories and railways.`,
      transcript: '',
      summary: '',
      storage_path: null,
      mime_type: null,
      size_bytes: 0,
      created_at: iso(addDays(now, -9)),
      updated_at: iso(addDays(now, -6)),
    },
  ];

  const files = [
    {
      id: 'file_bio',
      user_id: DEMO_USER,
      subject_id: subjBio,
      name: 'Cell_Division_Summary.pdf',
      mime_type: 'application/pdf',
      size_bytes: 0,
      storage_path: null,
      extracted_text:
        'Cell division allows organisms to grow, repair tissues, and reproduce. Mitosis produces two genetically identical diploid cells and is used for growth and repair. Meiosis produces four genetically different haploid cells called gametes. Before mitosis, DNA is copied during interphase. In prophase chromosomes condense, in metaphase they align at the equator, in anaphase sister chromatids separate, and in telophase two nuclei form. Cytokinesis then divides the cytoplasm.',
      page_count: 3,
      page_range: '1-3',
      keep_raw: false,
      created_at: iso(addDays(now, -5)),
    },
  ];

  const quizzes = [
    { id: 'quiz_bio_1', user_id: DEMO_USER, subject_id: subjBio, title: 'Cell Biology Check-in', difficulty: 'medium', mode: 'practice', source_type: 'notes', source_label: 'Cell Biology notes', questions: bioQuestions, created_at: iso(addDays(now, -3)) },
    { id: 'quiz_bio_2', user_id: DEMO_USER, subject_id: subjBio, title: 'Cell Biology Review', difficulty: 'mixed', mode: 'exam', source_type: 'file', source_label: 'Cell_Division_Summary.pdf', questions: bioReviewQuestions, created_at: iso(addDays(now, -8)) },
    { id: 'quiz_chem_1', user_id: DEMO_USER, subject_id: subjChem, title: 'Functional Groups Drill', difficulty: 'easy', mode: 'practice', source_type: 'notes', source_label: 'Functional Groups Cheat Sheet', questions: chemQuestions, created_at: iso(addDays(now, -5)) },
  ];

  const attempts = [
    { id: 'att_bio_1', user_id: DEMO_USER, quiz_id: 'quiz_bio_1', subject_id: subjBio, answers: ['Mitochondrion', 'false', 'mitosis', 'Mitosis has two divisions', 'Glucose'], score: 3, total: 5, duration_seconds: 212, completed_at: iso(addDays(now, -3)) },
    { id: 'att_bio_2', user_id: DEMO_USER, quiz_id: 'quiz_bio_2', subject_id: subjBio, answers: ['Ribosome', 'true', 'osmosis', 'Metaphase', 'It modifies and packages proteins'], score: 4, total: 5, duration_seconds: 410, completed_at: iso(addDays(now, -8)) },
    { id: 'att_chem_1', user_id: DEMO_USER, quiz_id: 'quiz_chem_1', subject_id: subjChem, answers: ['Hydroxyl (–OH)', 'CnH2n', 'true', '6'], score: 3, total: 4, duration_seconds: 165, completed_at: iso(addDays(now, -5)) },
  ];

  const mistakes = [
    { id: 'mis_bio_q2', user_id: DEMO_USER, subject_id: subjBio, question: bioQuestions[1], wrong_count: 1, last_wrong_at: iso(addDays(now, -3)), resolved: false, resolved_at: null },
    { id: 'mis_bio_q4', user_id: DEMO_USER, subject_id: subjBio, question: bioQuestions[3], wrong_count: 1, last_wrong_at: iso(addDays(now, -3)), resolved: false, resolved_at: null },
    { id: 'mis_chem_c2', user_id: DEMO_USER, subject_id: subjChem, question: chemQuestions[1], wrong_count: 1, last_wrong_at: iso(addDays(now, -5)), resolved: false, resolved_at: null },
    { id: 'mis_bio_r2', user_id: DEMO_USER, subject_id: subjBio, question: bioReviewQuestions[1], wrong_count: 1, last_wrong_at: iso(addDays(now, -8)), resolved: true, resolved_at: iso(addDays(now, -4)) },
  ];

  const cards = [
    ['card_1', subjBio, 'Which organelle is the powerhouse of the cell?', 'Mitochondrion — it produces ATP through cellular respiration.', 0],
    ['card_2', subjBio, 'What does the cell membrane control?', 'What enters and leaves the cell. It is a selectively permeable phospholipid bilayer.', 0],
    ['card_3', subjBio, 'How does mitosis differ from meiosis?', 'Mitosis: 2 identical diploid cells. Meiosis: 4 genetically different haploid cells.', 1],
    ['card_4', subjBio, 'Where does translation occur?', 'On the ribosome, which reads mRNA and builds a protein.', 0],
    ['card_5', subjBio, 'What is osmosis?', 'The diffusion of water across a selectively permeable membrane.', 2],
    ['card_6', subjBio, 'What are the products of photosynthesis?', 'Glucose and oxygen (using light, water, and carbon dioxide).', 4],
    ['card_7', subjChem, 'What functional group defines alcohols?', 'The hydroxyl group (–OH).', 0],
    ['card_8', subjChem, 'General formula of alkanes?', 'CnH2n+2 — saturated hydrocarbons.', 1],
    ['card_9', subjChem, 'What is a benzene ring?', 'A planar ring of six carbons with six delocalised π electrons.', 3],
  ].map(([id, subject_id, front, back, dueOffset]) => ({
    id,
    user_id: DEMO_USER,
    subject_id,
    front,
    back,
    ease: 2.5,
    interval_days: 1,
    repetitions: 1,
    due_date: dateOnly(dueOffset),
    created_at: iso(addDays(now, -4)),
    updated_at: iso(addDays(now, -4)),
  }));

  const scheduleDays = buildDemoSchedule(now, weekStart, [subjBio, subjChem, subjHist], [], true);

  const xpEvents = [];
  let xpTotal = 0;
  const pushXp = (amount, reason, refId, offsetDays) => {
    xpEvents.push({ id: uid('xp'), user_id: DEMO_USER, amount, reason, ref_id: refId, created_at: iso(addDays(now, offsetDays)) });
    xpTotal += amount;
  };
  pushXp(20, 'quiz_complete', 'att_bio_2', -8);
  pushXp(15, 'quiz_high_score', 'att_bio_2', -8);
  pushXp(5, 'mistake_mastered', 'mis_bio_r2', -8);
  pushXp(20, 'quiz_complete', 'att_chem_1', -5);
  pushXp(15, 'quiz_high_score', 'att_chem_1', -5);
  pushXp(20, 'quiz_complete', 'att_bio_1', -3);
  pushXp(5, 'note_written', 'note_hist_revolution', -6);
  pushXp(5, 'note_written', 'note_bio_membrane', -6);
  pushXp(5, 'note_written', 'note_bio_mitosis', -5);
  pushXp(5, 'note_written', 'note_chem_groups', -7);
  pushXp(15, 'focus_session', 'seed_focus_1', -6);
  pushXp(15, 'focus_session', 'seed_focus_2', -4);
  pushXp(15, 'focus_session', 'seed_focus_3', -2);
  pushXp(15, 'focus_session', 'seed_focus_4', -1);
  pushXp(15, 'focus_session', 'seed_focus_today', 0);
  pushXp(20, 'daily_quest', 'seed_quest_1', -1);

  const studyLogs = [
    { id: 'log_1', user_id: DEMO_USER, subject_id: subjBio, ref_id: 'seed_focus_1', kind: 'focus', minutes: 25, xp_awarded: 15, created_at: iso(addDays(now, -6)) },
    { id: 'log_2', user_id: DEMO_USER, subject_id: subjChem, ref_id: 'seed_focus_2', kind: 'focus', minutes: 25, xp_awarded: 15, created_at: iso(addDays(now, -4)) },
    { id: 'log_3', user_id: DEMO_USER, subject_id: subjBio, ref_id: 'seed_focus_3', kind: 'focus', minutes: 25, xp_awarded: 15, created_at: iso(addDays(now, -2)) },
    { id: 'log_4', user_id: DEMO_USER, subject_id: subjHist, ref_id: 'seed_focus_4', kind: 'focus', minutes: 25, xp_awarded: 15, created_at: iso(addDays(now, -1)) },
    { id: 'log_5', user_id: DEMO_USER, subject_id: subjBio, ref_id: 'seed_focus_today', kind: 'focus', minutes: 25, xp_awarded: 15, created_at: iso(now) },
  ];

  const profile = {
    id: DEMO_USER,
    full_name: 'Demo Learner',
    language: 'en',
    theme: 'light',
    theme_palette: 'monochrome',
    color_mode: 'light',
    daily_goal_minutes: 30,
    exam_deadlines: [{ title: 'Biology Final', date: dateOnly(12) }],
    xp: xpTotal,
    level: levelFromXp(xpTotal),
    streak: 3,
    longest_streak: 5,
    last_study_date: dateOnly(-1),
    freeze_tokens: 1,
    storage_used_bytes: 0,
    storage_cap_bytes: STORAGE_SOFT_CAP_BYTES,
    ai_model_preference: 'auto',
    ai_fallback_log: [],
    onboarding_complete: true,
    created_at: createdAt,
    updated_at: iso(now),
  };

  const db = {
    profile,
    subjects: [
      { id: subjBio, user_id: DEMO_USER, title: 'Cell Biology', description: 'Cells, organelles, mitosis, and energy.', icon: 'Brain', exam_date: dateOnly(12), priority: 'high', progress: 62, archived: false, created_at: iso(addDays(now, -12)), updated_at: iso(addDays(now, -1)) },
      { id: subjChem, user_id: DEMO_USER, title: 'Organic Chemistry', description: 'Functional groups, bonding, and reactions.', icon: 'FlaskConical', exam_date: dateOnly(20), priority: 'medium', progress: 38, archived: false, created_at: iso(addDays(now, -10)), updated_at: iso(addDays(now, -2)) },
      { id: subjHist, user_id: DEMO_USER, title: 'World History', description: 'Revolutions, empires, and modern ideas.', icon: 'Landmark', exam_date: dateOnly(34), priority: 'low', progress: 75, archived: false, created_at: iso(addDays(now, -14)), updated_at: iso(addDays(now, -4)) },
    ],
    notes,
    files,
    quizzes,
    quiz_attempts: attempts,
    mistakes,
    flashcards: cards,
    chat_threads: [
      { id: 'thread_bio', user_id: DEMO_USER, subject_id: subjBio, title: 'Cell Biology Tutor', rolling_summary: 'We discussed the cell membrane, passive vs active transport, and the stages of mitosis.', created_at: iso(addDays(now, -2)), updated_at: iso(addDays(now, -1)) },
    ],
    chat_messages: [
      { id: 'msg_1', user_id: DEMO_USER, thread_id: 'thread_bio', role: 'user', content: 'Explain passive and active transport simply.', created_at: iso(addDays(now, -2)) },
      { id: 'msg_2', user_id: DEMO_USER, thread_id: 'thread_bio', role: 'assistant', content: 'Think of a hill.\n\n- **Passive transport** lets molecules roll **downhill** (from high to low concentration). No energy is needed. Examples: diffusion, osmosis, facilitated diffusion.\n- **Active transport** pushes molecules **uphill** (from low to high concentration). That costs ATP. Example: the sodium–potassium pump.\n\n> Passive goes with the gradient. Active goes against it and pays the energy bill.', created_at: iso(addDays(now, -2)) },
    ],
    study_schedules: [
      { id: 'sched_demo', user_id: DEMO_USER, week_start: weekStart, inputs: { days: ['mon', 'tue', 'wed', 'thu', 'sat', 'sun'], daily_hours: 2, session_length: 45 }, schedule: { days: scheduleDays, tips: ['Review Cell Biology first: it has the nearest exam.', 'Keep the last 10 minutes of each block for active recall.'] }, created_at: iso(addDays(now, -1)), updated_at: iso(now) },
    ],
    study_logs: studyLogs,
    xp_events: xpEvents,
    user_achievements: [
      { id: 'ach_1', user_id: DEMO_USER, achievement_key: 'first_quiz', unlocked_at: iso(addDays(now, -8)) },
      { id: 'ach_2', user_id: DEMO_USER, achievement_key: 'streak_3', unlocked_at: iso(addDays(now, -2)) },
    ],
    daily_quests: [],
    usage_counters: [],
    ai_fallback_log: [],
    blobs: {},
  };
  recalcStorage(db);
  db.profile.level = levelFromXp(db.profile.xp);
  return db;
}

function buildDemoSchedule(now, weekStart, subjectIds, weakWeights = [], markPast = true) {
  const titles = { subj_bio: 'Cell Biology', subj_chem: 'Organic Chemistry', subj_hist: 'World History' };
  const topics = {
    subj_bio: ['Cell membrane & transport', 'Mitosis vs meiosis', 'Photosynthesis', 'Practice weak areas'],
    subj_chem: ['Functional groups', 'Alkanes and alkenes', 'Benzene & bonding', 'Mixed practice'],
    subj_hist: ['Causes of the Industrial Revolution', 'Reform movements', 'Source questions', 'Timed essay plan'],
  };
  const weights = Object.fromEntries(weakWeights.map((w) => [w.subjectId, w.weight || 1]));
  const start = new Date(`${weekStart}T00:00:00`);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(start, i);
    const isPast = markPast && date < new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const blocks = [];
    if (date.getDay() === 5) {
      days.push({ date: todayISO(date), blocks });
      continue;
    }
    const count = i % 2 === 0 ? 2 : 1;
    for (let b = 0; b < count; b += 1) {
      const subjectId = subjectIds[(i + b) % subjectIds.length] || subjectIds[0];
      if (!subjectId) break;
      const startHour = 17 + b * 2;
      const startAt = `${String(startHour).padStart(2, '0')}:00`;
      const endAt = `${String(startHour).padStart(2, '0')}:45`;
      const done = isPast && (i + b) % 3 !== 0;
      blocks.push({
        id: `blk_${i}_${b}`,
        subjectId,
        subjectTitle: titles[subjectId] || 'Study',
        topic: (topics[subjectId] || ['Review'])[(i + b + (weights[subjectId] ? 1 : 0)) % 4],
        start: startAt,
        end: endAt,
        minutes: 45,
        type: 'study',
        done,
        completedAt: done ? iso(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 18)) : null,
        missed: isPast && !done,
      });
    }
    days.push({ date: todayISO(date), blocks });
  }
  return days;
}

function readDb() {
  let db = localGet(DB_KEY, null);
  if (!db || !db.profile) {
    db = createSeed();
    localSet(DB_KEY, db);
  }
  if (!db.blobs) db.blobs = {};
  return db;
}

function writeDb(db) {
  localSet(DB_KEY, db);
  return db;
}

function mutate(fn) {
  const db = readDb();
  const result = fn(db);
  writeDb(db);
  return result;
}

function recalcStorage(db) {
  const noteBytes = db.notes.reduce((sum, n) => sum + (n.storage_path ? Number(n.size_bytes) || 0 : 0), 0);
  const fileBytes = db.files.reduce((sum, f) => sum + (f.storage_path ? Number(f.size_bytes) || 0 : 0), 0);
  db.profile.storage_used_bytes = noteBytes + fileBytes;
  return db.profile.storage_used_bytes;
}

function emptyMetrics() {
  return { quizzes: 0, notes: 0, cards: 0, focus_minutes: 0, schedule_sessions: 0 };
}

function computeMetrics(db, day) {
  const metrics = emptyMetrics();
  const inDay = (ts) => todayISO(new Date(ts)) === day;
  metrics.quizzes = db.quiz_attempts.filter((a) => a.user_id === DEMO_USER && inDay(a.completed_at)).length;
  metrics.notes = db.notes.filter((n) => n.user_id === DEMO_USER && inDay(n.created_at)).length;
  metrics.cards = db.xp_events.filter((e) => e.user_id === DEMO_USER && e.reason === 'flashcard_review' && inDay(e.created_at)).length;
  metrics.focus_minutes = db.study_logs.filter((l) => l.user_id === DEMO_USER && l.kind === 'focus' && inDay(l.created_at)).reduce((s, l) => s + (Number(l.minutes) || 0), 0);
  metrics.schedule_sessions = db.study_logs.filter((l) => l.user_id === DEMO_USER && l.kind === 'schedule' && inDay(l.created_at)).length;
  return metrics;
}

function addXp(db, amount, reason, refId = null, at = new Date()) {
  if (!amount) return;
  db.xp_events.push({ id: uid('xp'), user_id: DEMO_USER, amount, reason, ref_id: refId, created_at: iso(at) });
  db.profile.xp = Math.max(0, Number(db.profile.xp) + amount);
  db.profile.level = levelFromXp(db.profile.xp);
  db.profile.updated_at = iso(at);
}

function unlock(db, key, at = new Date()) {
  if (db.user_achievements.some((a) => a.user_id === DEMO_USER && a.achievement_key === key)) return null;
  db.user_achievements.push({ id: uid('ach'), user_id: DEMO_USER, achievement_key: key, unlocked_at: iso(at) });
  return key;
}

function unlockLevelBadge(db, at = new Date()) {
  const unlocked = [];
  if (db.profile.level >= 5) {
    const k = unlock(db, 'level_5', at);
    if (k) unlocked.push(k);
  }
  return unlocked;
}

function touchStreak(db, at = new Date()) {
  const today = todayISO(at);
  const yesterday = dateOnlyFrom(at, -1);
  const p = db.profile;
  let freezeUsed = false;
  const prevXp = p.xp;
  let levelUp = false;
  if (p.last_study_date === today) return { freezeUsed, levelUp, prevXp };
  if (p.last_study_date === yesterday) {
    p.streak = (Number(p.streak) || 0) + 1;
  } else if (p.last_study_date && p.last_study_date < yesterday) {
    if (Number(p.freeze_tokens) > 0) {
      p.freeze_tokens -= 1;
      p.streak = (Number(p.streak) || 0) + 1;
      freezeUsed = true;
    } else {
      p.streak = 1;
    }
  } else {
    p.streak = 1;
  }
  p.last_study_date = today;
  p.longest_streak = Math.max(Number(p.longest_streak) || 0, p.streak);
  return { freezeUsed, levelUp, prevXp };
}

function dateOnlyFrom(date, offset) {
  return todayISO(addDays(date, offset));
}

function syncQuests(db, at = new Date()) {
  const day = todayISO(at);
  const defs = questsForDay(at);
  const metrics = computeMetrics(db, day);
  for (const def of defs) {
    let row = db.daily_quests.find((q) => q.user_id === DEMO_USER && q.day === day && q.quest_key === def.key);
    if (!row) {
      row = { user_id: DEMO_USER, day, quest_key: def.key, completed: false, completed_at: null };
      db.daily_quests.push(row);
    }
    if (!row.completed && metrics[def.metric] >= def.target) {
      row.completed = true;
      row.completed_at = iso(at);
      addXp(db, def.xp, 'daily_quest', `${day}:${def.key}`, at);
    }
  }
}

function updateStreakAchievements(db, at = new Date()) {
  const unlocked = [];
  const streak = Number(db.profile.streak) || 0;
  if (streak >= 3) { const k = unlock(db, 'streak_3', at); if (k) unlocked.push(k); }
  if (streak >= 7) { const k = unlock(db, 'streak_7', at); if (k) unlocked.push(k); }
  if (streak >= 30) { const k = unlock(db, 'streak_30', at); if (k) unlocked.push(k); }
  const hour = at.getHours();
  if (hour < 8) { const k = unlock(db, 'early_scholar', at); if (k) unlocked.push(k); }
  if (hour >= 22) { const k = unlock(db, 'night_scholar', at); if (k) unlocked.push(k); }
  return unlocked;
}

function gradeQuestion(question, answer) {
  const user = normalizeText(answer ?? '');
  if (!user) return false;
  const type = question.type;
  const expected = normalizeText(question.correctAnswer ?? '');
  if (type === 'mcq' || type === 'true_false') return user === expected;
  if (type === 'fill_blank') {
    const accepted = [question.correctAnswer, ...(question.acceptedAnswers || [])].map(normalizeText).filter(Boolean);
    return accepted.some((a) => user === a || user.replace(/[.!؟?،,]/g, '') === a.replace(/[.!؟?،,]/g, ''));
  }
  // short answer: accept the model answer, any listed keyword, or strong overlap
  const accepted = [question.correctAnswer, ...(question.acceptedAnswers || [])].map(normalizeText).filter(Boolean);
  if (accepted.some((a) => a === user || (a.length > 3 && (user.includes(a) || a.includes(user))))) return true;
  const words = user.split(' ').filter((w) => w.length > 2);
  const targetWords = new Set(expected.split(' ').filter((w) => w.length > 2));
  const hits = words.filter((w) => targetWords.has(w)).length;
  return words.length >= 3 && hits / Math.max(1, Math.min(words.length, targetWords.size)) >= 0.5;
}

function computeAnalytics(db) {
  const attempts = db.quiz_attempts.filter((a) => a.user_id === DEMO_USER);
  const mistakes = db.mistakes.filter((m) => m.user_id === DEMO_USER);
  const logs = db.study_logs.filter((l) => l.user_id === DEMO_USER && l.kind === 'focus');
  const bySubject = {};
  for (const a of attempts) {
    const s = (bySubject[a.subject_id] ||= { subjectId: a.subject_id, correct: 0, total: 0, attempts: 0 });
    s.correct += a.score;
    s.total += a.total;
    s.attempts += 1;
  }
  const weakMap = {};
  for (const m of mistakes.filter((x) => !x.resolved)) {
    const topic = `${m.question.type === 'true_false' ? 'True / False' : m.question.type === 'fill_blank' ? 'Fill in the blank' : m.question.type === 'short_answer' ? 'Short answer' : 'Multiple choice'} · ${(m.question.question || '').slice(0, 42)}`;
    weakMap[topic] = (weakMap[topic] || 0) + (m.wrong_count || 1);
  }
  return {
    totals: {
      quizzes: attempts.length,
      average_score: attempts.length ? Math.round((attempts.reduce((s, a) => s + a.score / Math.max(1, a.total), 0) / attempts.length) * 100) : 0,
      study_minutes: logs.reduce((s, l) => s + (Number(l.minutes) || 0), 0),
      mistakes_open: mistakes.filter((m) => !m.resolved).length,
      mistakes_resolved: mistakes.filter((m) => m.resolved).length,
    },
    subjects: Object.values(bySubject).map((s) => ({
      subject_id: s.subjectId,
      subject_title: db.subjects.find((x) => x.id === s.subjectId)?.title || 'Subject',
      accuracy: Math.round((s.correct / Math.max(1, s.total)) * 100),
      attempts: s.attempts,
      correct: s.correct,
      total: s.total,
    })),
    trend: attempts
      .slice()
      .sort((a, b) => new Date(a.completed_at) - new Date(b.completed_at))
      .map((a) => ({ id: a.id, date: a.completed_at, score: Math.round((a.score / Math.max(1, a.total)) * 100), subject_id: a.subject_id })),
    weak_topics: Object.entries(weakMap).sort((a, b) => b[1] - a[1]).map(([topic, count]) => ({ topic, wrong_count: count })),
    mastered_topics: mistakes.filter((m) => m.resolved).map((m) => ({ topic: (m.question.question || '').slice(0, 60), subject_id: m.subject_id })),
  };
}

export const localApi = {
  mode: 'demo',

  async getProfile() {
    await delay(60);
    return mutate((db) => {
      syncQuests(db);
      db.profile.level = levelFromXp(db.profile.xp);
      return clone(db.profile);
    });
  },

  async updateProfile(patch) {
    await delay(100);
    return mutate((db) => {
      Object.assign(db.profile, patch, { updated_at: iso(new Date()) });
      if (patch.xp != null) db.profile.level = levelFromXp(patch.xp);
      return clone(db.profile);
    });
  },

  async listSubjects() {
    await delay(80);
    const db = readDb();
    return clone(
      db.subjects
        .filter((s) => s.user_id === DEMO_USER)
        .map((s) => ({
          ...s,
          _counts: {
            notes: db.notes.filter((n) => n.subject_id === s.id).length,
            files: db.files.filter((f) => f.subject_id === s.id).length,
            quizzes: db.quizzes.filter((q) => q.subject_id === s.id).length,
          },
        }))
        .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)),
    );
  },

  async getSubject(id) {
    await delay(60);
    const db = readDb();
    const subject = db.subjects.find((s) => s.id === id && s.user_id === DEMO_USER);
    if (!subject) return null;
    return clone(subject);
  },

  async createSubject(data) {
    await delay(120);
    return mutate((db) => {
      const now = iso(new Date());
      const subject = {
        id: uid('subj'),
        user_id: DEMO_USER,
        title: data.title,
        description: data.description || '',
        icon: data.icon || 'BookOpen',
        exam_date: data.exam_date || null,
        priority: data.priority || 'medium',
        progress: clamp(Number(data.progress) || 0, 0, 100),
        archived: false,
        created_at: now,
        updated_at: now,
      };
      db.subjects.unshift(subject);
      return clone(subject);
    });
  },

  async updateSubject(id, patch) {
    await delay(100);
    return mutate((db) => {
      const subject = db.subjects.find((s) => s.id === id && s.user_id === DEMO_USER);
      if (!subject) throw new AppError('notFound');
      Object.assign(subject, patch, { updated_at: iso(new Date()) });
      return clone(subject);
    });
  },

  async deleteSubject(id) {
    await delay(120);
    mutate((db) => {
      const subject = db.subjects.find((s) => s.id === id && s.user_id === DEMO_USER);
      if (!subject) throw new AppError('notFound');
      const quizIds = db.quizzes.filter((q) => q.subject_id === id).map((q) => q.id);
      const threadIds = db.chat_threads.filter((t) => t.subject_id === id).map((t) => t.id);
      db.subjects = db.subjects.filter((s) => s.id !== id);
      db.notes = db.notes.filter((n) => n.subject_id !== id);
      db.files = db.files.filter((f) => f.subject_id !== id);
      db.quizzes = db.quizzes.filter((q) => q.subject_id !== id);
      db.quiz_attempts = db.quiz_attempts.filter((a) => !quizIds.includes(a.quiz_id));
      db.mistakes = db.mistakes.filter((m) => m.subject_id !== id);
      db.flashcards = db.flashcards.filter((c) => c.subject_id !== id);
      db.chat_threads = db.chat_threads.filter((t) => t.subject_id !== id);
      db.chat_messages = db.chat_messages.filter((m) => !threadIds.includes(m.thread_id));
      db.study_logs = db.study_logs.map((l) => (l.subject_id === id ? { ...l, subject_id: null } : l));
      recalcStorage(db);
    });
    return true;
  },

  async listNotes(subjectId) {
    await delay(70);
    const db = readDb();
    return clone(db.notes.filter((n) => n.subject_id === subjectId && n.user_id === DEMO_USER).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)));
  },

  async createNote(data) {
    await delay(110);
    return mutate((db) => {
      const now = iso(new Date());
      const note = {
        id: data.id || uid('note'),
        user_id: DEMO_USER,
        subject_id: data.subject_id,
        type: data.type || 'written',
        title: data.title || 'Untitled note',
        content: data.content || '',
        transcript: data.transcript || '',
        summary: data.summary || '',
        storage_path: data.storage_path || null,
        mime_type: data.mime_type || null,
        size_bytes: data.storage_path ? Number(data.size_bytes) || 0 : 0,
        created_at: now,
        updated_at: now,
      };
      db.notes.unshift(note);
      recalcStorage(db);
      addXp(db, XP_RULES.noteWritten, 'note_written', note.id, new Date());
      if (db.notes.filter((n) => n.user_id === DEMO_USER).length >= 10) unlock(db, 'note_master');
      syncQuests(db);
      return clone(note);
    });
  },

  async updateNote(id, patch) {
    await delay(90);
    return mutate((db) => {
      const note = db.notes.find((n) => n.id === id && n.user_id === DEMO_USER);
      if (!note) throw new AppError('notFound');
      Object.assign(note, patch, { updated_at: iso(new Date()) });
      if (patch.storage_path === null) note.size_bytes = 0;
      recalcStorage(db);
      return clone(note);
    });
  },

  async deleteNote(id) {
    await delay(100);
    mutate((db) => {
      db.notes = db.notes.filter((n) => !(n.id === id && n.user_id === DEMO_USER));
      recalcStorage(db);
    });
    return true;
  },

  async listFiles(subjectId) {
    await delay(70);
    const db = readDb();
    return clone(db.files.filter((f) => f.subject_id === subjectId && f.user_id === DEMO_USER).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
  },

  async createFile(data) {
    await delay(110);
    return mutate((db) => {
      const file = {
        id: data.id || uid('file'),
        user_id: DEMO_USER,
        subject_id: data.subject_id,
        name: data.name,
        mime_type: data.mime_type || 'application/octet-stream',
        size_bytes: data.storage_path ? Number(data.size_bytes) || 0 : 0,
        storage_path: data.storage_path || null,
        extracted_text: data.extracted_text || '',
        page_count: Number(data.page_count) || 0,
        page_range: data.page_range || '',
        keep_raw: Boolean(data.storage_path),
        created_at: iso(new Date()),
      };
      db.files.unshift(file);
      recalcStorage(db);
      return clone(file);
    });
  },

  async deleteFile(id) {
    await delay(100);
    mutate((db) => {
      db.files = db.files.filter((f) => !(f.id === id && f.user_id === DEMO_USER));
      recalcStorage(db);
    });
    return true;
  },

  async getOrCreateThread(subjectId) {
    await delay(70);
    return mutate((db) => {
      let thread = db.chat_threads.find((t) => t.subject_id === subjectId && t.user_id === DEMO_USER);
      if (!thread) {
        const now = iso(new Date());
        thread = { id: uid('thread'), user_id: DEMO_USER, subject_id: subjectId, title: 'Tutor chat', rolling_summary: '', created_at: now, updated_at: now };
        db.chat_threads.push(thread);
      }
      return clone(thread);
    });
  },

  async listMessages(threadId, { before = null, limit = 15 } = {}) {
    await delay(70);
    const db = readDb();
    let rows = db.chat_messages.filter((m) => m.thread_id === threadId && m.user_id === DEMO_USER).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (before) rows = rows.filter((m) => new Date(m.created_at) < new Date(before));
    const page = rows.slice(-limit);
    return clone({ messages: page, hasMore: rows.length > page.length });
  },

  async addMessage({ thread_id, role, content }) {
    await delay(60);
    return mutate((db) => {
      const msg = { id: uid('msg'), user_id: DEMO_USER, thread_id, role, content, created_at: iso(new Date()) };
      db.chat_messages.push(msg);
      const thread = db.chat_threads.find((t) => t.id === thread_id);
      if (thread) thread.updated_at = iso(new Date());
      return clone(msg);
    });
  },

  async updateThreadSummary(threadId, rolling_summary) {
    await delay(40);
    mutate((db) => {
      const thread = db.chat_threads.find((t) => t.id === threadId);
      if (thread) {
        thread.rolling_summary = rolling_summary;
        thread.updated_at = iso(new Date());
      }
    });
    return true;
  },

  async clearThread(threadId) {
    await delay(80);
    mutate((db) => {
      db.chat_messages = db.chat_messages.filter((m) => !(m.thread_id === threadId && m.user_id === DEMO_USER));
      const thread = db.chat_threads.find((t) => t.id === threadId && t.user_id === DEMO_USER);
      if (thread) {
        thread.rolling_summary = '';
        thread.updated_at = iso(new Date());
      }
    });
    return true;
  },

  async listFlashcards(subjectId) {
    await delay(70);
    const db = readDb();
    return clone(db.flashcards.filter((c) => c.subject_id === subjectId && c.user_id === DEMO_USER).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date))));
  },

  async createFlashcards(subjectId, cards) {
    await delay(120);
    return mutate((db) => {
      const due = todayISO();
      const now = iso(new Date());
      const rows = cards.map((c) => ({
        id: uid('card'),
        user_id: DEMO_USER,
        subject_id: subjectId,
        front: c.front,
        back: c.back,
        ease: 2.5,
        interval_days: 0,
        repetitions: 0,
        due_date: due,
        created_at: now,
        updated_at: now,
      }));
      db.flashcards.push(...rows);
      return clone(rows);
    });
  },

  async createFlashcard(subjectId, { front, back }) {
    return this.createFlashcards(subjectId, [{ front, back }]).then((rows) => rows[0]);
  },

  async reviewFlashcard(cardId, quality) {
    await delay(80);
    return mutate((db) => {
      const card = db.flashcards.find((c) => c.id === cardId && c.user_id === DEMO_USER);
      if (!card) throw new AppError('notFound');
      const q = clamp(Number(quality) || 0, 0, 5);
      let ease = Number(card.ease) || 2.5;
      let reps = Number(card.repetitions) || 0;
      let interval = Number(card.interval_days) || 0;
      if (q < 3) {
        reps = 0;
        interval = 1;
      } else {
        if (reps === 0) interval = 1;
        else if (reps === 1) interval = 6;
        else interval = Math.max(1, Math.round(interval * ease));
        reps += 1;
        ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
      }
      card.ease = Math.round(ease * 100) / 100;
      card.repetitions = reps;
      card.interval_days = interval;
      card.due_date = todayISO(addDays(new Date(), interval));
      card.updated_at = iso(new Date());
      const todayReviews = db.xp_events.filter((e) => e.user_id === DEMO_USER && e.reason === 'flashcard_review' && todayISO(new Date(e.created_at)) === todayISO()).length;
      let xp = 0;
      if (todayReviews < 40) {
        xp = XP_RULES.flashcardReview;
        addXp(db, xp, 'flashcard_review', card.id);
      }
      const totalReviews = db.xp_events.filter((e) => e.user_id === DEMO_USER && e.reason === 'flashcard_review').length;
      if (totalReviews >= 50) unlock(db, 'card_shark');
      syncQuests(db);
      return clone({ card, xp_awarded: xp, next_due: card.due_date });
    });
  },

  async deleteFlashcard(id) {
    await delay(80);
    mutate((db) => {
      db.flashcards = db.flashcards.filter((c) => !(c.id === id && c.user_id === DEMO_USER));
    });
    return true;
  },

  async listQuizzes({ subjectId = null, limit = 30 } = {}) {
    await delay(70);
    const db = readDb();
    let rows = db.quizzes.filter((q) => q.user_id === DEMO_USER);
    if (subjectId) rows = rows.filter((q) => q.subject_id === subjectId);
    return clone(
      rows
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limit)
        .map((q) => ({
          ...q,
          subject_title: db.subjects.find((s) => s.id === q.subject_id)?.title || '',
          attempts_count: db.quiz_attempts.filter((a) => a.quiz_id === q.id).length,
        })),
    );
  },

  async getQuiz(id) {
    const db = readDb();
    return clone(db.quizzes.find((q) => q.id === id && q.user_id === DEMO_USER) || null);
  },

  async saveQuiz(data) {
    await delay(90);
    return mutate((db) => {
      const quiz = {
        id: data.id || uid('quiz'),
        user_id: DEMO_USER,
        subject_id: data.subject_id || null,
        title: data.title || 'Quiz',
        difficulty: data.difficulty || 'mixed',
        mode: data.mode || 'practice',
        source_type: data.source_type || 'topics',
        source_label: data.source_label || '',
        questions: data.questions || [],
        created_at: iso(new Date()),
      };
      db.quizzes.unshift(quiz);
      return clone(quiz);
    });
  },

  async submitQuizAttempt({ quiz_id, answers, duration_seconds = 0 }) {
    await delay(260);
    return mutate((db) => {
      const quiz = db.quizzes.find((q) => q.id === quiz_id && q.user_id === DEMO_USER);
      if (!quiz) throw new AppError('notFound');
      const now = new Date();
      const questions = quiz.questions || [];
      const graded = questions.map((q, i) => ({ index: i, correct: gradeQuestion(q, answers?.[i] ?? '') }));
      const score = graded.filter((g) => g.correct).length;
      const total = questions.length;
      let xp = XP_RULES.quizComplete;
      if (total > 0 && score / total >= 0.8) xp += XP_RULES.quizHighScore;
      if (total > 0 && score === total) xp += XP_RULES.quizPerfect;

      const prevXp = db.profile.xp;
      const prevLevel = db.profile.level;
      const attempt = {
        id: uid('att'),
        user_id: DEMO_USER,
        quiz_id,
        subject_id: quiz.subject_id,
        answers: clone(answers || []),
        score,
        total,
        duration_seconds: Math.max(0, Number(duration_seconds) || 0),
        completed_at: iso(now),
      };
      db.quiz_attempts.push(attempt);

      let mistakesAdded = 0;
      let resolvedCount = 0;
      questions.forEach((q, i) => {
        if (!graded[i].correct) {
          const existing = db.mistakes.find((m) => !m.resolved && m.question.question === q.question && m.user_id === DEMO_USER);
          if (existing) {
            existing.wrong_count = (Number(existing.wrong_count) || 1) + 1;
            existing.last_wrong_at = iso(now);
            existing.question = clone(q);
          } else {
            db.mistakes.unshift({ id: uid('mis'), user_id: DEMO_USER, subject_id: quiz.subject_id, question: clone(q), wrong_count: 1, last_wrong_at: iso(now), resolved: false, resolved_at: null });
          }
          mistakesAdded += 1;
        } else {
          const resolved = db.mistakes.find((m) => !m.resolved && m.user_id === DEMO_USER && m.question.question === q.question);
          if (resolved) {
            resolved.resolved = true;
            resolved.resolved_at = iso(now);
            resolvedCount += 1;
          }
        }
      });
      if (resolvedCount > 0) xp += resolvedCount * XP_RULES.mistakeMastered;
      addXp(db, xp, 'quiz_complete', attempt.id, now);

      const streakInfo = touchStreak(db, now);
      const unlocked = updateStreakAchievements(db, now);
      const firstQuiz = db.quiz_attempts.filter((a) => a.user_id === DEMO_USER).length === 1;
      if (firstQuiz) { const k = unlock(db, 'first_quiz', now); if (k) unlocked.push(k); }
      if (total > 0 && score === total) { const k = unlock(db, 'perfect_score', now); if (k) unlocked.push(k); }
      const resolvedTotal = db.mistakes.filter((m) => m.user_id === DEMO_USER && m.resolved).length;
      if (resolvedTotal >= 5) { const k = unlock(db, 'mistake_crusher', now); if (k) unlocked.push(k); }
      syncQuests(db, now);
      unlocked.push(...unlockLevelBadge(db, now));

      return clone({
        attempt_id: attempt.id,
        score,
        total,
        graded,
        xp_awarded: xp,
        new_xp: db.profile.xp,
        previous_xp: prevXp,
        level: db.profile.level,
        previous_level: prevLevel,
        level_up: db.profile.level > prevLevel,
        streak: db.profile.streak,
        longest_streak: db.profile.longest_streak,
        freeze_used: streakInfo.freezeUsed,
        mistakes_added: mistakesAdded,
        resolved_count: resolvedCount,
        unlocked_achievements: unlocked.filter(Boolean),
      });
    });
  },

  async listAttempts({ limit = 50, subjectId = null } = {}) {
    await delay(70);
    const db = readDb();
    let rows = db.quiz_attempts.filter((a) => a.user_id === DEMO_USER);
    if (subjectId) rows = rows.filter((a) => a.subject_id === subjectId);
    return clone(
      rows
        .sort((a, b) => new Date(b.completed_at) - new Date(a.completed_at))
        .slice(0, limit)
        .map((a) => {
          const quiz = db.quizzes.find((q) => q.id === a.quiz_id);
          return { ...a, quiz_title: quiz?.title || 'Quiz', quiz_questions: quiz?.questions || [], quiz_mode: quiz?.mode || 'practice' };
        }),
    );
  },

  async listMistakes({ unresolvedOnly = false, subjectId = null, limit = 100 } = {}) {
    await delay(70);
    const db = readDb();
    let rows = db.mistakes.filter((m) => m.user_id === DEMO_USER);
    if (unresolvedOnly) rows = rows.filter((m) => !m.resolved);
    if (subjectId) rows = rows.filter((m) => m.subject_id === subjectId);
    return clone(
      rows
        .sort((a, b) => new Date(b.last_wrong_at) - new Date(a.last_wrong_at))
        .slice(0, limit)
        .map((m) => ({ ...m, subject_title: db.subjects.find((s) => s.id === m.subject_id)?.title || '' })),
    );
  },

  async resolveMistake(id) {
    await delay(90);
    return mutate((db) => {
      const mistake = db.mistakes.find((m) => m.id === id && m.user_id === DEMO_USER);
      if (!mistake) throw new AppError('notFound');
      let xp = 0;
      if (!mistake.resolved) {
        mistake.resolved = true;
        mistake.resolved_at = iso(new Date());
        xp = XP_RULES.mistakeMastered;
        addXp(db, xp, 'mistake_mastered', mistake.id);
        const unlocked = [];
        if (db.mistakes.filter((m) => m.user_id === DEMO_USER && m.resolved).length >= 5) {
          const k = unlock(db, 'mistake_crusher');
          if (k) unlocked.push(k);
        }
        return clone({ mistake, xp_awarded: xp, unlocked });
      }
      return clone({ mistake, xp_awarded: 0, unlocked: [] });
    });
  },

  async deleteMistake(id) {
    await delay(70);
    mutate((db) => {
      db.mistakes = db.mistakes.filter((m) => !(m.id === id && m.user_id === DEMO_USER));
    });
    return true;
  },

  async getSchedule() {
    await delay(70);
    const db = readDb();
    const row = db.study_schedules.filter((s) => s.user_id === DEMO_USER).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
    return clone(row || null);
  },

  async saveSchedule({ week_start, inputs, schedule, id = null }) {
    await delay(120);
    return mutate((db) => {
      const now = iso(new Date());
      if (id) {
        const row = db.study_schedules.find((s) => s.id === id && s.user_id === DEMO_USER);
        if (row) {
          Object.assign(row, { week_start, inputs, schedule, updated_at: now });
          return clone(row);
        }
      }
      const row = { id: uid('sched'), user_id: DEMO_USER, week_start, inputs, schedule, created_at: now, updated_at: now };
      db.study_schedules = db.study_schedules.filter((s) => s.user_id !== DEMO_USER || s.id === 'sched_demo');
      db.study_schedules.push(row);
      return clone(row);
    });
  },

  async completeScheduleSession({ scheduleId, sessionId, subjectId = null }) {
    await delay(150);
    return mutate((db) => {
      const row = db.study_schedules.find((s) => s.id === scheduleId && s.user_id === DEMO_USER);
      if (!row) throw new AppError('notFound');
      let block = null;
      let dayDate = null;
      for (const day of row.schedule?.days || []) {
        const found = (day.blocks || []).find((b) => b.id === sessionId);
        if (found) {
          block = found;
          dayDate = day.date;
          break;
        }
      }
      if (!block) throw new AppError('notFound');
      if (block.done) return clone({ already_done: true, xp_awarded: 0, schedule: row.schedule });
      const now = new Date();
      block.done = true;
      block.completedAt = iso(now);
      block.missed = false;
      const prevLevel = db.profile.level;
      addXp(db, XP_RULES.scheduleSession, 'schedule_session', sessionId, now);
      db.study_logs.push({ id: uid('log'), user_id: DEMO_USER, subject_id: block.subjectId || subjectId, ref_id: `schedule:${sessionId}`, kind: 'schedule', minutes: Number(block.minutes) || 45, xp_awarded: XP_RULES.scheduleSession, created_at: iso(now) });
      const streakInfo = touchStreak(db, now);
      const unlocked = updateStreakAchievements(db, now);
      const totalScheduleDone = db.xp_events.filter((e) => e.user_id === DEMO_USER && e.reason === 'schedule_session').length;
      if (totalScheduleDone >= 10) { const k = unlock(db, 'schedule_keeper', now); if (k) unlocked.push(k); }
      syncQuests(db, now);
      unlocked.push(...unlockLevelBadge(db, now));
      row.updated_at = iso(now);
      return clone({
        already_done: false,
        xp_awarded: XP_RULES.scheduleSession,
        new_xp: db.profile.xp,
        level: db.profile.level,
        previous_level: prevLevel,
        level_up: db.profile.level > prevLevel,
        streak: db.profile.streak,
        freeze_used: streakInfo.freezeUsed,
        unlocked_achievements: unlocked,
        schedule: row.schedule,
      });
    });
  },

  async logStudySession({ subjectId = null, minutes = 25, kind = 'focus', refId = null }) {
    await delay(130);
    return mutate((db) => {
      const existing = refId ? db.study_logs.find((l) => l.user_id === DEMO_USER && l.ref_id === refId) : null;
      if (existing) return clone({ already_logged: true, xp_awarded: 0, new_xp: db.profile.xp, level: db.profile.level, streak: db.profile.streak });
      const now = new Date();
      const prevLevel = db.profile.level;
      const xp = XP_RULES.focusSession;
      db.study_logs.push({ id: uid('log'), user_id: DEMO_USER, subject_id: subjectId, ref_id: refId, kind, minutes: Math.max(1, Math.round(minutes)), xp_awarded: xp, created_at: iso(now) });
      addXp(db, xp, 'focus_session', refId, now);
      const streakInfo = touchStreak(db, now);
      const unlocked = updateStreakAchievements(db, now);
      syncQuests(db, now);
      unlocked.push(...unlockLevelBadge(db, now));
      return clone({
        already_logged: false,
        xp_awarded: xp,
        new_xp: db.profile.xp,
        level: db.profile.level,
        previous_level: prevLevel,
        level_up: db.profile.level > prevLevel,
        streak: db.profile.streak,
        freeze_used: streakInfo.freezeUsed,
        unlocked_achievements: unlocked,
      });
    });
  },

  async purchaseFreeze() {
    await delay(110);
    return mutate((db) => {
      if (db.profile.freeze_tokens >= MAX_FREEZE_TOKENS) throw new AppError('freezeMax');
      if (db.profile.xp < FREEZE_COST) throw new AppError('freezeNotEnough');
      addXp(db, -FREEZE_COST, 'freeze_purchase', null);
      db.profile.freeze_tokens += 1;
      return clone({ xp: db.profile.xp, freeze_tokens: db.profile.freeze_tokens, level: db.profile.level });
    });
  },

  async listXpEvents(limit = 20) {
    await delay(60);
    const db = readDb();
    return clone(db.xp_events.filter((e) => e.user_id === DEMO_USER).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, limit));
  },

  async listAchievements() {
    await delay(60);
    const db = readDb();
    return clone(db.user_achievements.filter((a) => a.user_id === DEMO_USER));
  },

  async getDailyQuests() {
    await delay(60);
    return mutate((db) => {
      syncQuests(db);
      const day = todayISO();
      const defs = questsForDay(new Date());
      const metrics = computeMetrics(db, day);
      return clone(
        defs.map((def) => {
          const row = db.daily_quests.find((q) => q.user_id === DEMO_USER && q.day === day && q.quest_key === def.key);
          return {
            quest_key: def.key,
            completed: Boolean(row?.completed),
            value: Math.min(metrics[def.metric] || 0, def.target),
            target: def.target,
            xp: def.xp,
            ...def,
          };
        }),
      );
    });
  },

  async listStudyLogs({ limit = 200 } = {}) {
    await delay(60);
    const db = readDb();
    return clone(db.study_logs.filter((l) => l.user_id === DEMO_USER).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, limit));
  },

  async getAnalytics() {
    await delay(90);
    return clone(computeAnalytics(readDb()));
  },

  async getUsage() {
    await delay(40);
    const db = readDb();
    const day = todayISO();
    const row = db.usage_counters.find((u) => u.user_id === DEMO_USER && u.day === day);
    return { day, ai_requests: row?.ai_requests || 0, limit: AI_DAILY_LIMIT };
  },

  async logFallback(model) {
    await delay(20);
    mutate((db) => {
      const entry = { model, at: iso(new Date()) };
      db.profile.ai_fallback_log = [entry, ...(db.profile.ai_fallback_log || [])].slice(0, 10);
    });
    return true;
  },

  async getStorageBreakdown() {
    await delay(50);
    const db = readDb();
    return clone(computeStorageBreakdown(db));
  },

  async cleanupAudio() {
    await delay(150);
    return mutate((db) => {
      let count = 0;
      let freed = 0;
      for (const note of db.notes) {
        if (note.user_id === DEMO_USER && note.type === 'voice' && note.transcript && note.storage_path) {
          freed += Number(note.size_bytes) || 0;
          note.storage_path = null;
          note.size_bytes = 0;
          note.mime_type = note.mime_type || 'audio/webm';
          note.updated_at = iso(new Date());
          count += 1;
        }
      }
      recalcStorage(db);
      return { count, freed };
    });
  },

  async cleanupRawFiles() {
    await delay(150);
    return mutate((db) => {
      let count = 0;
      let freed = 0;
      for (const file of db.files) {
        if (file.user_id === DEMO_USER && file.storage_path && (file.extracted_text || '').trim().length > 0) {
          freed += Number(file.size_bytes) || 0;
          file.storage_path = null;
          file.size_bytes = 0;
          file.keep_raw = false;
          count += 1;
        }
      }
      recalcStorage(db);
      return { count, freed };
    });
  },

  async exportData() {
    await delay(100);
    const db = readDb();
    return clone({
      exported_at: iso(new Date()),
      profile: db.profile,
      subjects: db.subjects,
      notes: db.notes,
      files: db.files,
      quizzes: db.quizzes,
      quiz_attempts: db.quiz_attempts,
      mistakes: db.mistakes,
      flashcards: db.flashcards,
      study_schedules: db.study_schedules,
      study_logs: db.study_logs,
      xp_events: db.xp_events,
      user_achievements: db.user_achievements,
    });
  },

  async deleteAccount() {
    await delay(200);
    try {
      localStorage.removeItem(DB_KEY);
    } catch {
      /* ignore */
    }
    return true;
  },

  async resetDemo() {
    await delay(150);
    const db = createSeed();
    writeDb(db);
    return true;
  },

  async uploadToStorage(path, blob, contentType) {
    await delay(60);
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read file'));
      reader.readAsDataURL(blob);
    });
    return mutate((db) => {
      const cap = Number(db.profile.storage_cap_bytes) || STORAGE_SOFT_CAP_BYTES;
      if (Number(db.profile.storage_used_bytes || 0) + Number(blob.size || 0) > cap) {
        throw new AppError('storageCap', 'Storage cap reached', { status: 413 });
      }
      db.blobs[path] = { dataUrl, type: contentType || blob.type || 'application/octet-stream', size: Number(blob.size) || 0 };
      return path;
    });
  },

  async removeFromStorage(paths) {
    await delay(30);
    mutate((db) => {
      (paths || []).filter(Boolean).forEach((p) => delete db.blobs[p]);
    });
    return true;
  },

  async getSignedUrl(path) {
    if (!path) return null;
    await delay(20);
    return readDb().blobs[path]?.dataUrl || null;
  },

  async getSignedUrls(paths) {
    await delay(20);
    const db = readDb();
    const map = {};
    (paths || []).filter(Boolean).forEach((p) => {
      if (db.blobs[p]?.dataUrl) map[p] = db.blobs[p].dataUrl;
    });
    return map;
  },

  async _consumeAiRequest() {
    const db = readDb();
    const day = todayISO();
    let row = db.usage_counters.find((u) => u.user_id === DEMO_USER && u.day === day);
    if (!row) {
      row = { user_id: DEMO_USER, day, ai_requests: 0 };
      db.usage_counters.push(row);
    }
    row.ai_requests += 1;
    writeDb(db);
    return row.ai_requests;
  },
};

function computeStorageBreakdown(db) {
  const result = { images: 0, audio: 0, rawFiles: 0, other: 0, total: 0, count: 0 };
  for (const note of db.notes) {
    if (!note.storage_path) continue;
    const size = Number(note.size_bytes) || 0;
    if (note.type === 'image') result.images += size;
    else if (note.type === 'voice') result.audio += size;
    else result.other += size;
    result.count += 1;
  }
  for (const file of db.files) {
    if (!file.storage_path) continue;
    result.rawFiles += Number(file.size_bytes) || 0;
    result.count += 1;
  }
  result.total = result.images + result.audio + result.rawFiles + result.other;
  return result;
}

export const demoConstants = { DB_KEY, DEMO_USER, MAX_AUDIO_SECONDS };
