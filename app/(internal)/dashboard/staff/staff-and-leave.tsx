"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Field, NativeSelect } from "@/components/dashboard/fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import { fmtDate } from "@/lib/dates";
import { STAFF_LEVEL, STAFF_LEVEL_ORDER, type StaffPerson, type Unit } from "@/lib/planning";
import { friendlyError } from "@/lib/utils";

export interface LeaveRow { id: string; user_id: string; starts_on: string; ends_on: string }

export function StaffAndLeave({
  staff, leave, unitsOf, units, unit, me, today, canEditStaff, canEditAllLeave,
}: {
  staff: StaffPerson[]; leave: LeaveRow[]; unitsOf: Record<string, string[]>; units: Unit[]; unit: Unit; me: string; today: string; canEditStaff: boolean; canEditAllLeave: boolean;
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<StaffPerson | null>(null);
  const [f, setF] = useState({ user_id: me, starts_on: "", ends_on: "" });
  const [busy, setBusy] = useState(false);
  const rank = (p: StaffPerson) => (p.staff_level ? STAFF_LEVEL_ORDER.indexOf(p.staff_level) : 99);
  const sorted = [...staff].sort((a, b) => rank(a) - rank(b) || a.full_name.localeCompare(b.full_name));
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.full_name ?? "Former staff";

  async function addLeave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await createClient().from("staff_leave").insert(f);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success("Leave dates added");
    setF({ user_id: f.user_id, starts_on: "", ends_on: "" });
    router.refresh();
  }
  async function removeLeave(id: string) {
    const { error } = await createClient().from("staff_leave").delete().eq("id", id);
    if (error) return toast.error(friendlyError(error));
    toast.success("Leave dates removed");
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Staff & leave" description={`${unit.name} unit. Leave here is a planning placeholder; approval stays on the firm's own process.`} />
      <div className="grid items-start gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card className="overflow-hidden">
          <CardHeader className="flex-row items-center justify-between border-b pb-4"><CardTitle>Staff</CardTitle><span className="text-sm text-muted-foreground">{staff.length} people</span></CardHeader>
          <Table cards>
            <TableHeader><TableRow><TableHead>No.</TableHead><TableHead>Name</TableHead><TableHead>Level</TableHead><TableHead>Units</TableHead><TableHead>Availability</TableHead>{canEditStaff ? <TableHead><span className="sr-only">Edit</span></TableHead> : null}</TableRow></TableHeader>
            <TableBody>
              {sorted.map((s, i) => {
                const next = leave.find((l) => l.user_id === s.id);
                const away = next && next.starts_on <= today;
                return (
                  <TableRow key={s.id}>
                    <TableCell card="skip" className="text-muted-foreground">{String(i + 1).padStart(2, "0")}</TableCell>
                    <TableCell card="title"><div className="font-semibold">{s.full_name || s.email}</div><div className="text-xs text-muted-foreground">{s.job_title ?? s.email}</div></TableCell>
                    <TableCell label="Level">{s.staff_level ? STAFF_LEVEL[s.staff_level] : <span className="text-warning">Not set</span>}</TableCell>
                    <TableCell label="Units"><span className="flex flex-wrap gap-1">{(unitsOf[s.id] ?? []).map((u) => units.find((x) => x.id === u)).filter(Boolean).map((u) => <Badge key={u!.id} variant="outline">{u!.name}</Badge>)}</span></TableCell>
                    <TableCell label="Availability">{next ? <Badge variant={away ? "warning" : "muted"}>{away ? `On leave to ${fmtDate(next.ends_on, "d MMM")}` : `Leave ${fmtDate(next.starts_on, "d MMM")} to ${fmtDate(next.ends_on, "d MMM")}`}</Badge> : <Badge variant="success">Available</Badge>}</TableCell>
                    {canEditStaff ? <TableCell card="corner" className="text-right"><Button size="icon-sm" variant="ghost" onClick={() => setEdit(s)} aria-label={`Edit ${s.full_name}`}><Pencil /></Button></TableCell> : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
        <Card>
          <CardHeader><CardTitle>Leave placeholder</CardTitle><CardDescription>Enter dates once your leave is approved. Anyone assigning you will see them.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            <form onSubmit={addLeave} className="space-y-3">
              <Field label="Name" htmlFor="lv-who">
                <NativeSelect id="lv-who" value={f.user_id} onChange={(e) => setF({ ...f, user_id: e.target.value })} disabled={!canEditAllLeave}>
                  {(canEditAllLeave ? staff : staff.filter((s) => s.id === me)).map((s) => <option key={s.id} value={s.id}>{s.full_name || s.email}</option>)}
                </NativeSelect>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="From" htmlFor="lv-from"><Input id="lv-from" type="date" required value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} /></Field>
                <Field label="To" htmlFor="lv-to"><Input id="lv-to" type="date" required min={f.starts_on || undefined} value={f.ends_on} onChange={(e) => setF({ ...f, ends_on: e.target.value })} /></Field>
              </div>
              <Button type="submit" size="sm" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Add leave</Button>
            </form>
            {leave.length ? (
              <ul className="divide-y rounded-lg border">
                {leave.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{nameOf(l.user_id)}</span><span className="text-xs text-muted-foreground tabular">{fmtDate(l.starts_on)} to {fmtDate(l.ends_on)}, {differenceInCalendarDays(parseISO(l.ends_on), parseISO(l.starts_on)) + 1} days</span></span>
                    {canEditAllLeave || l.user_id === me ? <Button size="icon-sm" variant="ghost" onClick={() => removeLeave(l.id)} aria-label={`Remove leave for ${nameOf(l.user_id)}`}><Trash2 /></Button> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No current or upcoming leave entered.</p>}
          </CardContent>
        </Card>
      </div>
      {edit ? <StaffDialog key={edit.id} person={edit} current={unitsOf[edit.id] ?? []} units={units} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function StaffDialog({ person, current, units, onClose }: { person: StaffPerson; current: string[]; units: Unit[]; onClose: () => void }) {
  const router = useRouter();
  const [level, setLevel] = useState<string>(person.staff_level ?? "");
  const [mine, setMine] = useState(current);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await createClient().rpc("set_staff_profile", { p_user: person.id, p_level: level, p_unit_ids: mine });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(`${person.full_name} saved`);
    onClose();
    router.refresh();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{person.full_name || person.email}</DialogTitle><DialogDescription>Level sets seniority; units decide which data this person can reach.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <Field label="Level" htmlFor="st-level"><NativeSelect id="st-level" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">Not set</option>{STAFF_LEVEL_ORDER.map((l) => <option key={l} value={l}>{STAFF_LEVEL[l]}</option>)}</NativeSelect></Field>
          <fieldset className="space-y-2"><legend className="text-sm font-medium">Units</legend>
            {units.map((u) => <label key={u.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={mine.includes(u.id)} onChange={(e) => setMine(e.target.checked ? [...mine, u.id] : mine.filter((x) => x !== u.id))} /> {u.name}</label>)}
          </fieldset>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Save</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
