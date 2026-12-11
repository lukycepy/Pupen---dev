'use client';

export default function IgLinkButton({ id, href, highlight, children }: { id: string; href: string; highlight: boolean; children: React.ReactNode }) {
  const external = /^https?:\/\//i.test(href);
  const track = () => {
    try {
      const body = JSON.stringify({ id });
      if (!navigator.sendBeacon?.('/api/ig/click', new Blob([body], { type: 'application/json' }))) {
        fetch('/api/ig/click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
      }
    } catch { /* ignore */ }
  };
  return (
    <a
      href={href}
      onClick={track}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className={`block w-full rounded-2xl border-2 px-5 py-4 text-center text-sm font-black uppercase tracking-widest transition active:scale-95 ${
        highlight
          ? 'bg-green-600 border-green-600 text-white hover:bg-green-700'
          : 'bg-white border-black text-black hover:bg-black hover:text-white dark:bg-black dark:border-white dark:text-white dark:hover:bg-white dark:hover:text-black'
      }`}
    >
      {children}
    </a>
  );
}
