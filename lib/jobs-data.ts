import "server-only";
import { cache } from "react";
import { requireStaff } from "@/lib/auth";
import type { JobPhase, JobStatus, ReviewLevel } from "@/lib/jobs";

export interface WorkRow {
  id: string; engagement_id: string; code: string; title: string; phase: JobPhase; status: JobStatus; ends_on: string | null; owner_id: string | null;
  engagements: { code: string; deleted_at: string | null; locked_at: string | null; clients: { name: string } | null } | null;
}
export interface DueReview { activity: WorkRow; level: ReviewLevel; due_at: string | null }

/** What the signed-in person has to do: activities they own, and reviews sitting with them. */
export const loadMyWork = cache(async () => {
  const { supabase, profile } = await requireStaff();
  const cols = "id, engagement_id, code, title, phase, status, ends_on, owner_id, engagements(code, deleted_at, locked_at, clients(name))";
  const [{ data: owned }, { data: current }, { data: seats }, { data: eqcr }] = await Promise.all([
    supabase.from("job_activities").select(cols).eq("owner_id", profile.id).eq("is_active", true).in("status", ["not_started", "in_progress", "returned"]).order("ends_on", { nullsFirst: false }).limit(200),
    supabase.from("job_reviews").select(`level, due_at, activity:activity_id(${cols})`).eq("status", "current").order("due_at").limit(1000),
    supabase.from("engagement_team").select("engagement_id, team_role").eq("user_id", profile.id),
    supabase.from("engagement_plans").select("engagement_id").eq("eqcr_id", profile.id),
  ]);
  const mine = new Set([...(seats ?? []).map((s) => `${s.engagement_id}:${s.team_role}`), ...(eqcr ?? []).map((e) => `${e.engagement_id}:eqcr`)]);
  const live = (a: WorkRow | null) => Boolean(a?.engagements && !a.engagements.deleted_at && !a.engagements.locked_at);
  return {
    owned: ((owned as unknown as WorkRow[]) ?? []).filter(live),
    reviews: ((current as unknown as DueReview[]) ?? []).filter((r) => live(r.activity) && mine.has(`${r.activity.engagement_id}:${r.level}`)),
  };
});
