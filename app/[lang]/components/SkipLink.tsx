export default function SkipLink({ label }: { label: string }) {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 bg-green-600 text-white p-4 z-[100] rounded-xl font-bold shadow-xl"
    >
      {label}
    </a>
  );
}
