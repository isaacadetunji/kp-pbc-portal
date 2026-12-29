import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { serverEnv } from "@/lib/env";
import { fmtDateTime, lagosToday } from "@/lib/dates";
import { getUnitContext, loadIndustries, loadUnitStaff } from "@/lib/planning-data";
import type { ReusableTeam } from "@/lib/planning";
import { AllocationTable, type AllocationRow } from "./allocation-table";

export const metadata: Metadata = { title: "Clients & allocation" };

type ClientRow = {
  id: string; name: string; industry: string | null; industry_id: string | null; is_pie: boolean; has_foreign_affiliate: boolean;
  affiliate_location: string | null; last_synced_at: string | null; source: string;
};

export default async function AllocationPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { supabase, unit, canPlan, canViewPlan, perms } = await getUnitContext();
  if (!unit || !canViewPlan) redirect("/dashboard");
  const thisYear = Number(lagosToday().slice(0, 4));
  const asked = Number((await searchParams).year);
  const year = asked >= 2000 && asked <= 2100 ? asked : thisYear;
  const [{ data: clients }, { data: allocations }, { data: engagements }, staff, industries, { data: teams }] = await Promise.all([
    supabase.from("clients").select("id, name, industry, industry_id, is_pie, has_foreign_affiliate, affiliate_location, last_synced_at, source").eq("is_active", true).order("name"),
    supabase.from("client_allocations").select("*").eq("unit_id", unit.id).eq("year", year),
    supabase.from("v_engagement_register").select("id, client_id, type_name").eq("unit_id", unit.id).eq("fy", year),
    loadUnitStaff(unit.id),
    loadIndustries(),
    supabase.from("teams").select("id, name, lead_id, member_ids, is_active").eq("unit_id", unit.id).eq("is_active", true).order("name"),
  ]);
  const byClient = new Map(((allocations as AllocationRow["allocation"][]) ?? []).map((a) => [a!.client_id, a]));
  const engs = (engagements ?? []) as { id: string; client_id: string; type_name: string }[];
  const industryName = new Map(industries.map((i) => [i.id, i.name]));
  const rows: AllocationRow[] = ((clients as ClientRow[]) ?? []).map((c) => ({
    id: c.id, name: c.name, manual: c.source === "manual", industry_id: c.industry_id,
    industry: (c.industry_id ? industryName.get(c.industry_id) : null) ?? c.industry ?? null,
    is_pie: c.is_pie, has_foreign_affiliate: c.has_foreign_affiliate, affiliate_location: c.affiliate_location,
    allocation: byClient.get(c.id) ?? null,
    engagements: engs.filter((e) => e.client_id === c.id).map((e) => ({ id: e.id, type: e.type_name })),
  }));
  const synced = ((clients as ClientRow[]) ?? []).map((c) => c.last_synced_at).filter(Boolean).sort().at(-1);
  return (
    <AllocationTable
      key={`${unit.id}-${year}`}
      rows={rows} year={year} thisYear={thisYear} unit={unit} staff={staff} industries={industries.filter((i) => i.is_active)}
      teams={(teams as ReusableTeam[]) ?? []} canPlan={canPlan} canSync={perms.manage_clients && serverEnv().clientDirectoryMode !== "off"} canCreate={perms.create_engagements}
      lastSync={synced ? fmtDateTime(synced) : null}
    />
  );
}
