// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryRouter,
  RouterProvider,
  Link,
  useLocation,
} from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { connectionFailure, describeFailure } from "../errors";
import type { HistoryDetail } from "@embed-dash/shared";
import { DraftProvider, useDraft } from "./draft";
import {
  EditGuard,
  ReadOnlyChannels,
  EditPanel,
  EditProvider,
  SaveUpdatesAction,
} from "./EditPanel";

const send: HistoryDetail = {
  id: "send",
  status: "done",
  createdAt: 1,
  payload: {
    content: "Original",
    embeds: [],
    attachments: [],
    pings: [],
    silent: false,
  },
  targets: [
    {
      id: "copy",
      channelId: "channel",
      channelName: "news",
      guildId: "guild",
      guildName: "Observatory",
      status: "sent",
      messageId: "message",
      error: null,
    },
  ],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});
test("original channels are readable without selection controls", () => {
  render(<ReadOnlyChannels send={send} />);
  expect(
    screen.getByRole("list", { name: "Original channels" }),
  ).toHaveTextContent("newsObservatory");
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});
function Editor() {
  const { editing, beginEdit, setDraft, markEdited } = useDraft();
  return (
    <>
      {editing && <EditGuard />}
      <button onClick={() => beginEdit(send)}>Edit</button>
      <button onClick={() => setDraft((d) => ({ ...d, content: "Changed" }))}>
        Change
      </button>
      <button
        onClick={() => markEdited({ ...send.payload, content: "Changed" })}
      >
        Mark saved
      </button>
      <Link to="/history">History</Link>
    </>
  );
}
test("unsaved route navigation can be cancelled and confirmed; unload is guarded", async () => {
  vi.stubGlobal("fetch", vi.fn());
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const router = createMemoryRouter([
    { path: "/", element: <Editor /> },
    { path: "/history", element: <p>History destination</p> },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DraftProvider>
        <RouterProvider router={router} />
      </DraftProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole("link", { name: "History" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Leave unsaved edits?",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  fireEvent.click(screen.getByRole("link", { name: "History" }));
  fireEvent.click(await screen.findByRole("button", { name: "Discard edits" }));
  expect(await screen.findByText("History destination")).toBeVisible();
});

test("saving resets the guard even when the payload includes delivery options", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const router = createMemoryRouter([
    { path: "/", element: <Editor /> },
    { path: "/history", element: <p>Saved history</p> },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DraftProvider>
        <RouterProvider router={router} />
      </DraftProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark saved" }));
  fireEvent.click(screen.getByRole("link", { name: "History" }));
  expect(await screen.findByText("Saved history")).toBeVisible();
});

function FullEditor({ initial = send }: { initial?: HistoryDetail }) {
  const location = useLocation();
  const { editing, beginEdit, draft, setDraft } = useDraft();
  return (
    <>
      <h2 id="compose-title" tabIndex={-1}>
        Compose
      </h2>
      <button onClick={() => beginEdit(initial)}>Open editor</button>
      <output aria-label="Current location">
        {location.pathname}
        {location.search}
      </output>
      <output aria-label="Current draft">{draft.content}</output>
      {editing && (
        <EditProvider key={editing.id}>
          <EditGuard />
          <EditPanel />
          <label>
            Message
            <input
              value={draft.content}
              onChange={(e) =>
                setDraft((d) => ({ ...d, content: e.target.value }))
              }
            />
          </label>
          <SaveUpdatesAction />
        </EditProvider>
      )}
    </>
  );
}
function showEditor(initial = send, historyReturn?: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(["session"], { csrfToken: "test-csrf" });
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const router = createMemoryRouter(
    [
      { path: "/", element: <FullEditor initial={initial} /> },
      { path: "/history/:id", element: <FullEditor initial={initial} /> },
    ],
    { initialEntries: [{ pathname: "/", state: { historyReturn } }] },
  );
  render(
    <QueryClientProvider client={client}>
      <DraftProvider>
        <RouterProvider router={router} />
      </DraftProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open editor" }));
  return client;
}
const updated = (
  overrides: Partial<
    NonNullable<HistoryDetail["edit"]>["targets"][number]
  > = {},
) => ({
  ...send.targets[0]!,
  ...overrides,
});
test("editor identifies the message, focuses its heading, hides earlier run results and restores the local draft", async () => {
  localStorage.setItem(
    "embed-dash:draft",
    JSON.stringify({
      content: "My earlier draft",
      embeds: [],
      attachments: [],
    }),
  );
  vi.stubGlobal("fetch", vi.fn());
  showEditor({
    ...send,
    edit: { id: "old-run", status: "done", targets: [updated()] },
  });
  expect(
    screen.getByRole("heading", { name: "Edit sent message" }),
  ).toHaveFocus();
  expect(screen.getByText("Original", { selector: "p" })).toBeVisible();
  expect(screen.getByText(/1 copy to update/)).toBeVisible();
  expect(
    screen.getByText(
      "Your earlier draft comes back when you close the editor.",
    ),
  ).toBeVisible();
  expect(screen.queryByText("Updated", { exact: true })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "Unsaved changes" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "Discard unsaved edits?",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Close editor" })).toHaveFocus(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
  fireEvent.click(screen.getByRole("button", { name: "Discard edits" }));
  expect(screen.getByLabelText("Current draft")).toHaveTextContent(
    "My earlier draft",
  );
  expect(JSON.parse(localStorage.getItem("embed-dash:draft")!).content).toBe(
    "My earlier draft",
  );
  expect(
    screen.queryByRole("heading", { name: "Edit sent message" }),
  ).toBeNull();
});

test("saving uses the original mention settings and shows only this run's confirmed results", async () => {
  let result: HistoryDetail = { ...send, edit: null };
  let put: { id: string; payload: object } | undefined;
  const fetcher = vi.fn(async (_url: string, options?: RequestInit) => {
    if (options?.method === "PUT") {
      put = JSON.parse(options.body as string);
      result = {
        ...send,
        edit: { id: put!.id, status: "done", targets: [updated()] },
      };
      return Response.json({ id: send.id }, { status: 202 });
    }
    return Response.json(result);
  });
  vi.stubGlobal("fetch", fetcher);
  const scrolled = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrolled;
  showEditor();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "Revised" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  expect(await screen.findByText("Updated", { exact: true })).toBeVisible();
  // A new update's results are brought into view, wherever Save updates sits.
  expect(scrolled.mock.contexts).toContain(
    screen.getByRole("heading", { name: "Update results" }).parentElement,
  );
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  expect(put!.payload).toEqual({ ...send.payload, content: "Revised" });
  expect(
    fetcher.mock.calls.find(([, options]) => options?.method === "PUT")![1]!
      .headers,
  ).toEqual({
    "content-type": "application/json",
    "x-csrf-token": "test-csrf",
  });
  fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("failed edits retry through the edit route; deleted copies have no retry action", async () => {
  let result: HistoryDetail = { ...send, edit: null };
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === "PUT") {
      const { id } = JSON.parse(options.body as string);
      result = {
        ...send,
        edit: {
          id,
          status: "done",
          targets: [
            updated({
              status: "failed",
              error: {
                code: "EDIT_UNCONFIRMED",
                message: "Retry this update safely.",
              },
            }),
            updated({
              id: "deleted",
              channelName: "archive",
              status: "failed",
              error: { code: "MESSAGE_DELETED", message: "Deleted in Discord" },
            }),
          ],
        },
      };
      return Response.json({ id: send.id }, { status: 202 });
    }
    if (url.endsWith("/edits/retry")) {
      result = {
        ...result,
        edit: {
          ...result.edit!,
          targets: [updated(), result.edit!.targets[1]!],
        },
      };
      return Response.json({ id: send.id }, { status: 202 });
    }
    return Response.json(result);
  });
  vi.stubGlobal("fetch", fetcher);
  showEditor();
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  expect(await screen.findByText("Deleted in Discord")).toBeVisible();
  const retries = screen.getAllByRole("button", { name: /Retry/ });
  expect(retries).toHaveLength(1);
  fireEvent.click(retries[0]!);
  expect(await screen.findByText("Updated", { exact: true })).toBeVisible();
  const retried = fetcher.mock.calls.find(
    ([url]) => url === "/api/sends/send/edits/retry",
  );
  // Retrying is idempotent on the server, so the request names only the copy.
  expect(JSON.parse(retried![1]!.body as string)).toEqual({
    targetIds: ["copy"],
  });
});

test("a lost save answer keeps an unchanged request id but changed content gets a new id", async () => {
  const requests: { id: string; payload: { content: string } }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options?: RequestInit) => {
      if (options?.method === "PUT") {
        requests.push(JSON.parse(options.body as string));
        throw new TypeError("Failed to fetch");
      }
      return Response.json({ ...send, edit: null });
    }),
  );
  showEditor();
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  expect(
    (await screen.findAllByText(connectionFailure("edit").message)).length,
  ).toBeGreaterThan(0);
  expect(screen.queryByText("Failed to fetch")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  await waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]!.id).toBe(requests[0]!.id);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Save updates/ })).toBeEnabled(),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "New text" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  await waitFor(() => expect(requests).toHaveLength(3));
  expect(requests[2]!.id).not.toBe(requests[0]!.id);
  expect(requests[2]!.payload.content).toBe("New text");
});

