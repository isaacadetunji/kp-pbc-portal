"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Lock, MessageSquare, Plus, RotateCw, Search, X } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { CommentButton, type Comment } from "@/components/dashboard/engagement-comments";
import { EmptyState, NativeSelect } from "@/components/dashboard/fields";
import { EngagementStatusBadge } from "@/components/status-badge";
import { useStageLabels } from "@/components/stage-labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate, fromNow } from "@/lib/dates";
import { createClient } from "@/lib/supabase/client";
import { FEE_STATUS, FILE_STATUS, QC_STATUS, isAtRisk, shortName, type RegisterRow, type StaffPerson } from "@/lib/planning";
import { STAGE_KEYS, stageKey } from "@/lib/stages";
import { cn, friendlyError } from "@/lib/utils";
import { PlanSheet } from "./plan-sheet";

export interface TeamSeat { engagement_id: string; user_id: string; team_role: "partner" | "manager" | "lead"; profiles: { full_name: string } | null }
export interface ChangeRequest {
  id: string; engagement_id: string; kind: "rename" | "delete" | "transfer_partner" | "transfer_manager"; payload: { name?: string; user_id?: string };
  reason: string; requested_by: string; requested_at: string;
}
export const CHANGE_LABEL: Record<ChangeRequest["kind"], string> = {
  rename: "Rename", delete: "Delete", transfer_partner: "Transfer partner", transfer_manager: "Transfer manager",
};

