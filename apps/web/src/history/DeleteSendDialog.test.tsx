// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { historyDetailSchema } from "@embed-dash/shared";
import { DeleteSendDialog } from "./DeleteSendDialog";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const send = historyDetailSchema.parse({
  id: "11111111-1111-4111-8111-111111111111",
  status: "done",
  createdAt: 1,
  payload: {
    content: "Maintenance tonight",
    embeds: [],
    attachments: [],
    pings: [],
    silent: false,
  },
  targets: [
    {
      id: "22222222-2222-4222-8222-222222222222",
      guildId: "110348291550000000",
      guildName: "Observatory",
      channelId: "110348291550000001",
      channelName: "news",
      status: "sent",
      error: null,
      messageId: null,
    },
  ],
});
test("deletion starts checked, names scope and skipped copies, and supports History-only removal", async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ removed: true, results: [] }),
  });
  vi.stubGlobal("fetch", fetcher);
  const removed = vi.fn();
  render(
    <DeleteSendDialog
      send={send}
      csrfToken="csrf"
      onClose={() => {}}
      onChanged={() => {}}
      onRemoved={removed}
    />,
  );
  expect(screen.getByRole("button", { name: "Keep in History" })).toHaveFocus();
  expect(
    screen.getByText(/Maintenance tonight/).parentElement,
  ).toHaveTextContent("1 channel");
  expect(screen.getByText(/no message ID/)).toBeVisible();
  const checkbox = screen.getByRole("checkbox", {
    name: "Also delete from Discord",
  });
  expect(checkbox).toBeChecked();
  await user.click(checkbox);
  await user.click(screen.getByRole("button", { name: "Remove from History" }));
  await waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        body: JSON.stringify({ alsoDeleteFromDiscord: false }),
      }),
    ),
  );
  const done = await screen.findByRole("button", { name: "Done" });
  expect(screen.getByRole("button")).toBe(done);
  expect(done.className).toContain("primary");
  expect(screen.getByRole("heading", { name: "Send removed" })).toHaveFocus();
  await user.click(done);
  expect(removed).toHaveBeenCalled();
});

test("a per-copy failure offers retry or History-only removal", async () => {
  const user = userEvent.setup();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        removed: false,
        results: [
          {
            targetId: send.targets[0].id,
            channelName: "news",
            status: "failed",
            reason: "The bot lacks permission.",
          },
        ],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ removed: true, results: [] }),
    });
  vi.stubGlobal("fetch", fetcher);
  const changed = vi.fn();
  render(
    <DeleteSendDialog
      send={send}
      csrfToken="csrf"
      onClose={() => {}}
      onChanged={changed}
      onRemoved={() => {}}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Delete send" }));
  expect(await screen.findByText(/The bot lacks permission/)).toBeVisible();
  expect(changed).toHaveBeenCalled();
  expect(
    screen.getByRole("heading", { name: "Some copies weren’t deleted" }),
  ).toHaveFocus();

  await user.click(
    screen.getByRole("checkbox", { name: "Also delete from Discord" }),
  );
  await user.click(screen.getByRole("button", { name: "Remove from History" }));
  await screen.findByRole("button", { name: "Done" });
  expect(fetcher).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({
      body: JSON.stringify({ alsoDeleteFromDiscord: false }),
    }),
  );
});

test("a cancelled schedule offers History-only removal", async () => {
  const fetcher = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ removed: true, results: [] }),
  });
  vi.stubGlobal("fetch", fetcher);
  render(
    <DeleteSendDialog
      send={{ ...send, status: "cancelled" }}
      csrfToken="csrf"
      onClose={() => {}}
      onChanged={() => {}}
      onRemoved={() => {}}
    />,
  );
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: "Remove from History" }),
  );
  expect(fetcher).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      body: JSON.stringify({ alsoDeleteFromDiscord: false }),
    }),
  );
});

test("focus returns to the dialog heading after a pending request fails", async () => {
  let reject!: (error: Error) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    ),
  );
  render(
    <DeleteSendDialog
      send={send}
      csrfToken="csrf"
      onClose={() => {}}
      onChanged={() => {}}
      onRemoved={() => {}}
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Delete send" }));
  expect(screen.getByRole("button", { name: "Deleting…" })).toBeDisabled();
  reject(new Error("Offline"));
  await screen.findByRole("alert");
  expect(
    screen.getByRole("heading", { name: "Delete this send?" }),
  ).toHaveFocus();
});
