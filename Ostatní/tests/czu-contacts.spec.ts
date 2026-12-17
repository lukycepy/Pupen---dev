import { test, expect } from '@playwright/test';
import { czuPageUrl, czuRowCount, czuTotal, diffContacts, parseCzuPage } from '../../lib/czu-contacts';

const row = (slug: string, name: string, phone: string) => `<tr>
  <td><a href="/${slug}"> ${name} </a>Ing.</td>
  <td><span class="tooltiptext">${slug}@af.czu.cz<br></span></td>
  <td><span class="tooltiptext">${phone}<br></span></td>
  <td><img src="/images/odkaz_bg_1_CZ.gif" alt="fakulta"></td>
</tr>`;

test('VOT-014: z řádku adresáře se vyčte kontakt, odkazy bez kontaktu ne', () => {
  const [first, ...rest] = parseCzuPage(`<a href="/napoveda">Nápověda</a><table>${row('novak', 'Novák Jan', '+420 22438 2921')}<tr><td><a href="/x">Menu</a></td></tr></table>`);
  expect(rest).toHaveLength(0);
  // Člověk bez kontaktu se neimportuje, do kontroly úplnosti se ale počítá.
  expect(czuRowCount(`<table>${row('novak', 'Novák Jan', '+420 22438 2921')}<tr><td><a href="/x">Bez Kontaktu</a></td></tr>`)).toBe(2);
  expect(first).toEqual({ source_key: 'novak', name: 'Novák Jan', department: 'FAPPZ', extension: '2921', phone: '+420 22438 2921', email: 'novak@af.czu.cz' });
});

test('INT-027: stránkování adresáře', () => {
  expect(czuTotal('<div class="totalinfo">Celkem 59 položek</div>')).toBe(59);
  expect(czuPageUrl('K', 3)).toContain('letter=K&page=3');
  expect(czuPageUrl('K')).not.toContain('page=');
});

test('AUT-035: rozdíl najde přidané, změněné a odebrané', () => {
  const before = parseCzuPage(row('a', 'A', '+420 22438 1000') + row('b', 'B', '+420 22438 2000'));
  const after = parseCzuPage(row('a', 'A', '+420 22438 1111') + row('c', 'C', '+420 22438 3000'));
  const diff = diffContacts(before, after);
  expect([diff.added, diff.changed, diff.removed].map((l) => l.map((c) => c.source_key))).toEqual([['c'], ['a'], ['b']]);
});

test('cron importu bez tajemství vrací 401', async ({ request }) => {
  expect((await request.post('/api/cron/czu-contacts')).status()).toBe(401);
});
