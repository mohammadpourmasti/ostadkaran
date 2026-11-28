import { formatNumber } from "@/lib/admin/format";
import { REQUEST_STATUSES, statusLabels, type RequestStatus } from "@/lib/admin/statuses";

// Same hues as the KPI cards. Colour is never the only signal: every segment is also listed with its label, count and percent.
const statusColor: Record<RequestStatus, string> = {
  new: "#f59e0b",
  contacted: "#2f80b7",
  in_progress: "#0f4c81",
  completed: "#14b8a6",
  cancelled: "#94a3b8",
};

const RADIUS = 15.9155; // circumference = 100, so a segment's length equals its percent
const GAP = 0.8;

export function StatusDistribution({ counts, total }: { counts: Record<RequestStatus, number>; total: number }) {
  if (total === 0) return <p className="py-6 text-center text-sm text-muted">هنوز درخواستی ثبت نشده است.</p>;

  const present = REQUEST_STATUSES.filter((status) => counts[status] > 0);
  const segments = present.map((status, index) => {
    const percent = (counts[status] / total) * 100;
    const offset = present.slice(0, index).reduce((sum, earlier) => sum + (counts[earlier] / total) * 100, 0);
    return { status, percent, offset };
  });

  return (
    <div className="flex flex-col items-center gap-5">
      <figure className="relative size-44 shrink-0">
        <svg viewBox="0 0 40 40" role="img" aria-label="توزیع درخواست‌ها بر اساس وضعیت" className="size-full -rotate-90">
          <circle cx="20" cy="20" r={RADIUS} fill="none" stroke="var(--brand-border)" strokeWidth="4" opacity="0.6" />
          {segments.map(({ status, percent, offset: start }) => {
            const visible = segments.length > 1 ? Math.max(percent - GAP, 0.1) : percent;
            return (
              <circle
                key={status}
                cx="20"
                cy="20"
                r={RADIUS}
                fill="none"
                stroke={statusColor[status]}
                strokeWidth="4"
                strokeDasharray={`${visible} ${100 - visible}`}
                strokeDashoffset={-start}
              />
            );
          })}
        </svg>
        <figcaption className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-black tabular-nums text-foreground">{formatNumber(total)}</span>
          <span className="text-xs text-muted">درخواست</span>
        </figcaption>
      </figure>

      <ul className="grid w-full gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {REQUEST_STATUSES.map((status) => (
          <li key={status} className="flex items-center gap-2 rounded-xl bg-background/60 px-3 py-2 text-sm">
            <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: statusColor[status] }} />
            <span className="flex-1 truncate text-muted">{statusLabels[status]}</span>
            <span className="font-bold tabular-nums">{formatNumber(counts[status])}</span>
            <span className="w-10 text-end text-xs tabular-nums text-muted">{formatNumber(Math.round((counts[status] / total) * 100))}٪</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
