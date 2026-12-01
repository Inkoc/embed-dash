import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectHeaderFits, expectPhoneHeaderFits, padViews } from "./header.js";

const preview = (page: Page) => page.getByTestId("preview-embed");
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 2, name, exact: true });

function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      errors.push(`${response.status()} ${response.url()}`);
  });
  return errors;
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  return results.violations.map((violation) => ({
    id: violation.id,
    targets: violation.nodes.map((node) => node.target.join(" ")),
  }));
}

test("editing title, description and colour updates the preview live", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.goto("/");
  await expect(page.getByRole("group", { name: "Show" })).toBeHidden();
  await page.getByLabel("Title", { exact: true }).fill("Server maintenance");
  await expect(preview(page)).toContainText("Server maintenance");
  await page
    .getByLabel("Description", { exact: true })
    .fill("The server restarts at 06:00 UTC.");
  await expect(preview(page)).toContainText(
    "The server restarts at 06:00 UTC.",
  );
  const hex = page.getByLabel("Side colour", { exact: true });
  await hex.fill("#3366ff");
  await expect(preview(page)).toHaveAttribute(
    "style",
    /--embed-color: #3366ff/,
  );
  await expect(hex).toHaveValue("#3366FF");
  // Counts stay hidden until a control has focus.
  const count = page.locator("[id$='-title-count']");
  await page.getByLabel("Description", { exact: true }).focus();
  await expect(count).toHaveCSS("opacity", "0");
  await page.getByLabel("Title", { exact: true }).focus();
  await expect(count).toHaveCSS("opacity", "1");
  expect(errors).toEqual([]);
});

