/**
 * Záloha logů na tech@pupen.org těsně před jejich smazáním (ruční „Pročistit“ i automatické crony).
 *
 * Postup: načte všechny záznamy ke smazání → sestaví JSON (meta + records) → odešle ho jako přílohu
 * přímo přes SMTP (ne přes frontu, potřebujeme potvrzení) → teprve pak smaže přesně zálohované řádky
 * (podle id) → zapíše audit do admin_logs.
 *
 * Pojistka: když se záloha nepodaří odeslat, nic se nesmaže a vyhodí se `LogsPurgeBackupError`.
 */
import { gzipSync } from 'zlib';
import { getServerSupabase } from '@/lib/supabase-server';
import { getMailerWithSettings, getSenderFromSettings } from '@/lib/email/mailer';
import { getClientIp } from '@/lib/client-ip';
import { emailEscapeHtml, emailInfoBox, emailKeyValueRows, emailSpacer, renderSystemEmailLayout } from '@/lib/email/templates';

export const LOGS_BACKUP_EMAIL = 'tech@pupen.org';

const PAGE_SIZE = 1000;
const DELETE_CHUNK = 200;
const MAX_RECORDS = 100_000;
const GZIP_THRESHOLD_BYTES = 5 * 1024 * 1024;

export type LogsPurgeActor =
  | { type: 'admin'; userId: string; email: string; name: string; ip: string | null }
  | { type: 'system'; job: string };

export type LogsPurgeSpec = {
  /** Tabulka, ze které se maže (admin_logs, error_logs, server_logs, user_security_logs …). */
  table: string;
  /** Označení typu logu do meta / názvu přílohy (výchozí = table). */
  logType?: string;
  /** null = mazání všeho (bez retence). */
  retentionDays: number | null;
  /** Maže se `created_at < cutoffIso`. */
  cutoffIso: string;
  /** Rovnost sloupců (např. level, category). Prázdné hodnoty se ignorují. */
  eq?: Record<string, string | null | undefined>;
  /** Vyloučené hodnoty sloupce (např. admin_logs.action konfiguračních záznamů). */
  notIn?: { column: string; values: string[] };
  /** Kolonka pro řazení / date_range (výchozí created_at). */
  dateColumn?: string;
};

export type LogsPurgeResult = {
  deleted: number;
  backup: null | {
    sent: true;
    to: string;
    filename: string;
    compressed: boolean;
    bytes: number;
    messageId: string | null;
    smtpResponse: string | null;
  };
  actorLabel: string;
};

export class LogsPurgeBackupError extends Error {
  code: 'BACKUP_SEND_FAILED' | 'BACKUP_TOO_LARGE' | 'BACKUP_READ_FAILED';
  constructor(code: LogsPurgeBackupError['code'], message: string) {
    super(message);
    this.name = 'LogsPurgeBackupError';
    this.code = code;
  }
}

export function detectEnvironment(): 'sandbox' | 'production' {
  const flag = (v: unknown) => ['1', 'true', 'yes', 'on'].includes(String(v || '').trim().toLowerCase());
  return flag(process.env.PUPEN_SANDBOX) || flag(process.env.NEXT_PUBLIC_SANDBOX) ? 'sandbox' : 'production';
}

/** Aktér pro ruční pročištění z administrace (jméno z profiles, fallback user_metadata / e-mail). */
export async function buildAdminPurgeActor(req: Request, user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> | null }): Promise<LogsPurgeActor> {
  let name = '';
  try {
    const res = await getServerSupabase().from('profiles').select('first_name, last_name').eq('id', user.id).maybeSingle();
    const row = (res.data || {}) as { first_name?: string | null; last_name?: string | null };
    name = [row.first_name, row.last_name].map((s) => String(s || '').trim()).filter(Boolean).join(' ');
  } catch {}
  if (!name) name = String(user.user_metadata?.full_name || user.user_metadata?.name || '').trim();
  const email = String(user.email || '').trim();
  return { type: 'admin', userId: user.id, email, name: name || email || user.id, ip: getClientIp(req) };
}

export function describePurgeActor(actor: LogsPurgeActor) {
  if (actor.type === 'system') return `Systém (automatický cron) – ${actor.job}`;
  return `Ručně – ${actor.name}${actor.email && actor.email !== actor.name ? ` (${actor.email})` : ''}`;
}

