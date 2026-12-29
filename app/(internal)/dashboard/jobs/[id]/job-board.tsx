"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, CalendarRange, Check, ListChecks, Loader2, Plus, RotateCcw, Send } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState, Field, NativeSelect } from "@/components/dashboard/fields";
import { Timeline } from "@/components/dashboard/timeline";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate, fmtDateTime } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { JOB_PHASE, JOB_PHASE_ORDER, JOB_STATUS, REVIEW_LEVEL, REVIEW_LEVEL_ORDER, type JobActivity, type JobPhase, type JobReview, type ReviewLevel } from "@/lib/jobs";
import { shortName, type RegisterRow } from "@/lib/planning";
import { cn, friendlyError } from "@/lib/utils";

export interface JobPerson { id: string; name: string; role: "partner" | "manager" | "lead" | "member" }
type Holders = Partial<Record<ReviewLevel, { id: string; name: string }>>;

const CHIP: Record<JobReview["status"], string> = {
  approved: "border-success/25 bg-success-soft text-success", current: "border-warning/30 bg-warning-soft text-warning", returned: "border-danger/25 bg-danger-soft text-danger",
  waiting: "bg-card text-muted-foreground", skipped: "border-dashed bg-card text-subtle-foreground line-through",
};
const CHIP_TEXT: Record<JobReview["status"], string> = { approved: "approved", current: "in review", returned: "returned", waiting: "waiting", skipped: "skipped" };

const days = (a: JobActivity) => (a.starts_on && a.ends_on ? (a.starts_on === a.ends_on ? fmtDate(a.starts_on, "d MMM") : `${fmtDate(a.starts_on, "d MMM")} to ${fmtDate(a.ends_on, "d MMM")}`) : "Not set");

