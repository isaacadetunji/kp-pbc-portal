import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { getPermissions, requireStaff } from "@/lib/auth";
import type { ChecklistTemplate, Industry, StaffLevel, StaffPerson, Unit } from "@/lib/planning";

export const UNIT_COOKIE = "kp-unit";

/** The unit being worked in, plus what this person may do with its planning data. */
export const getUnitContext = cache(async () => {
  const { supabase, profile } = await requireStaff();
  const [{ data: units }, { data: mine }, { data: me }, perms, jar] = await Promise.all([
    supabase.from("units").select("*").eq("is_active", true).order("sort_order"),
    supabase.from("profile_units").select("unit_id").eq("user_id", profile.id),
    supabase.from("profiles").select("staff_level").eq("id", profile.id).maybeSingle<{ staff_level: StaffLevel | null }>(),
    getPermissions(),
    cookies(),
  ]);
  const held = new Set((mine ?? []).map((m) => m.unit_id as string));
  const available = ((units as Unit[]) ?? []).filter((u) => perms.isSuperAdmin || held.has(u.id));
  const unit = available.find((u) => u.id === jar.get(UNIT_COOKIE)?.value) ?? available[0] ?? null;
  const canPlan = Boolean(unit) && perms.manage_planning;
  const canViewPlan = canPlan || (Boolean(unit) && (me?.staff_level === "partner" || me?.staff_level === "manager"));
  return { supabase, profile, perms, units: available, unit, canPlan, canViewPlan };
});

export async function loadUnitStaff(unitId: string): Promise<StaffPerson[]> {
  const { supabase } = await requireStaff();
  const { data } = await supabase
    .from("profile_units")
    .select("person:user_id(id, full_name, email, job_title, staff_level, app_role, is_active)")
    .eq("unit_id", unitId);
  return ((data ?? []) as unknown as { person: (StaffPerson & { is_active: boolean }) | null }[])
    .map((r) => r.person)
    .filter((p): p is StaffPerson & { is_active: boolean } => Boolean(p?.is_active))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export async function loadIndustries(): Promise<Industry[]> {
  const { supabase } = await requireStaff();
  const { data } = await supabase.from("industries").select("*").order("sort_order").order("name");
  return (data as Industry[]) ?? [];
}

export async function loadTemplates(unitId: string, includeInactive = false): Promise<ChecklistTemplate[]> {
  const { supabase } = await requireStaff();
  let q = supabase.from("checklist_templates").select("id, unit_id, industry_id, name, is_active, items:checklist_template_items(*)").eq("unit_id", unitId).order("name");
  if (!includeInactive) q = q.eq("is_active", true);
  const { data } = await q;
  return ((data as unknown as ChecklistTemplate[]) ?? []).map((t) => ({ ...t, items: [...t.items].sort((a, b) => a.sort_order - b.sort_order || a.code.localeCompare(b.code)) }));
}
