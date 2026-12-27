import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from "date-fns";
import { cn } from "@/lib/utils";

export interface TimelineRow { id: string; label: string; sub?: string; href?: string; start: string | null; end: string | null; tone?: "primary" | "teal" | "muted" | "success" | "warning"; marks?: { date: string; title: string }[] }

const TONE = { primary: "bg-primary text-primary-foreground", teal: "bg-client text-white dark:text-black", muted: "bg-neutral-soft text-neutral border border-border-strong border-dashed", success: "bg-success-solid text-white", warning: "bg-warning-solid text-white" };

/** Bars against real dates, with a line for today. Scrolls sideways on phones. */
export function Timeline({ rows, today, nameHeading }: { rows: TimelineRow[]; today: string; nameHeading: string }) {
  const dates = rows.flatMap((r) => [r.start, r.end, ...(r.marks ?? []).map((m) => m.date)]).filter(Boolean) as string[];
  if (!dates.length) return <p className="p-6 text-sm text-muted-foreground">Nothing has dates yet, so there is no timeline to show.</p>;
  const from = startOfWeek(parseISO(dates.reduce((a, b) => (a < b ? a : b))), { weekStartsOn: 1 });
  const last = parseISO(dates.reduce((a, b) => (a > b ? a : b)));
  const weeks = Math.max(4, Math.ceil((differenceInCalendarDays(last, from) + 1) / 7));
  const days = weeks * 7;
  const step = Math.max(1, Math.ceil(weeks / 12));
  const x = (d: string) => (differenceInCalendarDays(parseISO(d), from) / days) * 100;
  const showToday = today >= format(from, "yyyy-MM-dd") && x(today) < 100;
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="flex border-b bg-muted/60 text-2xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          <div className="w-60 shrink-0 px-4 py-2.5">{nameHeading}</div>
          <div className="relative flex-1">
            {Array.from({ length: Math.ceil(weeks / step) }, (_, i) => (
              <span key={i} className="absolute top-2.5 whitespace-nowrap normal-case" style={{ left: `${((i * step) / weeks) * 100}%` }}>{format(addDays(from, i * step * 7), "d MMM")}</span>
            ))}
          </div>
        </div>
        {rows.map((r) => {
          const text = r.start && r.end ? `${format(parseISO(r.start), "d MMM")} to ${format(parseISO(r.end), "d MMM")}` : "";
          const width = r.start && r.end ? ((differenceInCalendarDays(parseISO(r.end), parseISO(r.start)) + 1) / days) * 100 : 0;
          return (
            <div key={r.id} className="flex border-b last:border-0">
              <div className="w-60 shrink-0 px-4 py-2.5">
                {r.href ? <a href={r.href} className="block truncate text-sm font-medium hover:text-primary">{r.label}</a> : <span className="block truncate text-sm font-medium">{r.label}</span>}
                {r.sub ? <span className="block truncate text-xs text-muted-foreground">{r.sub}</span> : null}
              </div>
              <div className="relative flex-1 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px)]" style={{ backgroundSize: `${(step / weeks) * 100}% 100%` }}>
                {showToday ? <span className="absolute inset-y-0 w-px bg-danger-bar" style={{ left: `${x(today)}%` }} aria-hidden /> : null}
                {r.start && r.end ? (
                  <span title={text} className={cn("absolute top-1/2 flex h-6 -translate-y-1/2 items-center overflow-hidden rounded px-2 text-[11px] font-medium whitespace-nowrap", TONE[r.tone ?? "primary"])} style={{ left: `${x(r.start)}%`, width: `max(${width}%, 8px)` }}>
                    {width > 10 ? text : null}<span className="sr-only">{text}</span>
                  </span>
                ) : <span className="absolute top-1/2 left-3 -translate-y-1/2 text-xs text-subtle-foreground">No dates set</span>}
                {(r.marks ?? []).map((m, i) => <span key={i} title={`${m.title}, ${format(parseISO(m.date), "d MMM")}`} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] bg-warning-bar ring-2 ring-card" style={{ left: `${x(m.date)}%` }}><span className="sr-only">{m.title}</span></span>)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