test("markdown in the description renders formatted in the preview", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByLabel("Title", { exact: true }).fill("Patch notes");
  await page
    .getByLabel("Description", { exact: true })
    .fill(
      "## What's new\n**Faster** saves, __fewer__ crashes.\n- Tidal caves\n- A new [map](https://example.com/map)\n> Back up first\n||Secret boss||",
    );
  const embed = preview(page);
  await expect(embed.getByText("What's new")).toHaveCSS("font-weight", "700");
  await expect(embed.locator("strong", { hasText: "Faster" })).toBeVisible();
  await expect(embed.locator("u", { hasText: "fewer" })).toBeVisible();
  await expect(embed.getByRole("listitem")).toHaveText([
    "Tidal caves",
    "A new map",
  ]);
  await expect(embed.getByRole("link", { name: "map" })).toHaveAttribute(
    "href",
    "https://example.com/map",
  );
  await expect(embed.locator("blockquote")).toHaveText("Back up first");
  const spoiler = embed.getByRole("button", {
    name: "Spoiler, select to show",
  });
  await spoiler.click();
  await expect(spoiler).toBeHidden();
  await expect(embed.getByText("Secret boss")).toBeVisible();
  expect(await axe(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("a word in the title is bolded from its toolbar and shows bold in the preview", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const title = page.getByLabel("Title", { exact: true });
  await title.fill("Patch notes");
  await title.evaluate((input: HTMLInputElement) =>
    input.setSelectionRange(0, 5),
  );
  const toolbar = page.getByRole("toolbar", { name: "Format Title" });
  await expect(toolbar.getByRole("button")).toHaveCount(6);
  await toolbar.getByRole("button", { name: "Bold" }).click();
  await expect(title).toHaveValue("**Patch** notes");
  await expect(title).toBeFocused();
  await expect(preview(page).locator("strong", { hasText: "Patch" })).toHaveCSS(
    "font-weight",
    "700",
  );
  expect(await axe(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("pressing the control under a focused title or field name lands on the first click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start from an example" }).click();
  // A slow press: the tray's collapse (200ms) would finish before the release.
  const press = async (target: Locator) => {
    // Let the focused control's tray finish opening first.
    await page.waitForTimeout(300);
    const box = (await target.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(300);
    // Within the pressed button's own key-cap dip; the collapse would be about 50px.
    expect(
      Math.abs((await target.boundingBox())!.y - box.y),
    ).toBeLessThanOrEqual(2);
    await page.mouse.up();
  };

  await page.getByLabel("Title", { exact: true }).focus();
  await expect(
    page.getByRole("toolbar", { name: "Format Title" }),
  ).toBeVisible();
  const titleLink = page.getByRole("button", { name: /Title links to/ });
  await press(titleLink);
  await expect(titleLink).toHaveAttribute("aria-expanded", "true");

  await page
    .getByRole("button", { name: /^Field\s*1/ })
    .first()
    .click();
  await page.getByLabel("Name", { exact: true }).first().focus();
  const value = page.getByLabel("Value", { exact: true }).first();
  await press(value);
  await expect(value).toBeFocused();
});

test("titles stay single-line and their toolbar keeps the description's keyboard model", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const title = page.getByLabel("Title", { exact: true });
  await title.focus();
  await page.keyboard.insertText("Patch\nnotes");
  await page.keyboard.press("Enter");
  await page.evaluate(() => navigator.clipboard.writeText(" for\nwinter"));
  await page.keyboard.press("ControlOrMeta+v");
  await expect(title).toHaveValue(/winter/);
  await expect(title).not.toHaveValue(/\n/);
  await title.selectText();
  await page.keyboard.press("Control+b");
  await expect(title).not.toHaveValue(/\n/);
  await expect(title).toHaveValue(/^\*\*Patch.notes.*\*\*$/);

  // Tab moves into the toolbar at Bold; arrows, End and Home walk it, wrapping round.
  const tools = page.getByRole("toolbar", { name: "Format Title" });
  await page.keyboard.press("Tab");
  await expect(tools.getByRole("button", { name: "Bold" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tools.getByRole("button", { name: "Italic" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(tools.getByRole("button", { name: "Spoiler" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tools.getByRole("button", { name: "Bold" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tools.getByRole("button", { name: "Spoiler" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tools.getByRole("button", { name: "Bold" })).toBeFocused();
  // One tab stop: the next Tab leaves the toolbar.
  await page.keyboard.press("Tab");
  expect(
    await tools.evaluate((toolbar) => toolbar.contains(document.activeElement)),
  ).toBe(false);
});

test("the signed-in bar keeps to one line without overlap from tablet to wide desktop", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Compose", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("banner").getByText("Walking Skeleton Bot"),
  ).toBeVisible();
  await expectHeaderFits(page);
  // With room to spare beside four views, Shortcuts keeps its word.
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(
    page.getByRole("button", { name: "Shortcuts" }).getByText("Shortcuts"),
  ).toBeInViewport();
});

test("when the bot can't connect after the page loads, the bar refits around the failure", async ({
  page,
}) => {
  // Held briefly, so the bar first fits the connecting state and then has to refit.
  await page.route("/api/bot", async (route) => {
    await new Promise((done) => setTimeout(done, 300));
    await route.fulfill({
      status: 502,
      json: { code: "DISCORD_INVALID_TOKEN", error: "Token refused." },
    });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const banner = page.getByRole("banner");
  await expect(banner.getByText("Connecting to Discord…")).toBeVisible();
  // The bar names the cause in place of "Not connected", with the fix on hover.
  for (const width of [1280, 1600]) {
    await page.setViewportSize({ width, height: 800 });
    const status = banner.getByText("Bot token refused");
    await expect(status).toBeVisible();
    await expect(status).toHaveAttribute(
      "title",
      /Copy the token from the Bot page/,
    );
    await expectHeaderFits(page);
  }
  // On a tablet the bar keeps the failure or hands it to the notice, whichever
  // fits; either way the whole reason is there and nothing overlaps.
  await page.setViewportSize({ width: 768, height: 800 });
  await expectHeaderFits(page);
  await expect(
    page.getByRole("alert").filter({ visible: true }).first(),
  ).toContainText("Discord rejected the bot token.");
  // Short of room, the failure moves to the notice above the view, Retry and all.
  await page.setViewportSize({ width: 640, height: 800 });
  await expect(banner.getByText("Bot token refused")).toBeHidden();
  const notice = page.getByRole("main").getByRole("alert");
  await expect(notice).toContainText(
    "Not connected: Discord rejected the bot token. Copy the token from the Bot page of your application in the Discord developer portal (not the client secret or application ID), save it as the token secret and restart the app.",
  );
  const retry = notice.getByRole("button", { name: "Retry connection" });
  const box = (await retry.boundingBox())!;
  const area = (await notice.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  // The whole notice sits inside the window, with Retry inside the notice.
  expect(area.x).toBeGreaterThanOrEqual(0);
  expect(area.x + area.width).toBeLessThanOrEqual(640);
  expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width);
  await expectPhoneHeaderFits(page);
});

test("on phones the views take their own row, with or without Sign out, and hold four views", async ({
  page,
}) => {
  await page.goto("/templates");
  await expect(
    page.getByRole("heading", { name: "Templates", exact: true }),
  ).toBeVisible();
  await padViews(page, 4);
  await expectPhoneHeaderFits(page);
  // Local mode has no Sign out; the layout mustn't depend on it.
  await page.evaluate(() =>
    document.querySelector("[data-session-control]")?.remove(),
  );
  await expectPhoneHeaderFits(page);
});

test("the theme switch and the preview appearance are remembered separately and applied before first paint", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "light");
  const toggle = page.getByRole("switch", { name: "Dark theme" });
  const appearance = page.getByRole("combobox", {
    name: "Discord appearance",
  });
  const chat = page.getByRole("article", { name: "Message preview" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  // Discord's dark chat by default, inside the light app.
  await expect(appearance).toHaveValue("dark");
  await expect(chat).toHaveCSS("background-color", "rgb(49, 51, 56)");
  await toggle.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(chat).toHaveCSS("background-color", "rgb(49, 51, 56)");
  await appearance.selectOption("light");
  await expect(chat).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(appearance).toHaveValue("light");
  // With the app's scripts blocked, only the inline pre-paint script can set them.
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(html).toHaveAttribute("data-preview", "light");
});

test("view switching never waits: clicks land during transitions", async ({
  page,
}) => {
  await page.goto("/");
  // Count view transitions; navigation must never start one.
  await page.evaluate(() => {
    const counted = window as unknown as { transitions: number };
    const original = document.startViewTransition.bind(document);
    counted.transitions = 0;
    document.startViewTransition = (callback) => {
      counted.transitions++;
      return original(callback);
    };
  });
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Send" }).click();
  await nav.getByRole("link", { name: "Compose" }).click();
  await nav.getByRole("link", { name: "Send" }).click();
  await expect(page).toHaveURL(/\/send$/);
  await expect(heading(page, "Send")).toBeVisible();
  // Navigation never uses a view transition, so nothing can swallow a click.
  expect(
    await page.evaluate(
      () => (window as unknown as { transitions: number }).transitions,
    ),
  ).toBe(0);
  // The theme wipe does use one; a click during it still reaches the page.
  await page.getByRole("switch", { name: "Dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/theme-wipe/);
  // force: a real click at the link's position, without waiting for the wipe to end
  await nav.getByRole("link", { name: "Compose" }).click({ force: true });
  await expect(page).toHaveURL(/\/$/);
  await expect(heading(page, "Compose")).toBeVisible();
});

test("keyboard shortcuts move between views and list themselves", async ({
  page,
}) => {
  await page.goto("/");
  // A blank draft can't go forward; the example can.
  await page.getByRole("button", { name: "Start from an example" }).click();
  await page.getByLabel("Title", { exact: true }).focus();
  await page.keyboard.press("Alt+2");
  await expect(page).toHaveURL(/\/$/);
  await page.keyboard.press("Control+Enter");
  await expect(page).toHaveURL(/\/send$/);
  await expect(heading(page, "Send")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/$/);
  await expect(heading(page, "Compose")).toBeFocused();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Go forward: from Compose to Send");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  // Typing a question mark in a field is just typing.
  await page.getByLabel("Title", { exact: true }).fill("");
  await page.getByLabel("Title", { exact: true }).pressSequentially("Why?");
  await expect(dialog).toBeHidden();
  await expect(preview(page)).toContainText("Why?");
});

test("the preview resizes by drag, keys and presets", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const handle = page.getByRole("separator", { name: "Resize preview" });
  await expect(handle).toHaveAttribute("aria-valuenow", "640");
  await page.getByRole("button", { name: "Phone" }).click();
  await expect(handle).toHaveAttribute("aria-valuenow", "360");
  await expect(page.getByRole("button", { name: "Phone" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(handle).toHaveAttribute("aria-valuenow", "376");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(handle).toHaveAttribute("aria-valuenow", "320");
  await page.keyboard.press("End");
  const max = Number(await handle.getAttribute("aria-valuemax"));
  await expect(handle).toHaveAttribute("aria-valuenow", String(max));
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  await expect(handle).toHaveAttribute("aria-valuenow", String(max - 200));
  await page.getByRole("button", { name: "Desktop" }).click();
  await expect(handle).toHaveAttribute("aria-valuenow", "640");
});

test("embeds keep Discord's widths at both presets, and a large image runs under the thumbnail", async ({
  page,
}) => {
  const picture = (width: number, height: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#456"/></svg>`;
  await page.route("https://pictures.example/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: route.request().url().endsWith("wide.svg")
        ? picture(1600, 900)
        : route.request().url().endsWith("tall.svg")
          ? picture(400, 1000)
          : picture(256, 256),
    }),
  );
  const embed = (overrides: object) => ({
    color: "#e8a33d",
    title: "Harbour server",
    url: "",
    description: "",
    author: { name: "", url: "", iconUrl: "" },
    thumbnail: "",
    image: "",
    fields: [],
    footer: { text: "", iconUrl: "" },
    timestamp: "",
    ...overrides,
  });
  await page.addInitScript(
    (draft) => localStorage.setItem("embed-dash:draft", JSON.stringify(draft)),
    {
      content: "",
      attachments: [],
      embeds: [
        embed({ description: "Short." }),
        embed({
          description:
            "The harbour server restarts at six for the season update, so finish your voyage before then.",
        }),
        embed({
          thumbnail: "https://pictures.example/thumb.svg",
          image: "https://pictures.example/wide.svg",
          footer: { text: "Made by the crew", iconUrl: "" },
        }),
        embed({
          thumbnail: "https://pictures.example/thumb.svg",
          footer: { text: "Made by the crew", iconUrl: "" },
        }),
        // A full embed: long text, fields, a code block and a list beside the
        // thumbnail, then a large landscape image and a footer.
        embed({
          thumbnail: "https://pictures.example/thumb.svg",
          image: "https://pictures.example/wide.svg",
          footer: { text: "Made by the crew", iconUrl: "" },
          fields: [
            {
              name: "Server address",
              value: "```\nplay.harbour.example\n```",
              inline: false,
            },
            {
              name: "Install",
              value:
                "1. Install the launcher\n2. Double-click `Harbour.pack`, or drag the downloaded `Harbour.zip` into the launcher window\n3. Set `Maximum memory` to `12288 MB` if your system has 16 GB of memory or more",
              inline: false,
            },
            { name: "Region", value: "Europe", inline: true },
            { name: "Mode", value: "Survival", inline: true },
            { name: "Slots", value: "40", inline: true },
          ],
        }),
        // A tall image is shown at most 300px high, too narrow to set the width.
        embed({
          description:
            "The harbour server restarts at six for the season update, so finish your voyage before then.",
          image: "https://pictures.example/tall.svg",
        }),
      ],
    },
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Desktop", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const [short, long, pictures, thumbOnly, full, tall] =
    await preview(page).all();
  const width = async (locator: Locator) =>
    (await locator.boundingBox())!.width;
  // A short embed fits its text; a long one stops at Discord's 516px of
  // content and padding, plus the 4px bar.
  expect(await width(short!)).toBeLessThan(300);
  expect(await width(long!)).toBe(520);
  const image = pictures!.getByRole("img", { name: "Embed image" });
  const thumbnail = pictures!.getByRole("img", { name: "Embed thumbnail" });
  await expect(image).toHaveJSProperty("complete", true);
  // The image keeps its 400px cap rather than stretching the embed, and sits
  // below the thumbnail, starting at the text's left edge.
  expect(await width(image)).toBe(400);
  expect(await width(pictures!)).toBe(432);
  const imageBox = (await image.boundingBox())!;
  const thumbBox = (await thumbnail.boundingBox())!;
  const titleBox = (await pictures!.getByText("Harbour server").boundingBox())!;
  expect(imageBox.y).toBeGreaterThan(thumbBox.y + thumbBox.height);
  expect(imageBox.x).toBe(titleBox.x);
  expect(imageBox.x + imageBox.width).toBeGreaterThan(thumbBox.x);
  // The thumbnail starts 10px below the embed's top edge.
  expect(thumbBox.y - (await pictures!.boundingBox())!.y).toBe(10);
  // The footer follows the image across the embed; without an image it stays
  // in the text column beside the thumbnail, leaving no gap above it.
  const footerBox = async (locator: Locator) =>
    (await locator.getByText("Made by the crew").boundingBox())!;
  expect((await footerBox(pictures!)).y).toBeGreaterThan(
    imageBox.y + imageBox.height,
  );
  const besideThumb = (await thumbOnly!
    .getByRole("img", { name: "Embed thumbnail" })
    .boundingBox())!;
  const footerBeside = await footerBox(thumbOnly!);
  expect(footerBeside.y).toBeLessThan(besideThumb.y + besideThumb.height);
  expect(footerBeside.x + footerBeside.width).toBeLessThanOrEqual(
    besideThumb.x,
  );

  // A full embed is as wide as its 400px image plus bar and padding, however
  // long its text: the text column wraps beside the thumbnail instead of
  // widening the embed, and three inline fields still share a row.
  const fullImage = full!.getByRole("img", { name: "Embed image" });
  await expect(fullImage).toHaveJSProperty("complete", true);
  expect(await width(fullImage)).toBe(400);
  await expect.poll(async () => width(full!)).toBe(432);
  const fullThumb = (await full!
    .getByRole("img", { name: "Embed thumbnail" })
    .boundingBox())!;
  const install = (await full!.getByRole("list").boundingBox())!;
  expect(install.x + install.width).toBeLessThanOrEqual(fullThumb.x);
  const region = (await full!.getByText("Region").boundingBox())!;
  const slots = (await full!.getByText("Slots").boundingBox())!;
  expect(slots.y).toBe(region.y);
  // A tall image is fitted to 120 by 300 and leaves the width to the text.
  const tallImage = tall!.getByRole("img", { name: "Embed image" });
  await expect(tallImage).toHaveJSProperty("complete", true);
  const tallBox = (await tallImage.boundingBox())!;
  expect([tallBox.width, tallBox.height]).toEqual([120, 300]);
  expect(await width(tall!)).toBe(520);

  // At the Phone preset an embed with enough text fills the message body, and
  // the image shrinks to the room inside the embed.
  await page.getByRole("button", { name: "Phone", exact: true }).click();
  const body = await long!.evaluate((el) => {
    const parent = getComputedStyle(el.parentElement!);
    return (
      el.parentElement!.clientWidth -
      parseFloat(parent.paddingLeft) -
      parseFloat(parent.paddingRight)
    );
  });
  await expect.poll(async () => width(long!)).toBeCloseTo(body, 0);
  expect(await width(long!)).toBeLessThan(520);
  expect(await width(pictures!)).toBeCloseTo(body, 0);
  expect(await width(image)).toBeLessThan(400);
  expect(await width(full!)).toBeCloseTo(body, 0);
  expect(await width(fullImage)).toBeLessThan(400);
  expect((await image.boundingBox())!.x + (await width(image))).toBeLessThan(
    (await pictures!.boundingBox())!.x + (await width(pictures!)),
  );
});

test("the composer passes axe and loads cleanly under the CSP", async ({
  page,
}) => {
  const errors = collectErrors(page);
  // Settled motion, so axe measures final colours rather than a frame mid-fade.
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("banner")).toContainText("Walking Skeleton Bot");
  await expect(heading(page, "Compose")).toBeVisible();
  expect(
    await page.evaluate(() => document.fonts.check("1rem 'Atkinson Next'")),
  ).toBe(true);
  expect(await axe(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await axe(page)).toEqual([]);
  // Every Discord appearance keeps the preview's contrast.
  await page.getByRole("button", { name: "Start from an example" }).click();
  const appearance = page.getByRole("combobox", {
    name: "Discord appearance",
  });
  for (const name of ["light", "darker", "darkest"]) {
    await appearance.selectOption(name);
    await expect(page.locator("html")).toHaveAttribute("data-preview", name);
    expect(await axe(page)).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("at 360 px long field names wrap beside a thumbnail, and a linked title stays legible", async ({
  page,
}) => {
  const word = "Antidisestablishmentarianism";
  const embed = {
    color: "#e8a33d",
    title: "Opens `v2` <t:1700000000:R> ||soon||",
    url: "https://example.com/notes",
    description: "",
    author: { name: "", url: "", iconUrl: "" },
    // A file that isn't attached: the thumbnail placeholder takes the right
    // edge without any network request.
    thumbnail: "attachment://missing.png",
    image: "",
    fields: [
      { name: word, value: `${word}${word}`, inline: true },
      { name: word, value: "Two", inline: true },
      { name: `${word}${word}`, value: "Full", inline: false },
    ],
    footer: { text: word.repeat(3), iconUrl: "" },
    timestamp: "",
  };
  await page.addInitScript(
    (draft) => localStorage.setItem("embed-dash:draft", JSON.stringify(draft)),
    { content: "", attachments: [], embeds: [embed] },
  );
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await page
    .getByRole("group", { name: "Show" })
    .getByRole("button", { name: "Preview" })
    .click();
  await expect(preview(page)).toBeVisible();
  await preview(page)
    .getByRole("button", { name: "Spoiler, select to show" })
    .click();
  const overflowing = () =>
    preview(page).evaluate((root) =>
      [...root.querySelectorAll("[style*='grid-column'] > *, p")]
        .filter((el) => el.scrollWidth > el.clientWidth)
        .map((el) => el.textContent),
    );
  expect(await overflowing()).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await axe(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await axe(page)).toEqual([]);
});

test("at 320 px the action bar keeps its count and Choose channels on one line each", async ({
  page,
}) => {
  // One line of text: its rects all share a top.
  const lines = (selector: string) =>
    page.evaluate((selector) => {
      const element = document.querySelector(selector)!;
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set(
        [...range.getClientRects()]
          .filter((rect) => rect.width > 1)
          .map((rect) => Math.round(rect.top)),
      ).size;
    }, selector);
  const embed = (description: string, fields: number) => ({
    color: "#e8a33d",
    title: "",
    url: "",
    description,
    author: { name: "", url: "", iconUrl: "" },
    thumbnail: "",
    image: "",
    fields: Array.from({ length: fields }, () => ({
      name: "A",
      value: "b".repeat(999),
      inline: false,
    })),
    footer: { text: "", iconUrl: "" },
    timestamp: "",
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  // A four-digit count, then the most an embed set may hold.
  for (const [draft, count] of [
    [embed("a".repeat(1001), 0), "1,001"],
    [embed("a".repeat(4000), 2), "6,000"],
  ] as const) {
    await page.evaluate(
      (draft) =>
        localStorage.setItem(
          "embed-dash:draft",
          JSON.stringify({ content: "", attachments: [], embeds: [draft] }),
        ),
      draft,
    );
    await page.reload();
    await expect(page.locator("#action-meta")).toContainText(count);
    expect(await lines("#action-meta"), count).toBe(1);
    expect(await lines("#action-meta + *"), count).toBe(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("at 360 px the composer stacks without horizontal scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const show = page.getByRole("group", { name: "Show" });
  await expect(page.getByLabel("Title", { exact: true })).toBeVisible();
  await expect(preview(page)).toBeHidden();
  await show.getByRole("button", { name: "Preview" }).click();
  await expect(preview(page)).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toBeHidden();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(show.getByRole("button", { name: "Edit" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("banner")).toContainText("Walking Skeleton Bot");
  // A folded embed's one-line summary must not widen the page either.
  await page.getByRole("button", { name: "Start from an example" }).click();
  await page.getByRole("button", { name: "Add embed" }).click();
  const fold = page
    .locator('button[aria-expanded][aria-controls$="-body"]')
    .first();
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("an embed is built with fields, and a limit breach blocks sending", async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Clear" }).click();
  await page
    .getByRole("dialog", { name: "Clear the draft?" })
    .getByRole("button", { name: "Clear draft" })
    .click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("");

  await page.getByLabel("Title", { exact: true }).fill("Weekly raid");
  const description = page.getByLabel("Description", { exact: true });
  await description.fill("Bring potions");
  await description.press("ControlOrMeta+a");
  await description.press("ControlOrMeta+b");
  await expect(description).toHaveValue("**Bring potions**");

  for (const [name, value] of [
    ["When", "Friday 20:00"],
    ["Where", "The Sunken Keep"],
  ]) {
    await page.getByRole("button", { name: "Add field" }).click();
    await page.keyboard.type(name);
    await page
      .getByRole("textbox", { name: "Value", exact: true })
      .last()
      .fill(value);
  }
  await expect(page.getByText("2 of 25")).toBeVisible();
  await expect(preview(page)).toContainText("When");
  await expect(preview(page)).toContainText("The Sunken Keep");
  await expect(page.getByText("Looks right?")).toBeVisible();

  // Over the limit: the count turns red at once, the message shows on blur.
  const name = page.getByRole("textbox", { name: "Name", exact: true }).last();
  await name.fill("x".repeat(260));
  await expect(
    page.locator(`#${await name.getAttribute("id")}-count`),
  ).toHaveAttribute("data-level", "over");
  await name.blur();
  await expect(
    page.getByText("4 characters over the 256 limit.").first(),
  ).toBeVisible();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("1 problem to fix before sending")).toBeVisible();
  const forward = page.getByRole("button", { name: /Choose channels/ }).first();
  await expect(forward).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Control+Enter");
  await expect(page).toHaveURL(/\/$/);
  await expect(name).toBeFocused();

  // The draft survives a reload.
  await page.reload();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "Weekly raid",
  );
  await expect(page.getByText("1 problem to fix before sending")).toBeVisible();
  expect(errors).toEqual([]);
});

for (const height of [640, 740])
  test(`on a 360×${height} phone, going forward from a blank draft shows that there is nothing to send`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height });
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await expect(page.getByLabel("Title", { exact: true })).toBeVisible();
    await page.keyboard.press("Control+Enter");
    const line = page
      .getByText("Nothing to send yet.", { exact: true })
      .first();
    await expect(line).toBeVisible();
    await expect(page.locator("#in-content")).toBeFocused();
    const layout = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      return {
        line: box("#starter"),
        stickyBottom: box("[aria-label='Show']").bottom,
        barTop: box("#action-meta").top,
      };
    });
    // The whole answer sits between the sticky bars, not under them.
    expect(layout.line.top).toBeGreaterThanOrEqual(layout.stickyBottom);
    expect(layout.line.bottom).toBeLessThanOrEqual(layout.barTop);
  });

test("an embed added and left empty is not sent, even after a reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page
    .getByLabel("Title", { exact: true })
    .fill(`Reload check ${Date.now()}`);
  await page.getByRole("button", { name: "Add embed" }).click();
  await expect(page.getByText("Not sent until you write in it.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Not sent until you write in it.")).toBeVisible();
  await expect(page.getByText("Looks right?")).toBeVisible();
  await page.getByRole("link", { name: "Send", exact: true }).click();
  await expect(page.getByText(/1 embed/).first()).toBeVisible();
  await page
    .getByRole("region", { name: "Lanternfall Cup EU", exact: true })
    .getByRole("checkbox", { name: "match-schedule", exact: true })
    .check();
  const tray = page.getByRole("complementary", { name: "Tray" });
  await tray
    .getByRole("button", { name: "Send to 1 channel", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send to 1 channel", exact: true })
    .click();
  // The server refuses an empty embed, so a confirmed copy shows it was left out.
  await expect(tray.getByText("Sent", { exact: true })).toHaveCount(1);
});
