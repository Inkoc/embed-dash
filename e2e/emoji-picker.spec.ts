import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fakeEmoji } from "./fake-discord.js";

const preview = (page: Page) => page.getByTestId("preview-embed");

test("the emoji picker inserts Unicode and server emoji that the preview shows", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // Custom emoji images come from Discord's CDN; the test never leaves the machine.
  await page.route("https://cdn.discordapp.com/emojis/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="20" fill="teal"/></svg>',
    }),
  );
  await page.goto("/");
  const description = page.getByLabel("Description", { exact: true });
  await description.fill("Ship it ");
  const toolbar = page.getByRole("toolbar", { name: "Format Description" });
  await toolbar.getByRole("button", { name: "Emoji" }).click();

  const picker = page.getByRole("group", { name: "Insert an emoji" });
  const search = picker.getByLabel("Search emoji");
  await expect(search).toBeFocused();
  await expect(
    picker.getByRole("region", { name: "Lanternfall Community" }),
  ).toBeVisible();
  await expect(
    picker.getByRole("region", { name: "Smileys & emotion" }),
  ).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .include('[aria-label="Insert an emoji"]')
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations.map((v) => v.id),
  ).toEqual([]);

  await search.fill("bangbang");
  await expect(
    picker.getByRole("region", { name: "Results" }).getByRole("button").first(),
  ).toHaveAccessibleName("double exclamation mark");
  await search.press("Enter");
  await expect(picker).toBeHidden();
  await expect(description).toBeFocused();
  await expect(description).toHaveValue("Ship it ‼️");

  await description.press("End");
  await description.pressSequentially(" and ");
  await toolbar.getByRole("button", { name: "Emoji" }).click();
  // The last pick comes first.
  await expect(
    picker.getByRole("region", { name: "Recently used" }).getByRole("button"),
  ).toHaveAccessibleName("double exclamation mark");
  await search.fill("a");
  await search.press("ArrowDown");
  await expect(picker.getByRole("button", { name: ":a:" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(description).toHaveValue(
    `Ship it ‼️ and <:a:${fakeEmoji[0]!.id}>`,
  );
  await expect(description).toBeFocused();

  await expect(preview(page)).toContainText("Ship it ‼️ and");
  // A one-letter name renders as the emoji, as in Discord.
  await expect(preview(page).getByRole("img", { name: ":a:" })).toBeVisible();

  // Escape closes the picker and returns to the text.
  await toolbar.getByRole("button", { name: "Emoji" }).click();
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(description).toBeFocused();
  expect(errors).toEqual([]);
});
