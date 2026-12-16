# Před vydáním (DEV-037)

Automatické testy běží v Chromiu (desktop a mobilní viewport). Před vydáním větší změny je navíc **povinné** projít web na skutečných zařízeních:

- [ ] iPhone, Safari: přihlášení, registrace na akci, vstupenka s QR, tmavý režim
- [ ] Android, Chrome: totéž a instalace aplikace (PWA)
- [ ] Obě zařízení: menu, formuláře s klávesnicí, čtečka vstupenek (kamera)
- [ ] Zapsat datum, zařízení a nalezené chyby

U velkého redesignu navíc `VISUAL=1 npx playwright test visual` (snímky před a po).
