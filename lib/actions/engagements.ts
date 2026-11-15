"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionUser } from "@/lib/auth";
import { publicEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStorageProvider } from "@/lib/storage";
import { relocatePath } from "@/lib/storage/relocate";
import { friendlyError } from "@/lib/utils";
import type { ActionResult } from "./result";

/** A stored object row still sitting under the old root, with its source table. */
type StaleRow = { table: "request_item_files" | "engagement_documents"; id: string; storage_path: string };

async function staleRows(
  admin: ReturnType<typeof createAdminClient>,
  engagementId: string,
  newRoot: string,
  limit?: number,
): Promise<StaleRow[]> {
  const notUnderNew = `${newRoot}/%`;
  const filesQ = admin
    .from("request_item_files")
    .select("id, storage_path")
    .eq("engagement_id", engagementId)
    .eq("upload_state", "stored")
    .not("storage_path", "like", notUnderNew);
  const docsQ = admin
    .from("engagement_documents")
    .select("id, storage_path")
    .eq("engagement_id", engagementId)
    .eq("upload_state", "stored")
    .is("deleted_at", null)
    .not("storage_path", "like", notUnderNew);
  const [files, docs] = await Promise.all([
    limit ? filesQ.limit(limit) : filesQ,
    limit ? docsQ.limit(limit) : docsQ,
  ]);
  if (files.error) throw new Error(files.error.message);
  if (docs.error) throw new Error(docs.error.message);
  const rows: StaleRow[] = [
    ...(files.data ?? []).map((r) => ({ table: "request_item_files" as const, id: r.id as string, storage_path: r.storage_path as string })),
    ...(docs.data ?? []).map((r) => ({ table: "engagement_documents" as const, id: r.id as string, storage_path: r.storage_path as string })),
  ];
  return limit ? rows.slice(0, limit) : rows;
}

/**
 * Physically relocate one batch of an engagement's already-stored objects into
 * its (new) client's folder. Resumable and idempotent — the client loops this
 * until `done` so a long move never hits a serverless timeout. The per-file
 * order is MOVE-then-DB-update: if a run crashes between the two, the next run's
 * provider.move() sees source-gone + destination-present and returns, so the DB
 * row is then updated. Never deletes a file.
 */
