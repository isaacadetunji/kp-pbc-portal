"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarSync as SyncIcon, Loader2, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState, Field, NativeSelect } from "@/components/dashboard/fields";
import { Timeline } from "@/components/dashboard/timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EVENT_KIND, EVENT_KIND_ORDER } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import type { EventKind } from "@/lib/types";
import { cn, friendlyError } from "@/lib/utils";

export interface Upcoming { id: string; date: string; end: string | null; title: string; client: string; kind: EventKind | "review"; href: string }
interface Eng { id: string; label: string; sub: string; start: string | null; end: string | null; interim: boolean; hold: boolean; onTeam: boolean; marks: { date: string; title: string }[] }

export function FirmCalendar({ today, engagements, upcoming, canSeeAll, all }: { today: string; engagements: Eng[]; upcoming: Upcoming[]; canSeeAll: boolean; all: boolean }) {
  const [adding, setAdding] = useState(false);
  const addable = engagements.filter((e) => e.onTeam);
  return (
    <div className="space-y-5">
      <PageHeader title="Calendar" description={all ? "Every open engagement in the unit, on one timeline." : "Every engagement you are on, on one timeline."}
        actions={<><Button asChild variant="outline"><Link href="/account"><SyncIcon /> Sync to Outlook</Link></Button>{addable.length ? <Button onClick={() => setAdding(true)}><Plus /> New meeting or event</Button> : null}</>} />
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        {canSeeAll ? (
          <div className="inline-flex rounded-lg border bg-muted/70 p-[3px] text-sm" role="group" aria-label="Which engagements">
            {[["", "Mine"], ["all", "Whole unit"]].map(([k, label]) => <Link key={k} href={`/dashboard/calendar${k ? "?scope=all" : ""}`} aria-current={all === (k === "all") ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 font-medium", all === (k === "all") ? "bg-card text-foreground shadow-sm" : "hover:text-foreground")}>{label}</Link>)}
          </div>
        ) : null}
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-primary" /> Year-end and other</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-client" /> Interim</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rotate-45 rounded-[2px] bg-warning-bar" /> Meeting or event</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-danger-bar" /> Today</span>
      </div>
      {engagements.length === 0 ? <EmptyState>You are not on any open engagement.</EmptyState> : (
        <Card className="overflow-hidden"><Timeline today={today} nameHeading="Engagement" rows={engagements.map((e) => ({ id: e.id, label: e.label, sub: e.sub, href: `/dashboard/jobs/${e.id}`, start: e.start, end: e.end && e.start && e.end < e.start ? e.start : e.end, marks: e.marks, tone: e.hold ? "muted" as const : e.interim ? "teal" as const : "primary" as const }))} /></Card>
      )}
      <Card>
        <CardHeader className="border-b pb-4"><CardTitle>Coming up</CardTitle></CardHeader>
        <CardContent className="py-1">
          {upcoming.length === 0 ? <p className="py-6 text-sm text-muted-foreground">Nothing coming up.</p> : (
            <ul className="divide-y">
              {upcoming.map((u) => (
                <li key={u.id}><Link href={u.href} className="-mx-2 flex items-center gap-4 rounded-lg px-2 py-3 text-sm hover:bg-accent/40">
                  <span className="w-28 shrink-0 text-xs font-medium text-muted-foreground tabular">{fmtDate(u.date, "EEE d MMM")}{u.end && u.end !== u.date ? ` to ${fmtDate(u.end, "d MMM")}` : ""}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{u.title}</span><span className="block truncate text-xs text-muted-foreground">{u.client}</span></span>
                  <Badge variant={u.kind === "review" ? "warning" : u.kind === "deadline" || u.kind === "filing" ? "danger" : "info"}>{u.kind === "review" ? "Review" : EVENT_KIND[u.kind].label}</Badge>
                </Link></li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      {adding ? <EventDialog engagements={addable} today={today} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

function EventDialog({ engagements, today, onClose }: { engagements: Eng[]; today: string; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ engagement_id: engagements[0]?.id ?? "", title: "", kind: "meeting" as EventKind, starts_on: today, ends_on: "", notes: "", visible_to_client: false });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await createClient().from("engagement_events").insert({ ...f, title: f.title.trim(), ends_on: f.ends_on || null, notes: f.notes.trim() || null });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success("Added to the calendar. The team has been notified.");
    onClose();
    router.refresh();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>New meeting or event</DialogTitle><DialogDescription>It also shows on the engagement&apos;s calendar in Bridge and in Outlook for everyone subscribed.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <Field label="Engagement" htmlFor="ev-e"><NativeSelect id="ev-e" value={f.engagement_id} onChange={(e) => set({ engagement_id: e.target.value })}>{engagements.map((e) => <option key={e.id} value={e.id}>{e.label}, {e.sub}</option>)}</NativeSelect></Field>
          <Field label="Title" htmlFor="ev-t"><Input id="ev-t" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="For example Planning meeting, 10:00 on Teams" required maxLength={200} autoFocus /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Kind" htmlFor="ev-k"><NativeSelect id="ev-k" value={f.kind} onChange={(e) => set({ kind: e.target.value as EventKind })}>{EVENT_KIND_ORDER.map((k) => <option key={k} value={k}>{EVENT_KIND[k].label}</option>)}</NativeSelect></Field>
            <Field label="Date" htmlFor="ev-s"><Input id="ev-s" type="date" required value={f.starts_on} onChange={(e) => set({ starts_on: e.target.value })} /></Field>
            <Field label="Last day" htmlFor="ev-n"><Input id="ev-n" type="date" min={f.starts_on} value={f.ends_on} onChange={(e) => set({ ends_on: e.target.value })} /></Field>
          </div>
          <Field label="Notes" htmlFor="ev-o"><Textarea id="ev-o" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.visible_to_client} onChange={(e) => set({ visible_to_client: e.target.checked })} /> Show this to the client</label>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Add event</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
