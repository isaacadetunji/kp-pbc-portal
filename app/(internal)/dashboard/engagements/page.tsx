import type { Metadata } from "next";
import { lagosToday } from "@/lib/dates";
import { getUnitContext, loadEngagementComments, loadUnitStaff } from "@/lib/planning-data";
import type { RegisterRow } from "@/lib/planning";
import { EngagementRegister, type ChangeRequest, type TeamSeat } from "./engagement-register";

export const metadata: Metadata = { title: "Engagements" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { supabase, profile, unit, canPlan, perms } = await getUnitContext();
  const { view } = await searchParams;
  if (!unit) return <p className="text-sm text-muted-foreground">You have not been added to a unit yet. Ask an admin to add you.</p>;
  const [{ data: rows }, staff, { data: changes }, { data: seats }, comments] = await Promise.all([
    supabase.from("v_engagement_register").select("*").eq("unit_id", unit.id).order("period_end", { ascending: false }).order("client_name").limit(2000),
    loadUnitStaff(unit.id),
    supabase.from("engagement_change_requests").select("id, engagement_id, kind, payload, reason, requested_by, requested_at").eq("status", "pending").order("requested_at"),
    supabase.from("engagement_team").select("engagement_id, user_id, team_role, profiles:user_id(full_name)").in("team_role", ["partner", "manager", "lead"]),
    loadEngagementComments(supabase),
  ]);
  const register = (rows as RegisterRow[]) ?? [];
  const known = new Set(register.map((r) => r.id));
  return (
    <EngagementRegister
      rows={register} staff={staff} seats={((seats ?? []) as unknown as TeamSeat[]).filter((s) => known.has(s.engagement_id))}
      changes={((changes as ChangeRequest[]) ?? []).filter((c) => known.has(c.engagement_id))}
      comments={comments} userId={profile.id}
      today={lagosToday()} unitName={unit.name} canPlan={canPlan} canCreate={perms.create_engagements} showRequests={view === "requests"}
    />
  );
}
