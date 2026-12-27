"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { History, Loader2, Paperclip } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/utils";

interface PriorItem { item_id: string; engagement_id: string; engagement_code: string; fy: number; code: string; title: string; folder: string; file_class: string; files: number; already_carried: boolean }

/** Bring files the client already gave us into this year's list, so nobody asks twice. */
export function RollForwardDialog({ engagementId, onClose, onDone }: { engagementId: string; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<PriorItem[] | null>(null);
  const [source, setSource] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const years = useMemo(() => [...new Map((rows ?? []).map((r) => [r.engagement_id, r])).values()], [rows]);
  const shown = (rows ?? []).filter((r) => r.engagement_id === source);
  const open = shown.filter((r) => !r.already_carried);
  /* Permanent file documents are the usual ones to bring over, so they start ticked. */
  const choose = (id: string, all: PriorItem[]) => {
    setSource(id);
    setPicked(new Set(all.filter((r) => r.engagement_id === id && r.file_class === "permanent" && !r.already_carried).map((r) => r.item_id)));
  };

  useEffect(() => {
    let live = true;
    void createClient().rpc("prior_year_items", { p_engagement_id: engagementId }).then(({ data, error }: { data: unknown; error: { message: string } | null }) => {
      if (!live) return;
      if (error) toast.error(friendlyError(error));
      const list = (data as PriorItem[]) ?? [];
      setRows(list);
      if (list[0]) choose(list[0].engagement_id, list);
    });
    return () => { live = false; };
  }, [engagementId]);

  async function save() {
    setBusy(true);
    const { data, error } = await createClient().rpc("carry_forward_items", { p_engagement_id: engagementId, p_item_ids: [...picked] });
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(`${data} request${data === 1 ? "" : "s"} filled from the prior year`);
    onDone();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Roll forward from the prior year</DialogTitle>
          <DialogDescription>Accepted documents are linked to this list and marked received, so the client is not asked again. The files are not copied.</DialogDescription>
        </DialogHeader>
        {!rows ? <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Looking for earlier files</p>
          : rows.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">There are no accepted documents from an earlier year for this client.</p> : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {years.map((y) => <Button key={y.engagement_id} size="sm" variant={source === y.engagement_id ? "default" : "outline"} aria-pressed={source === y.engagement_id} onClick={() => choose(y.engagement_id, rows)}><History /> FY{y.fy}, {y.engagement_code}</Button>)}
                <Button size="sm" variant="ghost" className="ml-auto" disabled={!open.length} onClick={() => setPicked(picked.size === open.length ? new Set() : new Set(open.map((r) => r.item_id)))}>{picked.size === open.length && open.length ? "Clear" : "Select all"}</Button>
              </div>
              <ul className="max-h-[50dvh] divide-y overflow-y-auto rounded-lg border">
                {shown.map((r) => (
                  <li key={r.item_id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/40">
                      <Checkbox checked={r.already_carried || picked.has(r.item_id)} disabled={r.already_carried} onCheckedChange={(v) => setPicked((s) => { const n = new Set(s); if (v === true) n.add(r.item_id); else n.delete(r.item_id); return n; })} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{r.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{r.code}, {r.folder}</span>
                      </span>
                      {r.already_carried ? <Badge variant="success">Done</Badge> : r.file_class === "permanent" ? <Badge variant="info">Permanent file</Badge> : null}
                      <span className="flex items-center gap-1 text-xs text-muted-foreground tabular"><Paperclip className="size-3.5" aria-hidden />{r.files}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={busy || !picked.size} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : null} Roll forward {picked.size || ""}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
