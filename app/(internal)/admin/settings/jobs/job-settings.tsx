"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, Plus, Upload } from "lucide-react";
import { Field, NativeSelect } from "@/components/dashboard/fields";
import { MatrixTable } from "@/components/dashboard/matrix-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { uploadActivities } from "@/lib/actions/activities";
import { createClient } from "@/lib/supabase/client";
import { JOB_PHASE, JOB_PHASE_ORDER, REVIEW_LEVEL, REVIEW_LEVEL_ORDER, type ActivityTemplate, type JobPhase, type JobSettings, type NotificationMatrix } from "@/lib/jobs";
import type { Unit } from "@/lib/planning";
import { friendlyError } from "@/lib/utils";

const PREFIX: Record<JobPhase, string> = { planning: "PLN", execution: "EXE", finalisation: "FIN" };

export function JobSettingsForm({ settings, matrix, templates, units }: { settings: JobSettings; matrix: NotificationMatrix; templates: ActivityTemplate[]; units: Unit[] }) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [m, setM] = useState(matrix);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<JobSettings>) => setS((x) => ({ ...x, ...p }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (s.work_end <= s.work_start) return toast.error("Working hours must end after they start");
    if (s.notify_time < s.work_start || s.notify_time > s.work_end) return toast.error("The notify time must fall inside working hours");
    setBusy(true);
    const { error } = await createClient().from("app_settings").upsert([{ key: "job_settings", value: s }, { key: "notification_matrix", value: m }], { onConflict: "key" });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success("Job settings saved");
    router.refresh();
  }
  return (
    <div className="space-y-6">
      <form onSubmit={save} className="space-y-6">
        <Card>
          <CardHeader><CardTitle>Review workflow</CardTitle><CardDescription>Team lead, manager, EQCR, partner, in that order. Review starts one level above whoever did the work. Nothing is ever approved automatically.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Notify the first reviewer at" htmlFor="js-n" hint="On the activity's last day, Lagos time."><Input id="js-n" type="time" step={1800} required value={s.notify_time} onChange={(e) => set({ notify_time: e.target.value })} /></Field>
              <Field label="Review window (hours)" htmlFor="js-w" hint="Then the reviewer is reminded and the next level warned. Weekends do not count."><Input id="js-w" type="number" min={1} max={336} required value={s.review_window_hours} onChange={(e) => set({ review_window_hours: Number(e.target.value) })} /></Field>
              <Field label="Gap between levels (hours)" htmlFor="js-g" hint="0 tells the next reviewer straight away."><Input id="js-g" type="number" min={0} max={168} required value={s.review_gap_hours} onChange={(e) => set({ review_gap_hours: Number(e.target.value) })} /></Field>
              <Field label="Working day starts" htmlFor="js-s"><Input id="js-s" type="time" required value={s.work_start} onChange={(e) => set({ work_start: e.target.value })} /></Field>
              <Field label="Working day ends" htmlFor="js-e" hint="Alerts only go out in working hours, Monday to Friday."><Input id="js-e" type="time" required value={s.work_end} onChange={(e) => set({ work_end: e.target.value })} /></Field>
            </div>
            <label className="flex items-start justify-between gap-4 rounded-lg border p-3"><span><span className="block text-sm font-medium">Move to review if not marked complete</span><span className="block text-xs text-muted-foreground">When the planned days end, the activity goes to the first reviewer at the notify time.</span></span><Switch checked={s.auto_advance} onCheckedChange={(v) => set({ auto_advance: v })} aria-label="Move to review if not marked complete" /></label>
            <label className="flex items-start justify-between gap-4 rounded-lg border p-3"><span><span className="block text-sm font-medium">Require actual hours</span><span className="block text-xs text-muted-foreground">The owner must log hours before marking an activity complete.</span></span><Switch checked={s.require_actual_hours} onCheckedChange={(v) => set({ require_actual_hours: v })} aria-label="Require actual hours" /></label>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Who is notified</CardTitle><CardDescription>Firm defaults. Each engagement can change its own under Settings in Bridge. People assigned to a request always hear about it.</CardDescription></CardHeader>
          <CardContent><MatrixTable value={m} onChange={setM} idPrefix="js" /></CardContent>
        </Card>
        <Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Save job settings</Button>
      </form>
      <Templates templates={templates} units={units} />
    </div>
  );
}

