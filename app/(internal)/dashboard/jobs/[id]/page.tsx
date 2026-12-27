import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { lagosToday } from "@/lib/dates";
import type { JobActivity, JobReview, ReviewLevel } from "@/lib/jobs";
import type { RegisterRow } from "@/lib/planning";
import { JobBoard, type JobPerson } from "./job-board";

export const metadata: Metadata = { title: "Job allocation" };

export default async function JobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ activity?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireStaff();
  const [{ data: canView }, { data: eng }] = await Promise.all([
    supabase.rpc("can_view_jobs", { p_engagement_id: id }),
    supabase.from("v_engagement_register").select("*").eq("id", id).maybeSingle<RegisterRow>(),
  ]);
  if (!canView || !eng) notFound();
  const [{ data: canPlan }, { data: activities }, { data: reviews }, { data: team }, { data: eqcr }] = await Promise.all([
    supabase.rpc("can_plan_jobs", { p_engagement_id: id }),
    supabase.from("job_activities").select("*").eq("engagement_id", id).order("sort_order").order("code"),
    supabase.from("job_reviews").select("*").eq("engagement_id", id).order("position"),
    supabase.from("engagement_team").select("user_id, team_role, profiles:user_id(full_name, email)").eq("engagement_id", id),
    eng.eqcr_id ? supabase.from("profiles").select("id, full_name, email").eq("id", eng.eqcr_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const people: JobPerson[] = ((team ?? []) as unknown as { user_id: string; team_role: "partner" | "manager" | "lead" | "member"; profiles: { full_name: string; email: string } | null }[])
    .map((t) => ({ id: t.user_id, name: t.profiles?.full_name || t.profiles?.email || "Staff", role: t.team_role }));
  const holders: Partial<Record<ReviewLevel, { id: string; name: string }>> = {};
  for (const p of people) if (p.role !== "member") holders[p.role] = p;
  if (eqcr) holders.eqcr = { id: eqcr.id, name: eqcr.full_name || eqcr.email };
  return (
    <JobBoard engagement={eng} activities={(activities as JobActivity[]) ?? []} reviews={(reviews as JobReview[]) ?? []} people={people} holders={holders}
      me={profile.id} canPlan={Boolean(canPlan)} today={lagosToday()} openActivity={(await searchParams).activity ?? null} />
  );
}
