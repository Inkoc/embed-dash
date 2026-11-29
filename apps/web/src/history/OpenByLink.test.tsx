// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DraftProvider, useDraft } from "../compose/draft";
import { AppError } from "../errors";
import { ImportFailure } from "./importApi";
import { HistoryList } from "./HistoryView";
import { OpenByLinkDialog } from "./OpenByLinkDialog";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const guild = "110348291550000000";
const channel = "110348291550000007";
const message = "1311234567890123456";
const link = `https://discord.com/channels/${guild}/${channel}/${message}`;

function Dialog(props: Partial<Parameters<typeof OpenByLinkDialog>[0]> = {}) {
  return (
    <OpenByLinkDialog
      open
      pending={false}
      error={null}
      onSubmit={() => {}}
      onCancel={() => {}}
      {...props}
    />
  );
}

test("the dialog asks for a link or IDs with a visible label and puts the cursor there", () => {
  render(<Dialog />);
  const dialog = screen.getByRole("dialog", {
    name: "Edit a message by link",
  });
  const field = within(dialog).getByLabelText("Message link or IDs");
  expect(field).toHaveFocus();
  expect(field).toHaveAccessibleDescription(
    /Copy Message Link.*Read Message History/,
  );
  expect(
    within(dialog).getByRole("button", { name: "Open message" }),
  ).toBeEnabled();
});

test("a field left with something that isn't a message link says what is wrong, and submit won't go", async () => {
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(<Dialog onSubmit={onSubmit} />);
  const field = screen.getByLabelText("Message link or IDs");
  await user.type(field, "https://example.com/x");
  expect(screen.queryByText(/isn’t a Discord message link/)).toBeNull();
  await user.tab();
  expect(
    await screen.findByText(/That isn’t a Discord message link/),
  ).toBeVisible();
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAccessibleDescription(/isn’t a Discord message link/);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(field).toHaveFocus();
});

test("an empty field is refused with the way to fill it", async () => {
  const user = userEvent.setup();
  render(<Dialog />);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  expect(await screen.findByText(/Paste a message link/)).toBeVisible();
});

test.each([
  [link, link],
  [`  ${link}  `, link],
  [`${channel} ${message}`, `${channel} ${message}`],
])("submits %j as %j", async (typed, sent) => {
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(<Dialog onSubmit={onSubmit} />);
  await user.type(screen.getByLabelText("Message link or IDs"), typed);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  expect(onSubmit).toHaveBeenCalledWith(sent);
});

test("while the server checks, the only change is the button", () => {
  render(<Dialog pending />);
  expect(screen.getByRole("button", { name: "Opening…" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
});

test("a refusal sits under the field, in words, with its detail folded away", () => {
  const error = new ImportFailure(
    new AppError(
      "Couldn’t open the message: the bot didn’t post that message.",
      "HTTP 422 · NOT_BOT_MESSAGE",
      "NOT_BOT_MESSAGE",
      "The bot didn’t post that message.",
    ),
  );
  render(<Dialog error={error} />);
  const field = screen.getByLabelText("Message link or IDs");
  expect(screen.getByRole("alert")).toHaveTextContent(
    "The bot didn’t post that message.",
  );
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(field).toHaveAccessibleDescription(/didn’t post that message/);
  expect(screen.getByText("Details")).toBeVisible();
});

test("a message the editor can't keep lists every reason", () => {
  const error = new ImportFailure(
    new AppError("x", null, "UNSUPPORTED_MESSAGE", "The editor can’t keep it."),
    ["It has a poll.", "It is a voice message."],
  );
  render(<Dialog error={error} />);
  const alert = screen.getByRole("alert");
  expect(within(alert).getAllByRole("listitem")).toHaveLength(2);
  expect(alert).toHaveTextContent("It has a poll.");
});

test("Cancel and Escape both leave without submitting", async () => {
  const onCancel = vi.fn();
  const onSubmit = vi.fn();
  const user = userEvent.setup();
  render(<Dialog onCancel={onCancel} onSubmit={onSubmit} />);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("dialog"));
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(onSubmit).not.toHaveBeenCalled();
});

test("Tab wraps inside the dialog", async () => {
  const user = userEvent.setup();
  render(<Dialog />);
  screen.getByRole("button", { name: "Open message" }).focus();
  await user.tab();
  expect(screen.getByLabelText("Message link or IDs")).toHaveFocus();
  await user.tab({ shift: true });
  expect(screen.getByRole("button", { name: "Open message" })).toHaveFocus();
});

const opened = {
  id: "entry",
  outcome: "added",
  imported: true,
  status: "done",
  createdAt: 1,
  payload: {
    content: "Patch notes",
    embeds: [],
    attachments: [],
    pings: [],
    silent: false,
  },
  targets: [
    {
      id: "copy",
      guildId: guild,
      guildName: "Lanternfall",
      channelId: channel,
      channelName: "news",
      status: "sent",
      messageId: message,
      error: null,
    },
  ],
};

function Probe() {
  const { editing } = useDraft();
  const location = useLocation();
  return (
    <p data-testid="probe">
      {location.pathname}|{editing?.id ?? "none"}|
      {(location.state as { historyReturn?: string } | null)?.historyReturn}
    </p>
  );
}
function showHistory() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(["session"], { csrfToken: "history-csrf" });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <DraftProvider>
        <MemoryRouter initialEntries={["/history?q=notes"]}>
          <Routes>
            <Route path="/history" element={<HistoryList />} />
            <Route path="/" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </DraftProvider>
    </QueryClientProvider>,
  );
  return { invalidate };
}
const list = (imported: boolean) =>
  Response.json({
    entries: [
      {
        id: "entry",
        title: "Patch notes",
        color: "#0d9488",
        createdAt: 1,
        channelCount: 1,
        status: "done",
        imported,
      },
    ],
    hasMore: false,
    destinations: [],
  });

