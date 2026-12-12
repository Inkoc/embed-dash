// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FormatEditor } from "./FormatEditor";

const id = "123456789012345678";
const servers = [
  {
    id: "1",
    name: "Lanternfall Community",
    iconUrl: null,
    emoji: [
      { id, name: "a", animated: false },
      { id: "223456789012345678", name: "party", animated: true },
    ],
  },
];

let emojiAnswer: () => Promise<Response>;
beforeEach(() => {
  localStorage.clear();
  emojiAnswer = async () =>
    Response.json({ servers, fetchedAt: "2026-12-01T10:00:00.000Z" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/emoji" ? emojiAnswer() : Response.json({}, { status: 404 }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Editor({ compact }: { compact?: boolean }) {
  const [value, setValue] = useState("Hi ");
  return (
    <FormatEditor
      id="text"
      label="Description"
      aria-label="Description"
      compact={compact}
      value={value}
      onChange={setValue}
    />
  );
}

function open(compact?: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Editor compact={compact} />
    </QueryClientProvider>,
  );
  const text = screen.getByLabelText("Description") as
    HTMLTextAreaElement | HTMLInputElement;
  text.focus();
  text.setSelectionRange(3, 3);
  const toolbar = screen.getByRole("toolbar", { name: "Format Description" });
  fireEvent.click(within(toolbar).getByRole("button", { name: "Emoji" }));
  return {
    text,
    panel: screen.getByRole("group", { name: "Insert an emoji" }),
  };
}

test("search by shortcode and Enter inserts the character at the caret, back in the text", async () => {
  const { text, panel } = open();
  const search = within(panel).getByLabelText("Search emoji");
  expect(document.activeElement).toBe(search);
  // The Unicode set loads lazily, as the server's emoji do.
  await within(panel).findByRole("region", { name: "Smileys & emotion" });
  expect(
    within(panel).getByRole("region", { name: "Lanternfall Community" }),
  ).toBeTruthy();
  fireEvent.change(search, { target: { value: "bangbang" } });
  const results = within(panel).getByRole("region", { name: "Results" });
  expect(within(results).getAllByRole("button")[0]!.textContent).toBe("‼️");
  fireEvent.keyDown(search, { key: "Enter" });
  expect(text.value).toBe("Hi ‼️");
  expect(document.activeElement).toBe(text);
  expect(text.selectionStart).toBe("Hi ‼️".length);
  expect(screen.queryByRole("group", { name: "Insert an emoji" })).toBeNull();
});

test("a custom emoji goes in as its tag, and recent picks come first next time", async () => {
  const { text, panel } = open(true);
  const server = await within(panel).findByRole("region", {
    name: "Lanternfall Community",
  });
  fireEvent.click(
    within(server).getByRole("button", { name: ":party:, animated" }),
  );
  expect(text.value).toBe("Hi <a:party:223456789012345678>");
  expect(document.activeElement).toBe(text);

  const toolbar = screen.getByRole("toolbar", { name: "Format Description" });
  fireEvent.click(within(toolbar).getByRole("button", { name: "Emoji" }));
  const again = screen.getByRole("group", { name: "Insert an emoji" });
  const recent = within(again).getByRole("region", { name: "Recently used" });
  expect(
    within(recent).getByRole("button", { name: ":party:, animated" }),
  ).toBeTruthy();
});

test("arrow keys walk the grid and Escape closes, returning to the text", async () => {
  const { text, panel } = open();
  const search = within(panel).getByLabelText("Search emoji");
  const server = await within(panel).findByRole("region", {
    name: "Lanternfall Community",
  });
  const [first, second] = within(server).getAllByRole("button");
  fireEvent.keyDown(search, { key: "ArrowDown" });
  expect(document.activeElement).toBe(first);
  expect(first!.tabIndex).toBe(0);
  fireEvent.keyDown(first!, { key: "ArrowRight" });
  expect(document.activeElement).toBe(second);
  expect(first!.tabIndex).toBe(-1);
  fireEvent.keyDown(second!, { key: "Home" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first!, { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Insert an emoji" })).toBeNull();
  expect(document.activeElement).toBe(text);
  expect(text.value).toBe("Hi ");
});

test("no matches offers to clear the search", async () => {
  const { panel } = open();
  await within(panel).findByRole("region", { name: "Smileys & emotion" });
  const search = within(panel).getByLabelText("Search emoji");
  fireEvent.change(search, { target: { value: "zzzqqq" } });
  expect(within(panel).getByText("No emoji match “zzzqqq”.")).toBeTruthy();
  fireEvent.click(within(panel).getByRole("button", { name: "Clear search" }));
  expect((search as HTMLInputElement).value).toBe("");
  expect(document.activeElement).toBe(search);
});

test("servers without custom emoji, and a failed listing, say so", async () => {
  emojiAnswer = async () =>
    Response.json({ servers: [], fetchedAt: "2026-12-01T10:00:00.000Z" });
  const { panel } = open();
  expect(
    await within(panel).findByText("The bot’s servers have no custom emoji."),
  ).toBeTruthy();
  cleanup();

  emojiAnswer = async () =>
    Response.json(
      { code: "DISCORD_UNAVAILABLE", error: "Discord unavailable" },
      { status: 502 },
    );
  const failed = open().panel;
  const alert = await within(failed).findByRole("alert");
  expect(alert.textContent).toContain("Couldn’t load server emoji");
  emojiAnswer = async () =>
    Response.json({ servers, fetchedAt: "2026-12-01T10:00:00.000Z" });
  fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(
    await within(failed).findByRole("region", {
      name: "Lanternfall Community",
    }),
  ).toBeTruthy();
});

test("section jumps are one tab stop walked with arrows, and move the grid's entry point", async () => {
  const { panel } = open();
  await within(panel).findByRole("region", { name: "Smileys & emotion" });
  const jumps = within(panel).getByRole("toolbar", {
    name: "Jump to a section",
  });
  const [servers, smileys] = within(jumps).getAllByRole("button");
  expect(servers!.getAttribute("aria-label")).toBe("Server emoji");
  servers!.focus();
  fireEvent.keyDown(jumps, { key: "ArrowRight" });
  expect(document.activeElement).toBe(smileys);
  fireEvent.keyDown(jumps, { key: "End" });
  expect(document.activeElement!.getAttribute("aria-label")).toBe("Flags");
  fireEvent.keyDown(jumps, { key: "ArrowRight" });
  expect(document.activeElement).toBe(servers);
  fireEvent.click(smileys!);
  const first = within(
    within(panel).getByRole("region", { name: "Smileys & emotion" }),
  ).getAllByRole("button")[0]!;
  expect(first.tabIndex).toBe(0);
  // Up and down find the neighbouring row; with no layout (jsdom) focus stays put.
  first.focus();
  fireEvent.keyDown(first, { key: "ArrowDown" });
  fireEvent.keyDown(first, { key: "ArrowUp" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "End" });
  expect(document.activeElement!.getAttribute("aria-label")).toMatch(/^flag/);
});
