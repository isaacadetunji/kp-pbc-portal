"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseActivities } from "@/lib/activity-io";
import { actionUser } from "@/lib/auth";
import { friendlyError } from "@/lib/utils";
import type { ActionResult } from "./result";

export type ActivityUpload = { problems: string[]; saved: number; switchedOff: number };

/** Replaces a unit's activity list. Activities missing from the file are switched off, never deleted. */
export async function uploadActivities(formData: FormData): Promise<ActionResult<ActivityUpload>> {
  try {
    const { supabase } = await actionUser(["admin", "super_admin", "staff"]);
    const unit = z.string().uuid().parse(formData.get("unit_id")), file = formData.get("file");
    const { data: ok } = await supabase.rpc("can_manage_planning", { p_unit: unit });
    if (!ok) return { ok: false, error: "You don't have permission to do that." };
    if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose a file to upload" };
    if (file.size > 5 * 1024 * 1024) return { ok: false, error: "Files must be under 5 MB" };
    const { rows, problems } = await parseActivities(file.name, await file.arrayBuffer());
    if (problems.length) return { ok: true, data: { problems, saved: 0, switchedOff: 0 } };
    const { error } = await supabase.from("activity_templates").upsert(rows.map((r) => ({ ...r, unit_id: unit, is_active: true })), { onConflict: "unit_id,code" });
    if (error) return { ok: false, error: friendlyError(error) };
    const { data: off, error: offError } = await supabase.from("activity_templates").update({ is_active: false })
      .eq("unit_id", unit).eq("is_active", true).not("code", "in", `(${rows.map((r) => r.code).join(",")})`).select("id");
    if (offError) return { ok: false, error: `The new list was saved, but the old activities could not be switched off: ${friendlyError(offError)}` };
    revalidatePath("/admin/settings/jobs");
    return { ok: true, data: { problems: [], saved: rows.length, switchedOff: off?.length ?? 0 } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
