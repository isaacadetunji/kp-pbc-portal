"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ClipboardList, Loader2, Pencil, Plus, Settings2, Trash2, Upload } from "lucide-react";
import { EmptyState, Field, NativeSelect } from "@/components/dashboard/fields";
import { CriticalBadge, PriorityBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { importTemplateItems, type ImportReport } from "@/lib/actions/checklist";
import { PRIORITY_LABEL, PRIORITY_VALUES } from "@/lib/checklist-constants";
import type { ChecklistTemplate, ChecklistTemplateItem, Industry } from "@/lib/planning";
import { createClient } from "@/lib/supabase/client";
import type { EngagementType } from "@/lib/types";
import { cn, friendlyError } from "@/lib/utils";

type ItemDraft = Omit<ChecklistTemplateItem, "id"> & { id?: string };
type Details = { id?: string; name: string; industry_id: string; is_active: boolean; from: string };

export function LibraryAdmin({ unitId, templates, industries, types, folders, openId }: {
  unitId: string; templates: ChecklistTemplate[]; industries: Industry[]; types: EngagementType[]; folders: string[]; openId?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const upload = useRef<HTMLInputElement>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const open = templates.find((t) => t.id === openId) ?? templates.find((t) => t.is_active) ?? templates[0];
  const industry = (id: string | null) => industries.find((i) => i.id === id)?.name ?? "Every industry";
  const groups = useMemo(() => [...new Set((open?.items ?? []).map((i) => i.folder))].map((f) => ({ folder: f, items: open!.items.filter((i) => i.folder === f) })), [open]);
  const folderNames = [...new Set([...(open?.items ?? []).map((i) => i.folder), ...folders])];

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!details) return;
    setBusy(true);
    const supabase = createClient(), row = { name: details.name.trim(), industry_id: details.industry_id || null, is_active: details.is_active };
    const res = details.id
      ? await supabase.from("checklist_templates").update(row).eq("id", details.id).select("id").single()
      : await supabase.from("checklist_templates").insert({ ...row, unit_id: unitId }).select("id").single();
    if (res.error) { setBusy(false); return toast.error(/duplicate/i.test(res.error.message) ? "A checklist with that name already exists" : friendlyError(res.error)); }
    if (!details.id && details.from) {
      const { error } = await supabase.rpc("copy_master_to_template", { p_template_id: res.data.id, p_engagement_type_id: details.from });
      if (error) toast.error(friendlyError(error));
    }
    setBusy(false);
    setDetails(null);
    toast.success(details.id ? "Checklist updated" : "Checklist created");
    router.push(`${pathname}?id=${res.data.id}`);
    router.refresh();
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !open) return;
    setBusy(true);
    const { id, ...rest } = draft;
    const row = { ...rest, code: rest.code.trim().toUpperCase(), title: rest.title.trim(), description: rest.description?.trim() || null, folder: rest.folder.trim() };
    const table = createClient().from("checklist_template_items");
    const { error } = id ? await table.update(row).eq("id", id) : await table.insert({ ...row, template_id: open.id });
    setBusy(false);
    if (error) return toast.error(/duplicate/i.test(error.message) ? "That code is already in this checklist" : friendlyError(error));
    setDraft(null);
    router.refresh();
  }

  async function removeItem(i: ChecklistTemplateItem) {
    if (!confirm(`Remove "${i.title}" from this checklist? Engagements already created keep it.`)) return;
    const { error } = await createClient().from("checklist_template_items").delete().eq("id", i.id);
    if (error) return toast.error(friendlyError(error));
    toast.success("Request removed");
    router.refresh();
  }

  async function onFile(file: File | undefined) {
    if (!file || !open) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("template_id", open.id);
    setBusy(true);
    const res = await importTemplateItems(fd);
    setBusy(false);
    if (!res.ok) return toast.error(res.error);
    setReport(res.data);
    router.refresh();
  }

  const newItem = (): ItemDraft => ({ code: "", title: "", description: "", folder: groups.at(-1)?.folder ?? "", is_critical: false, priority: "normal", file_class: "current", sort_order: Math.max(0, ...(open?.items ?? []).map((i) => i.sort_order)) + 10 });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/admin/checklist" className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-primary"><ArrowLeft className="size-4" aria-hidden /> Master checklist</Link>
        <Button onClick={() => setDetails({ name: "", industry_id: "", is_active: true, from: types[0]?.id ?? "" })}><Plus /> New checklist</Button>
      </div>

      {!open ? <EmptyState>No checklists yet. Create one for an industry this unit serves, starting from the master checklist or a blank list.</EmptyState> : (
        <div className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <nav className="overflow-hidden rounded-xl border bg-card" aria-label="Checklists">
            <ul className="divide-y">
              {templates.map((t) => (
                <li key={t.id}>
                  <Link href={`${pathname}?id=${t.id}`} aria-current={t.id === open.id ? "page" : undefined} className={cn("flex items-center gap-3 px-3 py-2.5 hover:bg-muted/40", t.id === open.id && "bg-accent", !t.is_active && "opacity-60")}>
                    <ClipboardList className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{t.name}</span><span className="block truncate text-xs text-muted-foreground">{industry(t.industry_id)}</span></span>
                    <span className="text-xs text-muted-foreground tabular">{t.items.length}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <section className="min-w-0 overflow-hidden rounded-xl border bg-card" aria-label={open.name}>
            <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">{open.name}{open.is_active ? null : <Badge variant="muted">Inactive</Badge>}</h2>
                <p className="text-xs text-muted-foreground">{industry(open.industry_id)}, {open.items.length} request{open.items.length === 1 ? "" : "s"}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setDetails({ id: open.id, name: open.name, industry_id: open.industry_id ?? "", is_active: open.is_active, from: "" })}><Settings2 /> Details</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => upload.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload Excel</Button>
              <input ref={upload} type="file" accept=".xlsx,.csv" className="hidden" aria-label="Checklist file" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
              <Button size="sm" onClick={() => setDraft(newItem())}><Plus /> Add request</Button>
            </header>
            {groups.length === 0 ? <p className="p-10 text-center text-sm text-muted-foreground">Nothing here yet. Add requests one by one, or upload an Excel file with the columns code, title, description, folder, critical and priority.</p> : groups.map((g) => (
              <div key={g.folder}>
                <h3 className="border-b bg-muted/50 px-4 py-1.5 text-xs font-semibold">{g.folder}</h3>
                <ul className="divide-y border-b">
                  {g.items.map((i) => (
                    <li key={i.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="w-16 shrink-0 pt-0.5 font-mono text-xs text-muted-foreground">{i.code}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{i.title}{i.is_critical ? <CriticalBadge /> : null}{i.priority !== "normal" ? <PriorityBadge priority={i.priority} /> : null}{i.file_class === "permanent" ? <Badge variant="info">Permanent file</Badge> : null}</span>
                        {i.description ? <span className="line-clamp-2 text-xs text-muted-foreground">{i.description}</span> : null}
                      </span>
                      <Button size="icon-sm" variant="ghost" onClick={() => setDraft({ ...i })} aria-label={`Edit ${i.code}`}><Pencil /></Button>
                      <Button size="icon-sm" variant="ghost" onClick={() => removeItem(i)} aria-label={`Remove ${i.code}`}><Trash2 /></Button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </div>
      )}

      <Dialog open={Boolean(details)} onOpenChange={(o) => !o && setDetails(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{details?.id ? "Checklist details" : "New checklist"}</DialogTitle><DialogDescription>It is offered on new engagements for clients in this industry.</DialogDescription></DialogHeader>
          {details ? (
            <form onSubmit={saveDetails} className="space-y-4">
              <Field label="Name" htmlFor="t-name"><Input id="t-name" autoFocus required minLength={2} maxLength={120} value={details.name} onChange={(e) => setDetails({ ...details, name: e.target.value })} placeholder="For example Manufacturing audit" /></Field>
              <Field label="Industry" htmlFor="t-ind"><NativeSelect id="t-ind" value={details.industry_id} onChange={(e) => setDetails({ ...details, industry_id: e.target.value })}><option value="">Every industry</option>{industries.filter((i) => i.is_active || i.id === details.industry_id).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</NativeSelect></Field>
              {details.id ? <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm font-medium">Offer on new engagements<Switch checked={details.is_active} onCheckedChange={(v) => setDetails({ ...details, is_active: v })} /></label>
                : <Field label="Start from" htmlFor="t-from" hint="You can change every request afterwards."><NativeSelect id="t-from" value={details.from} onChange={(e) => setDetails({ ...details, from: e.target.value })}>{types.map((t) => <option key={t.id} value={t.id}>Master checklist: {t.name}</option>)}<option value="">Blank list</option></NativeSelect></Field>}
              <DialogFooter><Button type="button" variant="ghost" onClick={() => setDetails(null)}>Cancel</Button><Button type="submit" disabled={busy}>{details.id ? "Save" : "Create checklist"}</Button></DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(draft)} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>{draft?.id ? `Edit ${draft.code}` : "Add a request"}</DialogTitle><DialogDescription>Changes apply to new engagements only.</DialogDescription></DialogHeader>
          {draft ? (
            <form onSubmit={saveItem} className="grid gap-4 sm:grid-cols-2">
              <Field label="Code" htmlFor="i-code"><Input id="i-code" required pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{1,30}" value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value })} placeholder="For example INV-01" /></Field>
              <Field label="Folder" htmlFor="i-folder"><Input id="i-folder" required maxLength={100} list="i-folders" value={draft.folder} onChange={(e) => setDraft({ ...draft, folder: e.target.value })} /><datalist id="i-folders">{folderNames.map((f) => <option key={f} value={f} />)}</datalist></Field>
              <Field label="Title" htmlFor="i-title" className="sm:col-span-2"><Input id="i-title" required minLength={2} maxLength={300} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
              <Field label="Description" htmlFor="i-desc" hint="Shown to the client with the request." className="sm:col-span-2"><Textarea id="i-desc" rows={3} value={draft.description ?? ""} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
              <Field label="Priority" htmlFor="i-pri"><NativeSelect id="i-pri" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as ItemDraft["priority"] })}>{PRIORITY_VALUES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</NativeSelect></Field>
              <Field label="File" htmlFor="i-class"><NativeSelect id="i-class" value={draft.file_class} onChange={(e) => setDraft({ ...draft, file_class: e.target.value as ItemDraft["file_class"] })}><option value="current">Current year</option><option value="permanent">Permanent file</option></NativeSelect></Field>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm font-medium sm:col-span-2">Critical, needed before work starts<Switch checked={draft.is_critical} onCheckedChange={(v) => setDraft({ ...draft, is_critical: v })} /></label>
              <DialogFooter className="sm:col-span-2"><Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(report)} onOpenChange={(o) => !o && setReport(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Upload complete</DialogTitle><DialogDescription>{report?.inserted} added, {report?.updated} updated, {report?.skipped.length} skipped</DialogDescription></DialogHeader>
          {report?.skipped.length ? <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">{report.skipped.map((s) => <li key={`${s.row}-${s.code}`}>Row {s.row} {s.code}: {s.reason}</li>)}</ul> : null}
          <DialogFooter><Button onClick={() => setReport(null)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
