# Aktivní fronta úkolů

Počítadla autopilota (dashboard `/cs/autopilot/`) čtou jen řádky `- [DONE]`, `- [TODO-1]` a `- [TODO-2]` z tohoto souboru. Dokončený audit je v archivu `docs/v3-audit-checklist.md` a do čísel se nepočítá. Dokončené položky lze tlačítkem „Archivovat dokončené“ přesunout do `docs/archive/active-tasks-archive.md`.

## Post-audit vylepšení (2026-12)

- [DONE] **NEW-001** Oprava chyby „Přihlášení vypršelo“ ve formuláři Nový podnět. Příčina: modul měl viditelnost `members` a formulář posílal požadavek bez cookie, takže API vrátilo 401. Cookie se nyní posílá, 401 má srozumitelnou hlášku.
- [DONE] **NEW-002** Kontrola odesílání e-mailů ve Stavu služeb (SMTP). Stav je OK, když je nastaveno `SMTP_HOST` a `EMAIL_FROM`; šablona proměnných je v reportu a v manuálu.
- [DONE] **NEW-003** Výbor spolku: telefon (odkaz `tel:`) a volitelné sociální sítě s ikonou na `/o-spolku`, editace v Obsah & zprávy → O spolku.
- [DONE] **NEW-004** Přihláška do spolku: typ členství (řádné/externí), vlastnoruční podpis (plátno, PNG v privátním bucketu), jméno a příjmení zvlášť, souhlas se stanovami, v administraci náhled podpisu a PDF přihlášky. Ověřeno ostrým odesláním na sandbox (migrace 056).
- [DONE] **NEW-005** (Super)admin: úprava skutečného jména a telefonu člena (`PATCH /api/admin/members/[id]/identity`, jen admin a superadmin, audit), kontrola skutečného jména při registraci, přihlášce a v profilu a zobrazení bez pomlček (`lib/real-name.ts`).
- [DONE] **NEW-006** Avatary a nastavení profilu: nahrání a smazání fotky už existovalo, nově fotka v hlavičce a menu, karta Nastavení profilu (jméno, přezdívka, telefon, bio, sociální sítě, jazyk, e-mailová upozornění, migrace 057). Změna hesla byla už v profilu. Fotka se zatím nezobrazuje v administraci členů ani u podnětů.
- [DONE] **NEW-007** Kontrola stránek proti HTTP 500: 104 stránek (cs a en) a 146 API tras bez jediného 5xx, build a restart prošly, testy 870 passed. Opraveny testy skrytých modulů, které předpokládaly výchozí stav databáze.
- [DONE] **NEW-008** Podrobný PDF manuál na `public/cs/manual.pdf` (9 stran, dostupný na `/cs/manual.pdf`). E-mail s přílohou na cepelak@pupen.org přijal poštovní server `smtp.pupen.org` (250 queued, 17. 12. 2026); doručení do schránky nebylo ověřeno.

## Vylepšení hlavičky, podpisu, wallet a administrace (2026-12-17)

- [TODO-1] **NEW-009** Hlavička: název spolku se nikdy neořezává na „Studentský spol...“ (krátký tvar na menších obrazovkách, celý název na širokých).
- [TODO-1] **NEW-010** Sjednocení oficiálního názvu na „Studentský spolek Pupen, z.s.“ (web, šablony, patička, podpisy, texty).
- [TODO-1] **NEW-011** HTML e-mailový podpis: nový dvousloupcový vizuál (logo + sítě, svislá linka, jméno, funkce, kontakty M/E/A, odkaz, CTA).
- [TODO-1] **NEW-012** Oprava 404 na `/cs/pomocnik`.
- [TODO-1] **NEW-013** Apple Wallet a Google Wallet: ověřit a doplnit integraci.
- [TODO-1] **NEW-014** Administrace uživatelů: skutečné jméno a iniciály, role bez zkrácení, akční tlačítka bez horizontálního posuvníku.
- [TODO-1] **NEW-015** Hromadné přidání a pozvání členů a adminů (CSV / seznam, role, typ členství, validace jmen).
- [TODO-1] **NEW-016** Stav integrací: převzetí chybějících nastavení z `pupen-app` do sandboxu.
- [TODO-1] **NEW-017** Scrollování v administraci: pravý panel nesmí být prázdný při odscrollování levého menu.
