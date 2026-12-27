"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ChevronDown, ChevronRight, MessageSquare, Paperclip, ScanLine, Search, ShieldAlert, Upload, UserCheck, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CriticalBadge, ItemStatusBadge } from "@/components/status-badge";
import { ItemDetailSheet } from "@/components/items/item-detail-sheet";
import { AssigneeAvatars, LockBadge } from "@/components/items/assignees";
import { daysOverdue, fmtDate, fmtRequested, isOverdue, requestedDate } from "@/lib/dates";
import type { EngagementProgress, EngagementStatus, Folder, ItemAssignee, Person, RequestItem } from "@/lib/types";
import { progressTextClass } from "@/lib/progress";
import { cn, pct } from "@/lib/utils";

type View = "todo" | "submitted" | "queried" | "complete" | "all";
// Waived items are no longer needed, so they never count as outstanding.
const done = (i: RequestItem) => i.is_waived || i.status === "accepted" || i.status === "not_applicable";
// Outstanding = still to provide (requested only); Queried = action needed, shown
// as its own tab so queried items are not double-counted under Outstanding.
const VIEWS: { key: View; label: string; match: (i: RequestItem) => boolean }[] = [
  { key: "todo", label: "Outstanding", match: (i) => !i.is_waived && i.status === "requested" },
  { key: "submitted", label: "Submitted", match: (i) => !done(i) && (i.status === "submitted" || i.status === "under_review") },
  { key: "queried", label: "Queried", match: (i) => !i.is_waived && i.status === "queried" },
  { key: "complete", label: "Complete", match: done },
  { key: "all", label: "All", match: () => true },
];

const ALL_FOLDERS = "__all";
type Sort = "due" | "requested" | "status";
const SORTS: { key: Sort; label: string }[] = [
  { key: "due", label: "Due date" },
  { key: "requested", label: "Request date" },
  { key: "status", label: "Status" },
];
// Order used when sorting by status (most-actionable first).
const STATUS_RANK: Record<RequestItem["status"], number> = {
  queried: 0, requested: 1, submitted: 2, under_review: 3, accepted: 4, not_applicable: 5,
};

