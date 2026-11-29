import { expect, test } from "@playwright/test";

test("enlarged text stacks Send and preserves usable group chips", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/send");
  const cup = page.getByRole("region", {
    name: "Lanternfall Cup EU",
    exact: true,
  });
  await cup.getByRole("checkbox", { name: "news", exact: true }).check();
  await page
    .getByRole("button", { name: "Save as group", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Save the ticked channels as a group",
  });
  const name = `Text size ${crypto.randomUUID()}`;
  await dialog.getByLabel("Group name").fill(name);
  await dialog.getByRole("button", { name: "Save group", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "150%";
  });
  const search = page.getByRole("searchbox", { name: "Find channels" });
  await expect
    .poll(async () => (await search.boundingBox())!.width)
    .toBeGreaterThan(1000);
  expect(
    await search.evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input);
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      context.font = style.font;
      return (
        context.measureText(input.placeholder).width <
        input.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight)
      );
    }),
  ).toBe(true);
  const chip = page.getByRole("button", {
    name: `${name} (1 channel)`,
    exact: true,
  });
  expect((await chip.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  const save = await page
    .getByRole("button", { name: "Save as group", exact: true })
    .boundingBox();
  const label = await page.getByText("Groups", { exact: true }).boundingBox();
  expect(save!.x).toBeGreaterThan(label!.x + label!.width);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const tray = await page
    .getByRole("complementary", { name: "Tray" })
    .boundingBox();
  expect(tray!.y + tray!.height).toBeCloseTo(900, 0);
});
