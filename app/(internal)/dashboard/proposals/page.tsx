import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUnitContext, loadIndustries, loadUnitStaff } from "@/lib/planning-data";
import { ProposalsBoard, type Proposal, type ProposalStage } from "./proposals-board";

export const metadata: Metadata = { title: "Proposals" };

export default async function ProposalsPage() {
  const { supabase, profile, unit, canPlan, canViewPlan, perms } = await getUnitContext();
  if (!unit) redirect("/dashboard");
  const [{ data: proposals }, { data: stages }, staff, industries] = await Promise.all([
    supabase.from("proposals").select("*").eq("unit_id", unit.id).order("serial_no"),
    supabase.from("proposal_stages").select("*").order("sort_order"),
    loadUnitStaff(unit.id),
    loadIndustries(),
  ]);
  if (!canViewPlan && !proposals?.length) redirect("/dashboard");
  return (
    <ProposalsBoard
      proposals={(proposals as Proposal[]) ?? []} stages={(stages as ProposalStage[]) ?? []} staff={staff} industries={industries}
      unit={unit} me={profile.id} canPlan={canPlan} canCreateEngagement={perms.create_engagements}
    />
  );
}
