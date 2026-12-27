import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { lagosToday } from "@/lib/dates";
import { getUnitContext, loadUnitStaff } from "@/lib/planning-data";
import { StaffAndLeave, type LeaveRow } from "./staff-and-leave";

export const metadata: Metadata = { title: "Staff & leave" };

export default async function StaffPage() {
  const { supabase, profile, unit, units, canPlan, perms } = await getUnitContext();
  if (!unit) redirect("/dashboard");
  const today = lagosToday();
  const staff = await loadUnitStaff(unit.id);
  const ids = staff.map((s) => s.id);
  const [{ data: leave }, { data: memberships }] = await Promise.all([
    supabase.from("staff_leave").select("id, user_id, starts_on, ends_on").in("user_id", ids).gte("ends_on", today).order("starts_on"),
    supabase.from("profile_units").select("user_id, unit_id").in("user_id", ids),
  ]);
  const unitsOf: Record<string, string[]> = {};
  for (const m of (memberships ?? []) as { user_id: string; unit_id: string }[]) (unitsOf[m.user_id] ??= []).push(m.unit_id);
  return (
    <StaffAndLeave staff={staff} leave={(leave as LeaveRow[]) ?? []} unitsOf={unitsOf} units={units} unit={unit} me={profile.id} today={today}
      canEditStaff={canPlan || perms.manage_users} canEditAllLeave={canPlan} />
  );
}
