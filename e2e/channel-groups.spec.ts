import { expect, test } from "@playwright/test";

test("a saved channel group ticks its channels again after the selection is cleared", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  // A name no other spec uses, since specs share one server.
  const name = `Cup desk ${Date.now()}`;
  await page.goto("/send");
  const cup = page.getByRole("region", {
    name: "Lanternfall Cup EU",
    exact: true,
  });
  await cup.getByRole("checkbox", { name: "news" }).check();
  await cup.getByRole("checkbox", { name: "match-schedule" }).check();
  const tray = page.getByRole("complementary", { name: "Tray" });
  await expect(tray).toContainText("2 channels in 1 server");

  await page.getByRole("button", { name: "Save as group" }).click();
  const save = page.getByRole("dialog", {
    name: "Save the ticked channels as a group",
  });
  await expect(save.getByLabel("Group name")).toHaveValue("Lanternfall Cup EU");
  await save.getByLabel("Group name").fill(name);
  await save.getByRole("button", { name: "Save group" }).click();
  await expect(save).toBeHidden();
  await expect(page.getByText(`Saved ${name} with 2 channels.`)).toBeVisible();

  await page.getByRole("button", { name: /^Clear/ }).click();
  await expect(tray).toContainText("Nothing ticked yet");

  // Saved on the server: a reload still offers it.
  await page.reload();
  await page
    .getByRole("button", { name: new RegExp(`^${name}\\s*\\(2 channels\\)$`) })
    .click();
  await expect(tray).toContainText("2 channels in 1 server");
  await expect(cup.getByRole("checkbox", { name: "news" })).toBeChecked();
  await expect(
    cup.getByRole("checkbox", { name: "match-schedule" }),
  ).toBeChecked();
  await expect(page.getByText(`Added 2 channels from ${name}.`)).toBeVisible();
  expect(errors).toEqual([]);
});

test("the groups overflow control keeps one label and width once the strip settles", async ({
  page,
}) => {
  // Full-width chips can take two presses each; four viewports include smooth scrolling.
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/send");
  const { csrfToken } = await (await page.request.get("/api/session")).json();
  const headers = {
    "x-csrf-token": csrfToken,
    origin: new URL(page.url()).origin,
  };
  const guilds = (await (await page.request.get("/api/guilds")).json()) as {
    guilds: { channels: { id: string; kind: string; missing: string[] }[] }[];
  };
  const ids = guilds.guilds.flatMap((g) =>
    g.channels
      .filter((c) => c.kind === "text" && !c.missing.length)
      .map((c) => c.id),
  );
  const stamp = Date.now();
  const created: string[] = [];
  for (let i = 0; i < 9; i++) {
    const response = await page.request.post("/api/channel-groups", {
      headers,
      data: { name: `Overflow ${stamp} ${i}`, channelIds: ids.slice(i, i + 2) },
    });
    expect(response.ok()).toBe(true);
    created.push((await response.json()).id);
  }
  /** The control's label, the strip's width and its scroll, over several frames. */
  const frames = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const seen: string[] = [];
          const sample = () => {
            const control = document.querySelector<HTMLElement>(
              "[aria-label$='more groups'], [aria-label$='more group'], [aria-label='Back to first group']",
            );
            const strip =
              control &&
              document.getElementById(control.getAttribute("aria-controls")!);
            seen.push(
              `${control?.getAttribute("aria-label")} ${strip?.clientWidth} ${strip?.scrollLeft}`,
            );
            if (seen.length < 12) requestAnimationFrame(sample);
            else resolve(seen);
          };
          requestAnimationFrame(sample);
        }),
    );
  const stable = async () => {
    const seen = await frames();
    expect(new Set(seen).size, seen.join("\n")).toBe(1);
  };
  try {
    for (const [width, motion] of [
      [1280, "reduce"],
      [768, "reduce"],
      [360, "reduce"],
      [1280, "no-preference"],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: motion });
      await page.goto("/send");
      const more = page.getByRole("button", { name: /more groups?$/ });
      await expect(more).toBeVisible();
      await stable();
      // Page to the end; each press brings the next cut-off group in.
      const back = page.getByRole("button", { name: "Back to first group" });
      for (let i = 0; i < 30 && !(await back.isVisible()); i++) {
        await more.click();
        // A gliding scroll settles before the next press.
        await expect.poll(async () => new Set(await frames()).size).toBe(1);
      }
      await expect(back).toBeVisible();
      await stable();
      await back.click();
      await expect(more).toBeVisible();
      await expect.poll(async () => new Set(await frames()).size).toBe(1);
    }
  } finally {
    for (const id of created)
      await page.request.delete(`/api/channel-groups/${id}`, { headers });
  }
  expect(errors).toEqual([]);
});
