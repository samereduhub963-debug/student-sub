-- =====================================================================
-- MonoStudy AI — complete Supabase schema
-- Run this whole file once in: Supabase Dashboard -> SQL Editor -> New query
-- It is safe to run again: tables use IF NOT EXISTS, functions use OR REPLACE,
-- and policies/triggers are dropped and recreated.
-- =====================================================================

create extension if not exists pgcrypto;

-- =====================================================================
-- 1. TABLES
-- =====================================================================

create table if not exists public.profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  full_name text not null default '',
  language text not null default 'en' check (language in ('en', 'ar')),
  theme text not null default 'light' check (theme in ('light', 'dark')),
  theme_palette text not null default 'monochrome' check (theme_palette in ('monochrome', 'purple', 'blue', 'orange')),
  color_mode text not null default 'light' check (color_mode in ('light', 'dark', 'system')),
  daily_goal_minutes int not null default 30 check (daily_goal_minutes between 10 and 240),
  exam_deadlines jsonb not null default '[]'::jsonb,
  xp int not null default 0 check (xp >= 0),
  level int not null default 1 check (level between 1 and 8),
  streak int not null default 0 check (streak >= 0),
  longest_streak int not null default 0 check (longest_streak >= 0),
  last_study_date date,
  freeze_tokens int not null default 0 check (freeze_tokens between 0 and 3),
  storage_used_bytes bigint not null default 0 check (storage_used_bytes >= 0),
  storage_cap_bytes bigint not null default 209715200 check (storage_cap_bytes > 0),
  ai_model_preference text not null default 'auto',
  ai_fallback_log jsonb not null default '[]'::jsonb,
  onboarding_complete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade older projects: add the palette / appearance columns when missing.
alter table public.profiles add column if not exists theme_palette text not null default 'monochrome' check (theme_palette in ('monochrome', 'purple', 'blue', 'orange'));
alter table public.profiles add column if not exists color_mode text not null default 'light' check (color_mode in ('light', 'dark', 'system'));

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '',
  icon text not null default 'BookOpen',
  exam_date date,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  progress int not null default 0 check (progress between 0 and 100),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  type text not null default 'written' check (type in ('written', 'voice', 'image')),
  title text not null default '',
  content text not null default '',
  transcript text not null default '',
  summary text not null default '',
  storage_path text,
  mime_type text,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  name text not null,
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  storage_path text,
  extracted_text text not null default '',
  page_count int not null default 0 check (page_count >= 0),
  page_range text not null default '',
  keep_raw boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null default 'Quiz',
  difficulty text not null default 'mixed' check (difficulty in ('easy', 'medium', 'hard', 'mixed')),
  mode text not null default 'practice' check (mode in ('practice', 'exam')),
  source_type text not null default 'topics',
  source_label text not null default '',
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  created_at timestamptz not null default now()
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  answers jsonb not null default '[]'::jsonb,
  score int not null default 0 check (score >= 0),
  total int not null default 0 check (total >= 0),
  duration_seconds int not null default 0 check (duration_seconds >= 0),
  completed_at timestamptz not null default now()
);

create table if not exists public.mistakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  question jsonb not null,
  wrong_count int not null default 1 check (wrong_count >= 1),
  last_wrong_at timestamptz not null default now(),
  resolved boolean not null default false,
  resolved_at timestamptz
);

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  front text not null,
  back text not null,
  ease numeric(5, 2) not null default 2.5 check (ease >= 1.3),
  interval_days int not null default 0 check (interval_days >= 0),
  repetitions int not null default 0 check (repetitions >= 0),
  due_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  title text not null default 'Tutor chat',
  rolling_summary text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, subject_id)
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.study_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  week_start date not null default current_date,
  inputs jsonb not null default '{}'::jsonb,
  schedule jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  ref_id text,
  kind text not null default 'focus' check (kind in ('focus', 'schedule', 'break')),
  minutes int not null default 0 check (minutes >= 0),
  xp_awarded int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  amount int not null,
  reason text not null,
  ref_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.user_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  achievement_key text not null,
  unlocked_at timestamptz not null default now(),
  unique (user_id, achievement_key)
);

create table if not exists public.daily_quests (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day date not null default current_date,
  quest_key text not null,
  completed boolean not null default false,
  completed_at timestamptz,
  primary key (user_id, day, quest_key)
);

create table if not exists public.ai_cache (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  cache_key text not null,
  action text not null,
  response jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (user_id, cache_key)
);

create table if not exists public.usage_counters (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  day date not null default current_date,
  ai_requests int not null default 0 check (ai_requests >= 0),
  primary key (user_id, day)
);

-- =====================================================================
-- 2. INDEXES
-- =====================================================================

create index if not exists subjects_user_updated_idx on public.subjects (user_id, updated_at desc);
create index if not exists notes_subject_updated_idx on public.notes (subject_id, updated_at desc);
create index if not exists notes_user_type_idx on public.notes (user_id, type);
create index if not exists files_subject_created_idx on public.files (subject_id, created_at desc);
create index if not exists quizzes_user_created_idx on public.quizzes (user_id, created_at desc);
create index if not exists quizzes_subject_created_idx on public.quizzes (subject_id, created_at desc);
create index if not exists attempts_user_completed_idx on public.quiz_attempts (user_id, completed_at desc);
create index if not exists attempts_quiz_idx on public.quiz_attempts (quiz_id);
create index if not exists mistakes_user_resolved_idx on public.mistakes (user_id, resolved, last_wrong_at desc);
create index if not exists flashcards_subject_due_idx on public.flashcards (subject_id, due_date);
create index if not exists flashcards_user_due_idx on public.flashcards (user_id, due_date);
create index if not exists chat_messages_thread_created_idx on public.chat_messages (thread_id, created_at desc);
create index if not exists schedules_user_created_idx on public.study_schedules (user_id, created_at desc);
create unique index if not exists study_logs_user_ref_uidx on public.study_logs (user_id, ref_id) where ref_id is not null;
create index if not exists study_logs_user_kind_created_idx on public.study_logs (user_id, kind, created_at desc);
create index if not exists xp_events_user_created_idx on public.xp_events (user_id, created_at desc);
create index if not exists achievements_user_idx on public.user_achievements (user_id);
create index if not exists daily_quests_user_day_idx on public.daily_quests (user_id, day);
create index if not exists ai_cache_expires_idx on public.ai_cache (expires_at);

