import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { getPermissions, requireStaff } from "@/lib/auth";
import type { Permissions } from "@/lib/permissions";
import type { ChecklistTemplate, Industry, StaffLevel, StaffPerson, Unit } from "@/lib/planning";

export const UNIT_COOKIE = "kp-unit";

/** The unit being worked in, plus what this person may do with its planning data. */
export const getUnitContext = cache(async () => {
  const { supabase, profile, ctx } = await requireStaff();
  if (ctx) {
    const [perms, jar] = await Promise.all([getPermissions(), cookies()]);
    return unitContext(supabase, profile, perms, ctx.units, ctx.unit_ids, (profile as { staff_level?: StaffLevel | null }).staff_level ?? null, jar.get(UNIT_COOKIE)?.value);
  }
  const [{ data: units }, { data: mine }, { data: me }, perms, jar] = await Promise.all([
    supabase.from("units").select("*").eq("is_active", true).order("sort_order"),
    supabase.from("profile_units").select("unit_id").eq("user_id", profile.id),
    supabase.from("profiles").select("staff_level").eq("id", profile.id).maybeSingle<{ staff_level: StaffLevel | null }>(),
    getPermissions(),
    cookies(),
  ]);
  return unitContext(supabase, profile, perms, (units as Unit[]) ?? [], (mine ?? []).map((m) => m.unit_id as string), me?.staff_level ?? null, jar.get(UNIT_COOKIE)?.value);
});

type Staff = Awaited<ReturnType<typeof requireStaff>>;
function unitContext(supabase: Staff["supabase"], profile: Staff["profile"], perms: Permissions, units: Unit[], held: string[], level: StaffLevel | null, chosen?: string) {
  const available = units.filter((u) => perms.isSuperAdmin || held.includes(u.id));
  const unit = available.find((u) => u.id === chosen) ?? available[0] ?? null;
  const canPlan = Boolean(unit) && perms.manage_planning;
  const canViewPlan = canPlan || (Boolean(unit) && (level === "partner" || level === "manager"));
  return { supabase, profile, perms, units: available, unit, canPlan, canViewPlan };
}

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

export interface EngagementComment { id: string; engagement_id: string; author_id: string | null; author: string; body: string; created_at: string }

/** Firm-only comments, newest first. The database returns only what the reader may see. */
export async function loadEngagementComments(supabase: Staff["supabase"], ids?: string[]): Promise<EngagementComment[]> {
  let q = supabase.from("engagement_comments").select("id, engagement_id, author_id, body, created_at, profiles:author_id(full_name)").order("created_at", { ascending: false }).limit(1000);
  if (ids) q = q.in("engagement_id", ids);
  const { data } = await q;
  return ((data ?? []) as unknown as (Omit<EngagementComment, "author"> & { profiles: { full_name: string } | null })[]).map(({ profiles, ...c }) => ({ ...c, author: profiles?.full_name ?? "Former user" }));
}
