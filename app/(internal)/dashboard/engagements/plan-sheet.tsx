"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, Loader2, Lock, LockOpen } from "lucide-react";
import { CommentButton, type Comment } from "@/components/dashboard/engagement-comments";
import { Field, NativeSelect, PersonSelect } from "@/components/dashboard/fields";
import { EngagementStatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { FEE_STATUS, FIELD_PERMISSIONS, FILE_STATUS, QC_STATUS, type EngagementField, type RegisterRow, type StaffPerson } from "@/lib/planning";
import { friendlyError } from "@/lib/utils";
import { CHANGE_LABEL, type ChangeRequest } from "./engagement-register";

type Kind = ChangeRequest["kind"];

export function PlanSheet({ row, staff, partnerId, managerId, leadName, pending, comments, userId, canPlan, onClose }: {
  row: RegisterRow; comments: Comment[]; userId: string; staff: StaffPerson[]; partnerId: string; managerId: string; leadName: string; pending: ChangeRequest[]; canPlan: boolean; onClose: () => void;
}) {
  const router = useRouter();
  const initial = {
    planned_start: row.planned_start ?? "", planned_end: row.planned_end ?? "", fee: row.fee === null ? "" : String(row.fee), fee_status: row.fee_status ?? "not_invoiced",
    payment_date: row.payment_date ?? "", file_status: row.file_status ?? "not_started", qc_status: row.qc_status ?? "not_required", eqcr_id: row.eqcr_id ?? "",
    on_hold: row.on_hold,
  };
  const [f, setF] = useState(initial);
  const [can, setCan] = useState<Partial<Record<EngagementField, boolean>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Kind | null>(null);
  const set = (p: Partial<typeof f>) => setF((s) => ({ ...s, ...p }));
  const visible = row.fee_status !== null;

  useEffect(() => {
    let live = true;
    const db = createClient();
    Promise.all(FIELD_PERMISSIONS.map(async ({ key }) => [key, Boolean((await db.rpc("can_edit_engagement_field", { p_engagement_id: row.id, p_field: key })).data)] as const))
      .then((r) => { if (live) setCan(Object.fromEntries(r)); });
    return () => { live = false; };
  }, [row.id, row.locked_at]);

  const patch = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== initial[k as keyof typeof initial]));
  const dirty = Object.keys(patch).length > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await createClient().rpc("update_engagement_plan", { p_engagement_id: row.id, p_patch: patch });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success("Engagement saved");
    onClose();
    router.refresh();
  }
  async function lock(on: boolean) {
    setBusy(true);
    const { error } = await createClient().rpc("set_engagement_lock", { p_engagement_id: row.id, p_locked: on });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(on ? "Engagement locked. Nothing in it can change until it is unlocked." : "Engagement unlocked");
    router.refresh();
  }
  const off = (k: EngagementField) => !can?.[k];
  const onTeam = canPlan || Boolean(can?.file_status);

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-xl">
        <SheetHeader>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span className="font-mono">{row.code}</span><EngagementStatusBadge status={row.status} />{row.on_hold ? <Badge variant="warning">Suspended</Badge> : null}{row.locked_at ? <Badge variant="steel"><Lock /> Locked</Badge> : null}{visible ? <CommentButton engagementId={row.id} title={`${row.client_name}, ${row.code}`} comments={comments} userId={userId} readOnly={Boolean(row.locked_at)} /> : null}</div>
          <SheetTitle className="text-lg">{row.client_name}</SheetTitle>
          <SheetDescription>{row.name}. FY{row.fy}, worked in {row.work_year} Q{row.work_quarter}{row.rolled_over ? " (rolled over)" : ""}.</SheetDescription>
          <Link href={`/engagements/${row.id}`} className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">Open in Bridge <ArrowUpRight className="size-4" /></Link>
          {visible ? <Link href={`/dashboard/jobs/${row.id}`} className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline">Job allocation <ArrowUpRight className="size-4" /></Link> : null}
        </SheetHeader>
        {!visible ? <p className="p-5 text-sm text-muted-foreground">Dates, fees and review status are visible to the engagement team and planning leads.</p> : (
          <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 space-y-6 overflow-y-auto p-5">
              {pending.map((p) => <p key={p.id} className="rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-sm text-warning">{CHANGE_LABEL[p.kind]} is waiting for admin approval.</p>)}
              <section className="grid gap-4 sm:grid-cols-2">
                <Field label="Start date" htmlFor="ps-start"><Input id="ps-start" type="date" disabled={off("dates_fees")} value={f.planned_start} onChange={(e) => set({ planned_start: e.target.value })} /></Field>
                <Field label="End date" htmlFor="ps-end"><Input id="ps-end" type="date" disabled={off("dates_fees")} min={f.planned_start || undefined} value={f.planned_end} onChange={(e) => set({ planned_end: e.target.value })} /></Field>
                <Field label="Fee (₦)" htmlFor="ps-fee"><Input id="ps-fee" type="number" min={0} step="0.01" disabled={off("dates_fees")} value={f.fee} onChange={(e) => set({ fee: e.target.value })} /></Field>
                <Field label="Fee status" htmlFor="ps-fs"><NativeSelect id="ps-fs" disabled={off("fee_status")} value={f.fee_status} onChange={(e) => set({ fee_status: e.target.value as typeof f.fee_status })}>{Object.entries(FEE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</NativeSelect></Field>
                <Field label="Payment date" htmlFor="ps-pay"><Input id="ps-pay" type="date" disabled={off("fee_status")} value={f.payment_date} onChange={(e) => set({ payment_date: e.target.value })} /></Field>
                <Field label="File status" htmlFor="ps-file"><NativeSelect id="ps-file" disabled={off("file_status")} value={f.file_status} onChange={(e) => set({ file_status: e.target.value as typeof f.file_status })}>{Object.entries(FILE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</NativeSelect></Field>
                <PersonSelect id="ps-eqcr" label="EQCR reviewer" people={staff} value={f.eqcr_id} onChange={(v) => set({ eqcr_id: v })} disabled={off("eqcr")} placeholder="Not required" />
                <Field label="QC status" htmlFor="ps-qc"><NativeSelect id="ps-qc" disabled={off("qc_status")} value={f.qc_status} onChange={(e) => set({ qc_status: e.target.value as typeof f.qc_status })}>{Object.entries(QC_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</NativeSelect></Field>
              </section>
              <section className="space-y-3">
                <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4 accent-[var(--primary)]" disabled={off("status")} checked={f.on_hold} onChange={(e) => set({ on_hold: e.target.checked })} /> Suspended</label>
              </section>
              <section className="space-y-2 rounded-lg border p-4 text-sm">
                <dl className="grid grid-cols-[7rem_1fr] gap-y-1.5">
                  <dt className="text-muted-foreground">Partner</dt><dd>{staff.find((s) => s.id === partnerId)?.full_name ?? "Open"}</dd>
                  <dt className="text-muted-foreground">Manager</dt><dd>{staff.find((s) => s.id === managerId)?.full_name ?? "Open"}</dd>
                  <dt className="text-muted-foreground">Team lead</dt><dd>{leadName}</dd>
                </dl>
                {onTeam && !row.locked_at ? (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {(["transfer_partner", "transfer_manager", "rename", "delete"] as Kind[]).filter((k) => !pending.some((p) => p.kind === k)).map((k) => (
                      <Button key={k} type="button" size="sm" variant="outline" className={k === "delete" ? "text-destructive" : undefined} onClick={() => setAsk(k)}>{CHANGE_LABEL[k]}</Button>
                    ))}
                  </div>
                ) : null}
                <p className="text-xs text-muted-foreground">{canPlan ? "As an admin, these apply straight away and are recorded." : "These go to an admin for approval. Change the team lead and members in Bridge, under Team."}</p>
              </section>
              {can?.lock && (row.locked_at || ["completed", "archived"].includes(row.status)) ? (
                <Button type="button" variant="outline" disabled={busy} onClick={() => lock(!row.locked_at)}>{row.locked_at ? <><LockOpen /> Unlock engagement</> : <><Lock /> Lock engagement</>}</Button>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 border-t p-4"><Button type="button" variant="ghost" onClick={onClose}>Close</Button><Button type="submit" disabled={!dirty || busy}>{busy ? <Loader2 className="animate-spin" /> : null} Save changes</Button></div>
          </form>
        )}
        {ask ? <ChangeDialog kind={ask} row={row} staff={staff} current={ask === "transfer_partner" ? partnerId : managerId} canPlan={canPlan} onClose={() => setAsk(null)} onDone={() => { setAsk(null); onClose(); router.refresh(); }} /> : null}
      </SheetContent>
    </Sheet>
  );
}

/** Rename, transfer or delete: applied at once for admins, otherwise sent for approval. */
export function ChangeDialog({ kind, row, staff, current, canPlan, onClose, onDone }: {
  kind: Kind; row: Pick<RegisterRow, "id" | "name" | "code">; staff: StaffPerson[]; current: string; canPlan: boolean; onClose: () => void; onDone: () => void;
}) {
  const [name, setName] = useState(row.name);
  const [user, setUser] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await createClient().rpc("request_engagement_change", {
      p_engagement_id: row.id, p_kind: kind, p_payload: kind === "rename" ? { name } : kind === "delete" ? {} : { user_id: user }, p_reason: reason,
    });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(data === "approved" ? `${CHANGE_LABEL[kind]} done` : "Sent to an admin for approval");
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{CHANGE_LABEL[kind]}: {row.code}</DialogTitle>
          <DialogDescription>{kind === "delete" ? "The engagement disappears from the Dashboard and from Bridge for everyone, including the client. The record is kept for audit purposes." : canPlan ? "This applies straight away." : "An admin has to approve this before it applies."}</DialogDescription></DialogHeader>
        <form onSubmit={send} className="space-y-4">
          {kind === "rename" ? <Field label="New name" htmlFor="ch-name"><Input id="ch-name" value={name} onChange={(e) => setName(e.target.value)} minLength={3} maxLength={160} required /></Field> : null}
          {kind.startsWith("transfer") ? <PersonSelect id="ch-user" label={kind === "transfer_partner" ? "New partner" : "New manager"} people={staff} value={user} onChange={setUser} exclude={[current]} placeholder="Choose a person" required /> : null}
          <Field label="Reason" htmlFor="ch-reason"><Textarea id="ch-reason" rows={3} required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant={kind === "delete" ? "destructive" : "default"} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} {canPlan ? CHANGE_LABEL[kind] : "Send for approval"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
