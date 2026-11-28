// Panel-wide loading state: neutral placeholders in the same card shapes as the real pages.
export default function PanelLoading() {
  const block = "rounded-2xl border border-border bg-background/60 motion-safe:animate-pulse";
  return (
    <div role="status" aria-live="polite" aria-label="در حال بارگذاری">
      <div className="mb-6 h-9 w-48 rounded-xl bg-background motion-safe:animate-pulse" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className={`${block} h-24`} />
        ))}
      </div>
      <div className={`${block} mt-6 h-56`} />
      <div className={`${block} mt-5 h-40`} />
      <span className="sr-only">در حال بارگذاری…</span>
    </div>
  );
}
