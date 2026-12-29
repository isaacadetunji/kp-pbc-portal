import { NextResponse, type NextRequest } from "next/server";
import { activitiesToXlsx } from "@/lib/activity-io";
import { JOB_PHASE_ORDER, type ActivityTemplate } from "@/lib/jobs";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** The unit's current activity list as Excel, ready to review and upload again. */
export async function GET(request: NextRequest) {
  const unit = request.nextUrl.searchParams.get("unit") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(unit)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  const { data: ok } = await supabase.rpc("can_manage_planning", { p_unit: unit });
  if (!ok) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data } = await supabase.from("activity_templates").select("*").eq("unit_id", unit).eq("is_active", true).order("sort_order").order("code");
  const rows = ((data as ActivityTemplate[]) ?? []).sort((a, b) => JOB_PHASE_ORDER.indexOf(a.phase) - JOB_PHASE_ORDER.indexOf(b.phase));
  return new Response(await activitiesToXlsx(rows), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="audit-activities.xlsx"' },
  });
}
