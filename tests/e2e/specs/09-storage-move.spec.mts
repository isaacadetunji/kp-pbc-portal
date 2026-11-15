import { expect, test } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { mainEngagement, rest } from "../helpers/data.mts";
import { users } from "../helpers/env.mts";

/**
 * Changing an engagement's client physically relocates its stored files into the
 * new client's folder (PBC/<Client>/<code>/…), automatically, while they stay
 * downloadable. This drives the real UI → change_engagement_client RPC →
 * migrateEngagementStorage() move loop → mock storage move, and checks the bytes
 * followed the move. Runs last (single worker, serial) so it may re-map the main
 * engagement; the DB is reset at the start of every run.
 */
test.describe("storage move on client change", () => {
  test("files relocate to the new client's folder and still download", async ({ page }) => {
    const eng = await mainEngagement();

    const [before] = await rest<{ storage_root: string; client_id: string }[]>(
      `engagements?select=storage_root,client_id&id=eq.${eng.id}`,
    );
    const oldRoot = before.storage_root;

    // A seeded, stored PDF submission on this engagement (same one spec 06 downloads).
    const [file] = await rest<{ id: string; storage_path: string }[]>(
      `request_item_files?select=id,storage_path&engagement_id=eq.${eng.id}&mime_type=eq.application/pdf&upload_state=eq.stored&limit=1`,
    );
    expect(file, "a seeded PDF submission to relocate").toBeTruthy();
    expect(file.storage_path.startsWith(`${oldRoot}/`), "file starts under the old root").toBeTruthy();

    // Any other active client to move the engagement to.
    const [target] = await rest<{ id: string; name: string }[]>(
      `clients?select=id,name&is_active=eq.true&id=neq.${before.client_id}&order=name&limit=1`,
    );
    expect(target, "a second active client to move to").toBeTruthy();

    await loginWithPassword(page, users.partner);
    page.on("dialog", (d) => d.accept()); // accept the "Move this engagement…" confirm
    await page.goto(`/engagements/${eng.id}?tab=settings`);

    // Re-map the client via the Settings "Mapped client" select.
    await page.getByRole("combobox", { name: "Mapped client" }).click();
    await page.getByRole("option", { name: target.name }).click();

    // The move loop reports completion with a success toast.
    await expect(page.getByText("All files moved to the new client's folder")).toBeVisible({ timeout: 30_000 });

    // The engagement now points at the new client's root and nothing is pending.
    const [after] = await rest<{ storage_root: string; client_id: string; storage_move_pending: boolean }[]>(
      `engagements?select=storage_root,client_id,storage_move_pending&id=eq.${eng.id}`,
    );
    expect(after.client_id).toBe(target.id);
    expect(after.storage_root).not.toBe(oldRoot);
    expect(after.storage_move_pending).toBe(false);
    const newRoot = after.storage_root;

    // The file's record moved under the new root…
    const [moved] = await rest<{ storage_path: string }[]>(
      `request_item_files?select=storage_path&id=eq.${file.id}`,
    );
    expect(moved.storage_path.startsWith(`${newRoot}/`), "file record re-rooted").toBeTruthy();

    // …its logical folders were rewritten too…
    const folders = await rest<{ storage_path: string }[]>(
      `engagement_folders?select=storage_path&engagement_id=eq.${eng.id}`,
    );
    expect(folders.length).toBeGreaterThan(0);
    expect(folders.every((f) => f.storage_path.startsWith(`${newRoot}/`)), "folders re-rooted").toBeTruthy();

    // …and the bytes followed: the file still streams from its new location.
    const res = await page.request.get(`/api/files/${file.id}`);
    expect(res.status()).toBe(200);
    expect((await res.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
});
