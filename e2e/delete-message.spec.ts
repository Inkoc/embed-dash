import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

test("delete a sent message through the History confirmation", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const title = `Maintenance ${crypto.randomUUID()}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("link", { name: "Send", exact: true }).click();
  await page
    .getByRole("region", { name: "Lanternfall Cup EU", exact: true })
    .getByRole("checkbox", { name: "news", exact: true })
    .check();
  await page
    .getByRole("complementary", { name: "Tray" })
    .getByRole("button", { name: "Send to 1 channel", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send to 1 channel", exact: true })
    .click();
  await expect(
    page
      .getByRole("complementary", { name: "Tray" })
      .getByText("Sent", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "History", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search history" }).fill(title);
  await expect(page).toHaveURL(/q=/);
  await page.getByRole("link", { name: new RegExp(title) }).click();
  const trigger = page.getByRole("button", { name: "Delete", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Delete this send?" });
  await expect(
    dialog.getByRole("checkbox", { name: "Also delete from Discord" }),
  ).toBeChecked();
  await expect(
    dialog.getByRole("button", { name: "Keep in History" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  const artifacts = join(homedir(), "forge-artifacts/embed-dash/issue-75");
  mkdirSync(artifacts, { recursive: true });
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.screenshot({ path: join(artifacts, `dialog-${width}.png`) });
  }
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Delete send" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  const result = page.getByRole("dialog", { name: "Send removed" });
  await expect(result.getByText("#news: Deleted")).toBeVisible();
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: join(artifacts, `results-${width}.png`) });
  }
  await result.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("heading", { name: "No matching sends" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
