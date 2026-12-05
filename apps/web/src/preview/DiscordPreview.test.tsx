// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { emptyEmbed } from "@embed-dash/shared";
import { afterEach, expect, test } from "vitest";
import { exampleDraft, withIds, type Draft } from "../compose/draft";
import { DiscordPreview } from "./DiscordPreview";

afterEach(cleanup);

const show = (draft: Draft) =>
  render(
    <DiscordPreview
      draft={draft}
      bot={{ id: "1", name: "Bot", avatarUrl: null }}
      botPending={false}
      time="Today at 18:00"
    />,
  );

test("all ten embeds a message can carry are shown", () => {
  show(
    withIds({
      content: "",
      attachments: [],
      embeds: Array.from({ length: 10 }, (_, i) => ({
        ...emptyEmbed(),
        title: `Embed ${i + 1}`,
      })),
    }),
  );
  const embeds = screen.getAllByTestId("preview-embed");
  expect(embeds).toHaveLength(10);
  expect(embeds[9]!.textContent).toContain("Embed 10");
});

test("the example's markdown is formatted, and each part keeps its own rules", () => {
  const draft = exampleDraft();
  draft.content = "**Heads up** <@123456789012345678>";
  draft.embeds[0]!.footer.text = "**not bold** in a footer";
  show(draft);
  const message = screen.getByRole("article", { name: "Message preview" });
  expect(within(message).getByText("Heads up").tagName).toBe("STRONG");
  expect(within(message).getByText("@unknown-user")).toBeTruthy();
  const embed = screen.getByTestId("preview-embed");
  expect(within(embed).getByText("six new tidal caves").tagName).toBe("STRONG");
  expect(
    within(embed)
      .getByRole("link", { name: "patch page" })
      .getAttribute("href"),
  ).toBe("https://lanternfall.example/patch/0-9-4");
  expect(within(embed).getByText(/\*\*not bold\*\* in a footer/)).toBeTruthy();
});