function Templates({ templates, units }: { templates: ActivityTemplate[]; units: Unit[] }) {
  const router = useRouter();
  const [unit, setUnit] = useState(units[0]?.id ?? "");
  const [phase, setPhase] = useState<JobPhase>("planning");
  const [title, setTitle] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  async function upload(file: File | undefined) {
    if (!file || !confirm("Replace this unit's activity list with the file? Activities missing from it are switched off. Engagements already created keep theirs.")) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("unit_id", unit);
    setUploading(true);
    const res = await uploadActivities(fd);
    setUploading(false);
    if (!res.ok) return toast.error(res.error);
    if (res.data.problems.length) return setProblems(res.data.problems);
    toast.success(`${res.data.saved} activities saved, ${res.data.switchedOff} switched off`);
    router.refresh();
  }
  const rows = templates.filter((t) => t.unit_id === unit && t.phase === phase);
  async function run(p: PromiseLike<{ error: { message: string } | null }>, done?: string) {
    const { error } = await p;
    if (error) { toast.error(friendlyError(error)); return false; }
    if (done) toast.success(done);
    router.refresh();
    return true;
  }
  const patch = (id: string, row: Partial<ActivityTemplate>) => run(createClient().from("activity_templates").update(row).eq("id", id));
  async function add(e: React.FormEvent) {
    e.preventDefault();
    const n = Math.max(0, ...templates.filter((t) => t.unit_id === unit && t.code.startsWith(PREFIX[phase])).map((t) => Number(t.code.split("-")[1]))) + 1;
    const ok = await run(createClient().from("activity_templates").insert({ unit_id: unit, phase, code: `${PREFIX[phase]}-${String(n).padStart(2, "0")}`, title: title.trim(), sort_order: Math.max(0, ...rows.map((r) => r.sort_order)) + 1 }), "Activity added to the template");
    if (ok) setTitle("");
  }
  return (
    <Card>
      <CardHeader><CardTitle>Activity templates</CardTitle><CardDescription>Copied into each new engagement. Open engagements pick up additions with &quot;Update from template&quot;.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {units.length > 1 ? <NativeSelect className="w-auto" aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</NativeSelect> : null}
          <NativeSelect className="w-auto" aria-label="Phase" value={phase} onChange={(e) => setPhase(e.target.value as JobPhase)}>{JOB_PHASE_ORDER.map((p) => <option key={p} value={p}>{JOB_PHASE[p]}</option>)}</NativeSelect>
          <span className="flex-1" />
          <Button asChild variant="outline"><a href={`/api/admin/activities?unit=${unit}`} download><Download /> Download Excel</a></Button>
          <Button type="button" variant="outline" disabled={uploading || !unit} onClick={() => input.current?.click()}>{uploading ? <Loader2 className="animate-spin" /> : <Upload />} Upload reviewed list</Button>
          <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" aria-label="Activity list file" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        <p className="text-xs text-muted-foreground">Download the list, have it reviewed in Excel, then upload it here. The list that came with the portal is only a sample.</p>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[46rem] text-sm">
            <thead><tr className="border-b bg-muted/40 text-xs text-muted-foreground"><th className="px-3 py-2 text-left font-semibold">Code</th><th className="px-2 py-2 text-left font-semibold">Activity</th><th className="px-2 py-2 text-left font-semibold">Hours</th>{REVIEW_LEVEL_ORDER.map((l) => <th key={l} className="px-2 py-2 font-semibold">{REVIEW_LEVEL[l].label}</th>)}<th className="px-2 py-2 font-semibold">On</th></tr></thead>
            <tbody className="divide-y">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-1.5 font-mono text-xs">{t.code}</td>
                  <td className="px-2 py-1.5"><Input key={t.title} className="h-8 min-w-56" defaultValue={t.title} aria-label={`${t.code} title`} onBlur={(e) => { const v = e.target.value.trim(); if (v.length >= 3 && v !== t.title) void patch(t.id, { title: v }); else e.target.value = t.title; }} /></td>
                  <td className="px-2 py-1.5"><Input key={t.default_hours} className="h-8 w-20" type="number" min={0.5} step="0.5" defaultValue={t.default_hours ?? ""} aria-label={`${t.code} hours`} onBlur={(e) => { const v = e.target.value === "" ? null : Number(e.target.value); if (v !== t.default_hours) void patch(t.id, { default_hours: v }); }} /></td>
                  {REVIEW_LEVEL_ORDER.map((l) => { const k = `review_${l}` as const; return <td key={l} className="text-center"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={t[k]} aria-label={`${t.code}: ${REVIEW_LEVEL[l].label} review`} onChange={(e) => patch(t.id, { [k]: e.target.checked })} /></td>; })}
                  <td className="px-2 text-center"><Switch checked={t.is_active} onCheckedChange={(v) => patch(t.id, { is_active: v })} aria-label={`${t.code} active`} /></td>
                </tr>
              ))}
              {rows.length === 0 ? <tr><td colSpan={8} className="p-4 text-muted-foreground">No activities in this phase yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <form onSubmit={add} className="flex gap-2"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`Add a ${JOB_PHASE[phase].toLowerCase()} activity`} aria-label="New activity title" required minLength={3} maxLength={200} /><Button type="submit" variant="outline"><Plus /> Add</Button></form>
      </CardContent>
      <Dialog open={problems.length > 0} onOpenChange={(o) => !o && setProblems([])}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nothing was changed</DialogTitle><DialogDescription>Fix these in the file, then upload it again.</DialogDescription></DialogHeader>
          <ul className="max-h-64 list-disc space-y-1 overflow-y-auto pl-5 text-sm">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          <DialogFooter><Button onClick={() => setProblems([])}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
