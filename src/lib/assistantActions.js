import { z } from 'zod';
import { PALETTES, COLOR_MODES } from './theme';

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const idStr = z.string().trim().min(1).max(180);

const subjectFields = {
  title: z.string().trim().min(1).max(120),
  description: z.string().max(2000),
  icon: z.string().trim().max(40),
  exam_date: z.union([dateStr, z.literal('')]),
  priority: z.enum(['low', 'medium', 'high']),
  progress: z.number().int().min(0).max(100),
  archived: z.boolean(),
};

const noteFields = {
  title: z.string().trim().max(160),
  content: z.string().max(20000),
  transcript: z.string().max(20000),
  summary: z.string().max(4000),
};

const ref = (obj) => z.object(obj).partial().refine((value) => Object.keys(value).length > 0, { message: 'empty_patch' });

export const ASSISTANT_ACTION_TYPES = [
  'create_subject',
  'update_subject',
  'delete_subject',
  'create_note',
  'update_note',
  'delete_note',
  'create_study_block',
  'reschedule_study_block',
  'generate_quiz',
  'generate_flashcards',
  'change_appearance',
  'purchase_freeze',
  'storage_cleanup',
];

export const assistantActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('create_subject'),
    payload: z.object({
      title: z.string().trim().min(1).max(120),
      description: z.string().max(2000).optional(),
      icon: z.string().trim().max(40).optional(),
      exam_date: z.union([dateStr, z.literal('')]).optional(),
      priority: z.enum(['low', 'medium', 'high']).optional(),
      progress: z.number().int().min(0).max(100).optional(),
    }),
  }),
  z.object({
    type: z.literal('update_subject'),
    payload: z.object({ id: idStr, patch: ref(subjectFields) }),
  }),
  z.object({ type: z.literal('delete_subject'), payload: z.object({ id: idStr }) }),
  z.object({
    type: z.literal('create_note'),
    payload: z
      .object({
        subject_id: idStr,
        type: z.enum(['written', 'voice']).optional(),
        title: z.string().trim().max(160).optional(),
        content: z.string().max(20000).optional(),
        transcript: z.string().max(20000).optional(),
        summary: z.string().max(4000).optional(),
      })
      .refine((p) => Boolean((p.content || '').trim() || (p.transcript || '').trim() || (p.summary || '').trim()), {
        message: 'empty_note',
      }),
  }),
  z.object({
    type: z.literal('update_note'),
    payload: z.object({ id: idStr, patch: ref(noteFields) }),
  }),
  z.object({ type: z.literal('delete_note'), payload: z.object({ id: idStr }) }),
  z.object({
    type: z.literal('create_study_block'),
    payload: z
      .object({
        subject_id: idStr.nullable().optional(),
        subject_title: z.string().trim().max(160).optional(),
        date: dateStr,
        start: timeStr,
        end: timeStr,
        topic: z.string().trim().min(1).max(180),
      })
      .refine((p) => p.end > p.start, { message: 'invalid_time_range' }),
  }),
  z.object({
    type: z.literal('reschedule_study_block'),
    payload: z
      .object({
        block_id: idStr,
        new_date: dateStr,
        new_start: timeStr,
        new_end: timeStr,
        new_topic: z.string().trim().max(180).optional(),
        subject_id: idStr.nullable().optional(),
        subject_title: z.string().trim().max(160).optional(),
      })
      .refine((p) => p.new_end > p.new_start, { message: 'invalid_time_range' }),
  }),
  z.object({
    type: z.literal('generate_quiz'),
    payload: z.object({
      subject_id: idStr,
      title: z.string().trim().max(120).optional(),
      difficulty: z.enum(['easy', 'medium', 'hard', 'mixed']).optional(),
      mode: z.enum(['practice', 'exam']).optional(),
      count: z.number().int().min(3).max(15).optional(),
    }),
  }),
  z.object({
    type: z.literal('generate_flashcards'),
    payload: z.object({
      subject_id: idStr,
      title: z.string().trim().max(120).optional(),
      count: z.number().int().min(3).max(20).optional(),
    }),
  }),
  z.object({
    type: z.literal('change_appearance'),
    payload: z
      .object({
        palette: z.enum(PALETTES).optional(),
        color_mode: z.enum(COLOR_MODES).optional(),
        language: z.enum(['en', 'ar']).optional(),
      })
      .refine((p) => Boolean(p.palette || p.color_mode || p.language), { message: 'empty_appearance' }),
  }),
  z.object({ type: z.literal('purchase_freeze'), payload: z.object({}).strict() }),
  z.object({
    type: z.literal('storage_cleanup'),
    payload: z.object({ scope: z.enum(['audio', 'pdfs', 'all']) }),
  }),
]);

const replySchema = z.object({
  reply: z.string().trim().min(1).max(16000),
  actions: z.array(z.unknown()).max(8).optional().default([]),
});

/**
 * Re-validate the Edge Function response on the client with the same
 * allow-listed Zod schemas before showing any Confirm / Cancel card.
 */
export function parseAssistantResponse(data) {
  const base = replySchema.parse(data || {});
  const actions = [];
  for (const raw of base.actions) {
    if (!raw || typeof raw !== 'object') continue;
    const type = typeof raw.type === 'string' ? raw.type : '';
    if (!ASSISTANT_ACTION_TYPES.includes(type)) continue;
    const parsed = assistantActionSchema.safeParse({ type, payload: raw.payload });
    if (!parsed.success) continue;
    const summary = typeof raw.summary === 'string' ? raw.summary.trim().slice(0, 320) : '';
    actions.push({ ...parsed.data, summary });
  }
  return { reply: base.reply.trim(), actions: actions.slice(0, 5) };
}

export function isAssistantActionAllowed(action) {
  return assistantActionSchema.safeParse(action).success;
}
