import { getServerSupabase } from '@/lib/supabase-server';
import { sanitizeLogMessage, sanitizeLogUrl, sanitizeLogValue } from '@/lib/logs/sanitize';

const INTERNAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1']);

function firstHeader(v: string | null) {
  return String(v || '').split(',')[0].trim();
}

/**
 * Za reverzní proxy je `req.url` interní (`https://localhost:3001/api/...`). Pro log použijeme veřejný
 * host z `x-forwarded-host`/`host`, pokud ho proxy poslala; jinak uložíme jen čistou cestu
 * (nevymýšlíme host bez kontextu).
 */
export function publicRequestUrl(req: Request) {
  try {
    const u = new URL(req.url);
    if (!INTERNAL_HOSTS.has(u.hostname)) return u.toString();
    const host = firstHeader(req.headers.get('x-forwarded-host')) || firstHeader(req.headers.get('host'));
    const hostname = host.replace(/:\d+$/, '').toLowerCase();
    if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host) && !INTERNAL_HOSTS.has(hostname)) {
      const proto = firstHeader(req.headers.get('x-forwarded-proto')) === 'http' ? 'http' : 'https';
      return `${proto}://${host}${u.pathname}${u.search}`;
    }
    return `${u.pathname}${u.search}`;
  } catch {
    return String(req.url || '');
  }
}

export async function writeServerLog(input: {
  level?: string;
  category?: string;
  message: string;
  data?: any;
  requestId?: string | null;
  userId?: string | null;
  req?: Request | null;
}) {
  const level = sanitizeLogMessage(input.level || 'info').slice(0, 20);
  const category = sanitizeLogMessage(input.category || 'app').slice(0, 60);
  const message = sanitizeLogMessage(input.message).slice(0, 4000);
  const data = input.data == null ? null : sanitizeLogValue(input.data);
  const request_id = input.requestId ? sanitizeLogMessage(input.requestId).slice(0, 200) : null;
  const user_id = input.userId ? sanitizeLogMessage(input.userId).slice(0, 200) : null;

  let method: string | null = null;
  let url: string | null = null;
  let ip: string | null = null;
  let user_agent: string | null = null;

  const req = input.req;
  if (req) {
    method = sanitizeLogMessage(req.method).slice(0, 20);
    url = sanitizeLogUrl(publicRequestUrl(req)).slice(0, 1000);
    user_agent = sanitizeLogMessage(req.headers.get('user-agent') || '').slice(0, 500);
    const fwd = req.headers.get('x-forwarded-for') || '';
    ip = sanitizeLogMessage(String(fwd.split(',')[0] || '').trim()).slice(0, 100);
  }

  const supabase = getServerSupabase();
  await supabase.from('server_logs').insert([
    {
      level,
      category,
      message,
      data,
      request_id,
      user_id,
      method,
      url,
      ip,
      user_agent,
    },
  ]);
}
