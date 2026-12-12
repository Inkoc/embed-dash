import { expect, test, type Page } from "@playwright/test";

const tray = (page: Page) => page.getByRole("complementary", { name: "Tray" });
const drawer = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

async function compose(page: Page, text: string) {
  await page.goto("/");
  await page.locator("#in-content").fill(text);
  await page.getByLabel("Title", { exact: true }).fill("Notice");
  await page.getByRole("link", { name: "Send", exact: true }).click();
}

test("@everyone in the text with notifications off warns; one click turns it on and the send carries it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await compose(page, "Maintenance tonight, @everyone");
  await drawer(page, "Lanternfall Modding Guild")
    .getByRole("checkbox", { name: "release-notes" })
    .check();

  const note = tray(page).locator(
    "[data-delivery-options] [data-mention-note]",
  );
  await expect(note).toContainText("mentions @everyone or @here");
  await note.getByRole("button", { name: "Turn on Everyone" }).click();
  await expect(
    tray(page).getByRole("checkbox", { name: /Everyone/ }),
  ).toBeChecked();
  await expect(note).toHaveCount(0);

  await tray(page).getByRole("button", { name: "Send to 1 channel" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send to 1 channel" })
    .click();
  await expect(tray(page)).toContainText("Every copy arrived.");
  const messages = (await (
    await page.request.get("/__test/messages")
  ).json()) as {
    payload: { content?: string; allowed_mentions?: { parse: string[] } };
  }[];
  expect(
    messages.some(
      (m) =>
        m.payload.content?.includes("@everyone") &&
        m.payload.allowed_mentions?.parse.includes("everyone"),
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("a channel where the bot can't mention @everyone is flagged once those pings are on", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await compose(page, "Hello");
  const events = drawer(page, "Lanternfall Community").getByRole("checkbox", {
    name: "events",
  });
  await expect(events).not.toHaveAccessibleDescription(/can’t mention/);
  await events.check();
  await tray(page)
    .getByRole("checkbox", { name: /Everyone/ })
    .check();
  await expect(events).toHaveAccessibleDescription(/can’t mention @everyone/);
  await expect(
    drawer(page, "Lanternfall Community").locator("p[data-warn]"),
  ).toBeVisible();
  // Posting is still allowed.
  await expect(events).toBeChecked();
});

test("mentions only inside an embed are flagged in the composer and the send step, on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page
    .getByLabel("Description", { exact: true })
    .fill("Welcome <@100000000000000001>");
  await expect(
    page.locator("[data-mention-note='embed']").first(),
  ).toContainText("Discord never notifies from inside an embed");
  await page.getByRole("link", { name: "Send", exact: true }).click();
  await drawer(page, "Lanternfall Modding Guild")
    .getByRole("checkbox", { name: "release-notes" })
    .check();
  await tray(page).getByRole("button", { name: /Show/ }).click();
  await expect(
    tray(page).locator("[data-delivery-options] [data-mention-note='embed']"),
  ).toBeVisible();
  await tray(page).getByRole("button", { name: "Send to 1 channel" }).click();
  await expect(
    page.getByRole("dialog").locator("[data-mention-note='embed']"),
  ).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
});
