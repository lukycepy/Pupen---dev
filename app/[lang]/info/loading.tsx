import './info.css';

export default function Loading() {
  return (
    <div className="pupen-info min-h-screen">
      <div className="info-divider border-b">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-6 py-4">
          <div className="info-skeleton h-8 w-48 rounded-lg" />
          <div className="info-skeleton h-9 w-20 rounded-lg" />
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl animate-pulse px-6 py-14 md:py-20">
        <div className="info-skeleton h-12 w-3/4 rounded-xl" />
        <div className="info-skeleton mt-5 h-16 w-full max-w-2xl rounded-xl" />
        <div className="mt-14 grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="info-card h-48 rounded-2xl" />
          ))}
        </div>
      </div>
    </div>
  );
}
