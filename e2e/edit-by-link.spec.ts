import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { fakeGuilds } from "./fake-discord.js";

const releaseNotes = fakeGuilds[1].channels.find(
  (c) => c.name === "release-notes",
)!.id;

async function seed(
  request: APIRequestContext,
  baseURL: string,
  message: { content?: string; embeds?: object[] },
) {
  const session = (await request.get("/api/session").then((r) => r.json())) as {
    csrfToken: string;
  };
  const response = await request.post("/api/test/seed-message", {
    headers: { "x-csrf-token": session.csrfToken, origin: baseURL },
    data: { channel: releaseNotes, ...message },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string; link: string };
}

test("edit a message the app didn't send by pasting its link", async ({
  page,
  request,
  baseURL,
}) => {
  const title = `Modding toolkit ${Date.now()}`;
  const { link } = await seed(request, baseURL!, {
    content: "Toolkit 2.1 is out.",
    embeds: [{ title, description: "Posted before this app existed." }],
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/history");
  await page
    .getByRole("button", { name: "Edit a message by link", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Edit a message by link" });
  const field = dialog.getByLabel("Message link or IDs");
  await expect(field).toBeFocused();

  // Wrong input is explained at the field before anything is asked of Discord.
  await field.fill("not a link");
  await field.blur();
  await expect(dialog).toContainText("isn’t a message link or a pair of IDs");
  await dialog.getByRole("button", { name: "Open message" }).click();
  await expect(field).toBeFocused();

  // A message in a channel the bot can't read says so.
  const hidden = fakeGuilds[1].channels.find((c) => c.name === "staff-only")!;
  await field.fill(
    `https://discord.com/channels/${fakeGuilds[1].id}/${hidden.id}/1311234567890999999`,
  );
  await dialog.getByRole("button", { name: "Open message" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "The bot can’t see that channel",
  );

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme",
      colorScheme,
    );
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(results.violations.map((v) => v.id)).toEqual([]);
  }

  await field.fill(link);
  await dialog.getByRole("button", { name: "Open message" }).click();
  await expect(
    page.getByRole("heading", { name: "Edit sent message" }),
  ).toBeFocused();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  // The embed was posted without a side colour and stays that way.
  await expect(page.getByLabel("Side colour", { exact: true })).toHaveValue("");
  await expect(
    page.getByRole("list", { name: "Original channels" }),
  ).toContainText("#release-notes");
  await page.getByLabel("Title", { exact: true }).fill(`${title} (revised)`);
  await page.getByRole("button", { name: "Save updates", exact: true }).click();
  await expect(page.getByText("Updated", { exact: true })).toBeVisible();

  // Discord holds the new wording.
  const messages = (await request
    .get("/__test/messages")
    .then((r) => r.json())) as {
    channelId: string;
    payload: { embeds?: { title?: string; color?: number }[] };
  }[];
  const saved = messages.find(
    (m) =>
      m.channelId === releaseNotes &&
      m.payload.embeds?.[0]?.title === `${title} (revised)`,
  );
  expect(saved).toBeTruthy();
  expect(saved!.payload.embeds![0]).not.toHaveProperty("color");

  // And History now holds it, to find and edit again.
  await page.getByRole("button", { name: "Close editor", exact: true }).click();
  await page.getByRole("link", { name: "History", exact: true }).click();
  await page
    .getByRole("searchbox", { name: "Search history" })
    .fill(`${title} (revised)`);
  const entry = page.getByRole("link", { name: new RegExp(title) });
  await expect(entry).toContainText("Opened from a link");
  await expect(entry).toContainText("#release-notes");
  await expect(entry).toContainText("All sent");
  await entry.click();
  await expect(
    page.getByText("Opened from a Discord link, not sent from here."),
  ).toBeVisible();
  await expect(
    page.getByRole("article", { name: "Message preview" }),
  ).toContainText(`${title} (revised)`);
  await expect(
    page.getByRole("link", { name: /Open in Discord/ }),
  ).toBeVisible();
});

test("a link to a missing message is refused with its reason, on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("/history");
  await page
    .getByRole("button", { name: "Edit a message by link", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Edit a message by link" });
  await dialog
    .getByLabel("Message link or IDs")
    .fill(`${releaseNotes} 1311234567890999999`);
  await dialog.getByRole("button", { name: "Open message" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "no message with that ID",
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(360);
  for (const button of await dialog.getByRole("button").all())
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Edit a message by link", exact: true }),
  ).toBeFocused();
});
