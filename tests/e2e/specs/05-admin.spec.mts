import { expect, test } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { users } from "../helpers/env.mts";
import { latestEmail } from "../helpers/mailbox.mts";

test.describe("admin (super admin)", () => {
  const pages: [string, string][] = [
    ["/admin/users", "Users & access"],
    ["/admin/clients", "Clients"],
    ["/admin/checklist", "Master checklist"],
    ["/admin/settings", "Settings"],
  ];

  test("admin pages render", async ({ page }) => {
    await loginWithPassword(page, users.superAdmin);
    for (const [path, heading] of pages) {
      await test.step(path, async () => {
        const res = await page.goto(path);
        expect(res?.status()).toBe(200);
        await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
        await expect(page.getByText(/Something went wrong|couldn.t find that page/)).toHaveCount(0);
      });
    }
    await page.goto("/admin/users");
    await expect(page.getByText(users.lead).first()).toBeVisible();
    await page.goto("/admin/clients");
    await expect(page.getByText("Adebayo Foods Plc").first()).toBeVisible();
  });

  test("client users cannot open admin pages", async ({ page }) => {
    await loginWithPassword(page, users.clientFc);
    await page.goto("/admin/users");
    await expect(page.getByRole("heading", { level: 1, name: "Users & access" })).toHaveCount(0);
  });
});

test("Settings shows the Microsoft 365 connection, warns before its secret expires, and sends a test", async ({ page }) => {
  await loginWithPassword(page, users.superAdmin);
  await page.goto("/admin/settings/notifications");
  await expect(page.getByText("Microsoft 365", { exact: true })).toBeVisible();
  await expect(page.getByText("Sent by the portal")).toBeVisible();
  await expect(page.getByText(/secret expires in \d+ days/)).toBeVisible();
  const since = new Date();
  /* Microsoft asks for a pause once: the portal waits and sends. */
  await page.request.post("http://127.0.0.1:54326/__fail", { data: { status: 429, times: 1, retryAfter: 1 } });
  await page.getByRole("button", { name: "Send me a test e-mail" }).click();
  await expect(page.getByText(`Test e-mail sent to ${users.superAdmin}`)).toBeVisible();
  const mail = await latestEmail(users.superAdmin, { since, subject: "Test e-mail" });
  expect(mail).toMatchObject({ via: "microsoft", saved: true });
  /* A refused mailbox is explained in plain words. */
  await page.request.post("http://127.0.0.1:54326/__fail", { data: { status: 403, code: "ErrorAccessDenied", times: 1 } });
  await page.getByRole("button", { name: "Send me a test e-mail" }).click();
  await expect(page.getByText(/may not send from bridge@kp.test/)).toBeVisible();
});
