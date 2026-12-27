import type { Metadata } from "next";
import { DEFAULT_JOB_SETTINGS, mergeMatrix, type ActivityTemplate, type JobSettings } from "@/lib/jobs";
import type { Unit } from "@/lib/planning";
import { requireSettingsAccess } from "@/lib/settings";
import { JobSettingsForm } from "./job-settings";

export const metadata: Metadata = { title: "Job settings" };

export default async function JobSettingsPage() {
  const { supabase } = await requireSettingsAccess();
  const [{ data: settings }, { data: templates }, { data: units }] = await Promise.all([
    supabase.from("app_settings").select("key, value").in("key", ["job_settings", "notification_matrix"]),
    supabase.from("activity_templates").select("*").order("sort_order").order("code"),
    supabase.from("units").select("*").eq("is_active", true).order("sort_order"),
  ]);
  const get = (k: string) => (settings ?? []).find((s) => s.key === k)?.value;
  return <JobSettingsForm settings={{ ...DEFAULT_JOB_SETTINGS, ...((get("job_settings") as Partial<JobSettings>) ?? {}) }} matrix={mergeMatrix(get("notification_matrix"))} templates={(templates as ActivityTemplate[]) ?? []} units={(units as Unit[]) ?? []} />;
}
