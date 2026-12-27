import { expect, test, type Page } from "@playwright/test";
import { loginWithPassword } from "../helpers/auth.mts";
import { engagements, item, items, mainEngagement, rest, type ItemRow } from "../helpers/data.mts";
import { users } from "../helpers/env.mts";

/* Runs before 09, which moves the main engagement to another client. */
/** A tilted sheet of paper on a dark desk, drawn in the browser. */
async function photo(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 1200; c.height = 1500;
    const g = c.getContext("2d")!;
    g.fillStyle = "#3a2f28"; g.fillRect(0, 0, c.width, c.height);
    g.translate(600, 750); g.rotate(0.07);
    g.fillStyle = "#f4f1ea"; g.fillRect(-420, -590, 840, 1180);
    g.fillStyle = "#222"; g.font = "bold 44px sans-serif"; g.fillText("BANK CONFIRMATION", -330, -470);
    for (let i = 0; i < 16; i++) g.fillRect(-330, -380 + i * 52, 560 - (i % 4) * 60, 9);
    return c.toDataURL("image/jpeg", 0.92);
  });
  return Buffer.from(url.split(",")[1]!, "base64");
}

test.describe.serial("bridge tools", () => {
  let main: string;
  let target: ItemRow;
  let fileId: string;

  test.beforeAll(async () => {
    main = (await mainEngagement()).id;
    target = (await items(main, "&status=eq.requested&is_critical=eq.false&is_locked=eq.false"))[0]!;
  });

  test("a client scans two pages with the camera and submits one PDF", async ({ page }) => {
    await loginWithPassword(page, users.clientFc);
    await page.goto(`/portal/${main}?tab=requests&item=${target.id}`);
    await page.getByRole("button", { name: "Scan with camera" }).click();
    const scan = page.getByRole("dialog", { name: "Scan a document" });
    await expect(scan.getByRole("button", { name: "Capture" })).toBeEnabled();
    await scan.locator('input[type="file"]').setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: await photo(page) });
    await expect(page.getByText("The page was found")).toBeVisible();
    await page.getByRole("button", { name: "Use this page" }).click();
    await page.getByRole("button", { name: "Capture next page" }).click();
    await page.getByRole("button", { name: "Use this page" }).click();
    await page.getByLabel("File name").fill("Bank confirmation");
    await page.getByRole("button", { name: "Add 2 pages as PDF" }).click();
    await expect(page.getByText("Ready to submit (1)")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Submit to engagement team" }).click();
    await expect.poll(async () => (await item(target.id)).status).toBe("submitted");
    const [file] = await rest<{ id: string; file_name: string; mime_type: string }[]>(`request_item_files?select=id,file_name,mime_type&request_item_id=eq.${target.id}`);
    expect(file).toMatchObject({ file_name: "Bank confirmation.pdf", mime_type: "application/pdf" });
    fileId = file!.id;
    const pdf = await page.request.get(`/api/files/${fileId}`);
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("staff annotate the document, go back to the original and restore", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await loginWithPassword(page, users.lead);
    await page.goto(`/engagements/${main}?tab=requests&item=${target.id}`);
    await page.getByRole("button", { name: "Copy reference link to Bank confirmation.pdf" }).first().click();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(new RegExp(`/d/${fileId}$`));
    await page.goto(link);
    await expect(page).toHaveURL(new RegExp(`/documents/${fileId}$`));
    const first = page.locator('[data-page="1"]');
    await expect(page.locator('[data-page="2"]')).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Highlight" }).click();
    const box = (await first.boundingBox())!;
    await page.mouse.move(box.x + 80, box.y + 90); await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 120, { steps: 4 }); await page.mouse.move(box.x + 330, box.y + 130, { steps: 4 }); await page.mouse.up();
    await expect(first.locator("rect")).toHaveCount(1);
    await page.getByRole("button", { name: "Reference tag" }).click();
    await page.mouse.click(box.x + 350, box.y + 200);
    await page.getByLabel(/Working paper reference/).fill("B2.1/4");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(first.getByText("B2.1/4")).toBeVisible();
    await page.getByRole("button", { name: "Original", exact: true }).click();
    await expect(first.getByText("B2.1/4")).toHaveCount(0);
    await page.getByRole("button", { name: "Annotated", exact: true }).click();
    await page.getByRole("button", { name: "Revert to original" }).click();
    await expect(first.locator("rect")).toHaveCount(0);
    await page.getByRole("button", { name: "Restore 2" }).click();
    await expect(first.getByText("B2.1/4")).toBeVisible();
    await expect(first.locator("rect")).toHaveCount(1);
  });

  test("the reference link takes a client to the request, not to the annotations", async ({ page }) => {
    await loginWithPassword(page, users.clientFc);
    await page.goto(`/d/${fileId}`);
    await expect(page).toHaveURL(new RegExp(`/portal/${main}\\?item=${target.id}`));
    await page.goto(`/documents/${fileId}`);
    await expect(page).toHaveURL(/\/portal/);
    await expect(page.getByText("B2.1/4")).toHaveCount(0);
  });

  test("waiving a request takes it off the client's outstanding count", async ({ page, browser }) => {
    const [critical] = await items(main, "&status=eq.requested&is_critical=eq.true&is_waived=eq.false&is_locked=eq.false");
    expect(critical, "an open critical request in the seed").toBeTruthy();
    const client = await (await browser.newContext()).newPage();
    await loginWithPassword(client, users.clientFc);
    const outstanding = async () => {
      await client.goto(`/portal/${main}`);
      return Number((await client.getByRole("tab", { name: /^Outstanding/ }).innerText()).replace(/\D/g, ""));
    };
    const before = await outstanding();
    await loginWithPassword(page, users.lead);
    await page.goto(`/engagements/${main}?tab=requests&item=${critical!.id}`);
    await page.getByRole("button", { name: "Waive", exact: true }).click();
    await page.getByPlaceholder("Required").fill("Covered by the group auditor");
    await page.getByRole("button", { name: "Waive item" }).click();
    await expect(page.getByText("Critical item waived")).toBeVisible();
    expect(await outstanding()).toBe(before - 1);
    await client.getByRole("tab", { name: /^Complete/ }).click();
    await expect(client.getByRole("button", { name: new RegExp(critical!.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first()).toContainText("No longer needed");
  });

  test("last year's accepted documents roll forward and can be taken off again", async ({ page }) => {
    const draft = (await engagements()).find((e) => e.clients?.name === "Adebayo Foods Plc" && e.status === "draft");
    expect(draft, "a draft for the same client in the seed").toBeTruthy();
    await loginWithPassword(page, users.superAdmin);
    await page.goto(`/engagements/${draft!.id}?tab=requests`);
    await page.getByRole("button", { name: "Roll forward" }).click();
    const dialog = page.getByRole("dialog", { name: "Roll forward from the prior year" });
    await expect(dialog.getByRole("checkbox").first()).toBeVisible();
    const toggle = dialog.getByRole("button", { name: "Select all" });
    if (await toggle.isVisible()) await toggle.click();
    await dialog.getByRole("button", { name: /^Roll forward \d+/ }).click();
    await expect(page.getByText(/filled from the prior year/)).toBeVisible();
    const [carried] = await rest<{ request_item_id: string }[]>(`request_item_carried_files?select=request_item_id&engagement_id=eq.${draft!.id}`);
    expect((await item(carried!.request_item_id)).status).toBe("accepted");
    await page.goto(`/engagements/${draft!.id}?tab=requests&item=${carried!.request_item_id}`);
    await expect(page.getByText(/Already on file from FY\d{4}/)).toBeVisible();
    await page.getByRole("button", { name: "Ask for it again" }).click();
    await expect.poll(async () => (await item(carried!.request_item_id)).status).toBe("requested");
  });

  test("a library checklist is proposed for the client's industry", async ({ page }) => {
    const [client] = await rest<{ id: string }[]>("clients?select=id&name=eq.Adebayo%20Distribution%20Ltd");
    const [industry] = await rest<{ id: string; name: string }[]>("industries?select=id,name&is_active=eq.true&order=sort_order&limit=1");
    await rest(`clients?id=eq.${client!.id}`, { method: "PATCH", body: JSON.stringify({ industry_id: industry!.id }) });
    await loginWithPassword(page, users.superAdmin);
    await page.goto("/admin/checklist/library");
    await page.getByRole("button", { name: "New checklist" }).click();
    await page.getByLabel("Name").fill("Agro audit list");
    await page.getByLabel("Industry").selectOption({ label: industry!.name });
    await page.getByLabel("Start from").selectOption({ label: "Blank list" });
    await page.getByRole("button", { name: "Create checklist" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Agro audit list" })).toBeVisible();
    await page.getByRole("button", { name: "Add request" }).click();
    await page.getByLabel("Code").fill("agr-01");
    await page.getByLabel("Folder").fill("Biological assets");
    await page.getByLabel("Title").fill("Livestock and crop count sheets");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("AGR-01")).toBeVisible();
    await page.getByLabel("Checklist file").setInputFiles({
      name: "agro.csv", mimeType: "text/csv", buffer: Buffer.from("code,title,folder,critical,priority\nAGR-02,Harvest valuation report,Biological assets,yes,important\nAGR-03,,Biological assets,no,normal\n"),
    });
    await expect(page.getByText("1 added, 0 updated, 1 skipped")).toBeVisible();
    await page.getByRole("button", { name: "Close" }).first().click();
    await expect(page.getByText("AGR-02")).toBeVisible();

    const year = new Date().getFullYear() + 2;
    await page.goto(`/engagements/new?client=${client!.id}&year=${year}`);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Team lead (required)").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("Start from").locator("option:checked")).toHaveText("Agro audit list (2 items)");
    await expect(page.getByText("2 items selected (1 critical)")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Create engagement" }).click();
    await page.waitForURL(/\/engagements\/[0-9a-f-]{36}/);
    await expect(page.getByText("Livestock and crop count sheets")).toBeVisible();
    await expect(page.getByText("Biological assets").first()).toBeVisible();
  });
});
