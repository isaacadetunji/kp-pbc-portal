"use server";

import { actionUser } from "@/lib/auth";
import { friendlyError } from "@/lib/utils";
import type { ActionResult } from "./result";

/** Mint (or return the existing) personal calendar feed token for the signed-in user. */
export async function getMyCalendarToken(): Promise<ActionResult<{ token: string }>> {
  try {
    const { supabase } = await actionUser();
    const { data, error } = await supabase.rpc("my_calendar_feed_token");
    if (error) return { ok: false, error: friendlyError(error) };
    return { ok: true, data: { token: data as string } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/** Rotate the token: the old feed link stops working immediately. */
export async function resetMyCalendarToken(): Promise<ActionResult<{ token: string }>> {
  try {
    const { supabase } = await actionUser();
    const { data, error } = await supabase.rpc("reset_my_calendar_feed_token");
    if (error) return { ok: false, error: friendlyError(error) };
    return { ok: true, data: { token: data as string } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
