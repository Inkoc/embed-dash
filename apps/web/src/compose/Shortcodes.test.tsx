// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FormatEditor } from "./FormatEditor";

const servers = [
  {
    id: "1",
    name: "Lanternfall Community",
    iconUrl: null,
    emoji: [{ id: "223456789012345678", name: "bangbird", animated: false }],
  },
];

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/emoji"
        ? Response.json({ servers, fetchedAt: "2026-12-01T10:00:00.000Z" })
        : Response.json({}, { status: 404 }),
    ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Editor({ compact }: { compact?: boolean }) {
  const [value, setValue] = useState("");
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

function setup(compact?: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Editor compact={compact} />
    </QueryClientProvider>,
  );
  const text = screen.getByLabelText("Description") as
    HTMLTextAreaElement | HTMLInputElement;
  text.focus();
  /** Types as the browser reports it: the new value, with the caret at its end. */
  const type = (value: string) =>
    fireEvent.input(text, {
      target: { value },
      inputType: "insertText",
      data: value.at(-1),
    });
  return { text, type };
}

test("two name characters after a colon list matching emoji; arrows move and Enter inserts", async () => {
  const { text, type } = setup();
  type("Hi :b");
  expect(screen.queryByRole("listbox")).toBeNull();
  type("Hi :bang");
  const list = await screen.findByRole("listbox", {
    name: "Emoji suggestions",
  });
  expect(text.getAttribute("aria-autocomplete")).toBe("list");
  expect(text.getAttribute("aria-controls")).toBe(list.id);
  // The Unicode set loads on this first trigger.
  const bangbang = await within(list).findByRole("option", {
    name: /^:bangbang:\s?double exclamation mark$/,
  });
  const options = within(list).getAllByRole("option");
  expect(options.length).toBeGreaterThan(1);
  expect(options.length).toBeLessThanOrEqual(8);
  // A server's own emoji are suggested with the Unicode ones.
  expect(
    within(list).getByRole("option", { name: /^:bangbird:\s?Server emoji$/ }),
  ).toBeTruthy();
  expect(options[0]!.getAttribute("aria-selected")).toBe("true");
  expect(text.getAttribute("aria-activedescendant")).toBe(options[0]!.id);
  expect(screen.getByRole("status", { hidden: false }).textContent).toMatch(
    /emoji suggestions?\. Up and down to choose/,
  );

  fireEvent.keyDown(text, { key: "ArrowDown" });
  expect(options[1]!.getAttribute("aria-selected")).toBe("true");
  expect(text.getAttribute("aria-activedescendant")).toBe(options[1]!.id);
  fireEvent.keyDown(text, { key: "ArrowUp" });
  fireEvent.keyDown(text, { key: "ArrowUp" });
  // Up from the first wraps to the last.
  expect(options.at(-1)!.getAttribute("aria-selected")).toBe("true");

  for (let i = 0; i < options.length; i++) {
    if (bangbang.getAttribute("aria-selected") === "true") break;
    fireEvent.keyDown(text, { key: "ArrowDown" });
  }
  const enter = fireEvent.keyDown(text, { key: "Enter" });
  // Enter inserts the emoji instead of a line break.
  expect(enter).toBe(false);
  expect(text.value).toBe("Hi ‼️ ");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("Tab inserts the highlighted suggestion and Escape dismisses the list", async () => {
  const { text, type } = setup(true);
  type(":bangb");
  await screen.findByRole("listbox");
  const escape = fireEvent.keyDown(text, { key: "Escape" });
  expect(escape).toBe(false);
  expect(screen.queryByRole("listbox")).toBeNull();
  // Escape holds until another shortcode starts.
  type(":bangba");
  expect(screen.queryByRole("listbox")).toBeNull();
  type(":bangba :bangba");
  await screen.findByRole("listbox");
  fireEvent.keyDown(text, { key: "Tab" });
  expect(text.value).toMatch(/^:bangba (‼️|<:bangbird:\d+>) $/);
});

test("a click inserts a suggestion and the list closes when the field is left", async () => {
  const { text, type } = setup();
  type(":bangbi");
  const option = await screen.findByRole("option", {
    name: /^:bangbird:\s?Server emoji$/,
  });
  fireEvent.click(option);
  expect(text.value).toBe("<:bangbird:223456789012345678> ");
  type("<:bangbird:223456789012345678> :bangbi");
  await screen.findByRole("listbox");
  fireEvent.blur(text);
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("a complete known shortcode becomes its emoji; an unknown one stays as typed", async () => {
  const { text, type } = setup();
  type("Hi :ba");
  await screen.findByRole("listbox");
  type("Hi :bangbang:");
  await waitFor(() => expect(text.value).toBe("Hi ‼️"));
  type("Hi ‼️ :bangbird:");
  await waitFor(() =>
    expect(text.value).toBe("Hi ‼️ <:bangbird:223456789012345678>"),
  );
  type("Hi ‼️ <:bangbird:223456789012345678> :nosuchname:");
  // Typing on before the replacement lands keeps what was typed.
  type("Hi ‼️ <:bangbird:223456789012345678> :nosuchname: :bangbang:");
  type("Hi ‼️ <:bangbird:223456789012345678> :nosuchname: :bangbang: ");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(text.value).toBe(
    "Hi ‼️ <:bangbird:223456789012345678> :nosuchname: :bangbang: ",
  );
});

test("nothing is suggested or replaced inside code", async () => {
  const { text, type } = setup();
  type(":ba");
  await screen.findByRole("listbox");
  type("`:ba");
  expect(screen.queryByRole("listbox")).toBeNull();
  type("`:bangbang:");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(text.value).toBe("`:bangbang:");
  type("`:bangbang:`");
  type("`:bangbang:` `:bangbang:");
  // Pasting isn't typing a colon, so nothing is replaced either.
  fireEvent.input(text, {
    target: { value: "`:bangbang:` `:bangbang:`" },
    inputType: "insertFromPaste",
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(text.value).toBe("`:bangbang:` `:bangbang:`");
  type("`:bangbang:` `:bangbang:` ```\n:bangbang:\n```");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("loading is announced, and the field points at no list until there is one", async () => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      await held;
      return Response.json({ servers, fetchedAt: "2026-12-01T10:00:00.000Z" });
    }),
  );
  const { text, type } = setup();
  type(":bangbi");
  // Only the held server emoji match, so the list waits on them.
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Loading emoji…");
  expect(text.getAttribute("aria-controls")).toBeNull();
  expect(text.getAttribute("aria-activedescendant")).toBeNull();
  release();
  const list = await screen.findByRole("listbox");
  expect(text.getAttribute("aria-controls")).toBe(list.id);
});

test("Enter while an input method is composing is the input method's", async () => {
  const { text, type } = setup();
  type("Hi :bang");
  await screen.findByRole("option", {
    name: /^:bangbang:\s?double exclamation mark$/,
  });
  const composing = fireEvent.keyDown(text, {
    key: "Enter",
    isComposing: true,
  });
  expect(composing).toBe(true);
  expect(text.value).toBe("Hi :bang");
});
