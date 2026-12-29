import { expect, test } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { users } from "../helpers/env.mts";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.describe("on a phone", () => {
  test("planning tables become cards that fit the screen, with labels and room to tap", async ({ page }) => {
    await loginWithPassword(page, users.superAdmin);
    for (const path of ["engagements", "clients", "proposals", "staff"]) {
      await page.goto(`/dashboard/${path}`);
      const table = page.locator("table.table-cards").first();
      await expect(table).toBeVisible();
      const fit = await table.evaluate((t) => ({ table: t.parentElement!.scrollWidth - t.parentElement!.clientWidth, page: document.documentElement.scrollWidth - 390 }));
      expect(fit, path).toEqual({ table: 0, page: 0 });
      /* iPhones zoom in on any field below 16px */
      const small = await page.locator("input:not([type=checkbox]), select, textarea").evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetWidth && parseFloat(getComputedStyle(e).fontSize) < 16).length);
      expect(small, path).toBe(0);
    }
  });

  test("search opens from the top bar", async ({ page }) => {
    await loginWithPassword(page, users.manager);
    await page.getByRole("button", { name: "Find a client or engagement" }).tap();
    const box = page.getByRole("combobox", { name: "Find an engagement" });
    await expect(box).toBeFocused();
    await box.fill("Adebayo Foods");
    await page.getByRole("option", { name: /Adebayo Foods/ }).first().tap();
    await expect(page).toHaveURL(/\/engagements\/[0-9a-f-]{36}/);
    await expect(page.getByRole("button", { name: "Close search" })).toBeHidden();
  });

  test("can be added to the home screen", async ({ request }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest).toMatchObject({ display: "standalone", start_url: "/" });
    for (const icon of manifest.icons) expect((await request.get(icon.src)).headers()["content-type"]).toBe("image/png");
  });
});