test("pictures that don't load leave a placeholder in their place", () => {
  show(
    withIds({
      content: "",
      attachments: [],
      embeds: [
        {
          ...emptyEmbed(),
          title: "Pictures",
          image: "https://example.com/missing.png",
          thumbnail: "https://example.com/missing-thumb.png",
          author: {
            name: "Author",
            url: "",
            iconUrl: "https://example.com/a.png",
          },
        },
      ],
    }),
  );
  const image = screen.getByRole("img", { name: "Embed image" });
  fireEvent.error(image);
  fireEvent.error(screen.getByRole("img", { name: "Embed thumbnail" }));
  expect(
    screen.getByRole("img", { name: "Embed image (didn’t load)" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Embed thumbnail (didn’t load)" }),
  ).toBeTruthy();
});

test("links Discord wouldn't show as pictures are left out", () => {
  show(
    withIds({
      content: "",
      attachments: [],
      embeds: [
        { ...emptyEmbed(), title: "T", image: "ftp://example.com/x.png" },
      ],
    }),
  );
  expect(screen.queryByRole("img", { name: /Embed image/ })).toBeNull();
});

test("an attached image shows in the preview, and a missing one leaves a placeholder", () => {
  show(
    withIds({
      content: "",
      attachments: [
        {
          id: "up1",
          filename: "banner.png",
          size: 10,
          contentType: "image/png",
        },
      ],
      embeds: [
        {
          ...emptyEmbed(),
          title: "Attached",
          image: "attachment://banner.png",
          thumbnail: "attachment://gone.png",
        },
      ],
    }),
  );
  expect(
    screen.getByRole("img", { name: "Embed image" }).getAttribute("src"),
  ).toBe("/api/uploads/up1/content");
  expect(
    screen.getByRole("img", { name: "Embed thumbnail (didn’t load)" }),
  ).toBeTruthy();
});

test("beside a thumbnail, the large image and footer share its grid", () => {
  show(
    withIds({
      content: "",
      attachments: [],
      embeds: [
        {
          ...emptyEmbed(),
          title: "Both pictures",
          image: "https://example.com/wide.png",
          thumbnail: "https://example.com/thumb.png",
          footer: { text: "Footer", iconUrl: "" },
        },
      ],
    }),
  );
  const image = screen.getByRole("img", { name: "Embed image" });
  const thumbnail = screen.getByRole("img", { name: "Embed thumbnail" });
  const grid = thumbnail.parentElement!;
  expect(grid.hasAttribute("data-thumbnail")).toBe(true);
  // Both sit in the same grid as the thumbnail, so they can run under it;
  // the e2e tests measure the layout itself.
  expect(image.parentElement).toBe(grid);
  expect(screen.getByText("Footer").closest("p")!.parentElement).toBe(grid);
});

/** Loads a picture in jsdom, which has no image decoder, at the given size. */
function load(img: HTMLElement, width: number, height: number) {
  Object.defineProperty(img, "naturalWidth", { value: width });
  Object.defineProperty(img, "naturalHeight", { value: height });
  fireEvent.load(img);
}

const pictured = (image: string, thumbnail = "") =>
  withIds({
    content: "",
    attachments: [],
    embeds: [{ ...emptyEmbed(), title: "Pictures", image, thumbnail }],
  });

test.each([
  // source size, shown at, embed capped at the image (plus 32px of bar and padding)
  [1600, 900, "400px", "400 / 225", true],
  [600, 600, "300px", "300 / 300", true],
  [350, 200, "350px", "350 / 200", true],
  [400, 1000, "120px", "120 / 300", false],
  [200, 100, "200px", "200 / 100", false],
])(
  "a %ix%i image is drawn at %s and sets the embed's width: %s",
  (width, height, fit, ratio, capped) => {
    show(pictured("https://example.com/picture.png"));
    const image = screen.getByRole("img", { name: "Embed image" });
    load(image, width, height);
    expect(image.style.getPropertyValue("--image-fit")).toBe(fit);
    expect(image.style.aspectRatio).toBe(ratio);
    const embed = screen.getByTestId("preview-embed");
    expect(embed.hasAttribute("data-image-width")).toBe(capped);
    expect(embed.style.getPropertyValue("--embed-image")).toBe(
      capped ? fit : "",
    );
  },
);

test("a new image link drops the width the old one set", () => {
  const { rerender } = show(pictured("https://example.com/wide.png"));
  load(screen.getByRole("img", { name: "Embed image" }), 1600, 900);
  expect(
    screen.getByTestId("preview-embed").hasAttribute("data-image-width"),
  ).toBe(true);
  rerender(
    <DiscordPreview
      draft={pictured("https://example.com/other.png")}
      bot={{ id: "1", name: "Bot", avatarUrl: null }}
      botPending={false}
      time="Today at 18:00"
    />,
  );
  const embed = screen.getByTestId("preview-embed");
  expect(embed.hasAttribute("data-image-width")).toBe(false);
  expect(
    screen.getByRole("img", { name: "Embed image" }).style.aspectRatio,
  ).toBe("");
});

test("a thumbnail is fitted into 80 by 80 and never enlarged", () => {
  show(pictured("", "https://example.com/thumb.png"));
  const thumbnail = screen.getByRole("img", { name: "Embed thumbnail" });
  load(thumbnail, 256, 128);
  expect([thumbnail.style.width, thumbnail.style.height]).toEqual([
    "80px",
    "40px",
  ]);
  cleanup();
  show(pictured("", "https://example.com/small.png"));
  const small = screen.getByRole("img", { name: "Embed thumbnail" });
  load(small, 40, 32);
  expect([small.style.width, small.style.height]).toEqual(["40px", "32px"]);
  // A thumbnail never sets the embed's width.
  expect(
    screen.getByTestId("preview-embed").hasAttribute("data-image-width"),
  ).toBe(false);
});
