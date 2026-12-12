export const dynamic = 'force-static';

// Stránka je předkešovaná service workerem a musí fungovat i bez JS bundlů Next.js,
// proto výpis uloženého harmonogramu obstarává malý inline skript (čte localStorage).
const SCHEDULE_SCRIPT = `
(function () {
  try {
    var raw = localStorage.getItem('pupen_schedule_cache_v1');
    if (!raw) return;
    var c = JSON.parse(raw);
    var items = Array.isArray(c.items) ? c.items : [];
    var today = new Date().toISOString().slice(0, 10);
    var upcoming = items.filter(function (it) { return String(it.end_date || it.start_date || '').slice(0, 10) >= today; }).slice(0, 12);
    if (!upcoming.length) return;
    var box = document.getElementById('offline-schedule');
    var list = document.getElementById('offline-schedule-list');
    var saved = document.getElementById('offline-schedule-saved');
    if (!box || !list) return;
    var fmt = function (d) { try { return new Date(d + 'T12:00:00').toLocaleDateString('cs-CZ'); } catch (e) { return d; } };
    upcoming.forEach(function (it) {
      var li = document.createElement('li');
      li.className = 'py-2 border-b border-stone-200 last:border-0 text-left';
      var s = String(it.start_date || '').slice(0, 10), e = String(it.end_date || '').slice(0, 10);
      var date = document.createElement('div');
      date.className = 'text-[11px] font-black uppercase tracking-widest text-green-700';
      date.textContent = fmt(s) + (e && e !== s ? ' – ' + fmt(e) : '') + (it.location ? ' · ' + it.location : '');
      var title = document.createElement('div');
      title.className = 'font-bold text-sm';
      title.textContent = it.title || '';
      li.appendChild(date); li.appendChild(title); list.appendChild(li);
    });
    if (saved && c.savedAt) saved.textContent = 'Uloženo ' + new Date(c.savedAt).toLocaleString('cs-CZ');
    box.hidden = false;
  } catch (e) {}
})();
`;

export default function OfflinePage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-white dark:bg-black text-black dark:text-white p-6">
      <div className="w-full max-w-md bg-white dark:bg-black border-2 border-black dark:border-white rounded-[2.5rem] p-10 text-center">
        <img src="/logo.png" alt="Pupen" width={56} height={60} className="mx-auto mb-4 h-14 w-auto" />
        <div className="text-[10px] font-black uppercase tracking-[0.2em]">Offline</div>
        <h1 className="mt-3 text-2xl font-black">Jste offline</h1>
        <p className="mt-3 text-sm font-medium">
          Připojte se k internetu a obnovte stránku. Některé části aplikace vyžadují přihlášení a živá data.
        </p>
        <p className="mt-1 text-xs text-stone-500">You are offline. Reconnect and reload the page.</p>
        <section id="offline-schedule" hidden className="mt-8 rounded-2xl border-2 border-green-600 bg-green-50 dark:bg-green-950/30 p-5">
          <h2 className="text-xs font-black uppercase tracking-widest text-green-800 dark:text-green-400">Nejbližší termíny harmonogramu</h2>
          <ul id="offline-schedule-list" className="mt-3" />
          <p id="offline-schedule-saved" className="mt-2 text-[11px] text-stone-500" />
        </section>
        <a href="/cs/harmonogram" className="mt-6 inline-block rounded-xl bg-green-600 px-5 py-3 text-xs font-black uppercase tracking-widest text-white">
          Zkusit znovu
        </a>
      </div>
      <script dangerouslySetInnerHTML={{ __html: SCHEDULE_SCRIPT }} />
    </main>
  );
}
