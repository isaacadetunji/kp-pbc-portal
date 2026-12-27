"use client";

import Link from "next/link";
import { useState } from "react";
import { addDays, addMonths, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EVENT_KIND } from "@/lib/constants";
import type { EventKind } from "@/lib/types";
import { cn } from "@/lib/utils";

export type EntryKind = EventKind | "review" | "start" | "end";
export interface CalendarEntry { id: string; date: string; end: string | null; title: string; client: string; kind: EntryKind; href: string }

const LOOK: Record<EntryKind, { label: string; chip: string; dot: string }> = {
  ...EVENT_KIND,
  review: { label: "Review due", chip: "bg-warning-soft text-warning", dot: "bg-warning-bar" },
  start: { label: "Work starts", chip: "bg-accent text-accent-foreground", dot: "bg-primary" },
  end: { label: "Work ends", chip: "bg-steel-soft text-steel", dot: "bg-steel" },
};
export const entryLabel = (k: EntryKind) => LOOK[k].label;
const iso = (d: Date) => format(d, "yyyy-MM-dd");

/** A month at a glance. Pick a day to list everything on it, which is also how it works on a phone. */
export function MonthGrid({ entries, today }: { entries: CalendarEntry[]; today: string }) {
  const [month, setMonth] = useState(() => startOfMonth(parseISO(today)));
  const [day, setDay] = useState(today);
  const first = startOfWeek(month, { weekStartsOn: 1 });
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const weeks = isSameMonth(cells[35]!, month) ? 6 : isSameMonth(cells[28]!, month) ? 5 : 4;
  const on = (d: string) => entries.filter((e) => e.date <= d && (e.end ?? e.date) >= d);
  const move = (n: number) => { const m = n ? addMonths(month, n) : startOfMonth(parseISO(today)); setMonth(m); setDay(isSameMonth(parseISO(today), m) ? today : iso(m)); };
  const list = on(day);

  return (
    <div>
      <div className="flex items-center gap-1 border-b px-4 py-3">
        <h2 className="mr-auto text-base font-semibold" aria-live="polite">{format(month, "MMMM yyyy")}</h2>
        <Button size="sm" variant="outline" onClick={() => move(0)}>Today</Button>
        <Button size="icon-sm" variant="ghost" onClick={() => move(-1)} aria-label="Previous month"><ChevronLeft /></Button>
        <Button size="icon-sm" variant="ghost" onClick={() => move(1)} aria-label="Next month"><ChevronRight /></Button>
      </div>
      <div className="grid grid-cols-7 border-b bg-muted/60 text-xs font-semibold text-muted-foreground">
        {cells.slice(0, 7).map((d) => <span key={iso(d)} className="px-2 py-2 text-center sm:px-3 sm:text-left"><span className="sm:hidden">{format(d, "EEEEE")}</span><span className="hidden sm:inline">{format(d, "EEE")}</span></span>)}
      </div>
      <div className="grid grid-cols-7">
        {cells.slice(0, weeks * 7).map((d, i) => {
          const key = iso(d), items = on(key), inside = isSameMonth(d, month);
          return (
            <button key={key} type="button" onClick={() => setDay(key)} aria-pressed={day === key} aria-label={`${format(d, "d MMMM")}, ${items.length ? `${items.length} item${items.length === 1 ? "" : "s"}` : "nothing planned"}`}
              className={cn("flex min-h-14 flex-col gap-1 p-1.5 text-left transition-colors hover:bg-accent/50 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:min-h-28 sm:p-2", i % 7 && "border-l", i >= 7 && "border-t", !inside && "bg-muted/40", day === key && "bg-accent/70 hover:bg-accent/70")}>
              <span className={cn("grid size-6 place-items-center self-center rounded-full text-xs font-semibold tabular sm:self-start", key === today ? "bg-primary text-primary-foreground" : inside ? "text-foreground" : "text-subtle-foreground")}>{format(d, "d")}</span>
              <span className="flex flex-wrap justify-center gap-1 sm:hidden">{items.slice(0, 4).map((e) => <span key={e.id} className={cn("size-1.5 rounded-full", LOOK[e.kind].dot)} />)}</span>
              <span className="hidden w-full flex-col gap-1 sm:flex">
                {items.slice(0, 3).map((e) => <span key={e.id} data-tip={`${e.title}\n${e.client}`} className={cn("block truncate rounded-md px-1.5 py-0.5 text-[11.5px] leading-4 font-medium", LOOK[e.kind].chip)}>{e.kind === "start" || e.kind === "end" || e.kind === "deadline" ? `${e.client}: ${e.title.toLowerCase()}` : e.title}</span>)}
                {items.length > 3 ? <span className="px-1.5 text-[11.5px] font-semibold text-muted-foreground">{items.length - 3} more</span> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="border-t px-4 py-3">
        <h3 className="text-sm font-semibold">{format(parseISO(day), "EEEE, d MMMM")}</h3>
        {list.length === 0 ? <p className="py-2 text-sm text-muted-foreground">Nothing planned.</p> : (
          <ul className="mt-1 divide-y">{list.map((e) => (
            <li key={e.id}><Link href={e.href} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 text-sm hover:bg-accent/40">
              <span className={cn("size-2 shrink-0 rounded-full", LOOK[e.kind].dot)} aria-hidden />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.title}</span><span className="block truncate text-xs text-muted-foreground">{e.client}</span></span>
              <span className="text-xs text-muted-foreground">{LOOK[e.kind].label}</span>
            </Link></li>
          ))}</ul>
        )}
      </div>
    </div>
  );
}
