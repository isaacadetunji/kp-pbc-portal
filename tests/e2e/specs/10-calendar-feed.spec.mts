import { expect, test } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { rest } from "../helpers/data.mts";
import { users } from "../helpers/env.mts";

/**
 * Personal Outlook/ICS calendar subscription feed. Runs last; serial because it
 * reads the manager's minted token and then hits the public, token-gated route.
 */
test.describe.serial("calendar subscription feed", () => {
  test("the account page shows a Calendar sync card with a feed link", async ({ page }) => {
    await loginWithPassword(page, users.manager);
    await page.goto("/account");

    await expect(page.getByText("Calendar sync")).toBeVisible();

    const input = page.getByLabel("Calendar subscription link");
    await expect(input).toBeVisible();
    const link = await input.inputValue();
    expect(link).toContain("/api/calendar/");
    expect(link).toMatch(/\.ics$/);
  });

  test("the public feed serves a valid ICS for a good token and 404s a bad one", async ({ page }) => {
    // Visiting /account mints the token; read it straight from the DB to be robust.
    await loginWithPassword(page, users.manager);
    await page.goto("/account");
    await expect(page.getByText("Calendar sync")).toBeVisible();

    const [profile] = await rest<{ calendar_feed_token: string | null }[]>(
      `profiles?select=calendar_feed_token&email=eq.${encodeURIComponent(users.manager)}`,
    );
    const token = profile?.calendar_feed_token;
    expect(token, "the manager's calendar token was minted on first account visit").toBeTruthy();

    // No session needed — the token is the gate. page.request still hits the app origin.
    const ok = await page.request.get(`/api/calendar/${token}.ics`);
    expect(ok.status()).toBe(200);
    expect(ok.headers()["content-type"]).toContain("text/calendar");
    const body = await ok.text();
    expect(body.startsWith("BEGIN:VCALENDAR")).toBeTruthy();
    expect(body).toContain("PRODID");
    expect(body).toContain("BEGIN:VEVENT");
    expect(body).toContain("END:VCALENDAR");

    const notFound = await page.request.get("/api/calendar/not-a-real-token.ics");
    expect(notFound.status()).toBe(404);
  });
});
