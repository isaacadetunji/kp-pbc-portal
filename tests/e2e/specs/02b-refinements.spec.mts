import { expect, test } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { mainEngagement } from "../helpers/data.mts";
import { users } from "../helpers/env.mts";

test.describe("icons, stages and quick find", () => {
  test("the client's request rows carry icons for files, scan and comments, each with a label", async ({ page }) => {
    const eng = await mainEngagement();
    await loginWithPassword(page, users.clientFc);
    await page.goto(`/portal/${eng.id}`);
    const scan = page.getByRole("button", { name: /^Scan for / }).first();
    await scan.hover();
    await expect(page.locator("#hover-label")).toHaveText("Scan with camera");
    await expect(page.getByRole("button", { name: /^Submit files for / }).first()).toBeVisible();
    await scan.click();
    await expect(page.getByRole("dialog", { name: /scan/i })).toBeVisible();
    await page.goto(`/portal/${eng.id}`);
    await page.getByRole("button", { name: /^Comments on / }).first().click();
    await expect(page.getByRole("dialog").getByRole("tab", { name: /Comments/ })).toHaveAttribute("aria-selected", "true");
  });

  test("the four stages show, and an engagement is found from the top bar", async ({ page }) => {
    const eng = await mainEngagement();
    await loginWithPassword(page, users.manager);
    await page.goto(`/engagements/${eng.id}`);
    for (const s of ["Pre-engagement", "Pre-execution", "Execution", "Completed"]) await expect(page.getByRole("list").getByText(s).first()).toBeVisible();
    await page.getByRole("combobox", { name: "Find an engagement" }).fill("Adebayo Foods");
    await page.getByRole("option", { name: /Adebayo Foods/ }).first().click();
    await expect(page).toHaveURL(/\/engagements\/[0-9a-f-]{36}/);
  });
});
