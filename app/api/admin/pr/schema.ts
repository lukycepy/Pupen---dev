import { z } from 'zod';
import { uuidSchema } from '@/lib/admin-content-server';
import { BLOCK_TYPES, CHANNELS, POST_STAGES, SEGMENTS } from '@/lib/newsletter';
import { TEAM_KEYS } from '@/lib/teams';

const text = (max: number) => z.string().trim().max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const when = z.string().datetime({ offset: true }).nullable();
const user = uuidSchema.nullable();
const link = z.union([z.literal(''), z.string().trim().max(600).regex(/^https?:\/\//)]);
const email = z.union([z.literal(''), z.string().trim().email().max(200)]);
const blocks = z.array(z.object({ type: z.enum(BLOCK_TYPES), text: z.string().max(5000), url: link }).strict()).max(60);

/** Jednoduché evidence sdílejí jeden zápisový endpoint: entita → tabulka a povolená pole. */
export const ENTITIES = {
  campaign: { table: 'nl_campaigns', row: z.object({ kind: z.enum(['newsletter', 'welcome1', 'welcome2', 'welcome3', 'assembly', 'outreach']), subject: text(200).min(1), subject_b: text(200), ab_percent: z.number().int().min(0).max(50), blocks, segments: z.array(z.enum(SEGMENTS)).max(5), recipients: z.array(z.string().email()).max(100), public_archive: z.boolean() }).strict() },
  subscriber: { table: 'nl_subscribers', row: z.object({ name: text(120), segments: z.array(z.enum(SEGMENTS)).max(5), status: z.enum(['unsubscribed', 'bounced', 'inactive']).optional() }).strict() },
  post: { table: 'pr_posts', row: z.object({ title: text(200).min(1), campaign: text(120), channels: z.array(z.enum(CHANNELS)).max(5), stage: z.enum(POST_STAGES), publish_at: when, brief: text(4000), copy: text(4000), hashtags: text(1000), image: link, url: link, designer_id: user, writer_id: user, event_id: user, reach: z.number().int().min(0).max(10_000_000), clicks: z.number().int().min(0).max(10_000_000), show_on_home: z.boolean() }).strict() },
  snippet: { table: 'pr_snippets', row: z.object({ kind: z.enum(['hashtag', 'bio', 'caption', 'reply', 'outreach']), title: text(120).min(1), body: text(4000) }).strict() },
  place: { table: 'pr_places', row: z.object({ place: text(160).min(1), what: text(200), hung_on: date, remove_on: date, removed: z.boolean() }).strict() },
  contact: { table: 'pr_contacts', row: z.object({ kind: z.enum(['media', 'faculty', 'club', 'ambassador', 'sponsor']), name: text(120).min(1), org: text(160), email, phone: text(40), note: text(1000) }).strict() },
  press: { table: 'pr_press', row: z.object({ kind: z.enum(['release', 'mention']), title: text(200).min(1), url: link, body: text(10_000), published_on: date, is_public: z.boolean() }).strict() },
  media: { table: 'pr_media', row: z.object({ url: z.string().trim().max(600).regex(/^https?:\/\//), title: text(160), tags: z.array(text(40).min(1)).max(15), consent: z.enum(['unknown', 'granted', 'forbidden']), note: text(500) }).strict() },
  day: { table: 'pr_days', row: z.object({ month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31), title: text(120).min(1) }).strict() },
  notice: { table: 'member_notices', row: z.object({ title: text(200).min(1), body: text(5000), team: z.enum(TEAM_KEYS).nullable() }).strict() },
} as const;
export type Entity = keyof typeof ENTITIES;
const entity = z.enum(Object.keys(ENTITIES) as [Entity, ...Entity[]]);

export const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), entity, id: uuidSchema.optional(), row: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ action: z.literal('delete'), entity, id: uuidSchema }).strict(),
  z.object({ action: z.literal('subscribe'), email: z.string().email(), name: text(120), segments: z.array(z.enum(SEGMENTS)).max(5) }).strict(),
  z.object({ action: z.literal('test'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('send'), id: uuidSchema, at: when }).strict(),
  z.object({ action: z.literal('compose') }).strict(),
  z.object({ action: z.literal('notice_mail'), id: uuidSchema }).strict(),
  z.object({ action: z.literal('team'), team: z.enum(TEAM_KEYS), users: z.array(uuidSchema).max(50) }).strict(),
  z.object({ action: z.literal('reply'), id: uuidSchema, text: text(5000).min(1) }).strict(),
  z.object({ action: z.literal('inbox'), id: uuidSchema, status: z.enum(['new', 'open', 'done']), assignee: user }).strict(),
]);
