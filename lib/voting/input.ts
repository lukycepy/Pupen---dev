import { DEFAULT_OPTIONS, normalizeOptions, type FormalVoteRow } from '@/lib/voting/votes';

const BODIES = ['general_assembly', 'board', 'per_rollam'] as const;
const QUORUM = ['percent', 'absolute', 'none'] as const;
const THRESH = ['simple_majority', 'two_thirds', 'unanimous', 'plurality'] as const;
const SCOPES = ['members', 'board', 'team', 'custom'] as const;
const TYPES = ['single', 'multiple', 'ranked'] as const;

function pick<T extends readonly string[]>(list: T, v: unknown, fallback: T[number]): T[number] {
  return (list as readonly string[]).includes(String(v)) ? (String(v) as T[number]) : fallback;
}

function optInt(v: unknown, min: number, max: number): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
}

/** Validace vstupu pro vytvoření/úpravu hlasování (jen koncept). Vrací řádek k uložení nebo chybový kód. */
export function parseVoteInput(body: Record<string, unknown>): { ok: true; row: Partial<FormalVoteRow> } | { ok: false; error: string } {
  const title = String(body.title || '').trim().slice(0, 300);
  if (!title) return { ok: false, error: 'TITLE_REQUIRED' };
  const startsAt = new Date(String(body.starts_at || ''));
  const endsAt = new Date(String(body.ends_at || ''));
  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime())) return { ok: false, error: 'WINDOW_REQUIRED' };
  if (endsAt <= startsAt) return { ok: false, error: 'WINDOW_INVALID' };

  const useCustom = body.option_mode === 'custom';
  const options = useCustom ? normalizeOptions(body.options) : DEFAULT_OPTIONS;
  if (!options) return { ok: false, error: 'OPTIONS_INVALID' };

  const quorumType = pick(QUORUM, body.quorum_type, 'percent');
  const quorumValue = Math.max(0, Number(body.quorum_value ?? 50) || 0);
  if (quorumType === 'percent' && quorumValue > 100) return { ok: false, error: 'QUORUM_INVALID' };

  const threshold = pick(THRESH, body.approval_threshold, useCustom ? 'plurality' : 'simple_majority');
  const approvalKey = threshold === 'plurality' ? null : String(body.approval_option_key || options[0].key);
  if (approvalKey && !options.some((o) => o.key === approvalKey)) return { ok: false, error: 'APPROVAL_OPTION_INVALID' };

  const scope = pick(SCOPES, body.eligible_scope, 'members');
  const ids = Array.isArray(body.eligible_user_ids)
    ? Array.from(new Set((body.eligible_user_ids as unknown[]).map(String).filter((s) => /^[0-9a-f-]{36}$/i.test(s)))).slice(0, 2000)
    : [];
  if (scope === 'custom' && !ids.length) return { ok: false, error: 'ELIGIBLE_REQUIRED' };
  const roleId = String(body.eligible_role_id || '').trim();
  if (scope === 'team' && !/^[0-9a-f-]{36}$/i.test(roleId)) return { ok: false, error: 'TEAM_REQUIRED' };

  const isSecret = body.is_secret !== false;
  const voteType = pick(TYPES, body.vote_type, 'single');
  if (voteType !== 'single' && !useCustom) return { ok: false, error: 'OPTIONS_INVALID' };
  const attachments = Array.isArray(body.attachments)
    ? (body.attachments as unknown[])
        .map((a) => a as Record<string, unknown>)
        .map((a) => ({ label: String(a?.label || '').trim().slice(0, 160), url: String(a?.url || '').trim().slice(0, 1000) }))
        .filter((a) => a.label && /^https?:\/\//i.test(a.url))
        .slice(0, 20)
    : [];

  return {
    ok: true,
    row: {
      body: pick(BODIES, body.body, 'per_rollam'),
      title,
      title_en: String(body.title_en || '').trim().slice(0, 300) || null,
      description: String(body.description || '').trim().slice(0, 10000) || null,
      description_en: String(body.description_en || '').trim().slice(0, 10000) || null,
      options,
      approval_option_key: voteType === 'single' ? approvalKey : null,
      starts_at: startsAt.toISOString(),
      ends_at: endsAt.toISOString(),
      quorum_type: quorumType,
      quorum_value: quorumValue,
      approval_threshold: voteType === 'single' ? threshold : 'plurality',
      eligible_scope: scope,
      eligible_user_ids: scope === 'custom' ? ids : [],
      allow_proxy: body.allow_proxy === true,
      eligible_role_id: scope === 'team' ? roleId : null,
      is_secret: isSecret,
      vote_type: voteType,
      max_choices: voteType === 'multiple' ? optInt(body.max_choices, 1, 20) : null,
      // U tajného hlasování nelze hlas měnit (lístek není spojen s voličem).
      allow_vote_change: !isSecret && body.allow_vote_change === true,
      discussion_enabled: body.discussion_enabled === true,
      attachments,
      proxy_deadline_hours: optInt(body.proxy_deadline_hours, 0, 720),
      max_proxies_per_holder: optInt(body.max_proxies_per_holder, 0, 50),
    },
  };
}