-- =====================================================================
-- 3. HELPER FUNCTIONS (internal; not executable by clients)
-- =====================================================================

create or replace function public.level_from_xp(p_xp int)
returns int
language sql
immutable
as $$
  select greatest(1, least(8, floor(sqrt(greatest(coalesce(p_xp, 0), 0)::numeric / 100.0))::int + 1));
$$;

-- Normalise text for fair grading in English and Arabic.
create or replace function public.normalize_answer(p_text text)
returns text
language sql
immutable
as $$
  select btrim(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            lower(coalesce(p_text, '')),
            '[\u064B-\u065F\u0670]', '', 'g'
          ),
          '[إأآا]', 'ا', 'g'
        ),
        'ى', 'ي', 'g'
      ),
      'ة', 'ه', 'g'
    ),
    ''
  );
$$;

-- Remove punctuation/spaces for fill-in-the-blank comparisons.
create or replace function public.normalize_tight(p_text text)
returns text
language sql
immutable
as $$
  select btrim(
    regexp_replace(public.normalize_answer(p_text), '[.!؟?،,;:؛''"“”()\-_/\\]', '', 'g')
  );
$$;

create or replace function public.grade_answer(p_question jsonb, p_answer text)
returns boolean
language plpgsql
immutable
as $$
declare
  v_type text := coalesce(p_question->>'type', 'mcq');
  v_user text := public.normalize_answer(p_answer);
  v_expected text := public.normalize_answer(p_question->>'correctAnswer');
  v_item text;
  v_words text[];
  v_target text[];
  v_hits int := 0;
  v_total int;
begin
  if v_user = '' then
    return false;
  end if;

  if v_type in ('mcq', 'true_false') then
    return v_user = v_expected;
  end if;

  if v_type = 'fill_blank' then
    if public.normalize_tight(p_answer) = public.normalize_tight(p_question->>'correctAnswer') then
      return true;
    end if;
    for v_item in select jsonb_array_elements_text(coalesce(p_question->'acceptedAnswers', '[]'::jsonb)) loop
      if public.normalize_tight(p_answer) = public.normalize_tight(v_item) then
        return true;
      end if;
    end loop;
    return false;
  end if;

  -- short_answer: accept the model answer, a listed keyword, or strong word overlap
  if v_expected <> '' and (v_user = v_expected or (char_length(v_expected) > 3 and (position(v_expected in v_user) > 0 or position(v_user in v_expected) > 0))) then
    return true;
  end if;
  for v_item in select jsonb_array_elements_text(coalesce(p_question->'acceptedAnswers', '[]'::jsonb)) loop
    v_item := public.normalize_answer(v_item);
    if v_item <> '' and (v_user = v_item or (char_length(v_item) > 3 and (position(v_item in v_user) > 0 or position(v_user in v_item) > 0))) then
      return true;
    end if;
  end loop;
  v_words := regexp_split_to_array(v_user, '\s+');
  v_target := regexp_split_to_array(v_expected, '\s+');
  foreach v_item in array v_words loop
    if char_length(v_item) > 2 and v_item = any(v_target) then
      v_hits := v_hits + 1;
    end if;
  end loop;
  v_total := greatest(1, least(cardinality(v_words), cardinality(v_target)));
  return cardinality(v_words) >= 3 and (v_hits::numeric / v_total) >= 0.5;
end;
$$;

create or replace function public.award_xp(p_user uuid, p_amount int, p_reason text, p_ref text default null, p_at timestamptz default now())
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_amount is null or p_amount = 0 then
    return;
  end if;
  insert into public.xp_events (user_id, amount, reason, ref_id, created_at)
  values (p_user, p_amount, p_reason, p_ref, p_at);
  update public.profiles
     set xp = greatest(0, coalesce(xp, 0) + p_amount),
         level = public.level_from_xp(greatest(0, coalesce(xp, 0) + p_amount)),
         updated_at = now()
   where id = p_user;
end;
$$;