export function JobBoard({ engagement: e, activities, reviews, people, holders, me, canPlan, today, openActivity }: {
  engagement: RegisterRow; activities: JobActivity[]; reviews: JobReview[]; people: JobPerson[]; holders: Holders; me: string; canPlan: boolean; today: string; openActivity: string | null;
}) {
  const router = useRouter();
  const first = activities.find((a) => a.id === openActivity);
  const [phase, setPhase] = useState<JobPhase>(first?.phase ?? "planning");
  const [view, setView] = useState<"list" | "timeline">("list");
  const [scope, setScope] = useState<"active" | "all">(canPlan && !activities.some((a) => a.is_active) ? "all" : "active");
  const [openId, setOpenId] = useState<string | null>(openActivity);
  const [adding, setAdding] = useState(false);
  const byActivity = (id: string) => reviews.filter((r) => r.activity_id === id);
  const inPhase = activities.filter((a) => a.phase === phase);
  const shown = inPhase.filter((a) => scope === "all" || a.is_active);
  const open = activities.find((a) => a.id === openId) ?? null;
  const active = activities.filter((a) => a.is_active);
  const sum = (k: "planned_hours" | "actual_hours") => active.reduce((t, a) => t + Number(a[k] ?? 0), 0);

  useEffect(() => {
    const db = createClient();
    const ch = db.channel(`jobs:${e.id}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "job_activities", filter: `engagement_id=eq.${e.id}` }, () => router.refresh()).subscribe();
    return () => { db.removeChannel(ch); };
  }, [e.id, router]);

  async function call(fn: string, args: Record<string, unknown>, done?: string) {
    const { error } = await createClient().rpc(fn, args);
    if (error) { toast.error(friendlyError(error)); return false; }
    if (done) toast.success(done);
    router.refresh();
    return true;
  }

  return (
    <div className="space-y-5">
      <Link href="/dashboard/jobs" className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-primary"><ArrowLeft className="size-4" aria-hidden /> All jobs</Link>
      <PageHeader title={e.client_name}
        description={<>{e.name}, <span className="font-mono text-xs">{e.code}</span>. {e.planned_start ? `${fmtDate(e.planned_start)} to ${e.planned_end ? fmtDate(e.planned_end) : "open"}` : "Engagement dates are not set yet"}. {active.filter((a) => a.status === "complete").length} of {active.length} activities done, {sum("actual_hours")} of {sum("planned_hours")} hours used.</>}
        actions={<>
          <Button variant="outline" onClick={() => setView(view === "list" ? "timeline" : "list")}>{view === "list" ? <><CalendarRange /> Timeline view</> : <><ListChecks /> List view</>}</Button>
          <Button asChild variant="outline"><Link href={`/engagements/${e.id}`}>Open in Bridge</Link></Button>
        </>} />

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border bg-muted/70 p-[3px]" role="tablist" aria-label="Phase">
          {JOB_PHASE_ORDER.map((p) => (
            <button key={p} role="tab" aria-selected={phase === p} onClick={() => setPhase(p)} className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors", phase === p ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {JOB_PHASE[p]} <span className="text-xs tabular">{activities.filter((a) => a.phase === p && a.is_active).length}</span>
            </button>
          ))}
        </div>
        {canPlan ? <label className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={scope === "all"} onChange={(x) => setScope(x.target.checked ? "all" : "active")} /> Show activities not in scope</label> : null}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="hidden items-center gap-3 text-xs text-muted-foreground md:flex">
            {(["approved", "current", "waiting"] as const).map((s) => <span key={s} className="flex items-center gap-1.5"><span className={cn("size-3 rounded-[3px] border", CHIP[s])} aria-hidden />{CHIP_TEXT[s]}</span>)}
          </span>
          {canPlan ? <><Button size="sm" variant="ghost" onClick={() => call("pull_job_templates", { p_engagement_id: e.id }, "Activity list is up to date with the template")}>Update from template</Button><Button size="sm" variant="outline" onClick={() => setAdding(true)}><Plus /> Add activity</Button></> : null}
        </div>
      </div>

      {view === "timeline" ? (
        <Card className="overflow-hidden"><Timeline today={today} nameHeading="Activity" rows={shown.map((a) => ({
          id: a.id, label: `${a.code} ${a.title}`, sub: people.find((p) => p.id === a.owner_id)?.name ?? "No owner", start: a.starts_on, end: a.ends_on,
          tone: a.status === "complete" ? "success" as const : a.status === "in_review" || a.status === "returned" ? "warning" as const : a.is_active ? "primary" as const : "muted" as const,
        }))} /></Card>
      ) : shown.length === 0 ? <EmptyState>{canPlan ? "Nothing in scope for this phase. Tick \"Show activities not in scope\" to pick from the template." : "Nothing in scope for this phase yet."}</EmptyState> : (
        <Card className="overflow-hidden">
          <Table cards>
            <TableHeader><TableRow>{canPlan ? <TableHead>In scope</TableHead> : null}<TableHead>Code</TableHead><TableHead>Activity</TableHead><TableHead>Owner</TableHead><TableHead className="text-right">Hours used / planned</TableHead><TableHead>Days</TableHead><TableHead>Reviews</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {shown.map((a) => {
                const rv = byActivity(a.id);
                const owner = people.find((p) => p.id === a.owner_id);
                const over = Number(a.actual_hours ?? 0) > Number(a.planned_hours ?? Infinity);
                return (
                  <TableRow key={a.id} className={cn("cursor-pointer", !a.is_active && "opacity-60")} onClick={() => setOpenId(a.id)}>
                    {canPlan ? <TableCell card="corner" onClick={(x) => x.stopPropagation()}><input type="checkbox" className="size-4 accent-[var(--primary)]" aria-label={`${a.code} in scope`} checked={a.is_active} disabled={a.status === "in_review" || a.status === "complete"} onChange={(x) => call("save_job_activity", { p_id: a.id, p: { is_active: x.target.checked } })} /></TableCell> : null}
                    <TableCell label="Code" className="font-mono text-xs whitespace-nowrap">{a.code}</TableCell>
                    <TableCell card="title" className="min-w-56"><button className="text-left font-medium hover:text-primary" onClick={(x) => { x.stopPropagation(); setOpenId(a.id); }}>{a.title}</button></TableCell>
                    <TableCell label="Owner" className="whitespace-nowrap">{owner ? shortName(owner.name) : <span className="text-subtle-foreground">Open</span>}</TableCell>
                    <TableCell label="Hours used / planned" className={cn("text-right", over && "font-semibold text-danger")}>{a.actual_hours ?? 0} / {a.planned_hours ?? "0"}</TableCell>
                    <TableCell label="Days" className={cn("whitespace-nowrap", a.ends_on && a.ends_on < today && ["not_started", "in_progress", "returned"].includes(a.status) && a.is_active && "font-medium text-danger")}>{days(a)}</TableCell>
                    <TableCell label="Reviews"><span className="flex gap-1">{(rv.length ? rv : a.levels.map((l) => ({ level: l, status: "waiting" as const }))).map((r) => <span key={r.level} title={`${REVIEW_LEVEL[r.level].label}: ${CHIP_TEXT[r.status]}`} className={cn("grid h-6 min-w-6 place-items-center rounded-[4px] border px-1 text-[10px] font-semibold", CHIP[r.status])}>{REVIEW_LEVEL[r.level].short}<span className="sr-only"> {CHIP_TEXT[r.status]}</span></span>)}</span></TableCell>
                    <TableCell label="Status"><Badge variant={JOB_STATUS[a.status].variant}>{JOB_STATUS[a.status].label}</Badge></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}
      {open ? <ActivitySheet key={`${open.id}-${open.status}`} a={open} reviews={byActivity(open.id)} people={people} holders={holders} engagement={e} me={me} canPlan={canPlan} call={call} onClose={() => setOpenId(null)} /> : null}
      {adding ? <AddActivity phase={phase} onClose={() => setAdding(false)} onAdd={(title, levels) => call("add_job_activity", { p_engagement_id: e.id, p_phase: phase, p_title: title, p_levels: levels }, "Activity added")} /> : null}
    </div>
  );
}

function ActivitySheet({ a, reviews, people, holders, engagement: e, me, canPlan, call, onClose }: {
  a: JobActivity; reviews: JobReview[]; people: JobPerson[]; holders: Holders; engagement: RegisterRow; me: string; canPlan: boolean;
  call: (fn: string, args: Record<string, unknown>, done?: string) => Promise<boolean>; onClose: () => void;
}) {
  const [f, setF] = useState({ is_active: a.is_active, owner_id: a.owner_id ?? "", planned_hours: a.planned_hours ? String(a.planned_hours) : "", starts_on: a.starts_on ?? "", ends_on: a.ends_on ?? "" });
  const [hours, setHours] = useState(a.actual_hours !== null ? String(a.actual_hours) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const current = reviews.find((r) => r.status === "current");
  const myTurn = current && holders[current.level]?.id === me && a.owner_id !== me;
  const canWork = a.is_active && Boolean(a.owner_id) && (a.owner_id === me || canPlan) && ["not_started", "in_progress", "returned"].includes(a.status);
  const canEdit = canPlan && !["in_review", "complete"].includes(a.status);
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? Object.values(holders).find((h) => h.id === id)?.name ?? "Staff";
  async function run(fn: string, args: Record<string, unknown>, done: string, close = false) {
    setBusy(true);
    const ok = await call(fn, args, done);
    setBusy(false);
    if (ok && close) onClose();
  }
  const chain: { level: ReviewLevel; r?: JobReview }[] = reviews.length ? reviews.map((r) => ({ level: r.level, r })) : a.levels.map((level) => ({ level }));

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><span className="font-mono">{a.code}</span><Badge variant={JOB_STATUS[a.status].variant}>{JOB_STATUS[a.status].label}</Badge></div>
          <SheetTitle className="text-lg">{a.title}</SheetTitle>
          <SheetDescription>{JOB_PHASE[a.phase]}, {e.client_name}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {myTurn ? (
            <section className="space-y-3 rounded-lg border border-warning/30 bg-warning-soft/60 p-4">
              <h3 className="text-sm font-semibold">Your {REVIEW_LEVEL[current.level].label} review, due {fmtDateTime(current.due_at)}</h3>
              <Field label="Note" htmlFor="rv-note" hint="Needed when you return the work."><Textarea id="rv-note" rows={3} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
              <div className="flex gap-2">
                <Button variant="success" disabled={busy} onClick={() => run("review_job_activity", { p_id: a.id, p_approve: true, p_note: note }, "Review approved", true)}><Check /> Approve</Button>
                <Button variant="outline" disabled={busy || !note.trim()} onClick={() => run("review_job_activity", { p_id: a.id, p_approve: false, p_note: note }, "Returned to the owner", true)}><RotateCcw /> Return with note</Button>
              </div>
            </section>
          ) : null}

          {canWork ? (
            <section className="space-y-3 rounded-lg border p-4">
              <h3 className="text-sm font-semibold">{a.owner_id === me ? "Your work" : `Work of ${nameOf(a.owner_id)}`}</h3>
              <Field label="Actual hours" htmlFor="wk-h" className="max-w-40"><Input id="wk-h" type="number" min={0} step="0.5" value={hours} onChange={(x) => setHours(x.target.value)} /></Field>
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => run("work_job_activity", { p_id: a.id, p_action: "complete", p_hours: hours === "" ? null : Number(hours) }, "Sent to the first reviewer", true)}><Send /> Mark complete</Button>
                <Button variant="outline" disabled={busy || hours === ""} onClick={() => run("work_job_activity", { p_id: a.id, p_action: "log", p_hours: Number(hours) }, "Hours saved")}>Save hours</Button>
                {a.status === "not_started" ? <Button variant="ghost" disabled={busy} onClick={() => run("work_job_activity", { p_id: a.id, p_action: "start" }, "Started")}>Start</Button> : null}
              </div>
            </section>
          ) : null}

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Allocation</h3>
            {canEdit ? (
              <form className="space-y-4" onSubmit={(x) => { x.preventDefault(); void run("save_job_activity", { p_id: a.id, p: f }, "Allocation saved", true); }}>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.is_active} onChange={(x) => set({ is_active: x.target.checked })} /> In scope for this engagement</label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Owner" htmlFor="ac-owner"><NativeSelect id="ac-owner" value={f.owner_id} onChange={(x) => set({ owner_id: x.target.value, is_active: true })}><option value="">Not assigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role !== "member" ? ` (${p.role === "lead" ? "team lead" : p.role})` : ""}</option>)}</NativeSelect></Field>
                  <Field label="Planned hours" htmlFor="ac-h"><Input id="ac-h" type="number" min={0.5} step="0.5" value={f.planned_hours} onChange={(x) => set({ planned_hours: x.target.value })} /></Field>
                  <Field label="First day" htmlFor="ac-s"><Input id="ac-s" type="date" min={e.planned_start ?? undefined} max={e.planned_end ?? undefined} value={f.starts_on} onChange={(x) => set({ starts_on: x.target.value, ends_on: f.ends_on && f.ends_on >= x.target.value ? f.ends_on : x.target.value })} /></Field>
                  <Field label="Last day" htmlFor="ac-e"><Input id="ac-e" type="date" min={f.starts_on || e.planned_start || undefined} max={e.planned_end ?? undefined} value={f.ends_on} onChange={(x) => set({ ends_on: x.target.value })} /></Field>
                </div>
                <Button type="submit" variant="outline" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Save allocation</Button>
              </form>
            ) : (
              <dl className="grid grid-cols-[8rem_1fr] gap-y-1.5 text-sm">
                <dt className="text-muted-foreground">Owner</dt><dd>{a.owner_id ? nameOf(a.owner_id) : "Not assigned"}</dd>
                <dt className="text-muted-foreground">Hours</dt><dd>{a.actual_hours ?? 0} used of {a.planned_hours ?? 0}</dd>
                <dt className="text-muted-foreground">Days</dt><dd>{days(a)}</dd>
              </dl>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold">Reviews</h3>
            {chain.length === 0 ? <p className="text-sm text-muted-foreground">No review levels apply. Marking it complete finishes it.</p> : (
              <ol className="divide-y rounded-lg border">
                {chain.map(({ level, r }) => (
                  <li key={level} className="flex gap-3 px-4 py-3 text-sm">
                    <span className={cn("grid size-7 shrink-0 place-items-center rounded-[4px] border text-[10px] font-semibold", CHIP[r?.status ?? "waiting"])} aria-hidden>{REVIEW_LEVEL[level].short}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{REVIEW_LEVEL[level].label}: {r?.reviewer_id ? nameOf(r.reviewer_id) : holders[level]?.name ?? "nobody assigned"}</span>
                      <span className="block text-xs text-muted-foreground">
                        {!r || r.status === "waiting" ? "Waiting" : r.status === "current" ? `In review, due ${fmtDateTime(r.due_at)}` : `${r.status === "approved" ? "Approved" : r.status === "returned" ? "Returned" : "Skipped"} ${fmtDateTime(r.decided_at)}`}
                      </span>
                      {r?.note ? <span className="mt-1 block whitespace-pre-wrap">{r.note}</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="text-xs text-muted-foreground">Review starts one level above whoever did the work.</p>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function AddActivity({ phase, onClose, onAdd }: { phase: JobPhase; onClose: () => void; onAdd: (title: string, levels: ReviewLevel[]) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const [levels, setLevels] = useState<ReviewLevel[]>(["lead", "manager"]);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add activity to {JOB_PHASE[phase].toLowerCase()}</DialogTitle><DialogDescription>For this engagement only. Change the firm template in Settings.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={async (x) => { x.preventDefault(); setBusy(true); const ok = await onAdd(title, levels); setBusy(false); if (ok) onClose(); }}>
          <Field label="Activity" htmlFor="ad-t"><Input id="ad-t" value={title} onChange={(x) => setTitle(x.target.value)} required minLength={3} maxLength={200} autoFocus /></Field>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">Reviewed by</legend><div className="flex flex-wrap gap-4">{REVIEW_LEVEL_ORDER.map((l) => <label key={l} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={levels.includes(l)} onChange={(x) => setLevels(x.target.checked ? [...levels, l] : levels.filter((y) => y !== l))} /> {REVIEW_LEVEL[l].label}</label>)}</div></fieldset>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>Add activity</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