export async function migrateEngagementStorage(
  engagementId: string,
  batchSize = 25,
): Promise<ActionResult<{ movedNow: number; remaining: number; done: boolean }>> {
  try {
    const { supabase } = await actionUser();
    // Authorize through the USER-scoped client (RLS restricts to team/admin).
    const { data: eng } = await supabase
      .from("engagements")
      .select("id, code, storage_root, storage_move_pending")
      .eq("id", z.string().uuid().parse(engagementId))
      .maybeSingle<{ id: string; code: string; storage_root: string; storage_move_pending: boolean }>();
    if (!eng) return { ok: false, error: "You don't have access to this engagement." };

    const admin = createAdminClient();
    const provider = getStorageProvider();
    const newRoot = eng.storage_root;
    const code = eng.code;

    const batch = await staleRows(admin, eng.id, newRoot, batchSize);

    let movedNow = 0;
    const errors: string[] = [];
    for (const row of batch) {
      const np = relocatePath(row.storage_path, code, newRoot);
      if (!np) continue; // cannot map safely — leave it alone
      try {
        await provider.move(row.storage_path, np); // move bytes FIRST
        const { error } = await admin.from(row.table).update({ storage_path: np }).eq("id", row.id); // THEN record
        if (error) throw new Error(error.message);
        movedNow++;
      } catch (e) {
        errors.push(`${row.storage_path}: ${friendlyError(e)}`);
      }
    }
    // If we had work but every item failed, surface an error instead of spinning.
    if (batch.length > 0 && movedNow === 0 && errors.length > 0) {
      return { ok: false, error: `Could not move files: ${errors[0]}` };
    }

    const remaining = (await staleRows(admin, eng.id, newRoot)).length;
    const done = remaining === 0;
    if (done && eng.storage_move_pending) {
      await admin.from("engagements").update({ storage_move_pending: false }).eq("id", eng.id);
    }
    if (done) revalidatePath(`/engagements/${eng.id}`);
    return { ok: true, data: { movedNow, remaining, done } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

/**
 * Re-map an engagement to another client. The RPC flips the client, rewrites the
 * logical folder strings and flags whether a physical file move is needed; the
 * caller then loops migrateEngagementStorage() until it reports done.
 */
export async function changeEngagementClient(
  engagementId: string,
  newClientId: string,
): Promise<ActionResult<{ pending: boolean }>> {
  try {
    const { supabase } = await actionUser();
    const id = z.string().uuid().parse(engagementId);
    const { error } = await supabase.rpc("change_engagement_client", {
      p_engagement_id: id,
      p_new_client_id: z.string().uuid().parse(newClientId),
    });
    if (error) return { ok: false, error: friendlyError(error) };
    const { data } = await supabase
      .from("engagements")
      .select("storage_move_pending")
      .eq("id", id)
      .maybeSingle<{ storage_move_pending: boolean }>();
    revalidatePath(`/engagements/${id}`);
    return { ok: true, data: { pending: Boolean(data?.storage_move_pending) } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}

const inviteSchema = z.object({
  engagementId: z.string().uuid(),
  contactId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  position: z.string().trim().max(120).optional().or(z.literal("")),
});

/**
 * Grant a client contact access to an engagement and send them a sign-in
 * email: an invitation (new user) or a magic link (existing user).
 */
export async function inviteClientContact(
  input: z.infer<typeof inviteSchema>,
): Promise<ActionResult<{ invited: "new_user" | "magic_link" | "access_only"; email: string }>> {
  try {
    const parsed = inviteSchema.parse(input);
    const { supabase } = await actionUser(["super_admin", "admin", "staff"]);

    const { data: canManage } = await supabase.rpc("can_manage_engagement", { p_engagement_id: parsed.engagementId });
    if (!canManage) return { ok: false, error: "Only a partner, the team lead or a manager can invite client users." };

    const { data: eng } = await supabase
      .from("engagements")
      .select("id, client_id, status, code, name")
      .eq("id", parsed.engagementId)
      .single();
    if (!eng) return { ok: false, error: "Engagement not found" };

    // Find or create the contact on this client
    let contact: { id: string; email: string; full_name: string; user_id: string | null } | null = null;
    if (parsed.contactId) {
      const { data } = await supabase
        .from("client_contacts")
        .select("id, email, full_name, user_id, client_id")
        .eq("id", parsed.contactId)
        .single();
      if (!data || data.client_id !== eng.client_id) return { ok: false, error: "Contact does not belong to this client" };
      contact = data;
    } else {
      if (!parsed.email || !parsed.fullName) return { ok: false, error: "Name and email are required" };
      const { data, error } = await supabase
        .from("client_contacts")
        .upsert(
          {
            client_id: eng.client_id,
            full_name: parsed.fullName,
            email: parsed.email,
            phone: parsed.phone || null,
            position: parsed.position || null,
          },
          { onConflict: "client_id,email" },
        )
        .select("id, email, full_name, user_id")
        .single();
      if (error || !data) return { ok: false, error: friendlyError(error) };
      contact = data;
    }

    const admin = createAdminClient();
    const redirectTo = `${publicEnv.siteUrl}/auth/confirm?next=/portal`;
    let invited: "new_user" | "magic_link" | "access_only" = "access_only";

    // Make sure a portal account exists (role defaults to "client")
    const { data: existingProfile } = await admin
      .from("profiles")
      .select("id, app_role")
      .eq("email", contact.email)
      .maybeSingle();

    if (existingProfile && existingProfile.app_role !== "client") {
      return { ok: false, error: "That email belongs to a firm user. Client access needs a client email address." };
    }

    if (!existingProfile) {
      const { error } = await admin.auth.admin.inviteUserByEmail(contact.email, {
        data: { full_name: contact.full_name },
        redirectTo: `${publicEnv.siteUrl}/auth/confirm?next=/auth/set-password`,
      });
      if (error) return { ok: false, error: `Could not send invitation: ${error.message}` };
      invited = "new_user";
    }

    // Grant (or restore) access
    const { data: existingAccess } = await supabase
      .from("engagement_client_access")
      .select("id, revoked_at")
      .eq("engagement_id", eng.id)
      .eq("contact_id", contact.id)
      .maybeSingle();
    if (existingAccess) {
      if (existingAccess.revoked_at) {
        const { error } = await supabase
          .from("engagement_client_access")
          .update({ revoked_at: null, invited_at: new Date().toISOString() })
          .eq("id", existingAccess.id);
        if (error) return { ok: false, error: friendlyError(error) };
      }
    } else {
      const { data: me } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("engagement_client_access")
        .insert({ engagement_id: eng.id, contact_id: contact.id, invited_by: me.user?.id });
      if (error) return { ok: false, error: friendlyError(error) };
    }

    // Existing users get a magic link, but only once the list has been issued
    if (existingProfile && eng.status !== "draft") {
      const { error } = await admin.auth.signInWithOtp({
        email: contact.email,
        options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
      });
      if (!error) invited = "magic_link";
    }

    revalidatePath(`/engagements/${eng.id}`);
    return { ok: true, data: { invited, email: contact.email } };
  } catch (e) {
    return { ok: false, error: friendlyError(e) };
  }
}