function actorMeta(actor: LogsPurgeActor) {
  if (actor.type === 'system') {
    return { actor_type: 'system' as const, actor_label: describePurgeActor(actor), name: 'Systém (automatický cron)', cron_job: actor.job };
  }
  return {
    actor_type: 'admin' as const,
    actor_label: describePurgeActor(actor),
    name: actor.name,
    email: actor.email || null,
    user_id: actor.userId,
    ip: actor.ip,
  };
}

function applyFilters(query: any, spec: LogsPurgeSpec) {
  let q = query.lt(spec.dateColumn || 'created_at', spec.cutoffIso);
  for (const [col, val] of Object.entries(spec.eq || {})) {
    if (val) q = q.eq(col, val);
  }
  if (spec.notIn && spec.notIn.values.length) {
    q = q.not(spec.notIn.column, 'in', `(${spec.notIn.values.map((v) => `"${v.replace(/"/g, '')}"`).join(',')})`);
  }
  return q;
}

/** Počet záznamů, které by se smazaly (pro dry-run). */
export async function countLogsForPurge(spec: LogsPurgeSpec) {
  const res = await applyFilters(getServerSupabase().from(spec.table).select('id', { count: 'exact', head: true }), spec);
  if (res.error) throw res.error;
  return Number(res.count || 0);
}

function pragueParts(d: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Prague',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') === '24' ? '00' : get('hour'), mi: get('minute'), s: get('second') };
}

function formatPrague(d: Date) {
  const p = pragueParts(d);
  const tzName =
    new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Prague', timeZoneName: 'short' }).formatToParts(d).find((x) => x.type === 'timeZoneName')?.value || 'CET';
  return `${p.y}-${p.m}-${p.d} ${p.h}:${p.mi}:${p.s} ${tzName}`;
}

