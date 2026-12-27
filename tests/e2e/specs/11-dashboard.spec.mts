import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { rest } from "../helpers/data.mts";
import { users } from "../helpers/env.mts";

const nextYear = new Date().getFullYear() + 1;

test.describe("dashboard", () => {
  test("planning pages render for an admin, with allocation and fees", async ({ page }) => {
    await loginWithPassword(page, users.superAdmin);
    for (const [path, heading] of [
      ["/dashboard/proposals", "Proposal pipeline"], ["/dashboard/engagements", "Engagements"], ["/dashboard/staff", "Staff & leave"],
      ["/dashboard/teams", "Teams"], ["/admin/settings/dashboard", "Settings"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
    }
    await page.goto(`/dashboard/clients?year=${nextYear}`);
    await expect(page.getByRole("row", { name: /Adebayo Agro Processing Ltd/ })).toContainText("₦14,800,000");
  });

  test("a team member sees no fees, allocation or pipeline", async ({ page }) => {
    await loginWithPassword(page, users.senior);
    await expect(page.getByRole("link", { name: "Clients & allocation" })).toHaveCount(0);
    await page.goto("/dashboard/clients");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/dashboard/proposals");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("a prospect that is engaged becomes a client", async ({ page }) => {
    await loginWithPassword(page, users.superAdmin);
    await page.goto("/dashboard/proposals");
    await page.getByLabel("Stage of Kudi Wallet Ltd").selectOption({ label: "Engaged" });
    await expect(page.getByText(/Kudi Wallet Ltd is now a live client/)).toBeVisible();
    await expect(page.getByRole("row", { name: /Kudi Wallet Ltd/ }).getByRole("link", { name: "Create engagement" })).toBeVisible();
  });

  test("creating from the allocation fills the team, warns about leave and blocks a duplicate", async ({ page }) => {
    await loginWithPassword(page, users.superAdmin);
    const make = async () => {
      await page.goto(`/dashboard/clients?year=${nextYear}`);
      const [client] = await rest<{ id: string }[]>("clients?select=id&name=eq.Adebayo%20Agro%20Processing%20Ltd");
      await page.goto(`/engagements/new?client=${client!.id}&year=${nextYear}`);
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByLabel("Engagement fee (₦)")).toHaveValue("14800000");
      await expect(page.getByLabel("Team lead (required)")).not.toHaveValue("");
      await expect(page.getByText(/On leave/).first()).toBeVisible();
      await page.getByRole("button", { name: "Continue" }).click();
      await page.getByRole("button", { name: "Continue" }).click();
      await page.getByRole("button", { name: "Create engagement" }).click();
    };
    await make();
    await page.waitForURL(/\/engagements\/[0-9a-f-]{36}/);
    await expect(page.getByRole("heading", { level: 1, name: `Statutory Audit FY${nextYear}` })).toBeVisible();
    await make();
    await expect(page.getByText(/already has an engagement of this type/)).toBeVisible();
  });

  test("a lead's rename waits for an admin, who approves it", async ({ page, browser }) => {
    const [eng] = await rest<{ id: string; code: string }[]>(`engagements?select=id,code&name=eq.Statutory%20Audit%20FY${nextYear}`);
    await loginWithPassword(page, users.lead);
    await page.goto("/dashboard/engagements");
    await page.getByLabel("Period").selectOption("all");
    await page.getByRole("row", { name: new RegExp(eng!.code) }).getByRole("button").first().click();
    await page.getByRole("button", { name: "Rename" }).click();
    await page.getByLabel("New name").fill(`Agro audit FY${nextYear}`);
    await page.getByLabel("Reason").fill("Match the engagement letter");
    await page.getByRole("button", { name: "Send for approval" }).click();
    await expect(page.getByText("Sent to an admin for approval")).toBeVisible();
    const admin = await (await browser.newContext()).newPage();
    await loginWithPassword(admin, users.superAdmin);
    await admin.goto("/dashboard/engagements?view=requests");
    await admin.getByRole("button", { name: "Approve rename" }).click();
    await expect(admin.getByText("Rename approved")).toBeVisible();
    const [after] = await rest<{ name: string }[]>(`engagements?select=name&id=eq.${eng!.id}`);
    expect(after!.name).toBe(`Agro audit FY${nextYear}`);
  });

  test("an activity moves through review and can be returned", async ({ page }) => {
    const [act] = await rest<{ id: string; engagement_id: string }[]>("job_activities?select=id,engagement_id&code=eq.PLN-05&status=eq.in_review");
    await loginWithPassword(page, users.lead);
    await page.getByRole("link", { name: /Preliminary analytical review/ }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/jobs/${act!.engagement_id}`));
    await expect(page.getByRole("button", { name: "Return with note" })).toBeDisabled();
    await page.getByLabel("Note").fill("Explain the margin movement");
    await page.getByRole("button", { name: "Return with note" }).click();
    await expect(page.getByText("Returned to the owner")).toBeVisible();
    await expect.poll(async () => (await rest<{ status: string }[]>(`job_activities?select=status&id=eq.${act!.id}`))[0]!.status).toBe("returned");
  });

  test("the lead allocates an activity and the days must fit the engagement", async ({ page }) => {
    const [act] = await rest<{ id: string; engagement_id: string }[]>("job_activities?select=id,engagement_id&code=eq.PLN-05&status=eq.returned");
    await loginWithPassword(page, users.lead);
    await page.goto(`/dashboard/jobs/${act!.engagement_id}`);
    await page.getByLabel("Show activities not in scope").check();
    await page.getByRole("button", { name: "Understanding the entity and its environment" }).click();
    await page.getByLabel("Owner").selectOption({ label: "Bayo Ogunleye" });
    await page.getByLabel("Planned hours").fill("8");
    await page.getByRole("button", { name: "Save allocation" }).click();
    await expect(page.getByText("Allocation saved")).toBeVisible();
    await expect(page.getByRole("row", { name: /PLN-03/ })).toContainText("B. Ogunleye");
    await page.getByRole("button", { name: "Timeline view" }).click();
    await expect(page.getByText("PLN-07 Risk assessment and response")).toBeVisible();
  });

  test("comments sit behind an icon on the register: hover to read, click to open and add", async ({ page }) => {
    await loginWithPassword(page, users.lead);
    await page.goto("/dashboard/engagements");
    await page.getByLabel("Period").selectOption("all");
    for (const h of ["Fee status", "File status", "QC status", "Comments"]) await expect(page.getByRole("columnheader", { name: h })).toBeVisible();
    const [eng] = await rest<{ code: string }[]>(`engagements?select=code&name=eq.Agro%20audit%20FY${nextYear}`);
    const row = page.getByRole("row", { name: new RegExp(eng!.code) });
    await row.getByRole("button", { name: /comment/i }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").fill("Waiting for the signed engagement letter");
    await dialog.getByRole("button", { name: /Add|Post|Save/ }).click();
    await expect(dialog.getByText("Waiting for the signed engagement letter")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await row.getByRole("button", { name: /comment/i }).hover();
    await expect(page.locator("#hover-label")).toContainText("Waiting for the signed engagement letter");
  });

  test("calendar and job settings render", async ({ page }) => {
    await loginWithPassword(page, users.superAdmin);
    await page.goto("/dashboard/calendar?scope=all");
    await expect(page.getByRole("heading", { level: 1, name: "Calendar" })).toBeVisible();
    await expect(page.getByText("Coming up")).toBeVisible();
    await expect(page.getByRole("button", { name: "Month", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Next month" }).click();
    await page.getByRole("button", { name: /^15 / }).click();
    await expect(page.getByRole("heading", { level: 3 }).first()).toContainText(", 15 ");
    await page.getByRole("button", { name: "Timeline", exact: true }).click();
    await expect(page).toHaveURL(/view=timeline/);
    await expect(page.getByText("Meeting or event")).toBeVisible();
    await page.goto("/admin/settings/jobs");
    await expect(page.getByLabel("Review window (hours)")).toHaveValue("48");
  });

  test("the reviewed activity list is uploaded; a file with errors changes nothing", async ({ page }) => {
    page.on("dialog", (d) => void d.accept());
    await loginWithPassword(page, users.superAdmin);
    await page.goto("/admin/settings/jobs");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download Excel" }).click()]);
    const active = () => rest<{ code: string; title: string; default_hours: number }[]>("activity_templates?select=code,title,default_hours,units!inner(code)&is_active=eq.true&units.code=eq.AUD&order=sort_order");
    const before = await active();
    /* the download goes straight back in unchanged */
    await page.getByLabel("Activity list file").setInputFiles({ name: "a.xlsx", mimeType: "application/octet-stream", buffer: readFileSync((await download.path())!) });
    await expect(page.getByText(`${before.length} activities saved, 0 switched off`)).toBeVisible();
    const csv = (rows: string) => ({ name: "a.csv", mimeType: "text/csv", buffer: Buffer.from(`Phase,Code,Activity,Hours,Team lead review,Manager review,EQCR review,Partner review\n${rows}`) });
    await page.getByLabel("Activity list file").setInputFiles(csv("Planning,PLN-01,Good row,4,yes,yes,no,yes\nTesting,,Bad phase,2,yes,no,no,no\n"));
    await expect(page.getByText("Nothing was changed")).toBeVisible();
    await expect(page.getByText(/Row 3: Phase must be/)).toBeVisible();
    expect(await active()).toHaveLength(before.length);
    await page.getByRole("button", { name: "Close" }).first().click();
    await page.getByLabel("Activity list file").setInputFiles(csv("Planning,PLN-01,Reviewed planning step,6,yes,yes,no,yes\nExecution,,Reviewed fieldwork step,12,yes,yes,yes,yes\n"));
    await expect(page.getByText(/2 activities saved, \d+ switched off/)).toBeVisible();
    expect((await active()).map((r) => [r.code, r.title])).toEqual([["PLN-01", "Reviewed planning step"], ["EXE-01", "Reviewed fieldwork step"]]);
  });

  test("staff add their own leave", async ({ page }) => {
    await loginWithPassword(page, users.lead);
    await page.goto("/dashboard/staff");
    /* wait for the page to be live: what is typed before that is not kept */
    await expect(async () => { await page.getByLabel("From").fill(`${nextYear}-08-03`); await page.waitForTimeout(300); expect(await page.getByLabel("From").inputValue()).toBe(`${nextYear}-08-03`); }).toPass();
    await page.getByLabel("To", { exact: true }).fill(`${nextYear}-08-07`);
    await page.getByRole("button", { name: "Add leave" }).click();
    await expect(page.getByText(`3 Aug ${nextYear} to 7 Aug ${nextYear}, 5 days`)).toBeVisible();
  });
});
