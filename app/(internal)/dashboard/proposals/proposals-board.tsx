"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState, Field, NativeSelect, PersonSelect } from "@/components/dashboard/fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { fmtMoney, shortName, type Industry, type StaffPerson, type Unit } from "@/lib/planning";
import { cn, friendlyError } from "@/lib/utils";

export interface ProposalStage { id: string; name: string; is_won: boolean; is_active: boolean; sort_order: number }
export interface Proposal {
  id: string; serial_no: number; entity_name: string; stage_id: string; industry_id: string | null; manager_id: string | null; target_fee: number | null;
  referral: string | null; notes: string | null; client_id: string | null; engagement_id: string | null; is_closed: boolean;
}

export function ProposalsBoard({
  proposals, stages, staff, industries, unit, me, canPlan, canCreateEngagement,
}: {
  proposals: Proposal[]; stages: ProposalStage[]; staff: StaffPerson[]; industries: Industry[]; unit: Unit; me: string; canPlan: boolean; canCreateEngagement: boolean;
}) {
  const router = useRouter();
  const [stage, setStage] = useState("");
  const [closed, setClosed] = useState(false);
  const [edit, setEdit] = useState<Proposal | "new" | null>(null);
  const open = proposals.filter((p) => p.is_closed === closed);
  const shown = open.filter((p) => !stage || p.stage_id === stage);
  const stageOf = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);
  const nameOf = (id: string | null) => staff.find((s) => s.id === id)?.full_name;
  const industryOf = (id: string | null) => industries.find((i) => i.id === id)?.name;
  const canEdit = (p: Proposal) => canPlan || p.manager_id === me;

  async function save(id: string | null, patch: Record<string, unknown>, done: string) {
    const { error } = await createClient().rpc("save_proposal", { p_id: id, p: patch });
    if (error) { toast.error(friendlyError(error)); return false; }
    toast.success(done);
    router.refresh();
    return true;
  }
  function move(p: Proposal, stageId: string) {
    const s = stageOf.get(stageId)!;
    void save(p.id, { stage_id: stageId }, s.is_won && !p.client_id ? `${p.entity_name} is now a live client. You can create the engagement.` : `${p.entity_name}: ${s.name}`);
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Proposal pipeline" description={`Prospects the ${unit.name.toLowerCase()} unit is pursuing.`}
        actions={canPlan ? <Button onClick={() => setEdit("new")}><Plus /> Add prospect</Button> : null} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" role="group" aria-label="Filter by stage">
        {stages.filter((s) => s.is_active).map((s) => {
          const inStage = open.filter((p) => p.stage_id === s.id);
          return (
            <button key={s.id} aria-pressed={stage === s.id} onClick={() => setStage(stage === s.id ? "" : s.id)}
              className={cn("rounded-xl border bg-card p-4 text-left shadow-sm transition-colors hover:border-primary/40", stage === s.id && "border-primary bg-accent")}>
              <span className="block text-[13px] font-medium text-muted-foreground">{s.name}</span>
              <span className="mt-1 block font-display text-2xl font-bold tabular">{inStage.length}</span>
              <span className="block text-xs text-muted-foreground tabular">{fmtMoney(inStage.reduce((t, p) => t + Number(p.target_fee ?? 0), 0))}</span>
            </button>
          );
        })}
      </div>
      <label className="flex w-fit items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Show closed prospects</label>
      {shown.length === 0 ? <EmptyState>{open.length ? "No prospects at this stage." : closed ? "No closed prospects." : "No prospects yet. Add the first one the unit is pursuing."}</EmptyState> : (
        <Card className="overflow-hidden">
          <Table cards>
            <TableHeader><TableRow><TableHead>No.</TableHead><TableHead>Entity</TableHead><TableHead>Industry</TableHead><TableHead>Stage</TableHead><TableHead>Manager</TableHead><TableHead className="text-right">Target fee</TableHead><TableHead>Referral</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {shown.map((p) => (
                <TableRow key={p.id}>
                  <TableCell card="skip" className="text-muted-foreground">{String(p.serial_no).padStart(2, "0")}</TableCell>
                  <TableCell card="title" className="min-w-44 font-semibold">{p.entity_name}</TableCell>
                  <TableCell label="Industry">{industryOf(p.industry_id) ? <Badge variant="outline">{industryOf(p.industry_id)}</Badge> : <span className="text-muted-foreground">Not set</span>}</TableCell>
                  <TableCell label="Stage">
                    {canEdit(p) && !p.is_closed ? (
                      <NativeSelect className="h-8 text-[13px] sm:min-w-44" aria-label={`Stage of ${p.entity_name}`} value={p.stage_id} onChange={(e) => move(p, e.target.value)}>
                        {stages.filter((s) => s.is_active || s.id === p.stage_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </NativeSelect>
                    ) : <Badge variant={stageOf.get(p.stage_id)?.is_won ? "success" : "info"}>{stageOf.get(p.stage_id)?.name}</Badge>}
                  </TableCell>
                  <TableCell label="Manager" className="whitespace-nowrap">{nameOf(p.manager_id) ? shortName(nameOf(p.manager_id)!) : <span className="text-subtle-foreground">Open</span>}</TableCell>
                  <TableCell label="Target fee" className="text-right whitespace-nowrap">{fmtMoney(p.target_fee)}</TableCell>
                  <TableCell label="Referral" card="wide" className="max-w-56 text-muted-foreground">{p.referral ?? "Not recorded"}</TableCell>
                  <TableCell card="wide">
                    <div className="flex gap-1 sm:justify-end">
                      {p.engagement_id ? <Button asChild size="sm" variant="ghost"><Link href={`/engagements/${p.engagement_id}`}>Open engagement</Link></Button>
                        : p.client_id && canCreateEngagement ? <Button asChild size="sm" variant="outline"><Link href={`/engagements/new?client=${p.client_id}`}>Create engagement</Link></Button> : null}
                      {canEdit(p) ? <Button size="icon-sm" variant="ghost" onClick={() => setEdit(p)} aria-label={`Edit ${p.entity_name}`}><Pencil /></Button> : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      {edit ? <ProposalDialog key={edit === "new" ? "new" : edit.id} proposal={edit === "new" ? null : edit} stages={stages} staff={staff} industries={industries} canPlan={canPlan}
        onClose={() => setEdit(null)} onSave={(patch) => save(edit === "new" ? null : edit.id, edit === "new" ? { ...patch, unit_id: unit.id } : patch, "Prospect saved")} /> : null}
    </div>
  );
}

function ProposalDialog({ proposal: p, stages, staff, industries, canPlan, onClose, onSave }: {
  proposal: Proposal | null; stages: ProposalStage[]; staff: StaffPerson[]; industries: Industry[]; canPlan: boolean; onClose: () => void; onSave: (patch: Record<string, unknown>) => Promise<boolean>;
}) {
  const [f, setF] = useState({
    entity_name: p?.entity_name ?? "", stage_id: p?.stage_id ?? stages.find((s) => s.is_active)?.id ?? "", industry_id: p?.industry_id ?? "", manager_id: p?.manager_id ?? "",
    target_fee: p?.target_fee ? String(p.target_fee) : "", referral: p?.referral ?? "", notes: p?.notes ?? "", is_closed: p?.is_closed ?? false,
  });
  const set = (x: Partial<typeof f>) => setF((s) => ({ ...s, ...x }));
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await onSave(f);
    setBusy(false);
    if (ok) onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{p ? "Edit prospect" : "Add prospect"}</DialogTitle>
          <DialogDescription>Moving a prospect to Engaged adds it to the client list.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Entity name" htmlFor="pr-name"><Input id="pr-name" required minLength={2} maxLength={200} value={f.entity_name} onChange={(e) => set({ entity_name: e.target.value })} autoFocus /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Stage" htmlFor="pr-stage"><NativeSelect id="pr-stage" value={f.stage_id} onChange={(e) => set({ stage_id: e.target.value })}>{stages.filter((s) => s.is_active || s.id === f.stage_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></Field>
            <Field label="Industry" htmlFor="pr-ind"><NativeSelect id="pr-ind" value={f.industry_id} onChange={(e) => set({ industry_id: e.target.value })}><option value="">Not set</option>{industries.filter((i) => i.is_active || i.id === f.industry_id).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</NativeSelect></Field>
            <PersonSelect id="pr-mgr" label="Allocated manager" people={staff} value={f.manager_id} onChange={(v) => set({ manager_id: v })} disabled={!canPlan} />
            <Field label="Target fee (₦)" htmlFor="pr-fee"><Input id="pr-fee" type="number" min={0} step="0.01" value={f.target_fee} onChange={(e) => set({ target_fee: e.target.value })} /></Field>
          </div>
          <Field label="Mode of referral" htmlFor="pr-ref"><Input id="pr-ref" value={f.referral} onChange={(e) => set({ referral: e.target.value })} placeholder="For example existing client, tender, website" maxLength={200} /></Field>
          <Field label="Notes" htmlFor="pr-notes"><Textarea id="pr-notes" rows={3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          {p ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.is_closed} onChange={(e) => set({ is_closed: e.target.checked })} /> Closed: we are no longer pursuing this</label> : null}
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null} Save prospect</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
