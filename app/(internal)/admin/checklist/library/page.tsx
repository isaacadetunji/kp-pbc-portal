import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UnitSwitcher } from "@/components/dashboard/unit-switcher";
import { PageHeader } from "@/components/page-header";
import { getUnitContext, loadIndustries, loadTemplates } from "@/lib/planning-data";
import type { EngagementType } from "@/lib/types";
import { LibraryAdmin } from "./library-admin";

export const metadata: Metadata = { title: "Checklist library" };

export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const [{ supabase, unit, units }, { id }] = await Promise.all([getUnitContext(), searchParams]);
  const { data: canManage } = await supabase.rpc("has_app_permission", { p_perm: "manage_checklist" });
  if (!canManage) notFound();
  if (!unit) return <PageHeader title="Checklist library" description="You have not been added to a unit yet. Ask an admin to add you." />;
  const [templates, industries, { data: types }, { data: folders }] = await Promise.all([
    loadTemplates(unit.id, true),
    loadIndustries(),
    supabase.from("engagement_types").select("*").eq("unit_id", unit.id).eq("is_active", true).order("sort_order"),
    supabase.from("master_folders").select("name").eq("is_active", true).order("sort_order"),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="Checklist library" description="Request lists by unit and industry. A new engagement starts from the checklist that matches the client's industry." actions={<UnitSwitcher units={units} current={unit.id} />} />
      <LibraryAdmin key={unit.id} unitId={unit.id} templates={templates} industries={industries} types={(types as EngagementType[]) ?? []} folders={((folders ?? []) as { name: string }[]).map((f) => f.name)} openId={id} />
    </div>
  );
}
