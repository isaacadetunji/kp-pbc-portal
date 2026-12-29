import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requirePermission } from "@/lib/auth";
import { getUnitContext, loadTemplates, loadUnitStaff } from "@/lib/planning-data";
import type { ReusableTeam } from "@/lib/planning";
import type { Client, ClientContact, EngagementType, MasterCategory, MasterItem } from "@/lib/types";
import { NewEngagementWizard, type WizardAllocation } from "./wizard";

export const metadata: Metadata = { title: "New engagement" };

export default async function NewEngagementPage({ searchParams }: { searchParams: Promise<{ client?: string; year?: string }> }) {
  const { supabase, profile } = await requirePermission("create_engagements");
  const { client, year } = await searchParams;
  const { unit } = await getUnitContext();
  if (!unit) return <PageHeader title="New engagement" description="You have not been added to a unit yet. Ask an admin to add you." />;
  const [clients, contacts, types, staff, cats, items, teams, allocations, templates] = await Promise.all([
    supabase.from("clients").select("*").eq("is_active", true).order("name"),
    supabase.from("client_contacts").select("*").order("is_primary", { ascending: false }),
    supabase.from("engagement_types").select("*").eq("is_active", true).eq("unit_id", unit.id).order("sort_order"),
    loadUnitStaff(unit.id),
    supabase.from("master_categories").select("*").eq("is_active", true).order("sort_order"),
    supabase.from("master_checklist_items").select("*, master_item_engagement_types(engagement_type_id)").eq("is_active", true).order("sort_order"),
    supabase.from("teams").select("id, name, lead_id, member_ids, is_active").eq("unit_id", unit.id).eq("is_active", true).order("name"),
    supabase.from("client_allocations").select("client_id, year, partner_id, manager_id, lead_id, member_ids, fee, starts_on, ends_on").eq("unit_id", unit.id),
    loadTemplates(unit.id),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="New engagement" description="Pick the client, set the scope and the engagement team, then tailor the request list proposed from the checklist library or the master checklist." />
      <NewEngagementWizard
        me={profile.id}
        initialClientId={client}
        clients={(clients.data as Client[]) ?? []}
        contacts={(contacts.data as ClientContact[]) ?? []}
        types={(types.data as EngagementType[]) ?? []}
        staff={staff}
        unitId={unit.id}
        initialYear={Number(year) || undefined}
        teams={(teams.data as ReusableTeam[]) ?? []}
        allocations={(allocations.data as WizardAllocation[]) ?? []}
        categories={(cats.data as MasterCategory[]) ?? []}
        masterItems={(items.data as MasterItem[]) ?? []}
        templates={templates}
      />
    </div>
  );
}