test("History has an entry point that opens the message into the editor", async () => {
  const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
    async (url) =>
      url === "/api/messages/import" ? Response.json(opened) : list(false),
  );
  vi.stubGlobal("fetch", fetcher);
  const { invalidate } = showHistory();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Patch notes/ });
  await user.click(
    screen.getByRole("button", { name: "Edit a message by link" }),
  );
  const dialog = screen.getByRole("dialog", {
    name: "Edit a message by link",
  });
  await user.type(within(dialog).getByLabelText("Message link or IDs"), link);
  await user.click(
    within(dialog).getByRole("button", { name: "Open message" }),
  );
  await waitFor(() =>
    expect(screen.getByTestId("probe")).toHaveTextContent(
      "/|entry|/history/entry?q=notes",
    ),
  );
  const call = fetcher.mock.calls.find(
    ([url]) => url === "/api/messages/import",
  )!;
  expect(call[1]).toMatchObject({
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": "history-csrf",
    },
  });
  expect(JSON.parse(call[1]!.body as string)).toEqual({ reference: link });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ["history"] });
});

test("a refusal keeps the dialog open with the server's reason, and the link can be fixed", async () => {
  let answer = Response.json(
    {
      code: "MESSAGE_NOT_FOUND",
      error:
        "That channel has no message with that ID. Check the link; the message may have been deleted.",
    },
    { status: 404 },
  );
  const fetcher = vi.fn(async (url: string) =>
    url === "/api/messages/import" ? answer : list(false),
  );
  vi.stubGlobal("fetch", fetcher);
  showHistory();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Patch notes/ });
  await user.click(
    screen.getByRole("button", { name: "Edit a message by link" }),
  );
  await user.type(screen.getByLabelText("Message link or IDs"), link);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    "That channel has no message with that ID. Check the link; the message may have been deleted.",
  );
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.getByRole("button", { name: "Open message" })).toBeEnabled();
  answer = Response.json(opened);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  await waitFor(() =>
    expect(screen.getByTestId("probe")).toHaveTextContent("|entry|"),
  );
});

test("a message the editor can't keep shows why, and nothing opens", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/messages/import"
        ? Response.json(
            {
              code: "UNSUPPORTED_MESSAGE",
              error:
                "The editor can’t keep everything in this message, so editing it here would remove or break parts of it.",
              reasons: ["It has a poll."],
            },
            { status: 422 },
          )
        : list(false),
    ),
  );
  showHistory();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Patch notes/ });
  await user.click(
    screen.getByRole("button", { name: "Edit a message by link" }),
  );
  await user.type(screen.getByLabelText("Message link or IDs"), link);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("The editor can’t keep everything");
  expect(within(alert).getByText("It has a poll.")).toBeVisible();
  expect(screen.queryByTestId("probe")).toBeNull();
});

test("a lost connection is reported in the dialog", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/messages/import") throw new TypeError("offline");
      return list(false);
    }),
  );
  showHistory();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Patch notes/ });
  await user.click(
    screen.getByRole("button", { name: "Edit a message by link" }),
  );
  await user.type(screen.getByLabelText("Message link or IDs"), link);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "can’t be reached. Check your connection",
  );
});

test("closing the dialog while the server checks drops the answer and returns focus to the button", async () => {
  let release: (response: Response) => void = () => {};
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      url === "/api/messages/import"
        ? new Promise<Response>((resolve) => {
            release = resolve;
          })
        : Promise.resolve(list(false)),
    ),
  );
  showHistory();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: /Patch notes/ });
  const trigger = screen.getByRole("button", {
    name: "Edit a message by link",
  });
  await user.click(trigger);
  await user.type(screen.getByLabelText("Message link or IDs"), link);
  await user.click(screen.getByRole("button", { name: "Open message" }));
  expect(screen.getByRole("button", { name: "Opening…" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  release(Response.json(opened));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByTestId("probe")).toBeNull();
});

test("entries opened from a link are marked in the list", async () => {
  vi.stubGlobal("fetch", async () => list(true));
  showHistory();
  const row = await screen.findByRole("link", { name: /Patch notes/ });
  expect(row).toHaveTextContent("Opened from a link");
});
