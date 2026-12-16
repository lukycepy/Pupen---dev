/**
 * Klienti lokálních modelů přes rozhraní kompatibilní s OpenAI: obrázek → text, zvuk → text, text → obrázek, vektory.
 * Každá schopnost je vypnutá, dokud nemá nastavený model (CUST-005: žádné placené služby).
 */
const trim = (url: string) => url.replace(/\/$/, '');
const env = () => ({
  llm: trim(process.env.PI_LLM_BASE_URL ?? ''),
  key: process.env.PI_LLM_API_KEY ?? '',
  vision: process.env.PI_VISION_MODEL ?? '',
  embed: process.env.PI_EMBED_MODEL ?? '',
  stt: trim(process.env.PI_STT_BASE_URL ?? ''),
  sttModel: process.env.PI_STT_MODEL || 'whisper-1',
  image: trim(process.env.PI_IMAGE_BASE_URL ?? ''),
  imageModel: process.env.PI_IMAGE_MODEL ?? '',
});

export const mediaCaps = () => {
  const e = env();
  return { vision: !!(e.llm && e.vision), embed: !!(e.llm && e.embed), stt: !!e.stt, image: !!e.image };
};
export const embedModel = () => env().embed;
export const visionModel = () => env().vision;

const auth = (): Record<string, string> => (env().key ? { Authorization: `Bearer ${env().key}` } : {});

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(280_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}
const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...auth() }, body: JSON.stringify(body) });

export const VISION_TASKS = {
  alt: 'Napiš jednu větu česky (nejvýš 120 znaků), co je na fotce, pro nevidomé. Bez úvodu, nehádej jména lidí.',
  tags: 'Vyber 1 až 4 štítky, které sedí na fotku: přednáška, večírek, venkovní, skupinová, sport, jídlo, workshop, příroda. Vrať jen štítky oddělené čárkou.',
  equipment: 'Na fotce je vybavení do skladu. Napiš česky: Název, Kategorie, Stav (odhad). Každé na řádek.',
  product: 'Na fotce je spolkový merch. Napiš český název a popis produktu do e-shopu (do 300 znaků), jen podle toho, co je vidět.',
  receipt: 'Přečti účtenku nebo fakturu. Vrať jen JSON s klíči supplier, date (RRRR-MM-DD), amount (číslo), vs, category. Co nepřečteš, dej null.',
  dates: 'Přečti z plakátu nebo snímku všechny termíny. Každý na řádek ve tvaru „D. M. RRRR název (místo)“. Nic jiného.',
} as const;
export type VisionTask = keyof typeof VISION_TASKS;

export async function vision(task: VisionTask, image: Buffer, mime: string): Promise<string> {
  const e = env();
  const res = await call<{ choices?: { message?: { content?: string } }[] }>(
    `${e.llm}/chat/completions`,
    json({ model: e.vision, temperature: 0.1, max_tokens: 400, messages: [{ role: 'user', content: [{ type: 'text', text: VISION_TASKS[task] }, { type: 'image_url', image_url: { url: `data:${mime};base64,${image.toString('base64')}` } }] }] }),
  );
  const out = res.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error('prázdná odpověď');
  return out;
}

export async function transcribe(audio: Blob, name: string): Promise<string> {
  const e = env();
  const form = new FormData();
  form.set('file', audio, name);
  form.set('model', e.sttModel);
  form.set('language', 'cs');
  const res = await call<{ text?: string }>(`${e.stt}/audio/transcriptions`, { method: 'POST', headers: auth(), body: form });
  if (!res.text?.trim()) throw new Error('prázdný přepis');
  return res.text.trim();
}

export async function generateImage(prompt: string): Promise<Buffer> {
  const e = env();
  const res = await call<{ data?: { b64_json?: string }[] }>(`${e.image}/images/generations`, json({ model: e.imageModel || undefined, prompt, n: 1, size: '1024x576', response_format: 'b64_json' }));
  const data = res.data?.[0]?.b64_json;
  if (!data) throw new Error('bez obrázku');
  return Buffer.from(data, 'base64');
}

export async function embed(texts: string[]): Promise<number[][]> {
  const e = env();
  const res = await call<{ data?: { embedding: number[] }[] }>(`${e.llm}/embeddings`, json({ model: e.embed, input: texts }));
  if (res.data?.length !== texts.length) throw new Error('neúplné vektory');
  return res.data.map((d) => d.embedding);
}

/** Štítky z odpovědi modelu: jen z povoleného seznamu. */
export const parseTags = (text: string) => {
  const allowed = VISION_TASKS.tags.split(': ')[1].split('.')[0].split(', ');
  const found = text.toLowerCase();
  return allowed.filter((t) => found.includes(t)).slice(0, 4);
};
