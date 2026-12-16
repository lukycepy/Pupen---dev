import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import sharp from 'sharp';
import { z } from 'zod';
import { NO_STORE_HEADERS, authErrorResponse, jsonError, logAdminAction, requireModulePermission, type AuthContext } from '@/lib/auth';
import { readJson } from '@/lib/admin-content-server';
import { VISION_TASKS, generateImage, mediaCaps, parseTags, transcribe, vision, type VisionTask } from '@/lib/ai-media';
import { reindex, semantic } from '@/lib/ai-search';
import { AiError, createMediaJob } from '@/lib/ai-server';
import { ASSETS_BUCKET } from '@/lib/block-page';
import { hasModulePermission } from '@/lib/rbac';
import { getServerSupabase } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ok = (body: unknown) => NextResponse.json(body, { headers: NO_STORE_HEADERS });
const can = (ctx: AuthContext, module: string, level: 'view' | 'edit') => hasModulePermission(ctx.profile, module as never, level);
const small = (data: Buffer) => sharp(data).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();

export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'ai', 'view');
    return ok(mediaCaps());
  } catch (error) {
    return authErrorResponse(error, 'admin/ai/media');
  }
}

/** Popisky a štítky pro fotky galerie bez popisku (AI-020/021), po pěti. */
async function describeGallery(): Promise<string> {
  const db = getServerSupabase();
  const { data } = await db.from('gallery_photos').select('id, path').eq('alt', '').eq('approved', true).limit(5);
  let done = 0;
  for (const photo of data ?? []) {
    const file = await db.storage.from('gallery').download(photo.path);
    if (file.error) continue;
    const image = await small(Buffer.from(await file.data.arrayBuffer()));
    const alt = (await vision('alt', image, 'image/jpeg')).replace(/\s+/g, ' ').slice(0, 160);
    const tags = parseTags(await vision('tags', image, 'image/jpeg'));
    await db.from('gallery_photos').update({ alt, tags }).eq('id', photo.id);
    done++;
  }
  return `${done}`;
}

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('gallery') }),
  z.object({ action: z.literal('reindex') }),
  z.object({ action: z.literal('search'), query: z.string().trim().min(3).max(300) }),
  z.object({ action: z.literal('image'), prompt: z.string().trim().min(3).max(500) }),
  z.object({ action: z.literal('task'), title: z.string().trim().min(1).max(200), description: z.string().max(8000) }),
]);

export async function POST(req: Request) {
  try {
    const ctx = await requireModulePermission(req, 'ai', 'edit');
    const caps = mediaCaps();
    const userId = ctx.user.id;
    const job = async (feature: string, work: () => Promise<string>) => {
      try {
        return ok({ id: await createMediaJob(feature, userId, work) });
      } catch (error) {
        if (error instanceof AiError) return jsonError(error.code, error.code === 'rate_limited' || error.code === 'busy' ? 429 : 409);
        throw error;
      }
    };

    if ((req.headers.get('content-type') ?? '').startsWith('multipart/')) {
      const form = await req.formData().catch(() => null);
      const file = form?.get('file');
      if (!(file instanceof File) || file.size > 25 * 1024 * 1024) return jsonError('invalid', 400);
      const task = String(form?.get('task'));
      // Zvuk ani fotka se nikam neukládají, zůstane jen textový výsledek.
      if (task === 'audio') return caps.stt ? job('transcribe', () => transcribe(file, file.name || 'audio.webm')) : jsonError('conflict', 409);
      if (!caps.vision || !Object.hasOwn(VISION_TASKS, task)) return jsonError('invalid', 400);
      const image = await small(Buffer.from(await file.arrayBuffer())).catch(() => null);
      return image ? job(`vision_${task}`, () => vision(task as VisionTask, image, 'image/jpeg')) : jsonError('invalid', 400);
    }

    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return jsonError('invalid', 400);
    const b = parsed.data;
    if (b.action === 'task') {
      if (!can(ctx, 'tasks', 'edit')) return jsonError('forbidden', 403);
      const { error } = await getServerSupabase().from('tasks').insert({ title: b.title, description: b.description, position: Date.now(), created_by: userId });
      if (error) throw error;
      await logAdminAction(ctx, { action: 'ai.task', targetType: 'ai' });
      return ok({ ok: true });
    }
    if (b.action === 'gallery') {
      if (!caps.vision || !can(ctx, 'showcase', 'edit')) return jsonError('forbidden', 403);
      return job('gallery_alt', describeGallery);
    }
    if (b.action === 'reindex') return caps.embed ? job('reindex', async () => `${await reindex()}`) : jsonError('conflict', 409);
    if (b.action === 'search') {
      const audiences: ('public' | 'members' | 'board')[] = ['public', 'members', ...(can(ctx, 'admintools', 'view') ? ['board' as const] : [])];
      return ok({ hits: (await semantic(b.query, audiences, 8)).map((h) => ({ title: h.title, url: h.url, text: h.body.slice(0, 280) })) });
    }
    if (!caps.image) return jsonError('conflict', 409);
    return job('image', async () => {
      const output = await sharp(await generateImage(b.prompt)).webp({ quality: 82 }).toBuffer();
      const name = `content/ai/${randomUUID()}`;
      const bucket = getServerSupabase().storage.from(ASSETS_BUCKET);
      for (const [path, data] of [[`${name}.w.thumb.webp`, output], [`${name}.w.webp`, output]] as const) {
        const { error } = await bucket.upload(path, data, { contentType: 'image/webp', upsert: false });
        if (error) throw error;
      }
      return bucket.getPublicUrl(`${name}.w.webp`).data.publicUrl;
    });
  } catch (error) {
    return authErrorResponse(error, 'admin/ai/media');
  }
}
