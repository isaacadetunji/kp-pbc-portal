import "server-only";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncClientsFromDirectory } from "./sync";

/**
 * The daily client register sync, run from the hourly job. Only when a real
 * register is connected: the mock directory must never add its sample
 * companies to a live database by itself.
 */
export async function syncClientsDaily(): Promise<string> {
  if (serverEnv().clientDirectoryMode !== "rest") return "skipped: no client register connected";
  const db = createAdminClient();
  const { data } = await db.from("app_settings").select("value").eq("key", "clients.last_daily_sync").maybeSingle();
  const last = Date.parse(String(data?.value ?? "")) || 0;
  if (Date.now() - last < 23 * 3600_000) return "skipped: synced within the last day";
  try {
    const r = await syncClientsFromDirectory();
    await db.from("app_settings").upsert({ key: "clients.last_daily_sync", value: new Date().toISOString() }, { onConflict: "key" });
    return `synced: ${r.inserted} new, ${r.updated} updated${r.errors.length ? `, ${r.errors.length} error(s)` : ""}`;
  } catch (e) {
    return `failed: ${e instanceof Error ? e.message : String(e)}`;
  }
}
