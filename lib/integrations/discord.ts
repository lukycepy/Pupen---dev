/** Discord: validace URL webhooků/pozvánek a formátování zpráv (embed) pro odchozí události. */

const DISCORD_HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);

export function isDiscordWebhookUrl(raw: string) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      (u.port === '' || u.port === '443') &&
      DISCORD_HOSTS.has(u.hostname.toLowerCase()) &&
      /^\/api\/(v\d+\/)?webhooks\/\d{5,25}\/[A-Za-z0-9_-]{20,200}\/?$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}

export function isDiscordInviteUrl(raw: string) {
  return /^https:\/\/(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+$/.test(String(raw || '').trim());
}

/** Webhook URL bez tokenu – do přehledu v adminu. */
export function maskDiscordWebhookUrl(raw: string) {
  return raw.replace(/(\/webhooks\/\d+\/)[A-Za-z0-9_-]+/, '$1••••••');
}

export type DiscordPayload = {
  content?: string;
  username?: string;
  allowed_mentions: { parse: string[]; roles?: string[] };
  embeds: Array<{ title: string; description?: string; url?: string; color: number; timestamp?: string; fields?: Array<{ name: string; value: string; inline?: boolean }>; footer?: { text: string } }>;
};

const EVENT_LABELS: Record<string, string> = {
  'event.published': '📅 Nová akce',
  'news.published': '📰 Nová novinka',
  'ticket.order': '🎟️ Nová objednávka',
  test: '✅ Testovací zpráva',
};

const clip = (s: unknown, n: number) => {
  const v = String(s ?? '').trim();
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
};

/** Zpráva pro Discord – role se zmíní jen explicitně (žádné @everyone z obsahu). */
export function buildDiscordMessage(event: string, data: Record<string, unknown>, opts: { mentionRoleId?: string | null } = {}): DiscordPayload {
  const role = opts.mentionRoleId && /^\d{5,25}$/.test(opts.mentionRoleId) ? opts.mentionRoleId : null;
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [];
  if (data.date) fields.push({ name: 'Kdy', value: clip(new Date(String(data.date)).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }), 100), inline: true });
  if (data.location) fields.push({ name: 'Kde', value: clip(data.location, 200), inline: true });
  if (typeof data.total === 'number') fields.push({ name: 'Částka', value: `${data.total} Kč`, inline: true });
  return {
    username: 'Pupen',
    content: role ? `<@&${role}>` : undefined,
    allowed_mentions: { parse: [], ...(role ? { roles: [role] } : {}) },
    embeds: [
      {
        title: clip(`${EVENT_LABELS[event] || event}${data.title ? `: ${data.title}` : ''}`, 250),
        description: data.summary ? clip(data.summary, 1000) : undefined,
        url: typeof data.url === 'string' && /^https:\/\//.test(data.url) ? data.url : undefined,
        color: 0x15803d,
        timestamp: new Date().toISOString(),
        fields: fields.length ? fields : undefined,
        footer: { text: 'pupen.org' },
      },
    ],
  };
}
