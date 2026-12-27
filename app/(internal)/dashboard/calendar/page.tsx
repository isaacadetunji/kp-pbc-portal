import type { Metadata } from "next";
import { addDays, format, parseISO } from "date-fns";
import { lagosToday } from "@/lib/dates";
import { loadMyWork } from "@/lib/jobs-data";
import { getUnitContext } from "@/lib/planning-data";
import type { RegisterRow } from "@/lib/planning";
import type { EngagementEvent } from "@/lib/types";
import { FirmCalendar, type Upcoming } from "./firm-calendar";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const { supabase, profile, unit, canViewPlan } = await getUnitContext();
  const all = canViewPlan && (await searchParams).scope === "all";
  const today = lagosToday();
  const [{ data: rows }, { data: seats }, { data: events }, work] = await Promise.all([
    supabase.from("v_engagement_register").select("id, code, client_name, type_name, fy, status, planned_start, planned_end, report_due, on_hold, eqcr_id, lead_id").eq("unit_id", unit?.id ?? "").not("status", "in", "(completed,archived)").order("planned_start", { nullsFirst: false }),
    supabase.from("engagement_team").select("engagement_id").eq("user_id", profile.id),
    supabase.from("engagement_events").select("*").gte("starts_on", format(addDays(parseISO(today), -30), "yyyy-MM-dd")).order("starts_on").limit(1000),
    loadMyWork(),
  ]);
  const mine = new Set((seats ?? []).map((s) => s.engagement_id as string));
  const engagements = ((rows as unknown as RegisterRow[]) ?? []).filter((r) => all || mine.has(r.id) || r.eqcr_id === profile.id);
  const ids = new Map(engagements.map((e) => [e.id, e]));
  const evs = ((events as EngagementEvent[]) ?? []).filter((e) => ids.has(e.engagement_id));
  const upcoming: Upcoming[] = [
    ...evs.filter((e) => (e.ends_on ?? e.starts_on) >= today).map((e) => ({ id: e.id, date: e.starts_on, end: e.ends_on, title: e.title, client: ids.get(e.engagement_id)!.client_name, kind: e.kind, href: `/engagements/${e.engagement_id}?tab=calendar` })),
    ...work.reviews.filter((r) => r.due_at).map((r) => ({ id: `r-${r.activity.id}`, date: r.due_at!.slice(0, 10), end: null, title: `Review due: ${r.activity.code} ${r.activity.title}`, client: r.activity.engagements?.clients?.name ?? "", kind: "review" as const, href: `/dashboard/jobs/${r.activity.engagement_id}?activity=${r.activity.id}` })),
    ...engagements.filter((e) => e.report_due && e.report_due >= today).map((e) => ({ id: `d-${e.id}`, date: e.report_due!, end: null, title: "Report due", client: e.client_name, kind: "deadline" as const, href: `/engagements/${e.id}` })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <FirmCalendar today={today} canSeeAll={canViewPlan} all={all} upcoming={upcoming.slice(0, 40)}
      engagements={engagements.map((e) => ({ id: e.id, label: e.client_name, sub: `${e.type_name} FY${e.fy}${e.on_hold ? ", suspended" : ""}`, start: e.planned_start, end: e.planned_end ?? e.report_due, interim: /interim/i.test(e.type_name), hold: e.on_hold, onTeam: mine.has(e.id),
        marks: evs.filter((x) => x.engagement_id === e.id).map((x) => ({ date: x.starts_on, title: x.title })) }))} />
  );
}
