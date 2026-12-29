"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Building2, FolderSync, Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { MatrixTable } from "@/components/dashboard/matrix-table";
import { mergeMatrix, type NotificationMatrix } from "@/lib/jobs";
import { NotificationSettingsFields } from "@/components/notification-settings-fields";
import { saveEngagementNotificationSettings } from "@/lib/actions/notification-settings";
import { changeEngagementClient, migrateEngagementStorage } from "@/lib/actions/engagements";
import { normaliseNotificationSettings } from "@/lib/checklist-constants";
import { createClient } from "@/lib/supabase/client";
import type { Client, Engagement, NotificationSettings } from "@/lib/types";
import { friendlyError } from "@/lib/utils";

type ClientOption = { id: string; name: string; external_id: string | null; source: string };

export function EngagementSettings({
  engagement, client, clients, canManage, isTeam = false, firmMaxMb,
}: {
  engagement: Engagement;
  client: Pick<Client, "id" | "name"> | null;
  clients: ClientOption[];
  canManage: boolean;
  /** Any team member may change the mapped client (DB-enforced, audit-logged). */
  isTeam?: boolean;
  firmMaxMb: number;
}) {
  const router = useRouter();
  const [start, setStart] = useState(engagement.period_start ?? "");
  const [end, setEnd] = useState(engagement.period_end);
  const [leadOnly, setLeadOnly] = useState(engagement.lead_only_acceptance);
  const [maxMb, setMaxMb] = useState(engagement.max_upload_mb ? String(engagement.max_upload_mb) : "");
  const [plannedStart, setPlannedStart] = useState(engagement.planned_start ?? "");
  const [docsDue, setDocsDue] = useState(engagement.documents_due ?? "");
  const [reportDue, setReportDue] = useState(engagement.report_due ?? "");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (docsDue && reportDue && reportDue < docsDue) return toast.error("The report due date can't be before the documents due date");
    setBusy(true);
    const { error } = await createClient()
      .from("engagements")
      .update({
        period_start: start || null,
        period_end: end,
        lead_only_acceptance: leadOnly,
        max_upload_mb: maxMb ? Math.max(1, Math.min(2048, Number(maxMb))) : null,
        planned_start: plannedStart || null,
        documents_due: docsDue || null,
        report_due: reportDue || null,
      })
      .eq("id", engagement.id);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success("Engagement settings saved");
    router.refresh();
  }

  const [clientId, setClientId] = useState(engagement.client_id);
  const currentClientName = clients.find((c) => c.id === clientId)?.name ?? client?.name ?? "Not set";
  const [moving, setMoving] = useState(false);

  /** Relocate stored files in resumable batches until the move is complete. */
  async function runMoveLoop(): Promise<boolean> {
    setMoving(true);
    const id = toast.loading("Moving files to the new client's folder…");
    try {
      for (let guard = 0; guard < 10000; guard++) {
        const res = await migrateEngagementStorage(engagement.id);
        if (!res.ok) {
          toast.error(res.error, { id });
          return false;
        }
        if (res.data.done) {
          toast.success("All files moved to the new client's folder", { id });
          router.refresh();
          return true;
        }
        toast.loading(`Moving files… (${res.data.remaining} left)`, { id });
      }
      toast.error("The file move did not finish; use Resume to continue.", { id });
      return false;
    } finally {
      setMoving(false);
    }
  }

  async function changeClient(newId: string) {
    if (!newId || newId === engagement.client_id) return;
    const target = clients.find((c) => c.id === newId);
    if (!confirm(`Move this engagement and all its files to ${target?.name ?? "this client"}? The files are relocated into the new client's folder automatically. This is recorded in the audit trail.`)) {
      setClientId(engagement.client_id);
      return;
    }
    const res = await changeEngagementClient(engagement.id, newId);
    if (!res.ok) {
      setClientId(engagement.client_id);
      return toast.error(res.error);
    }
    if (res.data.pending) {
      await runMoveLoop();
    } else {
      toast.success(`Client changed to ${target?.name ?? "the selected client"}`);
      router.refresh();
    }
  }

  // Resume an interrupted move automatically when the page loads with the flag set.
  const resumedRef = useRef(false);
  useEffect(() => {
    if (engagement.storage_move_pending && !resumedRef.current) {
      resumedRef.current = true;
      void runMoveLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engagement.storage_move_pending]);

  return (
    <div className="space-y-6">
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Engagement settings</CardTitle>
        <CardDescription>Code {engagement.code} · storage folder {engagement.storage_root}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="rounded-lg border p-3">
          <div className="flex items-center gap-2 text-sm font-medium"><Building2 className="size-4 text-muted-foreground" /> Client / entity</div>
          <p className="mt-0.5 text-xs text-muted-foreground">The client this engagement is mapped to. Switching it re-points reporting and moves all stored files into the new client&apos;s folder automatically. Any team member may change it; the change is audit-logged.</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select value={clientId} onValueChange={(v) => { setClientId(v); changeClient(v); }} disabled={!isTeam || moving}>
              <SelectTrigger className="flex-1" aria-label="Mapped client"><SelectValue placeholder={currentClientName} /></SelectTrigger>
              <SelectContent>
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}{c.source === "manual" ? " · (M) Manual" : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {engagement.storage_move_pending || moving ? (
            <div className="mt-2 flex items-center gap-2 rounded-md border border-review/25 bg-review-soft/60 px-3 py-2 text-xs text-review">
              {moving ? <Loader2 className="size-3.5 shrink-0 animate-spin" /> : <FolderSync className="size-3.5 shrink-0" />}
              <span className="flex-1">Finishing moving files to the new client&apos;s folder…</span>
              {!moving ? (
                <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => runMoveLoop()}>Resume</Button>
              ) : null}
            </div>
          ) : null}
          {!isTeam ? <p className="mt-1 text-xs text-muted-foreground">Only the engagement team can change the client.</p> : null}
        </div>
      </CardContent>
      <CardContent>
        <form onSubmit={save} className="space-y-5">
          <fieldset disabled={!canManage || busy} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="es-name">Engagement name</Label>
              <Input id="es-name" value={engagement.name} readOnly className="bg-muted/60" />
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3.5 shrink-0" aria-hidden /> <span>Locked. Rename, transfer or delete from <Link className="font-medium text-primary hover:underline" href="/dashboard/engagements">Engagements in the Dashboard</Link>, with admin approval.</span></p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="es-start">Period start</Label>
                <Input id="es-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="es-end">Period end</Label>
                <Input id="es-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} required />
              </div>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Planned dates</legend>
              <p className="text-xs text-muted-foreground">Shown on the engagement calendar for the team and the client.</p>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="es-planned">Planned start</Label>
                  <Input id="es-planned" type="date" value={plannedStart} onChange={(e) => setPlannedStart(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="es-docs">Documents due</Label>
                  <Input id="es-docs" type="date" value={docsDue} onChange={(e) => setDocsDue(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="es-report">Report due</Label>
                  <Input id="es-report" type="date" min={docsDue || undefined} value={reportDue} onChange={(e) => setReportDue(e.target.value)} />
                </div>
              </div>
            </fieldset>
            <label className="flex items-start justify-between gap-4 rounded-lg border p-3">
              <span>
                <span className="block text-sm font-medium">Only the partner, manager or team lead can accept items</span>
                <span className="block text-xs text-muted-foreground">When on, a team member can review and query but only the partner, the manager or the team lead can accept items or mark them N/A. When off, any team member can accept.</span>
              </span>
              <Switch checked={leadOnly} onCheckedChange={setLeadOnly} aria-label="Only the partner, manager or team lead can accept items" />
            </label>
            <div className="space-y-2">
              <Label htmlFor="es-max">Maximum upload size (MB)</Label>
              <Input id="es-max" type="number" min={1} max={2048} value={maxMb} onChange={(e) => setMaxMb(e.target.value)} placeholder={`Firm default: ${firmMaxMb} MB`} />
            </div>
            {canManage ? <Button type="submit">Save settings</Button> : <p className="text-sm text-muted-foreground">Only a partner, the team lead or a manager can change these settings.</p>}
          </fieldset>
        </form>
      </CardContent>
    </Card>
    <NotificationsCard engagementId={engagement.id} canManage={canManage} />
    </div>
  );
}

/** Notifications & reminders for this engagement (team only; editable by the lead / managers). */
function NotificationsCard({ engagementId, canManage }: { engagementId: string; canManage: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState<NotificationSettings | null>(null);
  const [matrix, setMatrix] = useState<NotificationMatrix | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const db = createClient();
    Promise.all([
      db.from("app_settings").select("value").eq("key", "notification_matrix").maybeSingle(),
      db.from("engagement_notification_settings").select("role_matrix").eq("engagement_id", engagementId).maybeSingle(),
    ]).then(([firm, own]) => { if (live) setMatrix(mergeMatrix(firm.data?.value, own.data?.role_matrix)); });
    db
      .from("engagement_notification_settings")
      .select("*")
      .eq("engagement_id", engagementId)
      .maybeSingle()
      .then(({ data }: { data: Partial<NotificationSettings> | null }) => {
        if (!live) return;
        setMissing(!data);
        setValue(normaliseNotificationSettings(data));
      });
    return () => {
      live = false;
    };
  }, [engagementId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!value) return;
    setBusy(true);
    const res = await saveEngagementNotificationSettings(engagementId, value);
    const { error } = res.ok && matrix
      ? await createClient().from("engagement_notification_settings").update({ role_matrix: matrix }).eq("engagement_id", engagementId)
      : { error: null };
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    if (error) return toast.error(friendlyError(error));
    setMissing(false);
    toast.success("Notification settings saved");
    router.refresh();
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Notifications &amp; reminders</CardTitle>
        <CardDescription>
          E-mails for this engagement. In-app notifications are always on. Times are Lagos time.
          {missing ? " Showing the firm defaults; save to keep them for this engagement." : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {value ? (
          <form onSubmit={save} className="space-y-5">
            <NotificationSettingsFields value={value} onChange={setValue} disabled={!canManage || busy} idPrefix="eng-ns" />
            {matrix ? <div className="space-y-2"><h3 className="text-sm font-semibold">Who in the team is notified</h3><MatrixTable value={matrix} onChange={setMatrix} disabled={!canManage || busy} idPrefix="eng-mx" /></div> : null}
            {canManage ? (
              <Button type="submit" disabled={busy}>Save notification settings</Button>
            ) : (
              <p className="text-sm text-muted-foreground">Only a partner, the team lead or a manager can change these settings.</p>
            )}
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
      </CardContent>
    </Card>
  );
}
