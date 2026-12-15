import { MAINTENANCE_MESSAGE_MAX, type MaintenanceSettings } from '@/lib/site-settings';

/** Stránka režimu údržby (ADM-017): samostatné HTML bez závislosti na Reactu (renderuje ji proxy). */
const TEXT = {
  cs: { title: 'Probíhá údržba', fallback: 'Web je dočasně nedostupný kvůli údržbě. Brzy se vrátíme.' },
  en: { title: 'Maintenance in progress', fallback: 'The site is temporarily unavailable for maintenance. We will be back soon.' },
} as const;

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function renderMaintenancePage(settings: MaintenanceSettings, lang: 'cs' | 'en'): string {
  const t = TEXT[lang];
  const custom = (lang === 'en' ? settings.message_en : settings.message_cs).trim().slice(0, MAINTENANCE_MESSAGE_MAX);
  const message = escapeHtml(custom || t.fallback).replace(/\n/g, '<br>');
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${t.title} | Pupen</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Inter,system-ui,sans-serif;background:#fff;color:#000}main{max-width:36rem;margin:1.5rem;padding:2.5rem;border:2px solid #000;border-radius:2.5rem}h1{margin:0 0 1rem;font-size:1.75rem;font-weight:900}p{margin:0;font-weight:500;line-height:1.6}.b{display:inline-block;margin-bottom:1rem;padding:.25rem .75rem;border-radius:999px;background:#16a34a;color:#fff;font-size:.7rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase}@media(prefers-color-scheme:dark){body{background:#000;color:#fff}main{border-color:#fff}.b{background:#22c55e;color:#000}}</style></head>
<body><main><span class="b">Pupen</span><h1>${t.title}</h1><p>${message}</p></main></body></html>`;
}
