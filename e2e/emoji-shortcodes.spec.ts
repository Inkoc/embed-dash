import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fakeEmoji } from "./fake-discord.js";

const preview = (page: Page) => page.getByTestId("preview-embed");
const undo = process.platform === "darwin" ? "Meta+z" : "Control+z";

test("typing a shortcode turns into the emoji in the field and the preview", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("https://cdn.discordapp.com/emojis/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="20" fill="teal"/></svg>',
    }),
  );
  await page.goto("/");
  const description = page.getByLabel("Description", { exact: true });
  await description.click();
  await description.pressSequentially("Ship it :bang");

  const list = page.getByRole("listbox", { name: "Emoji suggestions" });
  await expect(
    list.getByRole("option", { name: ":bangbang: double exclamation mark" }),
  ).toBeVisible();
  await expect(description).toHaveAttribute("aria-activedescendant", /.+/);
  expect(
    (
      await new AxeBuilder({ page })
        .include("main")
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations.map((v) => v.id),
  ).toEqual([]);

  await description.pressSequentially("bang:");
  await expect(list).toBeHidden();
  await expect(description).toHaveValue("Ship it ‼️");
  await expect(preview(page)).toContainText("Ship it ‼️");

  // Undo takes back the replacement and leaves what was typed.
  await page.keyboard.press(undo);
  await expect(description).toHaveValue("Ship it :bangbang:");
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(":");
  await expect(description).toHaveValue("Ship it ‼️");

  // The keyboard picks a server's emoji from the list.
  await page.keyboard.type(" :lantern");
  const party = list.getByRole("option", {
    name: ":lanternparty: Server emoji",
  });
  // The lantern itself ranks first; ↓ moves to the server's emoji.
  await expect(list.getByRole("option").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.keyboard.press("ArrowDown");
  await expect(party).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(description).toHaveValue(
    `Ship it ‼️ <a:lanternparty:${fakeEmoji[1]!.id}> `,
  );
  await expect(
    preview(page).getByRole("img", { name: ":lanternparty:" }),
  ).toBeVisible();

  // Inside inline code shortcodes stay as typed, as Discord shows them.
  await page.keyboard.type("`:bangbang:`");
  await expect(description).toHaveValue(
    `Ship it ‼️ <a:lanternparty:${fakeEmoji[1]!.id}> \`:bangbang:\``,
  );

  // Titles render emoji too, so their compact editor converts as well.
  const title = page.getByLabel("Title", { exact: true });
  await title.click();
  await title.pressSequentially("Party :tada:");
  await expect(title).toHaveValue("Party 🎉");
  expect(errors).toEqual([]);
});

test("on a phone with its keyboard up, the highlighted suggestion stays in sight", async ({
  page,
}) => {
  // 360 wide with an on-screen keyboard taking the lower half.
  await page.setViewportSize({ width: 360, height: 480 });
  await page.goto("/");
  const description = page.getByLabel("Description", { exact: true });
  await description.click();
  await description.pressSequentially("Ship it :ba");
  const list = page.getByRole("listbox", { name: "Emoji suggestions" });
  await expect(list.getByRole("option")).toHaveCount(8);

  /** The row is on screen and nothing (a pinned bar, the list's own edge) covers it. */
  const uncovered = () =>
    page.evaluate(() => {
      const row = document.querySelector(
        '[role="option"][aria-selected="true"]',
      )!;
      const box = row.getBoundingClientRect();
      const x = box.left + box.width / 2;
      return [box.top + 2, box.bottom - 2].every((y) => {
        const hit = document.elementFromPoint(x, y);
        return y > 0 && y < innerHeight && !!hit && row.contains(hit);
      });
    });
  for (let i = 0; i < 8; i++) {
    expect(await uncovered()).toBe(true);
    await page.keyboard.press("ArrowDown");
  }
  // Round to the first again.
  await expect(list.getByRole("option").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(await uncovered()).toBe(true);
});
