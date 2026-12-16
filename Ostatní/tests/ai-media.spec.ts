import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { mediaCaps, parseTags, transcribe, vision } from '../../lib/ai-media';

test('bez nastavených modelů je vše vypnuté', () => {
  const env = { ...process.env };
  for (const k of ['PI_LLM_BASE_URL', 'PI_VISION_MODEL', 'PI_EMBED_MODEL', 'PI_STT_BASE_URL', 'PI_IMAGE_BASE_URL']) delete process.env[k];
  expect(mediaCaps()).toEqual({ vision: false, embed: false, stt: false, image: false });
  process.env = env;
});

test('volání modelů posílá obrázek i zvuk a štítky filtruje', async () => {
  const env = { ...process.env };
  const real = global.fetch;
  Object.assign(process.env, { PI_LLM_BASE_URL: 'http://model.test/v1/', PI_VISION_MODEL: 'v', PI_STT_BASE_URL: 'http://stt.test/v1' });
  const seen: string[] = [];
  global.fetch = (async (url: string, init: RequestInit) => {
    seen.push(url);
    if (url.endsWith('/audio/transcriptions')) return new Response(JSON.stringify({ text: ' ahoj ' }));
    expect(String(init.body)).toContain('data:image/jpeg;base64,');
    return new Response(JSON.stringify({ choices: [{ message: { content: 'popis' } }] }));
  }) as typeof fetch;
  try {
    expect(await vision('alt', Buffer.from('x'), 'image/jpeg')).toBe('popis');
    expect(await transcribe(new Blob(['x']), 'a.webm')).toBe('ahoj');
    expect(seen).toEqual(['http://model.test/v1/chat/completions', 'http://stt.test/v1/audio/transcriptions']);
  } finally {
    global.fetch = real;
    process.env = env;
  }
  expect(parseTags('Večírek, skupinová, raketa')).toEqual(['večírek', 'skupinová']);
});

test('API je jen pro správce a index není čitelný veřejně', async ({ request }) => {
  expect([401, 404]).toContain((await request.get('/api/admin/ai/media')).status());
  expect([401, 404]).toContain((await request.post('/api/admin/ai/media', { data: { action: 'reindex' } })).status());
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/050_ai_media.sql'), 'utf8');
  expect(sql).toContain('enable row level security');
  expect(sql).toContain('revoke all on public.ai_embeddings from anon, authenticated');
});