test("a refused save shows the server's reason and clears the attempt for a corrected message", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options?: RequestInit) =>
      options?.method === "PUT"
        ? Response.json(
            { code: "EDIT_BLOCKED", error: "Wait for delivery to finish." },
            { status: 409 },
          )
        : Response.json(send),
    ),
  );
  const scrolled = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrolled;
  showEditor();
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  const reason = await screen.findByText(
    describeFailure("edit", 409, {
      code: "EDIT_BLOCKED",
      error: "Wait for delivery to finish.",
    }).message,
  );
  expect(reason).toBeVisible();
  expect(screen.getByRole("button", { name: /Save updates/ })).toBeEnabled();
  // Saved from a bar pinned far from the panel, the reason is brought into view.
  expect(scrolled.mock.contexts).toContain(reason.parentElement);
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

test("update result loading errors offer a refresh and the save action follows validation", async () => {
  let shouldFail = true;
  let run = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options?: RequestInit) => {
      if (options?.method === "PUT") {
        run = (JSON.parse(options.body as string) as { id: string }).id;
        return Response.json({ id: send.id }, { status: 202 });
      }
      if (shouldFail) throw new TypeError("Failed to fetch");
      return Response.json({
        ...send,
        edit: { id: run, status: "done", targets: [updated()] },
      });
    }),
  );
  showEditor();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "" },
  });
  expect(screen.getByRole("button", { name: /Save updates/ })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "Valid message" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeVisible();
  shouldFail = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Updated", { exact: true })).toBeVisible();
});

