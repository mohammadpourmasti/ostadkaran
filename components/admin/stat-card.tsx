import Link from "next/link";
import type { ComponentType } from "react";
import type { IconProps } from "@/components/icons/icon-base";
import { formatNumber } from "@/lib/admin/format";
import { CheckCircleIcon, ClockIcon, InboxIcon, PhoneIcon, WrenchIcon, XCircleIcon } from "./icons";

type Tone = "total" | "attention" | "contact" | "progress" | "done" | "closed";

// The `accent` class each page already passes decides the tone, so every page shows the same concept in the same colour.
const toneByAccent: Record<string, Tone> = {
  "bg-primary": "total",
  "bg-cta": "attention",
  "bg-amber-500": "attention",
  "bg-sky-500": "contact",
  "bg-primary/70": "progress",
  "bg-accent-strong": "done",
  "bg-teal-600": "done",
  "bg-slate-400": "closed",
};

const toneStyle: Record<Tone, { bar: string; icon: ComponentType<IconProps> }> = {
  total: { bar: "kpi-total", icon: InboxIcon },
  attention: { bar: "kpi-attention", icon: ClockIcon },
  contact: { bar: "kpi-contact", icon: PhoneIcon },
  progress: { bar: "kpi-progress", icon: WrenchIcon },
  done: { bar: "kpi-done", icon: CheckCircleIcon },
  closed: { bar: "kpi-closed", icon: XCircleIcon },
};

type StatCardProps = {
  label: string;
  value: number;
  hint?: string;
  href?: string;
  /** Tailwind class of the page's accent; mapped to a tone (colour + icon). */
  accent: string;
  /** Position in its grid: staggers the one-time entrance animation. */
  index?: number;
};

export function StatCard({ label, value, hint, href, accent, index = 0 }: StatCardProps) {
  const { bar, icon: Icon } = toneStyle[toneByAccent[accent] ?? "total"];

  const body = (
    <>
      <span aria-hidden="true" className="kpi-bar absolute inset-y-4 start-0 w-1 rounded-e-full" />
      <span className="relative flex items-center gap-2">
        <span aria-hidden="true" className="kpi-icon flex size-8 shrink-0 items-center justify-center rounded-xl">
          <Icon className="size-[18px]" />
        </span>
        <span className="text-xs font-semibold text-muted">{label}</span>
      </span>
      <span className="relative mt-3 text-3xl font-black tabular-nums text-foreground">{formatNumber(value)}</span>
      {hint && <span className="relative mt-1 text-xs leading-5 text-muted">{hint}</span>}
    </>
  );

  const classes = `kpi-card ${bar} relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface p-4 ps-5 shadow-sm transition duration-200`;
  const style = { "--i": Math.min(index, 12) } as React.CSSProperties;

  return href ? (
    <Link href={href} style={style} className={`${classes} hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}>
      {body}
    </Link>
  ) : (
    <div style={style} className={classes}>
      {body}
    </div>
  );
}
