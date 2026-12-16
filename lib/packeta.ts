/** Zásilkovna: REST/XML API. Widget potřebuje PACKETA_API_KEY, podání zásilek PACKETA_API_PASSWORD. Přepravné se platí za zásilku. */
export const packetaWidgetKey = () => process.env.PACKETA_API_KEY ?? '';

const escapeXml = (v: string | number) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const toXml = (root: string, data: Record<string, unknown>): string =>
  `<${root}>${Object.entries(data).map(([k, v]) => (v && typeof v === 'object' ? toXml(k, v as Record<string, unknown>) : `<${k}>${escapeXml(v as string)}</${k}>`)).join('')}</${root}>`;

async function call(method: string, data: Record<string, unknown>): Promise<string> {
  const password = process.env.PACKETA_API_PASSWORD;
  if (!password) throw new Error('Chybí PACKETA_API_PASSWORD');
  const res = await fetch('https://www.zasilkovna.cz/api/rest', { method: 'POST', body: toXml(method, { apiPassword: password, ...data }), signal: AbortSignal.timeout(20_000) });
  const xml = await res.text();
  if (!res.ok || !/<status>ok<\/status>/.test(xml)) throw new Error(`Packeta: ${xml.match(/<string>([^<]*)<\/string>/)?.[1] ?? `HTTP ${res.status}`}`);
  return xml;
}

export async function createPacket(o: { number: number; name: string; email: string; pointId: string; value: number }): Promise<string> {
  const [first, ...rest] = o.name.trim().split(/\s+/);
  const xml = await call('createPacket', { packetAttributes: { number: o.number, name: first, surname: rest.join(' ') || first, email: o.email, addressId: o.pointId, value: o.value, eshop: process.env.PACKETA_SENDER || 'Pupen' } });
  const id = xml.match(/<id>(\d+)<\/id>/)?.[1];
  if (!id) throw new Error('Packeta: chybí číslo zásilky');
  return id;
}

export async function packetLabel(packetId: string): Promise<Buffer> {
  const xml = await call('packetLabelPdf', { packetId, format: 'A6 on A6', offset: 0 });
  const data = xml.match(/<result>([A-Za-z0-9+/=\s]+)<\/result>/)?.[1];
  if (!data) throw new Error('Packeta: chybí štítek');
  return Buffer.from(data, 'base64');
}
