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
