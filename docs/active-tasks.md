# Aktivní fronta úkolů

Počítadla autopilota (dashboard `/cs/autopilot/`) čtou jen řádky `- [DONE]`, `- [TODO-1]` a `- [TODO-2]` z tohoto souboru. Dokončený audit je v archivu `docs/v3-audit-checklist.md` a do čísel se nepočítá. Dokončené položky lze tlačítkem „Archivovat dokončené“ přesunout do `docs/archive/active-tasks-archive.md`.

## Post-audit vylepšení (2026-12)

- [DONE] **NEW-001** Oprava chyby „Přihlášení vypršelo“ ve formuláři Nový podnět. Příčina: modul měl viditelnost `members` a formulář posílal požadavek bez cookie, takže API vrátilo 401. Cookie se nyní posílá, 401 má srozumitelnou hlášku.
- [DONE] **NEW-002** Kontrola odesílání e-mailů ve Stavu služeb (SMTP). Stav je OK, když je nastaveno `SMTP_HOST` a `EMAIL_FROM`; šablona proměnných je v reportu a v manuálu.
- [DONE] **NEW-003** Výbor spolku: telefon (odkaz `tel:`) a volitelné sociální sítě s ikonou na `/o-spolku`, editace v Obsah & zprávy → O spolku.
- [TODO-1] **NEW-004** Přihláška do spolku: výběr členství, vlastnoruční podpis a vzhled podle předchozí verze.
- [TODO-1] **NEW-005** (Super)admin: úprava údajů a vynucený zápis skutečných jmen bez pomlček (plné moci, PDF, výbor).
- [TODO-1] **NEW-006** Uživatelské avatary a nastavení profilu (upload, jméno, telefon, bio, sociální sítě, heslo, jazyk, notifikace).
- [TODO-1] **NEW-007** Kontrola všech stránek proti HTTP 500, čistý build, pm2 restart pupen-sandbox a E2E testy.
- [TODO-1] **NEW-008** Podrobný PDF manuál na `public/cs/manual.pdf` a pokus o odeslání na cepelak@pupen.org.