test("reopening restores unfinished updates and retry never reveals unrelated earlier successes", async () => {
  const failed = updated({
    id: "failed",
    channelName: "schedule",
    status: "failed",
    error: {
      code: "EDIT_UNCONFIRMED",
      message: "Retry the latest version safely.",
    },
  });
  const deleted = updated({
    id: "deleted",
    channelName: "archive",
    status: "failed",
    error: { code: "MESSAGE_DELETED", message: "Deleted in Discord" },
  });
  let detail: HistoryDetail = {
    ...send,
    targets: [
      send.targets[0]!,
      { ...failed, status: "sent", error: null },
      { ...deleted, status: "sent", error: null },
    ],
    edit: {
      id: "earlier-run",
      status: "done",
      targets: [updated(), failed, deleted],
    },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === "POST" && url.endsWith("/edits/retry")) {
        detail = {
          ...detail,
          edit: {
            ...detail.edit!,
            targets: [
              updated(),
              { ...failed, status: "sent", error: null },
              deleted,
            ],
          },
        };
        return Response.json({ id: detail.id }, { status: 202 });
      }
      return Response.json(detail);
    }),
  );
  showEditor(detail);
  expect(
    await screen.findByText("Retry the latest version safely."),
  ).toBeVisible();
  expect(screen.getByText("Deleted in Discord")).toBeVisible();
  expect(screen.queryByText("Updated", { exact: true })).toBeNull();
  expect(screen.getAllByRole("button", { name: /Retry/ })).toHaveLength(1);
  fireEvent.click(
    screen.getByRole("button", { name: /^Retry update #schedule/ }),
  );
  expect(await screen.findByText("Updated", { exact: true })).toBeVisible();
  expect(screen.getAllByText("Updated", { exact: true })).toHaveLength(1);
  expect(
    screen.queryByRole("button", { name: /^Retry update #schedule/ }),
  ).toBeNull();
});

test("a completed save refreshes the header and removes newly deleted copies from the count", async () => {
  let detail: HistoryDetail = { ...send, edit: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options?: RequestInit) => {
      if (options?.method === "PUT") {
        const body = JSON.parse(options.body as string) as {
          id: string;
          payload: HistoryDetail["payload"];
        };
        detail = {
          ...send,
          payload: body.payload,
          edit: {
            id: body.id,
            status: "done",
            targets: [
              updated({
                status: "failed",
                error: {
                  code: "MESSAGE_DELETED",
                  message: "Deleted in Discord",
                },
              }),
            ],
          },
        };
        return Response.json({ id: send.id }, { status: 202 });
      }
      return Response.json(detail);
    }),
  );
  showEditor();
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "Saved new headline" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Save updates/ }));
  expect(
    await screen.findByText("Saved new headline", { selector: "p" }),
  ).toBeVisible();
  expect(screen.getByText(/0 copies to update/)).toBeVisible();
  expect(screen.getByText("Deleted · skipped")).toBeVisible();
});

