import { resolve4, resolveTxt } from 'node:dns/promises';
import { connect } from 'node:tls';
import { NextResponse } from 'next/server';
import { NO_STORE_HEADERS, authErrorResponse, requireModulePermission } from '@/lib/auth';
import { mailcow, mailcowConfigured } from '@/lib/mailcow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DOMAIN = 'pupen.org';
const BLACKLISTS = ['zen.spamhaus.org', 'bl.spamcop.net'];

const txt = async (name: string, prefix: string) => (await resolveTxt(name).catch(() => [])).map((r) => r.join('')).find((r) => r.toLowerCase().startsWith(prefix)) ?? null;

function certificateDays(host: string): Promise<number | null> {
  return new Promise((done) => {
    const socket = connect({ host, port: 443, servername: host, timeout: 6000, rejectUnauthorized: false }, () => {
      const validTo = socket.getPeerCertificate()?.valid_to;
      socket.end();
      done(validTo ? Math.floor((Date.parse(validTo) - Date.now()) / 86_400_000) : null);
    });
    socket.on('error', () => done(null));
    socket.on('timeout', () => { socket.destroy(); done(null); });
  });
}

/** Stav pošty (COM-007): SPF, DKIM, DMARC, certifikát, blacklisty a případně kontejnery Mailcow. Jen DNS a TLS. */
export async function GET(req: Request) {
  try {
    await requireModulePermission(req, 'newsletter', 'view');
    const host = `mail.${DOMAIN}`;
    const ips = await resolve4(host).catch(() => [] as string[]);
    const listed = await Promise.all(BLACKLISTS.map(async (list) => {
      const found = await Promise.all(ips.map((ip) => resolve4(`${ip.split('.').reverse().join('.')}.${list}`).catch(() => [] as string[])));
      // 127.255.255.x = dotaz odmítnut (veřejný resolver), ne zápis na listině.
      return { list, listed: found.flat().some((a) => a.startsWith('127.') && !a.startsWith('127.255.')) };
    }));
    let containers: { name: string; state: string }[] | null = null;
    if (mailcowConfigured()) {
      containers = await mailcow<Record<string, { state: string }>>('get/status/containers').then((c) => Object.entries(c).map(([name, v]) => ({ name, state: v.state }))).catch(() => null);
    }
    return NextResponse.json(
      { spf: await txt(DOMAIN, 'v=spf1'), dkim: await txt(`dkim._domainkey.${DOMAIN}`, 'v=dkim1'), dmarc: await txt(`_dmarc.${DOMAIN}`, 'v=dmarc1'), certDays: await certificateDays(host), blacklists: listed, containers },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    return authErrorResponse(error, 'admin/pr/monitor');
  }
}
