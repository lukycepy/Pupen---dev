/** Stav služeb pro veřejnou stavovou stránku a `/api/status`. */
export const STATUS_KEYS = ['web', 'api', 'database', 'mail', 'shop', 'wallet'] as const;
export type StatusKey = (typeof STATUS_KEYS)[number];
export type ServiceState = 'ok' | 'down' | 'off';
export type StatusReport = { overall: 'ok' | 'degraded'; checked_at: string; services: { key: StatusKey; state: ServiceState }[] };
