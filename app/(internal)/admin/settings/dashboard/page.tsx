import type { Metadata } from "next";
import { DEFAULT_FIELD_PERMISSIONS, type EngagementField, type FieldMinimum, type Industry, type Unit } from "@/lib/planning";
import { requireSettingsAccess } from "@/lib/settings";
import { DashboardSettings } from "./dashboard-settings";

export const metadata: Metadata = { title: "Dashboard settings" };

export default async function DashboardSettingsPage() {
  const { supabase } = await requireSettingsAccess();
  const [{ data: units }, { data: industries }, { data: stages }, { data: matrix }] = await Promise.all([
    supabase.from("units").select("*").order("sort_order"),
    supabase.from("industries").select("*").order("sort_order").order("name"),
    supabase.from("proposal_stages").select("*").order("sort_order"),
    supabase.from("app_settings").select("value").eq("key", "engagement_field_permissions").maybeSingle(),
  ]);
  return (
    <DashboardSettings
      units={(units as Unit[]) ?? []} industries={(industries as Industry[]) ?? []} stages={(stages as (Industry & { is_won: boolean })[]) ?? []}
      matrix={{ ...DEFAULT_FIELD_PERMISSIONS, ...((matrix?.value as Partial<Record<EngagementField, FieldMinimum>>) ?? {}) }}
    />
  );
}
