import { createHash, createHmac } from 'node:crypto';

/** Nahrání do S3-kompatibilního úložiště (R2, Backblaze B2…) podpisem SigV4, bez SDK. Bez S3_* je vypnuté. */
export type S3Config = { endpoint: string; bucket: string; region: string; accessKey: string; secretKey: string };

export function s3Config(env: NodeJS.ProcessEnv = process.env): S3Config | null {
  const { S3_ENDPOINT: endpoint, S3_BUCKET: bucket, S3_REGION: region = 'auto', S3_ACCESS_KEY_ID: accessKey, S3_SECRET_ACCESS_KEY: secretKey } = env;
  return endpoint?.startsWith('https://') && bucket && accessKey && secretKey ? { endpoint: endpoint.replace(/\/$/, ''), bucket, region, accessKey, secretKey } : null;
}

const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();

export function signS3(config: S3Config, method: string, key: string, body: Buffer | string, now: Date, extra: Record<string, string> = {}) {
  const url = new URL(`${config.endpoint}/${[config.bucket, ...key.split('/')].filter(Boolean).map(encodeURIComponent).join('/')}`);
  const stamp = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = stamp.slice(0, 8);
  const headers: Record<string, string> = { ...extra, host: url.host, 'x-amz-content-sha256': sha(body), 'x-amz-date': stamp };
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const canonical = [method, url.pathname, '', ...names.map((n) => `${n}:${headers[n].trim()}`), '', names.join(';'), headers['x-amz-content-sha256']].join('\n');
  const scope = `${day}/${config.region}/s3/aws4_request`;
  const signing = hmac(hmac(hmac(hmac(`AWS4${config.secretKey}`, day), config.region), 's3'), 'aws4_request');
  const signature = createHmac('sha256', signing).update(['AWS4-HMAC-SHA256', stamp, scope, sha(canonical)].join('\n')).digest('hex');
  return { url: url.toString(), headers: { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` } };
}

export async function s3Put(config: S3Config, key: string, body: Buffer, contentType: string): Promise<void> {
  const signed = signS3(config, 'PUT', key, body, new Date(), { 'content-type': contentType });
  const headers: Record<string, string> = { ...signed.headers };
  delete headers.host;
  const res = await fetch(signed.url, { method: 'PUT', headers, body: new Uint8Array(body), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`S3 HTTP ${res.status}`);
}