export function PortalRequestList({
  engagementId, engagementStatus, items, folders, team, clientUsers = [], assignees = {}, progress, fileCounts, commentCounts, userId, upload, priorYears = {},
}: {
  engagementId: string;
  engagementStatus: EngagementStatus;
  items: RequestItem[];
  folders: Folder[];
  team: Person[];
  /** Client users with access (for "Assigned to" on unlocked requests) */
  clientUsers?: Person[];
  assignees?: Record<string, ItemAssignee[]>;
  progress: EngagementProgress | null;
  fileCounts: Record<string, number>;
  commentCounts: Record<string, number>;
  userId: string;
  upload: { allowedExtensions: string[]; maxFileMb: number };
  /** Items filled with files rolled forward, and the year they came from */
  priorYears?: Record<string, number>;
}) {
  const canSubmit = !["completed", "archived", "declined"].includes(engagementStatus);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const todoCount = items.filter(VIEWS[0]!.match).length; // Outstanding (requested)
  const queriedCount = items.filter(VIEWS[2]!.match).length;
  const actionNeeded = todoCount + queriedCount; // everything still needing the client
  const [view, setView] = useState<View>(todoCount > 0 ? "todo" : queriedCount > 0 ? "queried" : "all");
  const [q, setQ] = useState("");
  const [folderFilter, setFolderFilter] = useState<string>(ALL_FOLDERS);
  const [sort, setSort] = useState<Sort>("due");
  const [mineOnly, setMineOnly] = useState(false);
  const people = useMemo(() => new Map<string, Person>([...team, ...clientUsers].map((p) => [p.id, p])), [team, clientUsers]);
  const isMine = (i: RequestItem) => (assignees[i.id] ?? []).some((a) => a.user_id === userId);
  const mineCount = items.filter(isMine).length;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(params.get("item"));
  const [start, setStart] = useState<"files" | "scan" | "comments">("files");

  useEffect(() => setOpenId(params.get("item")), [params]);

  function openItem(id: string | null, first: typeof start = "files") {
    setStart(first);
    const next = new URLSearchParams(params.toString());
    if (id) next.set("item", id);
    else next.delete("item");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    setOpenId(id);
  }

  const match = VIEWS.find((v) => v.key === view)!.match;
  const sortItems = (rows: RequestItem[]) => {
    const cmp = (a: RequestItem, b: RequestItem) => {
      if (sort === "status") return STATUS_RANK[a.status] - STATUS_RANK[b.status];
      const key = sort === "due" ? (i: RequestItem) => i.due_date : (i: RequestItem) => requestedDate(i);
      const av = key(a);
      const bv = key(b);
      if (!av && !bv) return 0;
      if (!av) return 1; // missing dates sort last
      if (!bv) return -1;
      return av.localeCompare(bv); // ascending: soonest due / oldest request first
    };
    return [...rows].sort((a, b) => cmp(a, b) || a.sort_order - b.sort_order || a.code.localeCompare(b.code));
  };
  const filtersActive = q.trim() !== "" || folderFilter !== ALL_FOLDERS || sort !== "due" || mineOnly;
  const groups = useMemo(() => {
    const n = q.trim().toLowerCase();
    return folders
      .filter((f) => folderFilter === ALL_FOLDERS || f.id === folderFilter)
      .map((f) => ({
        folder: f,
        items: sortItems(items.filter((i) => i.folder_id === f.id && match(i) && (!mineOnly || isMine(i)) && (!n || `${i.code} ${i.title}`.toLowerCase().includes(n)))),
        all: items.filter((i) => i.folder_id === f.id),
      }))
      .filter((g) => g.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folders, items, match, q, folderFilter, sort, mineOnly, assignees, userId]);

  const open = items.find((i) => i.id === openId) ?? null;
  const critical = items.filter((i) => i.is_critical && !i.is_waived && (i.status === "requested" || i.status === "queried"));

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid gap-4 rounded-xl border bg-card p-5 shadow-sm sm:grid-cols-3 sm:gap-6">
        <div className="space-y-2 sm:col-span-2">
          <div className="flex items-baseline justify-between">
            <span className="eyebrow">Overall progress</span>
            <span className={cn("font-display text-[28px] leading-8 font-bold tabular", progressTextClass(progress?.pct_provided ?? 0))}>{pct(progress?.pct_provided ?? 0)}</span>
          </div>
          <Progress value={progress?.pct_provided ?? 0} tone="auto" size="lg" label="Overall progress" />
          <div className="text-xs text-muted-foreground">
            {progress?.accepted_items ?? 0} of {progress?.applicable_items ?? 0} items complete · {progress?.submitted_items ?? 0} submitted
          </div>
        </div>
        <div className={cn("flex flex-col justify-center rounded-xl border px-4 py-3", progress?.overdue_items ? "border-danger/15 bg-danger-soft/60" : "bg-muted/50")}>
          <div className="text-xs font-medium text-muted-foreground">Still needed from you</div>
          <div className="font-display text-[28px] leading-9 font-bold tabular">{actionNeeded}</div>
          <div className="flex flex-wrap gap-x-2 text-xs">
            {queriedCount ? <span className="font-semibold text-warning">{queriedCount} queried</span> : null}
            {progress?.overdue_items ? <span className="font-semibold text-danger">{progress.overdue_items} overdue</span> : null}
          </div>
        </div>
      </div>

      {critical.length ? (
        <div className="overflow-hidden rounded-xl border border-danger/20 bg-card shadow-sm">
          <div className="flex items-start gap-3 border-b border-danger/15 bg-danger-soft px-4 py-3">
            <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-card text-danger shadow-xs"><ShieldAlert className="size-4" /></span>
            <div>
              <div className="text-sm font-semibold text-danger">Critical ({critical.length})</div>
              <p className="text-xs text-danger/90">We need these before the engagement can start. Please provide them as soon as possible.</p>
            </div>
          </div>
          <ul className="divide-y">
            {critical.map((i) => (
              <li key={i.id}>
                <button onClick={() => openItem(i.id)} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm font-medium transition-colors hover:bg-danger-soft/40 hover:text-danger">
                  <span className="size-1.5 shrink-0 rounded-full bg-danger-bar" aria-hidden />
                  <span className="min-w-0 flex-1">{i.title}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex gap-1 overflow-x-auto rounded-lg border bg-muted/70 p-[3px]" role="tablist" aria-label="Filter requests by status">
          {VIEWS.map((v) => {
            const count = items.filter(v.match).length;
            return (
              <button
                key={v.key}
                role="tab"
                aria-selected={view === v.key}
                onClick={() => setView(v.key)}
                className={cn("rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors", view === v.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
              >
                {v.label} <span className={cn("ml-0.5 rounded-full px-1.5 text-xs leading-[18px] tabular", view === v.key ? "bg-accent text-accent-foreground" : "bg-card/70")}>{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-[1_1_14rem]">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search code or title" className="pl-9" aria-label="Search requests" />
          </div>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Select value={folderFilter} onValueChange={setFolderFilter}>
              <SelectTrigger className="sm:w-44" aria-label="Filter by section"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_FOLDERS}>All sections</SelectItem>
                {folders.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
              <SelectTrigger className="sm:w-40" aria-label="Sort requests"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SORTS.map((s) => <SelectItem key={s.key} value={s.key}>Sort: {s.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            variant={mineOnly ? "default" : "outline"}
            className="h-9"
            aria-pressed={mineOnly}
            onClick={() => setMineOnly((v) => !v)}
          >
            <UserCheck /> Assigned to me <span className="text-xs tabular opacity-70">{mineCount}</span>
          </Button>
          {filtersActive ? (
            <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => { setQ(""); setFolderFilter(ALL_FOLDERS); setSort("due"); setMineOnly(false); }}>
              <X /> Clear
            </Button>
          ) : null}
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-strong bg-card p-10 text-center text-sm text-muted-foreground">
          {mineOnly ? "Nothing here is assigned to you." : view === "todo" ? "Nothing outstanding. Thank you!" : "No items here."}
        </div>
      ) : null}

      {groups.map(({ folder, items: rows, all }) => {
        const isCollapsed = collapsed.has(folder.id);
        const counted = all.filter((i) => i.status !== "not_applicable" && !i.is_waived);
        const complete = counted.filter((i) => i.status === "accepted").length;
        return (
          <section key={folder.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
            <button
              className="flex w-full items-center gap-3 border-b bg-muted/50 px-4 py-3 text-left transition-colors hover:bg-muted"
              onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(folder.id)) n.delete(folder.id); else n.add(folder.id); return n; })}
              aria-expanded={!isCollapsed}
            >
              {isCollapsed ? <ChevronRight className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
              <span className="flex-1 font-display text-sm font-semibold">{folder.name}</span>
              <span className="rounded-full border bg-card px-2 text-xs leading-5 font-medium text-muted-foreground tabular">{complete}/{counted.length} complete</span>
            </button>
            {!isCollapsed ? (
              <ul className="divide-y">
                {rows.map((i) => {
                  const overdue = isOverdue(i.due_date, i.status, i.is_waived);
                  return (
                    <li key={i.id} className="group flex items-start gap-1 pr-2 transition-colors hover:bg-accent/40 sm:items-center sm:pr-3">
                      <button onClick={() => openItem(i.id)} className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5 text-left">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {i.is_locked ? <LockBadge /> : null}
                            <span className="text-sm font-semibold text-foreground group-hover:text-primary">{i.title}</span>
                            {i.is_critical && !i.is_waived ? <CriticalBadge audience="client" /> : null}
                          </div>
                          {i.guidance ? <p className="line-clamp-2 text-xs text-muted-foreground">{i.guidance}</p> : null}
                          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                            {i.is_waived && i.status !== "accepted" ? <Badge variant="muted">No longer needed</Badge> : <ItemStatusBadge status={i.status} audience="client" />}
                            {i.due_date ? (
                              <span className="flex items-center gap-1 tabular">
                                <CalendarDays className="size-3 text-muted-foreground" />
                                <span>
                                  <span className="text-muted-foreground">Due date </span>
                                  <span className="text-foreground">{fmtDate(i.due_date, "d MMM yyyy")}</span>
                                  {overdue ? (
                                    <span className="text-destructive"> ({daysOverdue(i.due_date)} day{daysOverdue(i.due_date) === 1 ? "" : "s"} overdue)</span>
                                  ) : null}
                                </span>
                              </span>
                            ) : null}
                            {fmtRequested(i) ? <span className="tabular text-subtle-foreground">{fmtRequested(i)}</span> : null}
                            {i.last_submitted_at ? <span className="tabular text-subtle-foreground">Submitted {fmtDate(i.last_submitted_at, "d MMM")}</span> : null}
                            {i.accepted_at ? <span className="tabular text-subtle-foreground">Received {fmtDate(i.accepted_at, "d MMM")}</span> : null}
                            {priorYears[i.id] ? <Badge variant="info">From FY{priorYears[i.id]}</Badge> : null}
                            {fileCounts[i.id] ? <span className="flex items-center gap-1"><Paperclip className="size-3" />{fileCounts[i.id]}</span> : null}
                            {assignees[i.id]?.length ? <AssigneeAvatars assignees={assignees[i.id]} people={people} /> : null}
                          </div>
                        </div>
                      </button>
                      <div className="flex shrink-0 flex-col pt-2 sm:flex-row sm:pt-0">
                        {canSubmit && !i.is_waived && ["requested", "queried", "submitted"].includes(i.status) ? (
                          <>
                            <Button size="icon" variant="ghost" className="text-primary" onClick={() => openItem(i.id)} title="Submit files" aria-label={`Submit files for ${i.title}`}><Upload /></Button>
                            {upload.allowedExtensions.includes("pdf") ? <Button size="icon" variant="ghost" className="text-primary" onClick={() => openItem(i.id, "scan")} title="Scan with camera" aria-label={`Scan for ${i.title}`}><ScanLine /></Button> : null}
                          </>
                        ) : null}
                        <Button size="icon" variant="ghost" className="relative" onClick={() => openItem(i.id, "comments")} title={commentCounts[i.id] ? `Comments (${commentCounts[i.id]})` : "Comments"} aria-label={`Comments on ${i.title}`}>
                          <MessageSquare />{commentCounts[i.id] ? <span aria-hidden className="absolute top-0.5 right-0 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-4 font-bold text-primary-foreground">{commentCounts[i.id]}</span> : null}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        );
      })}

      <ItemDetailSheet
        item={open}
        open={Boolean(open)}
        onOpenChange={(o) => !o && openItem(null)}
        audience="client"
        start={start}
        userId={userId}
        engagementStatus={engagementStatus}
        perms={{ canManage: false, canAccept: false, isLead: false }}
        team={team}
        clientUsers={clientUsers}
        folders={folders}
        upload={upload}
        onChanged={() => router.refresh()}
      />
    </div>
  );
}
