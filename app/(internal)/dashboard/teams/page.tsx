import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUnitContext, loadUnitStaff } from "@/lib/planning-data";
import type { ReusableTeam } from "@/lib/planning";
import { TeamsBoard } from "./teams-board";

export const metadata: Metadata = { title: "Teams" };

export default async function TeamsPage() {
  const { supabase, unit, canPlan } = await getUnitContext();
  if (!unit) redirect("/dashboard");
  const [{ data: teams }, staff] = await Promise.all([
    supabase.from("teams").select("id, name, lead_id, member_ids, is_active").eq("unit_id", unit.id).eq("is_active", true).order("name"),
    loadUnitStaff(unit.id),
  ]);
  return <TeamsBoard teams={(teams as ReusableTeam[]) ?? []} staff={staff} unit={unit} canPlan={canPlan} />;
}