async function loadRecords(spec: LogsPurgeSpec) {
  const sb = getServerSupabase();
  const dateCol = spec.dateColumn || 'created_at';
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const res = await applyFilters(sb.from(spec.table).select('*'), spec)
      .order(dateCol, { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (res.error) throw new LogsPurgeBackupError('BACKUP_READ_FAILED', `Nepodařilo se načíst logy ke zálohování: ${res.error.message}`);
    const rows = (res.data || []) as Record<string, unknown>[];
    out.push(...rows);
    if (out.length > MAX_RECORDS) {
      throw new LogsPurgeBackupError(
        'BACKUP_TOO_LARGE',
        `Ke smazání je více než ${MAX_RECORDS} záznamů – záloha by byla příliš velká. Zvolte delší retenci (větší počet dní) a pročistěte po částech.`,
      );
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return out;
}

/**
 * Zazálohuje (e-mail na tech@pupen.org) a smaže logy podle `spec`.
 * Při 0 záznamech nic neposílá a vrací `deleted: 0`.
 */
export async function purgeLogsWithBackup(spec: LogsPurgeSpec, actor: LogsPurgeActor): Promise<LogsPurgeResult> {
  const sb = getServerSupabase();
  const logType = spec.logType || spec.table;
  const actorLabel = describePurgeActor(actor);
  const records = await loadRecords(spec);
  if (!records.length) return { deleted: 0, backup: null, actorLabel };

  const dateCol = spec.dateColumn || 'created_at';
  const dates = records.map((r) => String(r[dateCol] || '')).filter(Boolean).sort();
  const now = new Date();
  const environment = detectEnvironment();
  const filters = {
    ...(Object.fromEntries(Object.entries(spec.eq || {}).filter(([, v]) => !!v)) as Record<string, string>),
    ...(spec.notIn ? { [`${spec.notIn.column}_not_in`]: spec.notIn.values } : {}),
  };

  const meta = {
    purpose: 'logs_purge_backup',
    exported_at: { utc: now.toISOString(), cet: formatPrague(now) },
    environment,
    log_type: logType,
    table: spec.table,
    retention_days: spec.retentionDays,
    purge_scope: spec.retentionDays === 0 || spec.retentionDays == null ? 'all_matching' : 'older_than_retention',
    cutoff_iso: spec.cutoffIso,
    filters,
    record_count: records.length,
    date_range: { oldest: dates[0] || null, newest: dates[dates.length - 1] || null },
    purged_by: actorMeta(actor),
  };

  const json = JSON.stringify({ meta, records }, null, 2);
  const raw = Buffer.from(json, 'utf8');
  const compressed = raw.byteLength > GZIP_THRESHOLD_BYTES;
  const content = compressed ? gzipSync(raw) : raw;
  const p = pragueParts(now);
  const safeType = logType.replace(/[^a-z0-9_-]+/gi, '_');
  const filename = `pupen-logs-backup-${safeType}-${p.y}-${p.m}-${p.d}_${p.h}-${p.mi}-${p.s}.json${compressed ? '.gz' : ''}`;

  const envTag = environment === 'sandbox' ? '[SANDBOX] ' : '';
  const subject = `${envTag}Pupen – záloha logů před pročištěním: ${logType} (${records.length} záz.) – ${actorLabel}`;
  const am = actorMeta(actor);
  const actorRows: Array<[string, unknown]> =
    am.actor_type === 'system'
      ? [
          ['Provedl', 'Systém (automatický cron)'],
          ['Cron úloha', am.cron_job],
        ]
      : [
          ['Provedl', `Ručně – administrátor ${am.name}`],
          ['E-mail', am.email || '—'],
          ['User ID', am.user_id],
          ['IP adresa', am.ip || '—'],
        ];
  const infoRows: Array<[string, unknown]> = [
    ...actorRows,
    ['Prostředí', environment],
    ['Typ logu', logType],
    ['Počet záznamů', records.length],
    [
      'Retence (dní)',
      spec.retentionDays == null
        ? 'bez retence (vše)'
        : spec.retentionDays === 0
          ? '0 – všechny záznamy odpovídající podmínce (bez ohledu na stáří)'
          : spec.retentionDays,
    ],
    ['Hranice (cutoff)', spec.cutoffIso],
    ['Nejstarší záznam', meta.date_range.oldest || '—'],
    ['Nejnovější záznam', meta.date_range.newest || '—'],
    ['Filtry', Object.keys(filters).length ? JSON.stringify(filters) : '—'],
    ['Exportováno', `${meta.exported_at.utc} (${meta.exported_at.cet})`],
    ['Příloha', `${filename} (${content.byteLength} B${compressed ? ', gzip' : ''})`],
  ];
  const text = [
    `Záloha logů před pročištěním (${logType}).`,
    `Pročištění provedl: ${actorLabel}`,
    '',
    ...infoRows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Záznamy budou smazány až po úspěšném odeslání tohoto e-mailu. Kompletní data jsou v příloze (JSON v UTF-8: meta + records).',
    '',
    '-- ',
    'Pupen Control · automatická záloha logů',
  ].join('\n');
  const isSystem = am.actor_type === 'system';
  // Outlook-safe: vše v tabulkách s pevným rozvržením, dlouhé hodnoty (název souboru, e-mail) se zalamují.
  const WRAP = 'word-break:break-word;overflow-wrap:anywhere;word-wrap:break-word;';
  const actorCard = emailInfoBox(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;table-layout:fixed;width:100%;"><tr>
      <td width="48" valign="top" style="width:48px;font-size:30px;line-height:36px;">${isSystem ? '🤖' : '👤'}</td>
      <td valign="top" style="${WRAP}">
        <div class="em-muted" style="font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#78716c;">Pročištění provedl</div>
        <div class="em-text" style="margin-top:2px;font-size:18px;line-height:1.3;font-weight:900;color:#1c1917;">${isSystem ? 'Automatický systém (cron)' : 'Administrátor – ručně'}</div>
        <div class="em-text" style="margin-top:4px;font-size:14px;line-height:1.45;font-weight:700;color:#292524;${WRAP}">${emailEscapeHtml(
          am.actor_type === 'system' ? `Úloha: ${am.cron_job}` : `${am.name}${am.email && am.email !== am.name ? ` · ${am.email}` : ''}`,
        )}</div>
      </td>
    </tr></table>`,
    isSystem ? 'system' : 'security',
  );
  const summaryCard = emailInfoBox(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;table-layout:fixed;width:100%;"><tr>
      <td width="50%" valign="top" style="width:50%;padding-right:8px;${WRAP}">
        <div class="em-muted" style="font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#78716c;">Záznamů</div>
        <div class="em-text" style="font-size:24px;font-weight:900;color:#1c1917;">${records.length}</div>
      </td>
      <td width="50%" valign="top" style="width:50%;padding-left:8px;${WRAP}">
        <div class="em-muted" style="font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#78716c;">Typ logu</div>
        <div class="em-text" style="font-size:18px;line-height:1.35;font-weight:900;color:#1c1917;${WRAP}">${emailEscapeHtml(logType)}</div>
      </td>
    </tr></table>
    <div class="em-muted" style="margin-top:12px;font-size:11px;font-weight:800;letter-spacing:0.14em;text-transform:uppercase;color:#78716c;">Příloha (JSON v UTF-8)</div>
    <div class="em-text" style="margin-top:4px;font-family:Consolas,'Liberation Mono',Menlo,monospace;font-size:13px;line-height:1.45;color:#1c1917;word-break:break-all;overflow-wrap:anywhere;">${emailEscapeHtml(filename)}</div>`,
  );
  const html = renderSystemEmailLayout({
    subject,
    title: 'Záloha logů před pročištěním',
    badge: `${environment === 'sandbox' ? 'Sandbox · ' : ''}Logy`,
    category: 'system',
    audience: 'internal',
    preheader: `${records.length} záznamů (${logType}) – ${actorLabel}`,
    introHtml: `<p style="margin:0;">Před smazáním logů byla vytvořena kompletní záloha. Data jsou v příloze (<code>meta</code> + <code>records</code>).</p>`,
    contentHtml: `${actorCard}${emailSpacer(12)}${summaryCard}${emailSpacer(12)}${emailInfoBox(emailKeyValueRows(infoRows))}
      <div class="em-muted" style="margin-top:12px;font-size:13px;line-height:1.55;color:#78716c;font-weight:700;">Záznamy se smažou až po úspěšném odeslání tohoto e-mailu. E-mail obsahuje provozní data – nepřeposílejte ho mimo tech tým.</div>`,
    footerText: 'Pupen Control · automatická záloha logů',
    toEmail: LOGS_BACKUP_EMAIL,
    lang: 'cs',
  });

  let messageId: string | null = null;
  let smtpResponse: string | null = null;
  try {
    const transporter = await getMailerWithSettings();
    const from = await getSenderFromSettings('security');
    const info = (await transporter.sendMail({
      from,
      to: LOGS_BACKUP_EMAIL,
      subject,
      text,
      html,
      attachments: [{ filename, content, contentType: compressed ? 'application/gzip' : 'application/json; charset=utf-8' }],
    })) as { messageId?: string; response?: string; rejected?: unknown[] } | undefined;
    if (Array.isArray(info?.rejected) && info.rejected.length) throw new Error(`SMTP odmítl příjemce ${LOGS_BACKUP_EMAIL}`);
    messageId = info?.messageId ? String(info.messageId) : null;
    smtpResponse = info?.response ? String(info.response).slice(0, 300) : null;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error || '');
    const reason = msg === 'Email not configured' ? 'SMTP není nakonfigurováno' : msg;
    throw new LogsPurgeBackupError(
      'BACKUP_SEND_FAILED',
      `Zálohu logů se nepodařilo odeslat na ${LOGS_BACKUP_EMAIL} (${reason}). Z bezpečnostních důvodů nebylo nic smazáno.`,
    );
  }

  // Maže se přesně to, co bylo zálohováno (podle id), ne znovu podle kritérií.
  const ids = records.map((r) => r.id).filter((id) => id !== null && id !== undefined) as Array<string | number>;
  let deleted = 0;
  let deleteError: string | null = null;
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    const del = await sb.from(spec.table).delete({ count: 'exact' }).in('id', ids.slice(i, i + DELETE_CHUNK));
    if (del.error) {
      deleteError = del.error.message;
      break;
    }
    deleted += Number(del.count || 0);
  }

  const backup = { sent: true as const, to: LOGS_BACKUP_EMAIL, filename, compressed, bytes: content.byteLength, messageId, smtpResponse };
  try {
    await sb.from('admin_logs').insert([
      {
        admin_email: actor.type === 'admin' ? actor.email || 'admin' : 'system',
        admin_name: actorLabel,
        action: 'LOGS_PURGE',
        target_id: spec.table,
        details: {
          ...meta.purged_by,
          environment,
          log_type: logType,
          retention_days: spec.retentionDays,
          cutoff_iso: spec.cutoffIso,
          filters,
          record_count: records.length,
          deleted_count: deleted,
          date_range: meta.date_range,
          backup: { sent_to: LOGS_BACKUP_EMAIL, confirmed: true, filename, compressed, bytes: content.byteLength, message_id: messageId },
          delete_error: deleteError,
        },
      },
    ]);
  } catch {}

  if (deleteError) {
    throw new Error(`Záloha byla odeslána na ${LOGS_BACKUP_EMAIL} (${filename}), ale mazání selhalo po ${deleted} záznamech: ${deleteError}`);
  }
  return { deleted, backup, actorLabel };
}
