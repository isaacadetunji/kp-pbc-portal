"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, Briefcase, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const NAMES: [string, string, string][] = [
  ["/dashboard/calendar", "Dashboard", "Calendar"], ["/dashboard/clients", "Dashboard", "Clients & allocation"], ["/dashboard/proposals", "Dashboard", "Proposals"],
  ["/dashboard/engagements", "Dashboard", "Engagements"], ["/dashboard/jobs", "Dashboard", "Job allocation"], ["/dashboard/staff", "Dashboard", "Staff & leave"],
  ["/dashboard/teams", "Dashboard", "Teams"], ["/dashboard", "Dashboard", "Overview"], ["/engagements/new", "Dashboard", "Create engagement"],
  ["/engagements", "Bridge", "Client workspace"], ["/documents", "Bridge", "Document"], ["/notifications", "Bridge", "Notifications"],
  ["/admin/users", "Administration", "Users & access"], ["/admin/clients", "Administration", "Client records"], ["/admin/checklist/library", "Administration", "Checklist library"],
  ["/admin/checklist", "Administration", "Master checklist"], ["/admin/settings", "Administration", "Settings"], ["/account", "Account", "My account"],
];

export function Crumb() {
  const path = usePathname();
  const hit = NAMES.find(([p]) => path === p || path.startsWith(`${p}/`));
  if (!hit) return null;
  return <p className="hidden min-w-0 truncate text-[13px] text-muted-foreground md:block">{hit[1]}<ChevronRight className="mx-1 inline size-3.5 align-[-2px]" aria-hidden /><span className="font-semibold text-foreground">{hit[2]}</span></p>;
}

interface Hit { id: string; code: string; period_end: string; clients: { name: string } | null; engagement_types: { name: string } | null }

/** Find an engagement by client name or code from anywhere. Shows only what the person may open. */
export function QuickFind() {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const all = useRef<Promise<Hit[]> | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);

  const load = () => (all.current ??= Promise.resolve(createClient().from("engagements").select("id, code, period_end, clients(name), engagement_types(name)").order("period_end", { ascending: false }).limit(1000))
    .then(({ data }) => (data as unknown as Hit[]) ?? []));
  useEffect(() => {
    const n = q.trim().toLowerCase();
    if (!n) return setHits(null);
    let live = true;
    void load().then((rows) => { if (live) { setHits(rows.filter((r) => `${r.clients?.name} ${r.code} ${r.engagement_types?.name} FY${r.period_end.slice(0, 4)}`.toLowerCase().includes(n)).slice(0, 8)); setAt(0); } });
    return () => { live = false; };
  }, [q]);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) { setOpen(false); setPhone(false); } };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  const go = (h: Hit) => { setOpen(false); setPhone(false); setQ(""); router.push(`/engagements/${h.id}`); };
  const shown = open && hits;
  const input = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState(false);
  const close = () => { setPhone(false); setOpen(false); setQ(""); };

  return (
    <>
    {/* Phones: the icon opens the search across the top bar. It must be focused in the same tap for the keyboard to appear. */}
    <Button size="icon" variant="ghost" className="sm:hidden" aria-label="Find a client or engagement" onClick={() => { flushSync(() => setPhone(true)); input.current?.focus(); }}><Search /></Button>
    <div ref={root} className={cn("sm:relative sm:block sm:w-64 sm:p-0 xl:w-80", phone ? "absolute inset-0 z-10 flex items-center gap-1 bg-card px-4 sm:z-auto sm:bg-transparent" : "hidden")}>
      <div className="relative flex-1">
      <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" aria-hidden />
      <input ref={input} value={q} role="combobox" aria-label="Find an engagement" aria-expanded={Boolean(shown)} aria-controls="quick-find" aria-activedescendant={shown && hits.length ? `qf-${at}` : undefined}
        placeholder="Find a client or engagement" autoComplete="off"
        onFocus={() => { all.current = null; void load(); setOpen(true); }} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "Escape") { setOpen(false); setPhone(false); }
          if (!hits?.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); }
          if (e.key === "Enter") { e.preventDefault(); go(hits[at]!); }
        }}
        className="h-9 w-full rounded-lg border bg-muted/50 pr-3 pl-9 text-[13px] placeholder:text-subtle-foreground hover:border-border-strong focus:border-ring focus:bg-card focus:ring-[3px] focus:ring-ring/30 focus:outline-none" />
      </div>
      {phone ? <Button size="icon" variant="ghost" className="sm:hidden" aria-label="Close search" onClick={close}><X /></Button> : null}
      {shown ? (
        <ul id="quick-find" role="listbox" aria-label="Engagements" className="absolute top-[60px] right-2 left-2 sm:top-11 sm:right-0 sm:left-0 z-50 overflow-hidden rounded-xl border bg-popover py-1 shadow-lg">
          {hits.length === 0 ? <li className="px-4 py-3 text-sm text-muted-foreground">Nothing matches.</li> : hits.map((h, i) => (
            <li key={h.id} id={`qf-${i}`} role="option" aria-selected={i === at}>
              <Link href={`/engagements/${h.id}`} tabIndex={-1} prefetch={false} onMouseEnter={() => setAt(i)} onClick={close} className={cn("flex items-center gap-3 px-3 py-2 text-sm", i === at && "bg-accent")}>
                <Briefcase className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0"><span className="block truncate font-medium">{h.clients?.name}</span><span className="block truncate text-xs text-muted-foreground">{h.engagement_types?.name} FY{h.period_end.slice(0, 4)}, {h.code}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
    </>
  );
}
