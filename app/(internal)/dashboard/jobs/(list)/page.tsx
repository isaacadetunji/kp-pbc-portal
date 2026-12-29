import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/dashboard/fields";
import { MyActivities, ReviewsDue } from "@/components/dashboard/work-lists";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { fmtDate, lagosToday } from "@/lib/dates";
import { loadMyWork } from "@/lib/jobs-data";
import { getUnitContext } from "@/lib/planning-data";
import type { RegisterRow } from "@/lib/planning";

export const metadata: Metadata = { title: "Job allocation" };

export default async function JobsPage() {
  const { supabase, unit } = await getUnitContext();
  const [{ data: engs }, { data: acts }, work] = await Promise.all([
    supabase.from("v_engagement_register").select("id, code, client_name, type_name, fy, planned_start, planned_end, fee_status").eq("unit_id", unit?.id ?? "").not("status", "in", "(completed,archived)").order("planned_start", { nullsFirst: false }),
    supabase.from("job_activities").select("engagement_id, status").eq("is_active", true).limit(10000),
    loadMyWork(),
  ]);
  const by = new Map<string, { all: number; done: number; review: number }>();
  for (const a of (acts ?? []) as { engagement_id: string; status: string }[]) {
    const c = by.get(a.engagement_id) ?? { all: 0, done: 0, review: 0 };
    c.all++; if (a.status === "complete") c.done++; if (a.status === "in_review") c.review++;
    by.set(a.engagement_id, c);
  }
  /* fee_status is only readable by people who may see the plan, and so the job */
  const rows = ((engs as Pick<RegisterRow, "id" | "code" | "client_name" | "type_name" | "fy" | "planned_start" | "planned_end" | "fee_status">[]) ?? []).filter((r) => r.fee_status !== null);
  return (
    <div className="space-y-5">
      <PageHeader title="Job allocation" description="Who does what, on which days, and where each review stands." />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card><CardHeader className="border-b pb-4"><CardTitle>Reviews due to me ({work.reviews.length})</CardTitle></CardHeader><CardContent className="py-1"><ReviewsDue rows={work.reviews} limit={20} /></CardContent></Card>
        <Card><CardHeader className="border-b pb-4"><CardTitle>My activities ({work.owned.length})</CardTitle></CardHeader><CardContent className="py-1"><MyActivities rows={work.owned} today={lagosToday()} limit={20} /></CardContent></Card>
      </div>
      <h2 className="text-lg font-semibold">Engagements</h2>
      {rows.length === 0 ? <EmptyState>No open engagements are allocated to you.</EmptyState> : (
        <Card>
          <ul className="divide-y">
            {rows.map((r) => {
              const c = by.get(r.id) ?? { all: 0, done: 0, review: 0 };
              const pct = c.all ? Math.round((100 * c.done) / c.all) : 0;
              return (
                <li key={r.id}>
                  <Link href={`/dashboard/jobs/${r.id}`} className="grid gap-2 px-5 py-3.5 transition-colors hover:bg-accent/40 sm:grid-cols-[minmax(0,1fr)_13rem_12rem] sm:items-center sm:gap-6">
                    <span className="min-w-0"><span className="block truncate font-semibold">{r.client_name}</span><span className="text-xs text-muted-foreground">{r.type_name} FY{r.fy}, <span className="font-mono text-[11px]">{r.code}</span></span></span>
                    <span className="text-xs text-muted-foreground tabular">{r.planned_start ? `${fmtDate(r.planned_start, "d MMM")} to ${r.planned_end ? fmtDate(r.planned_end) : "open"}` : "No dates set"}</span>
                    <span className="space-y-1"><span className="flex justify-between text-xs text-muted-foreground"><span>{c.all ? `${c.done} of ${c.all} done` : "Nothing in scope yet"}</span><span>{c.review ? `${c.review} in review` : ""}</span></span><Progress value={pct} tone="auto" size="sm" label={`${r.client_name} activities done`} /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
