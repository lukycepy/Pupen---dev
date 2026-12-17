import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import * as crypt from '../../lib/chat-crypto';
import { expectNotPublic } from './not-public';

test('klíč místnosti a zprávy přečte jen adresát, změna kontextu neprojde', async () => {
  const [alice, bob, eve] = await Promise.all([crypt.generateIdentity(), crypt.generateIdentity(), crypt.generateIdentity()]);
  const [a, b, e] = await Promise.all([alice, bob, eve].map((x) => crypt.importPrivate(x.privateJwk)));
  expect(crypt.publicFromJwk(alice.privateJwk)).toBe(alice.publicKey);
  const raw = crypt.newRoomKey();
  const envelope = await crypt.wrapRoomKey(a, bob.publicKey, raw, 'r1');
  expect(await crypt.unwrapRoomKey(b, alice.publicKey, envelope.wrapped, envelope.iv, 'r1')).toEqual(raw);
  await expect(crypt.unwrapRoomKey(e, alice.publicKey, envelope.wrapped, envelope.iv, 'r1')).rejects.toThrow();
  const key = await crypt.importRoomKey(raw);
  const msg = await crypt.seal(key, 'Tajná zpráva', 'msg:r1:alice');
  expect(msg.cipher).not.toContain('Tajn');
  expect(await crypt.open(key, msg.iv, msg.cipher, 'msg:r1:alice')).toBe('Tajná zpráva');
  await expect(crypt.open(key, msg.iv, msg.cipher, 'msg:r1:eve')).rejects.toThrow();
});

test('záloha klíče jde otevřít jen se správným heslem', async () => {
  const { privateJwk } = await crypt.generateIdentity();
  const file = await crypt.exportBackup(privateJwk, 'dlouhe-heslo-123');
  expect(file).not.toContain(privateJwk.d!);
  expect((await crypt.importBackup(file, 'dlouhe-heslo-123')).d).toBe(privateJwk.d);
  await expect(crypt.importBackup(file, 'spatne-heslo-123')).rejects.toThrow();
});

test('skrytý modul a API bez přihlášení; server nemá sloupec s čitelným textem', async ({ request }) => {
  const sql = readFileSync(path.join(process.cwd(), 'supabase/migrations/049_chat.sql'), 'utf8');
  expect(sql).toContain("values ('chat', 'hidden')");
  expect(sql).not.toMatch(/^\s+(body|text|name)\s+text/m);
  { const r = await request.get('/cs/chat'); expectNotPublic(r.status(), r.url(), '/cs/chat'); }
  expect([401, 404]).toContain((await request.get('/api/chat')).status());
  expect([401, 404]).toContain((await request.post('/api/chat', { data: {} })).status());
});
