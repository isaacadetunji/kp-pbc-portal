import { type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildCalendar, type CalEntry } from "@/lib/calendar/ics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * PUBLIC, token-gated personal calendar feed (ICS/webcal). There is NO session
 * here, so access cannot use can_view_engagement(). The random per-person token
 * IS the gate: it is validated against profiles.calendar_feed_token, and the
 * calendar_feed(token) SQL function recomputes the user's access from that token
 * and returns only their engagement dates. A bad token -> 404 and zero rows.
 *
 * Added to proxy.ts PUBLIC_PATHS so it is reachable without signing in.
 */
export async function GET(_request: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token: raw } = await ctx.params;
  const token = decodeURIComponent(raw).replace(/\.ics$/i, "");

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, full_name")
    .eq("calendar_feed_token", token)
    .eq("is_active", true)
    .maybeSingle<{ id: string; full_name: string }>();

  if (!profile) {
    return new Response("Calendar not found", { status: 404 });
  }

  const { data: rows, error } = await admin.rpc("calendar_feed", { p_token: token });
  if (error) {
    console.error("[calendar] feed query failed", error);
    return new Response("Calendar is temporarily unavailable", { status: 502 });
  }

  const entries: CalEntry[] = (rows ?? []).map(
    (r: { uid: string; summary: string; description: string | null; starts_on: string; ends_on: string | null; kind: string | null }) => ({
      uid: r.uid,
      summary: r.summary,
      description: r.description ?? undefined,
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      kind: r.kind ?? undefined,
    }),
  );

  const ics = buildCalendar({ name: `Kreston Pedabo Bridge — ${profile.full_name}`, entries });

  return new Response(ics, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, no-cache, max-age=0",
      "content-disposition": 'inline; filename="kreston-pedabo-bridge.ics"',
    },
  });
}