export function EngagementRegister({
  rows, seats, staff, changes, comments, userId, today, unitName, canPlan, canCreate, showRequests,
}: {
  rows: RegisterRow[]; seats: TeamSeat[]; staff: StaffPerson[]; changes: ChangeRequest[]; comments: Comment[]; userId: string; today: string; unitName: string;
  canPlan: boolean; canCreate: boolean; showRequests: boolean;
}) {
  const router = useRouter();
  const labels = useStageLabels();
  const nowYear = Number(today.slice(0, 4));
  const nowHalf = Number(today.slice(5, 7)) <= 6 ? 1 : 2;
  const [period, setPeriod] = useState(`${nowYear}-${nowHalf}`);
  const [fy, setFy] = useState("");
  const [stage, setStage] = useState("");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const seat = useMemo(() => {
    const m = new Map<string, TeamSeat>();
    seats.forEach((s) => m.set(`${s.engagement_id}:${s.team_role}`, s));
    return m;
  }, [seats]);
  const notes = useMemo(() => Map.groupBy(comments, (c) => c.engagement_id), [comments]);
  const who = (id: string, role: TeamSeat["team_role"]) => seat.get(`${id}:${role}`)?.profiles?.full_name;
  const personName = (id?: string) => staff.find((s) => s.id === id)?.full_name ?? "someone";

  const periods = [...new Set([`${nowYear}-${nowHalf}`, ...rows.map((r) => `${r.work_year}-${r.work_half}`)])].sort().reverse();
  const shown = rows.filter((r) => {
    const n = q.trim().toLowerCase();
    const inPeriod = period === "all" ? true : period === "risk" ? isAtRisk(r, today) : `${r.work_year}-${r.work_half}` === period;
    const inStage = !stage || (stage === "hold" ? r.on_hold : stageKey(r.status) === stage);
    return inPeriod && inStage && (!fy || String(r.fy) === fy) && (!n || `${r.client_name} ${r.code} ${r.name} ${r.type_name}`.toLowerCase().includes(n));
  });
  const risk = rows.filter((r) => isAtRisk(r, today)).length;
  const open = rows.find((r) => r.id === openId) ?? null;

  async function decide(c: ChangeRequest, approve: boolean) {
    const { error } = await createClient().rpc("decide_engagement_change", { p_id: c.id, p_approve: approve });
    if (error) return toast.error(friendlyError(error));
    toast.success(approve ? `${CHANGE_LABEL[c.kind]} approved` : "Request declined");
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Engagements" description={`${unitName} unit. Engagements are created here and flow to the client workspace in Bridge.`}
        actions={canCreate ? <Button asChild><Link href="/engagements/new"><Plus /> Create engagement</Link></Button> : null} />

      {changes.length && (canPlan || showRequests) ? (
        <Card className="border-warning/30">
          <div className="border-b bg-warning-soft px-5 py-3 text-sm font-semibold text-warning">Waiting for approval ({changes.length})</div>
          <ul className="divide-y">
            {changes.map((c) => {
              const r = rows.find((x) => x.id === c.engagement_id)!;
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{CHANGE_LABEL[c.kind]}{c.payload.name ? ` to "${c.payload.name}"` : c.payload.user_id ? ` to ${personName(c.payload.user_id)}` : ""}: {r.client_name}, {r.code}</div>
                    <div className="text-xs text-muted-foreground">{personName(c.requested_by)}, {fromNow(c.requested_at)}. Reason: {c.reason}</div>
                  </div>
                  {canPlan ? <><Button size="sm" variant="ghost" onClick={() => decide(c, false)}><X /> Decline</Button><Button size="sm" variant={c.kind === "delete" ? "destructive" : "success"} onClick={() => decide(c, true)}><Check /> Approve {CHANGE_LABEL[c.kind].toLowerCase()}</Button></> : <Badge variant="warning">Pending</Badge>}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect className="w-auto" aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {periods.map((p) => <option key={p} value={p}>{p.slice(0, 4)} H{p.slice(5)}{p === `${nowYear}-${nowHalf}` ? " (current)" : ""}</option>)}
          <option value="risk">At risk ({risk})</option>
          <option value="all">All periods</option>
        </NativeSelect>
        <NativeSelect className="w-auto" aria-label="Financial year" value={fy} onChange={(e) => setFy(e.target.value)}>
          <option value="">Every financial year</option>
          {[...new Set(rows.map((r) => r.fy))].sort((a, b) => b - a).map((y) => <option key={y} value={y}>FY{y}</option>)}
        </NativeSelect>
        <NativeSelect className="w-auto" aria-label="Status" value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">Every status</option>
          {STAGE_KEYS.map((k) => <option key={k} value={k}>{labels[k]}</option>)}
          <option value="hold">Suspended</option>
        </NativeSelect>
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Client, code or type" aria-label="Search engagements" className="pl-9" />
        </div>
      </div>

      {shown.length === 0 ? <EmptyState>{rows.length ? "No engagements match these filters. Try another period." : "No engagements yet."}</EmptyState> : (
        <Card className="overflow-hidden">
          <Table cards className="[&_td]:px-2.5 [&_th]:px-2.5 [&_td:first-child]:pl-4 [&_th:first-child]:pl-4">
            <TableHeader><TableRow><TableHead>Client</TableHead><TableHead>Partner</TableHead><TableHead>Team lead</TableHead><TableHead>Status</TableHead><TableHead><span data-tip="Comments"><MessageSquare className="ml-1.5 size-4" aria-hidden /><span className="sr-only">Comments</span></span></TableHead><TableHead>Ends</TableHead><TableHead>Fee status</TableHead><TableHead>File status</TableHead><TableHead>QC status</TableHead><TableHead><span className="sr-only">Lock</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {shown.map((r) => {
                const late = isAtRisk(r, today);
                const end = r.planned_end ?? r.report_due;
                return (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => setOpenId(r.id)}>
                    <TableCell card="title" className="min-w-48">
                      <button className="text-left font-semibold hover:text-primary focus-visible:underline" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>{r.client_name}</button>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground"><span>{r.type_name} FY{r.fy}</span><span className="font-mono text-[11px]">{r.code}</span>
                        {r.rolled_over ? <span className="inline-flex items-center gap-1 font-medium text-info"><RotateCw className="size-3" /> Rolled over</span> : null}</div>
                    </TableCell>
                    <TableCell label="Partner" className="whitespace-nowrap">{who(r.id, "partner") ? shortName(who(r.id, "partner")!) : <span className="text-subtle-foreground">Open</span>}</TableCell>
                    <TableCell label="Team lead" className="whitespace-nowrap">{who(r.id, "lead") ? shortName(who(r.id, "lead")!) : <span className="text-subtle-foreground">Open</span>}</TableCell>
                    <TableCell label="Status">{r.on_hold ? <Badge dot variant="warning">Suspended</Badge> : <EngagementStatusBadge status={r.status} />}</TableCell>
                    <TableCell card="corner">{r.fee_status ? <CommentButton engagementId={r.id} title={`${r.client_name}, ${r.code}`} comments={notes.get(r.id) ?? []} userId={userId} readOnly={Boolean(r.locked_at)} /> : null}</TableCell>
                    <TableCell label="Ends" className={cn("whitespace-nowrap", late && "font-semibold text-danger")}>{end ? fmtDate(end, "d MMM yy") : <span className="text-subtle-foreground">Not set</span>}{late ? <span className="block text-xs font-medium">Past its date</span> : null}</TableCell>
                    <TableCell label={r.fee_status ? "Fee status" : undefined}>{r.fee_status ? <Badge dot variant={FEE_STATUS[r.fee_status].variant}>{FEE_STATUS[r.fee_status].label}</Badge> : null}</TableCell>
                    <TableCell label={r.file_status ? "File status" : undefined}>{r.file_status ? <Badge dot variant={FILE_STATUS[r.file_status].variant}>{FILE_STATUS[r.file_status].label}</Badge> : null}</TableCell>
                    <TableCell label={r.qc_status ? "QC status" : undefined}>{r.qc_status ? <Badge dot variant={QC_STATUS[r.qc_status].variant}>{QC_STATUS[r.qc_status].label}</Badge> : null}</TableCell>
                    <TableCell label={r.locked_at ? "Locked" : undefined}>{r.locked_at ? <span data-tip="Locked"><Lock className="size-4 text-muted-foreground" aria-label="Locked" /></span> : null}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">{shown.length} engagement{shown.length === 1 ? "" : "s"}</div>
        </Card>
      )}
      {open ? <PlanSheet key={open.id} row={open} staff={staff} partnerId={seat.get(`${open.id}:partner`)?.user_id ?? ""} managerId={seat.get(`${open.id}:manager`)?.user_id ?? ""}
        leadName={who(open.id, "lead") ?? "Not set"} pending={changes.filter((c) => c.engagement_id === open.id)} comments={notes.get(open.id) ?? []} userId={userId} canPlan={canPlan} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}
