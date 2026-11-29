// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { AttachmentDraft } from "@embed-dash/shared";
import { discardUpload } from "../compose/uploads";
import { Media } from "./EmbedMedia";
import { keptInDiscord, previewSource } from "./media";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const kept: AttachmentDraft = {
  id: "discord-91000000000000003",
  filename: "cover.png",
  size: 0,
  contentType: "image/png",
};
const uploaded: AttachmentDraft = {
  id: "11111111-1111-4111-8111-111111111111",
  filename: "logo.png",
  size: 10,
  contentType: "image/png",
};

test("a file Discord holds has nothing here to preview", () => {
  expect(previewSource("attachment://cover.png", [kept])).toBe("");
  expect(previewSource("attachment://logo.png", [uploaded])).toBe(
    `/api/uploads/${uploaded.id}/content`,
  );
  expect(keptInDiscord("attachment://cover.png", [kept, uploaded])).toBe(true);
  expect(keptInDiscord("attachment://logo.png", [kept, uploaded])).toBe(false);
  expect(keptInDiscord("https://example.com/cover.png", [kept])).toBe(false);
});

test("the preview says a kept image isn't shown, instead of calling it a failed load", () => {
  render(
    <Media url="attachment://cover.png" kind="image" attachments={[kept]} />,
  );
  expect(
    screen.getByRole("img", {
      name: "Embed image (kept in Discord, not shown here)",
    }),
  ).toBeVisible();
});

test("an image that really didn't load still says so", () => {
  render(
    <Media url="attachment://gone.png" kind="image" attachments={[kept]} />,
  );
  expect(
    screen.getByRole("img", { name: "Embed image (didn’t load)" }),
  ).toBeVisible();
});

test("removing a file Discord holds asks the server for nothing", async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  await discardUpload(kept.id, "token");
  expect(fetcher).not.toHaveBeenCalled();
  await discardUpload(uploaded.id, "token");
  expect(fetcher).toHaveBeenCalledWith(
    `/api/uploads/${uploaded.id}`,
    expect.objectContaining({ method: "DELETE" }),
  );
});
