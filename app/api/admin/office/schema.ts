import { z } from 'zod';
import { uuidSchema } from '@/lib/admin-content-server';
import { DOC_VISIBILITIES } from '@/lib/office';

const text = (max: number) => z.string().trim().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const user = uuidSchema.nullable();

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('template'), key: z.string().regex(/^[a-z0-9_]{2,40}$/), row: z.object({ name_cs: text(120).min(1), name_en: text(120), title_cs: text(200), title_en: text(200), body_cs: z.string().max(20000), body_en: z.string().max(20000), letterhead: z.boolean(), verifiable: z.boolean(), checklist: z.array(text(200).min(1)).max(20) }).strict() }).strict(),
  z.object({ action: z.literal('revoke'), id: uuidSchema, reason: text(500).min(1) }).strict(),
  z.object({ action: z.literal('file'), id: uuidSchema.optional(), row: z.object({ title: text(200).min(1), folder: text(120), tags: z.array(text(40).min(1)).max(12), visibility: z.enum(DOC_VISIBILITIES), valid_until: date, responsible_id: user, event_id: user, checklist: z.array(z.object({ text: text(200).min(1), done: z.boolean() }).strict()).max(20) }).strict() }).strict(),
  z.object({ action: z.literal('file_delete'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('comment'), file_id: uuidSchema, body: text(2000).min(1) }).strict(),
  z.object({ action: z.literal('approval_request'), file_id: uuidSchema, users: z.array(uuidSchema).min(1).max(15) }).strict(),
  z.object({ action: z.literal('approve'), file_id: uuidSchema, version: z.number().int().min(1), status: z.enum(['approved', 'rejected']) }).strict(),
  z.object({ action: z.literal('share'), file_id: uuidSchema, days: z.number().int().min(1).max(90), note: text(200) }).strict(),
  z.object({ action: z.literal('share_delete'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('mail'), id: uuidSchema.optional(), row: z.object({ received_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), sender: text(200).min(1), subject: text(300), status: z.enum(['new', 'in_progress', 'done']), note: text(1000), file_id: user }).strict() }).strict(),
  z.object({ action: z.literal('minutes'), id: uuidSchema.optional(), row: z.object({ title: text(200).min(1), meeting_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), attendees: text(2000), items: z.array(z.object({ topic: text(300).min(1), discussion: text(4000), decision: text(2000), task: text(200), assignee: user, due: date }).strict()).max(40) }).strict() }).strict(),
  z.object({ action: z.literal('minutes_tasks'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('signer'), name: text(120), role: text(120), allowed: z.array(uuidSchema).max(10) }).strict(),
]);

const lang = z.enum(['cs', 'en']);
const values = z.record(z.string().regex(/^[a-z0-9_]{1,30}$/), text(2000));
const signature = z.string().max(400_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).optional();

export const passwordSchema = z.string().min(4).max(64);

export const pdfSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('preview'), template: z.string(), lang, values, stamp: z.boolean() }).strict(),
  z.object({ type: z.literal('issue'), template: z.string(), lang, values, stamp: z.boolean(), user_id: user, signature }).strict(),
  z.object({ type: z.literal('bulk'), template: z.string(), lang, values, stamp: z.boolean(), event_id: uuidSchema, send: z.boolean() }).strict(),
  z.object({ type: z.literal('badges'), heading: text(60), people: z.array(z.object({ name: text(80).min(1), role: text(60) }).strict()).min(1).max(160) }).strict(),
  z.object({ type: z.literal('flyer'), title: text(100).min(1), text: text(200), url: z.string().url().max(400).regex(/^https?:\/\//) }).strict(),
  z.object({ type: z.literal('annual'), year: z.number().int().min(2020).max(2100) }).strict(),
  z.object({ type: z.literal('minutes'), id: uuidSchema }).strict(),
  z.object({ type: z.literal('loan'), id: uuidSchema, signature }).strict(),
  z.object({ type: z.literal('gift'), code: z.string().max(30) }).strict(),
]);
