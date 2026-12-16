/** Strukturované JSON logy (SEC-047). Zapíná se LOG_FORMAT=json; e-maily a tokeny se skrývají. */
const redact = (text: string) => text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail]').replace(/[A-Za-z0-9_-]{32,}/g, '[token]');

export function jsonLine(level: string, args: unknown[], extra: Record<string, unknown> = {}): string {
  const msg = args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  return JSON.stringify({ time: new Date().toISOString(), level, msg: redact(msg).slice(0, 4000), ...extra });
}

export function useJsonConsole(): void {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    const out = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
    console[level] = (...args: unknown[]) => void out.write(`${jsonLine(level, args)}\n`);
  }
}