create or replace function public.unlock_achievement(p_user uuid, p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_achievements (user_id, achievement_key)
  values (p_user, p_key)
  on conflict (user_id, achievement_key) do nothing;
  return found;
end;
$$;

-- Updates the daily streak. A freeze token is consumed automatically after one missed day.
create or replace function public.touch_streak(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_today date := current_date;
  v_yesterday date := current_date - 1;
  v_freeze boolean := false;
  v_changed boolean := false;
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    return jsonb_build_object('streak', 0, 'freeze_used', false, 'longest', 0);
  end if;

  if v_profile.last_study_date is distinct from v_today then
    if v_profile.last_study_date = v_yesterday then
      v_profile.streak := coalesce(v_profile.streak, 0) + 1;
    elsif v_profile.last_study_date is not null and v_profile.last_study_date < v_yesterday then
      if coalesce(v_profile.freeze_tokens, 0) > 0 then
        v_profile.freeze_tokens := v_profile.freeze_tokens - 1;
        v_profile.streak := coalesce(v_profile.streak, 0) + 1;
        v_freeze := true;
      else
        v_profile.streak := 1;
      end if;
    else
      v_profile.streak := 1;
    end if;
    v_profile.last_study_date := v_today;
    v_profile.longest_streak := greatest(coalesce(v_profile.longest_streak, 0), v_profile.streak);
    update public.profiles
       set streak = v_profile.streak,
           longest_streak = v_profile.longest_streak,
           last_study_date = v_profile.last_study_date,
           freeze_tokens = v_profile.freeze_tokens,
           updated_at = now()
     where id = p_user;
    v_changed := true;
  end if;

  return jsonb_build_object('streak', v_profile.streak, 'freeze_used', v_freeze, 'longest', v_profile.longest_streak, 'changed', v_changed);
end;
$$;

-- Returns the three daily quests for today (stable for the whole day).
create or replace function public.daily_quest_defs()
returns table (quest_key text, target int, xp int)
language sql
immutable
as $$
  with all_defs(ord, quest_key, target, xp) as (
    values
      (0, 'quiz', 1, 20),
      (1, 'notes', 1, 20),
      (2, 'cards', 5, 20),
      (3, 'focus', 25, 20),
      (4, 'schedule', 1, 20)
  ),
  params as (
    select ((current_date - date '1970-01-01') % 5)::int as start_ord
  )
  select d.quest_key, d.target, d.xp
  from all_defs d, params p
  where ((d.ord - p.start_ord + 5) % 5) < 3
  order by ((d.ord - p.start_ord + 5) % 5);
$$;

create or replace function public.daily_metric(p_user uuid, p_metric text)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_value int := 0;
begin
  if p_metric = 'quizzes' then
    select count(*) into v_value from public.quiz_attempts where user_id = p_user and completed_at::date = current_date;
  elsif p_metric = 'notes' then
    select count(*) into v_value from public.notes where user_id = p_user and created_at::date = current_date;
  elsif p_metric = 'cards' then
    select count(*) into v_value from public.xp_events where user_id = p_user and reason = 'flashcard_review' and created_at::date = current_date;
  elsif p_metric = 'focus_minutes' then
    select coalesce(sum(minutes), 0)::int into v_value from public.study_logs where user_id = p_user and kind = 'focus' and created_at::date = current_date;
  elsif p_metric = 'schedule_sessions' then
    select count(*) into v_value from public.study_logs where user_id = p_user and kind = 'schedule' and created_at::date = current_date;
  end if;
  return coalesce(v_value, 0);
end;
$$;

-- Marks completed quests and awards their XP exactly once.
create or replace function public.sync_daily_quests(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_def record;
  v_metric text;
  v_value int;
  v_inserted boolean;
begin
  for v_def in select * from public.daily_quest_defs() loop
    v_metric := case v_def.quest_key
      when 'quiz' then 'quizzes'
      when 'notes' then 'notes'
      when 'cards' then 'cards'
      when 'focus' then 'focus_minutes'
      when 'schedule' then 'schedule_sessions'
      else 'quizzes'
    end;
    v_value := public.daily_metric(p_user, v_metric);
    if v_value >= v_def.target then
      insert into public.daily_quests (user_id, day, quest_key, completed, completed_at)
      values (p_user, current_date, v_def.quest_key, true, now())
      on conflict (user_id, day, quest_key) do nothing;
      v_inserted := found;
      if v_inserted then
        perform public.award_xp(p_user, v_def.xp, 'daily_quest', current_date::text || ':' || v_def.quest_key, now());
      end if;
    end if;
  end loop;
end;
$$;

-- =====================================================================
-- 4. AUTH TRIGGER: auto-create profile on signup
-- =====================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), nullif(new.raw_user_meta_data->>'name', ''), split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- 5. STORAGE USAGE TRACKING + NOTE XP TRIGGERS
-- =====================================================================

create or replace function public.track_storage_usage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_delta bigint := 0;
begin
  if tg_op = 'INSERT' then
    v_user := new.user_id;
    v_delta := case when new.storage_path is not null then coalesce(new.size_bytes, 0) else 0 end;
  elsif tg_op = 'DELETE' then
    v_user := old.user_id;
    v_delta := -1 * (case when old.storage_path is not null then coalesce(old.size_bytes, 0) else 0 end);
  else
    v_user := coalesce(new.user_id, old.user_id);
    v_delta := (case when new.storage_path is not null then coalesce(new.size_bytes, 0) else 0 end)
             - (case when old.storage_path is not null then coalesce(old.size_bytes, 0) else 0 end);
  end if;

  if v_delta <> 0 and v_user is not null then
    update public.profiles
       set storage_used_bytes = greatest(0, coalesce(storage_used_bytes, 0) + v_delta),
           updated_at = now()
     where id = v_user;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists notes_storage_usage on public.notes;
create trigger notes_storage_usage
  after insert or update or delete on public.notes
  for each row execute function public.track_storage_usage();

drop trigger if exists files_storage_usage on public.files;
create trigger files_storage_usage
  after insert or update or delete on public.files
  for each row execute function public.track_storage_usage();

create or replace function public.award_note_xp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
  v_level int;
begin
  perform public.award_xp(new.user_id, 5, 'note_written', new.id::text, now());
  select count(*) into v_count from public.notes where user_id = new.user_id;
  if v_count >= 10 then
    perform public.unlock_achievement(new.user_id, 'note_master');
  end if;
  perform public.sync_daily_quests(new.user_id);
  select level into v_level from public.profiles where id = new.user_id;
  if coalesce(v_level, 1) >= 5 then
    perform public.unlock_achievement(new.user_id, 'level_5');
  end if;
  return new;
end;
$$;

drop trigger if exists notes_award_xp on public.notes;
create trigger notes_award_xp
  after insert on public.notes
  for each row execute function public.award_note_xp();

-- =====================================================================
-- 6. RPCs CALLED BY THE APP
-- =====================================================================

-- 6.1 Atomic quiz submission: grades answers, stores one attempt, updates mistakes,
-- streak, XP, achievements, and daily quests in a single request.
create or replace function public.submit_quiz_attempt(
  p_quiz_id uuid,
  p_answers jsonb,
  p_duration_seconds int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_quiz public.quizzes%rowtype;
  v_questions jsonb;
  v_total int := 0;
  v_score int := 0;
  v_graded jsonb := '[]'::jsonb;
  v_question jsonb;
  v_answer text;
  v_correct boolean;
  v_mistake_id uuid;
  v_mistakes_added int := 0;
  v_resolved int := 0;
  v_rows int := 0;
  v_attempt public.quiz_attempts%rowtype;
  v_prev_xp int := 0;
  v_prev_level int := 1;
  v_new_xp int := 0;
  v_new_level int := 1;
  v_xp int := 0;
  v_streak jsonb;
  v_unlocked text[] := '{}';
  v_resolved_total int := 0;
  v_attempts_count int := 0;
  v_duration int;
  v_i int;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_quiz from public.quizzes where id = p_quiz_id and user_id = v_user;
  if not found then
    raise exception 'not_found';
  end if;

  select xp, level into v_prev_xp, v_prev_level from public.profiles where id = v_user for update;

  v_questions := case when jsonb_typeof(v_quiz.questions) = 'array' then v_quiz.questions else '[]'::jsonb end;
  v_total := jsonb_array_length(v_questions);

  for v_i in 0 .. v_total - 1 loop
    v_question := v_questions -> v_i;
    v_answer := coalesce(p_answers ->> v_i, '');
    v_correct := public.grade_answer(v_question, v_answer);

    if v_correct then
      v_score := v_score + 1;
      update public.mistakes
         set resolved = true, resolved_at = now()
       where user_id = v_user and resolved = false and question->>'question' = v_question->>'question';
      get diagnostics v_rows = row_count;
      v_resolved := v_resolved + v_rows;
    else
      select id into v_mistake_id
        from public.mistakes
       where user_id = v_user and resolved = false and question->>'question' = v_question->>'question'
       limit 1;
      if v_mistake_id is not null then
        update public.mistakes
           set wrong_count = wrong_count + 1,
               last_wrong_at = now(),
               question = v_question,
               subject_id = coalesce(v_quiz.subject_id, subject_id)
         where id = v_mistake_id;
      else
        insert into public.mistakes (user_id, subject_id, question, wrong_count, last_wrong_at)
        values (v_user, v_quiz.subject_id, v_question, 1, now());
      end if;
      v_mistakes_added := v_mistakes_added + 1;
    end if;

    v_graded := v_graded || jsonb_build_array(jsonb_build_object('index', v_i, 'correct', v_correct));
  end loop;

  v_duration := greatest(0, least(86400, coalesce(p_duration_seconds, 0)));

  insert into public.quiz_attempts (user_id, quiz_id, subject_id, answers, score, total, duration_seconds, completed_at)
  values (v_user, p_quiz_id, v_quiz.subject_id, coalesce(p_answers, '[]'::jsonb), v_score, v_total, v_duration, now())
  returning * into v_attempt;

  v_xp := 20;
  if v_total > 0 and (v_score::numeric / v_total) >= 0.8 then
    v_xp := v_xp + 15;
  end if;
  if v_total > 0 and v_score = v_total then
    v_xp := v_xp + 25;
  end if;
  v_xp := v_xp + (v_resolved * 5);

  perform public.award_xp(v_user, v_xp, 'quiz_complete', v_attempt.id::text, now());
  v_streak := public.touch_streak(v_user);

  select count(*) into v_attempts_count from public.quiz_attempts where user_id = v_user;
  select count(*) into v_resolved_total from public.mistakes where user_id = v_user and resolved = true;
  select xp, level into v_new_xp, v_new_level from public.profiles where id = v_user;

  if v_attempts_count = 1 then
    if public.unlock_achievement(v_user, 'first_quiz') then v_unlocked := array_append(v_unlocked, 'first_quiz'); end if;
  end if;
  if v_total > 0 and v_score = v_total then
    if public.unlock_achievement(v_user, 'perfect_score') then v_unlocked := array_append(v_unlocked, 'perfect_score'); end if;
  end if;
  if coalesce((v_streak->>'streak')::int, 0) >= 3 then
    if public.unlock_achievement(v_user, 'streak_3') then v_unlocked := array_append(v_unlocked, 'streak_3'); end if;
  end if;
  if coalesce((v_streak->>'streak')::int, 0) >= 7 then
    if public.unlock_achievement(v_user, 'streak_7') then v_unlocked := array_append(v_unlocked, 'streak_7'); end if;
  end if;
  if coalesce((v_streak->>'streak')::int, 0) >= 30 then
    if public.unlock_achievement(v_user, 'streak_30') then v_unlocked := array_append(v_unlocked, 'streak_30'); end if;
  end if;
  if v_resolved_total >= 5 then
    if public.unlock_achievement(v_user, 'mistake_crusher') then v_unlocked := array_append(v_unlocked, 'mistake_crusher'); end if;
  end if;
  if v_new_level >= 5 then
    if public.unlock_achievement(v_user, 'level_5') then v_unlocked := array_append(v_unlocked, 'level_5'); end if;
  end if;

  perform public.sync_daily_quests(v_user);
  select xp, level into v_new_xp, v_new_level from public.profiles where id = v_user;
  if v_new_level >= 5 then
    if public.unlock_achievement(v_user, 'level_5') then v_unlocked := array_append(v_unlocked, 'level_5'); end if;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'score', v_score,
    'total', v_total,
    'graded', v_graded,
    'xp_awarded', v_xp,
    'new_xp', v_new_xp,
    'previous_xp', v_prev_xp,
    'level', v_new_level,
    'previous_level', v_prev_level,
    'level_up', v_new_level > v_prev_level,
    'streak', coalesce((v_streak->>'streak')::int, 0),
    'longest_streak', coalesce((v_streak->>'longest')::int, 0),
    'freeze_used', coalesce((v_streak->>'freeze_used')::boolean, false),
    'mistakes_added', v_mistakes_added,
    'resolved_count', v_resolved,
    'unlocked_achievements', to_jsonb(v_unlocked),
    'duration_seconds', v_duration
  );
end;
$$;

-- 6.2 Flashcard review with SM-2 scheduling and XP.
create or replace function public.review_flashcard(p_card_id uuid, p_quality int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_card public.flashcards%rowtype;
  v_q int;
  v_ease numeric;
  v_reps int;
  v_interval int;
  v_reviews_today int;
  v_total_reviews int;
  v_xp int := 0;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  select * into v_card from public.flashcards where id = p_card_id and user_id = v_user for update;
  if not found then raise exception 'not_found'; end if;

  v_q := greatest(0, least(5, coalesce(p_quality, 0)));
  v_ease := coalesce(v_card.ease, 2.5);
  v_reps := coalesce(v_card.repetitions, 0);
  v_interval := coalesce(v_card.interval_days, 0);

  if v_q < 3 then
    v_reps := 0;
    v_interval := 1;
  else
    if v_reps = 0 then
      v_interval := 1;
    elsif v_reps = 1 then
      v_interval := 6;
    else
      v_interval := greatest(1, round(v_interval * v_ease)::int);
    end if;
    v_reps := v_reps + 1;
    v_ease := greatest(1.3, v_ease + (0.1 - (5 - v_q) * (0.08 + (5 - v_q) * 0.02)));
  end if;

  update public.flashcards
     set ease = round(v_ease, 2),
         repetitions = v_reps,
         interval_days = v_interval,
         due_date = current_date + v_interval,
         updated_at = now()
   where id = p_card_id
  returning * into v_card;

  select count(*) into v_reviews_today
    from public.xp_events
   where user_id = v_user and reason = 'flashcard_review' and created_at::date = current_date;
  if v_reviews_today < 40 then
    v_xp := 2;
    perform public.award_xp(v_user, v_xp, 'flashcard_review', p_card_id::text, now());
  end if;

  select count(*) into v_total_reviews from public.xp_events where user_id = v_user and reason = 'flashcard_review';
  if v_total_reviews >= 50 then
    perform public.unlock_achievement(v_user, 'card_shark');
  end if;
  perform public.sync_daily_quests(v_user);

  return jsonb_build_object('card', to_jsonb(v_card), 'xp_awarded', v_xp, 'next_due', v_card.due_date);
end;
$$;

-- 6.3 Resolve a mistake manually from the Mistake Bank.
create or replace function public.resolve_mistake(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_mistake public.mistakes%rowtype;
  v_xp int := 0;
  v_unlocked text[] := '{}';
  v_resolved_total int := 0;
  v_level int := 1;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  select * into v_mistake from public.mistakes where id = p_id and user_id = v_user for update;
  if not found then raise exception 'not_found'; end if;

  if not v_mistake.resolved then
    update public.mistakes set resolved = true, resolved_at = now() where id = p_id returning * into v_mistake;
    v_xp := 5;
    perform public.award_xp(v_user, v_xp, 'mistake_mastered', p_id::text, now());
    select count(*) into v_resolved_total from public.mistakes where user_id = v_user and resolved = true;
    if v_resolved_total >= 5 then
      if public.unlock_achievement(v_user, 'mistake_crusher') then v_unlocked := array_append(v_unlocked, 'mistake_crusher'); end if;
    end if;
    select level into v_level from public.profiles where id = v_user;
    if v_level >= 5 then
      if public.unlock_achievement(v_user, 'level_5') then v_unlocked := array_append(v_unlocked, 'level_5'); end if;
    end if;
  end if;

  return jsonb_build_object('mistake', to_jsonb(v_mistake), 'xp_awarded', v_xp, 'unlocked', to_jsonb(v_unlocked));
end;
$$;

-- 6.5 Complete a schedule block.
create or replace function public.complete_schedule_session(
  p_schedule_id uuid,
  p_session_id text,
  p_subject_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_row public.study_schedules%rowtype;
  v_day_idx int;
  v_block_idx int;
  v_block jsonb;
  v_new_block jsonb;
  v_new_schedule jsonb;
  v_log jsonb;
  v_subject uuid;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  select * into v_row from public.study_schedules where id = p_schedule_id and user_id = v_user for update;
  if not found then raise exception 'not_found'; end if;

  select (d.ord - 1)::int, (b.ord - 1)::int, b.value
    into v_day_idx, v_block_idx, v_block
    from public.study_schedules s
    cross join lateral jsonb_array_elements(coalesce(s.schedule->'days', '[]'::jsonb)) with ordinality as d(value, ord)
    cross join lateral jsonb_array_elements(coalesce(d.value->'blocks', '[]'::jsonb)) with ordinality as b(value, ord)
   where s.id = p_schedule_id and s.user_id = v_user and b.value->>'id' = p_session_id
   limit 1;

  if not found or v_block is null then raise exception 'not_found'; end if;
  if coalesce((v_block->>'done')::boolean, false) then
    return jsonb_build_object('already_done', true, 'xp_awarded', 0, 'schedule', v_row.schedule);
  end if;

  v_new_block := jsonb_set(
    jsonb_set(
      jsonb_set(v_block, '{done}', 'true'::jsonb, true),
      '{completedAt}', to_jsonb(now()), true),
    '{missed}', 'false'::jsonb, true);

  v_new_schedule := jsonb_set(v_row.schedule, array['days', v_day_idx::text, 'blocks', v_block_idx::text], v_new_block, false);
  update public.study_schedules set schedule = v_new_schedule, updated_at = now() where id = p_schedule_id;

  v_subject := case when coalesce(v_block->>'subjectId', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (v_block->>'subjectId')::uuid else p_subject_id end;
  v_log := public.log_study_session(v_subject, coalesce((v_block->>'minutes')::int, 45), 'schedule', 'schedule:' || p_session_id);

  return jsonb_build_object(
    'already_done', false,
    'xp_awarded', coalesce((v_log->>'xp_awarded')::int, 0),
    'new_xp', coalesce((v_log->>'new_xp')::int, 0),
    'level', coalesce((v_log->>'level')::int, 1),
    'previous_level', coalesce((v_log->>'previous_level')::int, 1),
    'level_up', coalesce((v_log->>'level_up')::boolean, false),
    'streak', coalesce((v_log->>'streak')::int, 0),
    'freeze_used', coalesce((v_log->>'freeze_used')::boolean, false),
    'unlocked_achievements', coalesce(v_log->'unlocked_achievements', '[]'::jsonb),
    'schedule', v_new_schedule
  );
end;
$$;

-- 6.6 Purchase a streak freeze token with XP.
create or replace function public.purchase_streak_freeze()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_new_xp int;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  select * into v_profile from public.profiles where id = v_user for update;
  if not found then raise exception 'not_found'; end if;
  if coalesce(v_profile.freeze_tokens, 0) >= 3 then raise exception 'freeze_max'; end if;
  if coalesce(v_profile.xp, 0) < 150 then raise exception 'freeze_not_enough'; end if;
  v_new_xp := v_profile.xp - 150;
  update public.profiles
     set xp = v_new_xp, level = public.level_from_xp(v_new_xp), freeze_tokens = freeze_tokens + 1, updated_at = now()
   where id = v_user;
  insert into public.xp_events (user_id, amount, reason) values (v_user, -150, 'freeze_purchase');
  return jsonb_build_object('xp', v_new_xp, 'freeze_tokens', v_profile.freeze_tokens + 1, 'level', public.level_from_xp(v_new_xp));
end;
$$;

-- 6.7 Today's daily quests with live progress.
create or replace function public.get_daily_quests()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_def record;
  v_metric text;
  v_value int;
  v_done boolean;
  v_out jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;
  perform public.sync_daily_quests(v_user);
  for v_def in select * from public.daily_quest_defs() loop
    v_metric := case v_def.quest_key
      when 'quiz' then 'quizzes'
      when 'notes' then 'notes'
      when 'cards' then 'cards'
      when 'focus' then 'focus_minutes'
      when 'schedule' then 'schedule_sessions'
      else 'quizzes'
    end;
    v_value := public.daily_metric(v_user, v_metric);
    v_done := exists(select 1 from public.daily_quests where user_id = v_user and day = current_date and quest_key = v_def.quest_key and completed = true);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'quest_key', v_def.quest_key,
      'completed', v_done,
      'value', least(v_value, v_def.target),
      'target', v_def.target,
      'xp', v_def.xp
    ));
  end loop;
  return v_out;
end;
$$;

-- 6.8 Aggregated analytics for charts and the AI diagnosis.
create or replace function public.get_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_quizzes int := 0;
  v_avg int := 0;
  v_study_min int := 0;
  v_open int := 0;
  v_resolved int := 0;
  v_subjects jsonb := '[]'::jsonb;
  v_trend jsonb := '[]'::jsonb;
  v_weak jsonb := '[]'::jsonb;
  v_mastered jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;

  select count(*), coalesce(round(avg(score * 100.0 / greatest(total, 1)))::int, 0)
    into v_quizzes, v_avg
    from public.quiz_attempts where user_id = v_user;

  select coalesce(sum(minutes), 0)::int into v_study_min
    from public.study_logs where user_id = v_user and kind = 'focus';

  select count(*) filter (where not resolved), count(*) filter (where resolved)
    into v_open, v_resolved
    from public.mistakes where user_id = v_user;

  select coalesce(jsonb_agg(jsonb_build_object(
           'subject_id', s.subject_id,
           'subject_title', coalesce(sub.title, 'General'),
           'accuracy', round(s.correct * 100.0 / greatest(s.total, 1))::int,
           'attempts', s.attempts,
           'correct', s.correct,
           'total', s.total
         ) order by s.total desc), '[]'::jsonb)
    into v_subjects
    from (
      select subject_id, sum(score)::int as correct, sum(total)::int as total, count(*)::int as attempts
        from public.quiz_attempts where user_id = v_user
       group by subject_id
    ) s
    left join public.subjects sub on sub.id = s.subject_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id,
           'date', completed_at,
           'score', round(score * 100.0 / greatest(total, 1))::int,
           'subject_id', subject_id
         ) order by completed_at asc), '[]'::jsonb)
    into v_trend
    from public.quiz_attempts where user_id = v_user;

  select coalesce(jsonb_agg(jsonb_build_object('topic', t.topic, 'wrong_count', t.wrong_count) order by t.wrong_count desc), '[]'::jsonb)
    into v_weak
    from (
      select left(coalesce(question->>'question', 'Question'), 90) as topic,
             sum(greatest(coalesce(wrong_count, 1), 1))::int as wrong_count
        from public.mistakes
       where user_id = v_user and resolved = false
       group by 1
       order by 2 desc
       limit 8
    ) t;

  select coalesce(jsonb_agg(jsonb_build_object('topic', left(coalesce(question->>'question', 'Question'), 90), 'subject_id', subject_id)), '[]'::jsonb)
    into v_mastered
    from (
      select question, subject_id
        from public.mistakes
       where user_id = v_user and resolved = true
       order by resolved_at desc nulls last
       limit 8
    ) m;

  return jsonb_build_object(
    'totals', jsonb_build_object(
      'quizzes', v_quizzes,
      'average_score', v_avg,
      'study_minutes', v_study_min,
      'mistakes_open', v_open,
      'mistakes_resolved', v_resolved
    ),
    'subjects', v_subjects,
    'trend', v_trend,
    'weak_topics', v_weak,
    'mastered_topics', v_mastered
  );
end;
$$;

-- 6.9 Approximate storage breakdown for the Storage Saver dashboard.
create or replace function public.get_storage_breakdown()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_images bigint := 0;
  v_audio bigint := 0;
  v_raw bigint := 0;
  v_other bigint := 0;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;

  select
    coalesce(sum(size_bytes) filter (where type = 'image' and storage_path is not null), 0),
    coalesce(sum(size_bytes) filter (where type = 'voice' and storage_path is not null), 0),
    coalesce(sum(size_bytes) filter (where type not in ('image', 'voice') and storage_path is not null), 0)
    into v_images, v_audio, v_other
    from public.notes where user_id = v_user;

  select coalesce(sum(size_bytes), 0) into v_raw
    from public.files where user_id = v_user and storage_path is not null;

  return jsonb_build_object(
    'images', v_images,
    'audio', v_audio,
    'rawFiles', v_raw,
    'other', v_other,
    'total', v_images + v_audio + v_raw + v_other,
    'count', (
      (select count(*) from public.notes where user_id = v_user and storage_path is not null)
      + (select count(*) from public.files where user_id = v_user and storage_path is not null)
    )
  );
end;
$$;

-- 6.10 Record a fallback-model switch in the profile (last 10, newest first).
create or replace function public.log_ai_fallback(p_model text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update public.profiles p
     set ai_fallback_log = coalesce((
           select jsonb_agg(x.value order by x.ord desc)
             from (
               select value, ord
                 from jsonb_array_elements(
                   coalesce(p.ai_fallback_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('model', p_model, 'at', now()))
                 ) with ordinality as t(value, ord)
                order by ord desc
                limit 10
             ) x
         ), '[]'::jsonb),
         updated_at = now()
   where p.id = auth.uid();
end;
$$;

-- 6.11 Soft daily AI limit counter (called by the Edge Function with service role).
create or replace function public.increment_ai_usage(p_user uuid, p_limit int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  insert into public.usage_counters (user_id, day, ai_requests)
  values (p_user, current_date, 1)
  on conflict (user_id, day) do update set ai_requests = public.usage_counters.ai_requests + 1
  returning ai_requests into v_count;

  if v_count > p_limit then
    update public.usage_counters set ai_requests = ai_requests - 1 where user_id = p_user and day = current_date;
    return jsonb_build_object('allowed', false, 'used', v_count - 1, 'limit', p_limit);
  end if;
  return jsonb_build_object('allowed', true, 'used', v_count, 'limit', p_limit);
end;
$$;

-- 6.4 Log a focus session (or schedule block). Idempotent by p_ref_id.
create or replace function public.log_study_session(
  p_subject_id uuid,
  p_minutes int,
  p_kind text default 'focus',
  p_ref_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_kind text := case when p_kind in ('focus', 'schedule', 'break') then p_kind else 'focus' end;
  v_minutes int := greatest(1, least(600, coalesce(p_minutes, 25)));
  v_existing uuid;
  v_xp int := 0;
  v_streak jsonb;
  v_unlocked text[] := '{}';
  v_profile public.profiles%rowtype;
  v_prev_level int := 1;
  v_schedule_count int := 0;
  v_hour int;
begin
  if v_user is null then raise exception 'not_authenticated'; end if;

  if p_ref_id is not null then
    select id into v_existing from public.study_logs where user_id = v_user and ref_id = p_ref_id limit 1;
    if v_existing is not null then
      select * into v_profile from public.profiles where id = v_user;
      return jsonb_build_object('already_logged', true, 'xp_awarded', 0, 'new_xp', v_profile.xp, 'level', v_profile.level, 'previous_level', v_profile.level, 'level_up', false, 'streak', v_profile.streak, 'freeze_used', false, 'unlocked_achievements', '[]'::jsonb);
    end if;
  end if;

  select * into v_profile from public.profiles where id = v_user for update;
  if not found then raise exception 'not_found'; end if;
  v_prev_level := coalesce(v_profile.level, 1);

  if v_kind in ('focus', 'schedule') then
    v_xp := 15;
  end if;

  insert into public.study_logs (user_id, subject_id, ref_id, kind, minutes, xp_awarded)
  values (v_user, p_subject_id, p_ref_id, v_kind, v_minutes, v_xp);

  if v_xp > 0 then
    perform public.award_xp(v_user, v_xp, case when v_kind = 'schedule' then 'schedule_session' else 'focus_session' end, p_ref_id, now());
  end if;

  v_streak := public.touch_streak(v_user);
  v_hour := extract(hour from now())::int;

  if v_hour < 8 then
    if public.unlock_achievement(v_user, 'early_scholar') then v_unlocked := array_append(v_unlocked, 'early_scholar'); end if;
  end if;
  if v_hour >= 22 then
    if public.unlock_achievement(v_user, 'night_scholar') then v_unlocked := array_append(v_unlocked, 'night_scholar'); end if;
  end if;
  if coalesce((v_streak->>'streak')::int, 0) >= 3 then
    if public.unlock_achievement(v_user, 'streak_3') then v_unlocked := array_append(v_unlocked, 'streak_3'); end if;
  end if;
  if coalesce((v_streak->>'streak')::int, 0) >= 7 then
    if public.unlock_achievement(v_user, 'streak_7') then v_unlocked := array_append(v_unlocked, 'streak_7'); end if;
  end if;
  if coalesce((v_streak->>'streak')::int, 0) >= 30 then
    if public.unlock_achievement(v_user, 'streak_30') then v_unlocked := array_append(v_unlocked, 'streak_30'); end if;
  end if;
  if v_kind = 'schedule' then
    select count(*) into v_schedule_count from public.xp_events where user_id = v_user and reason = 'schedule_session';
    if v_schedule_count >= 10 then
      if public.unlock_achievement(v_user, 'schedule_keeper') then v_unlocked := array_append(v_unlocked, 'schedule_keeper'); end if;
    end if;
  end if;

  perform public.sync_daily_quests(v_user);
  select * into v_profile from public.profiles where id = v_user;
  if v_profile.level >= 5 then
    if public.unlock_achievement(v_user, 'level_5') then v_unlocked := array_append(v_unlocked, 'level_5'); end if;
  end if;

  return jsonb_build_object(
    'already_logged', false,
    'xp_awarded', v_xp,
    'new_xp', v_profile.xp,
    'level', v_profile.level,
    'previous_level', v_prev_level,
    'level_up', v_profile.level > v_prev_level,
    'streak', v_profile.streak,
    'freeze_used', coalesce((v_streak->>'freeze_used')::boolean, false),
    'unlocked_achievements', to_jsonb(v_unlocked)
  );
end;
$$;

-- =====================================================================
-- 7. ROW LEVEL SECURITY
-- =====================================================================

alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.notes enable row level security;
alter table public.files enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.mistakes enable row level security;
alter table public.flashcards enable row level security;
alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
alter table public.study_schedules enable row level security;
alter table public.study_logs enable row level security;
alter table public.xp_events enable row level security;
alter table public.user_achievements enable row level security;
alter table public.daily_quests enable row level security;
alter table public.ai_cache enable row level security;
alter table public.usage_counters enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

do $$
declare
  t text;
begin
  foreach t in array array[
    'subjects', 'notes', 'files', 'quizzes', 'quiz_attempts', 'mistakes', 'flashcards',
    'chat_threads', 'chat_messages', 'study_schedules', 'study_logs', 'xp_events',
    'user_achievements', 'daily_quests', 'usage_counters'
  ] loop
    execute format('drop policy if exists "%s_all_own" on public.%I', t, t);
    execute format('create policy "%s_all_own" on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t, t);
  end loop;
end $$;

drop policy if exists "ai_cache_select_own" on public.ai_cache;
drop policy if exists "ai_cache_insert_own" on public.ai_cache;
drop policy if exists "ai_cache_update_own" on public.ai_cache;
drop policy if exists "ai_cache_delete_own" on public.ai_cache;
create policy "ai_cache_select_own" on public.ai_cache for select using (auth.uid() = user_id);
create policy "ai_cache_insert_own" on public.ai_cache for insert with check (auth.uid() = user_id);
create policy "ai_cache_update_own" on public.ai_cache for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ai_cache_delete_own" on public.ai_cache for delete using (auth.uid() = user_id);

-- =====================================================================
-- 8. TABLE PRIVILEGES (defence in depth; RLS still applies)
-- =====================================================================

revoke all on table public.profiles, public.subjects, public.notes, public.files, public.quizzes,
  public.quiz_attempts, public.mistakes, public.flashcards, public.chat_threads, public.chat_messages,
  public.study_schedules, public.study_logs, public.xp_events, public.user_achievements,
  public.daily_quests, public.ai_cache, public.usage_counters from anon, authenticated;

-- Profiles: clients may only change preference columns, never xp / level / streak / tokens / storage.
grant select on public.profiles to authenticated;
grant insert (id, full_name, language, theme, theme_palette, color_mode, daily_goal_minutes, exam_deadlines, onboarding_complete, ai_model_preference) on public.profiles to authenticated;
grant update (full_name, language, theme, theme_palette, color_mode, daily_goal_minutes, exam_deadlines, ai_model_preference, onboarding_complete, updated_at) on public.profiles to authenticated;

grant select, insert, update, delete on public.subjects to authenticated;
grant select, insert, update, delete on public.notes to authenticated;
grant select, insert, update, delete on public.files to authenticated;
grant select, insert, delete on public.quizzes to authenticated;
grant select on public.quiz_attempts to authenticated;
grant select, delete on public.mistakes to authenticated;
grant select, insert, update, delete on public.flashcards to authenticated;
grant select, insert, update on public.chat_threads to authenticated;
grant select, insert, delete on public.chat_messages to authenticated;
grant select, insert, update on public.study_schedules to authenticated;
grant select on public.study_logs to authenticated;
grant select on public.xp_events to authenticated;
grant select on public.user_achievements to authenticated;
grant select on public.daily_quests to authenticated;
grant select, insert, update, delete on public.ai_cache to authenticated;
grant select on public.usage_counters to authenticated;

-- =====================================================================
-- 9. FUNCTION EXECUTE PRIVILEGES
-- =====================================================================

revoke all on function public.level_from_xp(int) from public, anon, authenticated;
revoke all on function public.normalize_answer(text) from public, anon, authenticated;
revoke all on function public.normalize_tight(text) from public, anon, authenticated;
revoke all on function public.grade_answer(jsonb, text) from public, anon, authenticated;
revoke all on function public.award_xp(uuid, int, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.unlock_achievement(uuid, text) from public, anon, authenticated;
revoke all on function public.touch_streak(uuid) from public, anon, authenticated;
revoke all on function public.daily_metric(uuid, text) from public, anon, authenticated;
revoke all on function public.sync_daily_quests(uuid) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.track_storage_usage() from public, anon, authenticated;
revoke all on function public.award_note_xp() from public, anon, authenticated;

revoke all on function public.submit_quiz_attempt(uuid, jsonb, int) from public, anon;
revoke all on function public.review_flashcard(uuid, int) from public, anon;
revoke all on function public.resolve_mistake(uuid) from public, anon;
revoke all on function public.log_study_session(uuid, int, text, text) from public, anon;
revoke all on function public.complete_schedule_session(uuid, text, uuid) from public, anon;
revoke all on function public.purchase_streak_freeze() from public, anon;
revoke all on function public.get_daily_quests() from public, anon;
revoke all on function public.get_analytics() from public, anon;
revoke all on function public.get_storage_breakdown() from public, anon;
revoke all on function public.log_ai_fallback(text) from public, anon;
revoke all on function public.increment_ai_usage(uuid, int) from public, anon, authenticated;

grant execute on function public.submit_quiz_attempt(uuid, jsonb, int) to authenticated;
grant execute on function public.review_flashcard(uuid, int) to authenticated;
grant execute on function public.resolve_mistake(uuid) to authenticated;
grant execute on function public.log_study_session(uuid, int, text, text) to authenticated;
grant execute on function public.complete_schedule_session(uuid, text, uuid) to authenticated;
grant execute on function public.purchase_streak_freeze() to authenticated;
grant execute on function public.get_daily_quests() to authenticated;
grant execute on function public.get_analytics() to authenticated;
grant execute on function public.get_storage_breakdown() to authenticated;
grant execute on function public.log_ai_fallback(text) to authenticated;
grant execute on function public.increment_ai_usage(uuid, int) to service_role;

-- daily_quest_defs is a read-only helper; clients never call it directly.
revoke all on function public.daily_quest_defs() from public, anon, authenticated;

-- =====================================================================
-- 10. STORAGE BUCKET + POLICIES (private, user-folder scoped)
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'study-assets',
  'study-assets',
  false,
  20971520,
  array[
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/json',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'audio/webm',
    'audio/mp4',
    'audio/aac',
    'audio/mpeg',
    'image/webp',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "study_assets_select_own" on storage.objects;
drop policy if exists "study_assets_insert_own" on storage.objects;
drop policy if exists "study_assets_update_own" on storage.objects;
drop policy if exists "study_assets_delete_own" on storage.objects;

create policy "study_assets_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'study-assets' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "study_assets_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'study-assets' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "study_assets_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'study-assets' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'study-assets' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "study_assets_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'study-assets' and (storage.foldername(name))[1] = auth.uid()::text);

-- Done. Next: deploy supabase/functions/ai-gateway and supabase/functions/delete-account.