test.each([
  { width: "wide", narrow: false, where: "under Save updates" },
  { width: "narrow", narrow: true, where: "in the panel" },
])("on a $width screen, update results show $where", ({ narrow }) => {
  const scrolled = vi.fn();
  HTMLElement.prototype.scrollIntoView = scrolled;
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 68.75em)" ? narrow : false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  showEditor({
    ...send,
    edit: {
      id: "run",
      status: "done",
      targets: [updated({ status: "failed" })],
    },
  });
  const results = screen
    .getByRole("heading", { name: "Update results" })
    .closest("div")!;
  const save = screen.getByRole("button", { name: /Save updates/ });
  const panel = screen
    .getByRole("heading", { name: "Edit sent message" })
    .closest("section")!;
  expect(panel.contains(results)).toBe(narrow);
  expect(save.parentElement!.contains(results)).toBe(!narrow);
  // Results restored on opening stay where they are.
  expect(scrolled).not.toHaveBeenCalled();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

test("scheduled editing saves content, time and catalogue destinations", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const due = Date.now() + 3600000;
  const initial: HistoryDetail = {
    ...send,
    status: "scheduled",
    scheduledAt: due,
    targets: [{ ...send.targets[0], status: "pending", messageId: null }],
  };
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === "/api/guilds")
      return Response.json({
        fetchedAt: new Date().toISOString(),
        unavailable: [],
        guilds: [
          {
            id: "guild",
            name: "Observatory",
            iconUrl: null,
            mainChannelId: "channel",
            channels: [
              { id: "channel", name: "news", kind: "text", missing: [] },
              { id: "other", name: "general", kind: "text", missing: [] },
            ],
          },
        ],
      });
    if (options?.method === "PUT") return Response.json({ id: send.id });
    return Response.json(initial);
  });
  vi.stubGlobal("fetch", fetcher);
  showEditor(initial);
  expect(await screen.findByRole("checkbox", { name: "news" })).toBeChecked();
  fireEvent.change(screen.getByRole("searchbox", { name: "Find channels" }), {
    target: { value: "general" },
  });
  fireEvent.click(await screen.findByRole("checkbox", { name: "general" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
    target: { value: "Revised plan" },
  });
  const next = new Date(due + 3600000);
  const input = new Date(next.getTime() - next.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
  fireEvent.change(screen.getByLabelText(/Send date and time/), {
    target: { value: input },
  });
  fireEvent.click(screen.getByRole("button", { name: /Save schedule/ }));
  expect(await screen.findByText("Schedule saved.")).toBeVisible();
  const put = fetcher.mock.calls.find(
    ([, options]) => options?.method === "PUT",
  )!;
  expect(put[0]).toBe("/api/sends/send/schedule");
  expect(JSON.parse(put[1]!.body as string)).toMatchObject({
    payload: { content: "Revised plan" },
    channelIds: ["channel", "other"],
    scheduledAt: new Date(input).toISOString(),
  });
});

test.each([undefined, "/history/send?q=Original&page=2"])(
  "discarding on close returns to the History entry (%s)",
  async (historyReturn) => {
    vi.stubGlobal("fetch", vi.fn());
    showEditor(send, historyReturn);
    fireEvent.change(screen.getByRole("textbox", { name: "Message" }), {
      target: { value: "Unsaved correction" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Discard edits" }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Current location")).toHaveTextContent(
        historyReturn ?? "/history/send",
      ),
    );
    expect(
      screen.queryByRole("heading", { name: "Edit sent message" }),
    ).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);
