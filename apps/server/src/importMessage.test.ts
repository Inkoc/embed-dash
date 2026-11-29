import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import type { MessagePayload } from "@embed-dash/shared";
import { fakeGuilds, startFakeDiscord } from "../../../e2e/fake-discord.js";
import { createApp } from "./app.js";
import type { Config } from "./config.js";

type Fake = ReturnType<typeof startFakeDiscord>;
interface Setup {
  dir: string;
  app: FastifyInstance;
  fake: Fake;
  headers: Record<string, string>;
}

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const channel = (guild: number, name: string) =>
  fakeGuilds[guild - 1].channels.find((c) => c.name === name)!.id;
const guildId = (guild: number) => fakeGuilds[guild - 1].id;
const news = channel(3, "news");
const results = channel(3, "results");
const general = channel(1, "general");
const bugReports = channel(1, "bug-reports");
const announcements = channel(1, "announcements");
const staffOnly = channel(2, "staff-only");
const someoneElse = "222222222222222222";
const bugTag = "123456789012345679";

async function setup(): Promise<Setup> {
  const fake = startFakeDiscord(0);
  await once(fake, "listening");
  const address = fake.address();
  if (!address || typeof address === "string") throw new Error("No address");
  const dir = mkdtempSync(join(tmpdir(), "embed-import-"));
  const config: Config = {
    authMode: "password",
    adminPassword: "import-test-password",
    botToken: "e2e-test-token",
    port: 8742,
    host: "127.0.0.1",
    dataDir: dir,
    maxUploadMb: 10,
    uploadRetentionDays: 14,
    discordApiBase: `http://127.0.0.1:${address.port}/api`,
  };
  const app = await createApp(config, { logger: false });
  cleanups.push(async () => {
    await app.close();
    fake.close();
    rmSync(dir, { recursive: true });
  });
  const first = await app.inject("/api/session");
  const pre = first.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const base = { origin: "http://localhost", host: "localhost" };
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    headers: {
      ...base,
      cookie: pre,
      "x-csrf-token": first.json().csrfToken as string,
    },
    payload: { password: "import-test-password" },
  });
  const session = login.cookies.find((c) => c.name === "embed_session")!;
  const cookie = `${session.name}=${session.value}`;
  const next = await app.inject({ url: "/api/session", headers: { cookie } });
  return {
    dir,
    app,
    fake,
    headers: {
      ...base,
      cookie,
      "x-csrf-token": next.json().csrfToken as string,
    },
  };
}

/** An ID Discord could have issued `agoMs` ago, as a file's is when it is uploaded. */
let flakes = 0n;
const flake = (agoMs = 0) =>
  String((BigInt(Date.now() - agoMs - 1420070400000) << 22n) + ++flakes);

const link = (guild: string, channelId: string, messageId: string) =>
  `https://discord.com/channels/${guild}/${channelId}/${messageId}`;
const open = ({ app, headers }: Setup, reference: string) =>
  app.inject({
    method: "POST",
    url: "/api/messages/import",
    headers,
    payload: { reference },
  });
const opened = async (s: Setup, reference: string) => {
  const response = await open(s, reference);
  expect(response.statusCode).toBe(200);
  return response.json();
};
const history = async ({ app, headers }: Setup, query = "") =>
  (await app.inject({ url: `/api/sends${query}`, headers })).json() as {
    entries: {
      id: string;
      title: string;
      imported: boolean;
      unconfirmed: boolean;
      status: string;
      destinations: { channelId: string; channelName: string }[];
    }[];
  };

/** Polls until the send has no copy left in flight, as the browser does. */
async function settle({ app, headers }: Setup, id: string) {
  for (let i = 0; i < 500; i++) {
    const send = (
      await app.inject({ url: `/api/sends/${id}`, headers })
    ).json();
    if (send.status !== "sending" && send.edit?.status !== "sending")
      return send;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("The send never finished");
}
const edit = async (s: Setup, id: string, payload: MessagePayload) => {
  const response = await s.app.inject({
    method: "PUT",
    url: `/api/sends/${id}`,
    headers: s.headers,
    payload: { id: randomUUID(), payload },
  });
  expect(response.statusCode).toBe(202);
  return settle(s, id);
};
const payload = (change: Partial<MessagePayload> = {}): MessagePayload => ({
  content: "",
  embeds: [],
  attachments: [],
  pings: [],
  silent: false,
  ...change,
});

test("opens a bot message that was not sent from here and files it in History", async () => {
  const s = await setup();
  const seeded = s.fake.seed({
    channelId: news,
    content: "Patch 0.9.4 is out.",
    embeds: [{ title: "Release", description: "Notes", color: 0x0d9488 }],
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 5, label: "Read more", url: "https://example.com" },
        ],
      },
    ],
    attachments: [
      { id: "91000000000000001", filename: "notes.txt", size: 2048 },
    ],
    flags: 1 << 12,
  });
  const result = await opened(s, link(guildId(3), news, seeded.id));
  expect(result).toMatchObject({
    outcome: "added",
    imported: true,
    status: "done",
    retainedUploads: ["discord-91000000000000001"],
    payload: {
      content: "Patch 0.9.4 is out.",
      silent: true,
      pings: [],
      embeds: [{ title: "Release", description: "Notes", color: "#0d9488" }],
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: "Read more",
              url: "https://example.com",
            },
          ],
        },
      ],
      attachments: [
        {
          id: "discord-91000000000000001",
          filename: "notes.txt",
          size: 2048,
          contentType: "text/plain; charset=utf-8",
        },
      ],
    },
    targets: [
      {
        guildId: guildId(3),
        guildName: "Lanternfall Cup EU",
        channelId: news,
        channelName: "news",
        channelKind: "text",
        status: "sent",
        messageId: seeded.id,
      },
    ],
  });
  expect(result.createdAt).toBe(Date.parse(seeded.timestamp));
  const listed = await history(s);
  expect(listed.entries).toEqual([
    expect.objectContaining({
      id: result.id,
      title: "Release",
      imported: true,
      unconfirmed: false,
      status: "done",
      destinations: [expect.objectContaining({ channelId: news })],
    }),
  ]);
  expect((await history(s, "?q=release")).entries).toHaveLength(1);
  expect((await history(s, `?channelId=${news}`)).entries).toHaveLength(1);
  expect(s.fake.messageReads).toEqual([news]);
});

test("accepts a channel ID and a message ID in place of a link", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news, content: "By IDs" });
  const result = await opened(s, `${news} ${seeded.id}`);
  expect(result.payload.content).toBe("By IDs");
});

test("opening the same message again reuses its entry and brings it up to date", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news, content: "First wording" });
  const reference = link(guildId(3), news, seeded.id);
  const first = await opened(s, reference);
  seeded.payload = { ...seeded.payload, content: "Changed in Discord" };
  const second = await opened(s, reference);
  expect(second).toMatchObject({
    id: first.id,
    outcome: "known",
    payload: { content: "Changed in Discord" },
  });
  expect((await history(s)).entries).toHaveLength(1);
  expect((await history(s, "?q=changed in discord")).entries).toHaveLength(1);
  expect((await history(s, "?q=first wording")).entries).toHaveLength(0);
});

test("two requests for one message at once file it once", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news, content: "Twice" });
  const reference = link(guildId(3), news, seeded.id);
  const [a, b] = await Promise.all([open(s, reference), open(s, reference)]);
  expect(a.json().id).toBe(b.json().id);
  expect([a.json().outcome, b.json().outcome].sort()).toEqual([
    "added",
    "known",
  ]);
  expect((await history(s)).entries).toHaveLength(1);
});

test("saving an opened message edits it in Discord and keeps its files", async () => {
  const s = await setup();
  const [notesId, coverId] = [flake(), flake()];
  const seeded = s.fake.seed({
    channelId: news,
    content: "Notes attached",
    embeds: [
      {
        title: "Cover story",
        image: { url: "attachment://cover.png" },
      },
    ],
    attachments: [
      { id: notesId, filename: "notes.txt" },
      { id: coverId, filename: "cover.png" },
    ],
  });
  const opened1 = await opened(s, link(guildId(3), news, seeded.id));
  // Discord left the file the embed shows out of the message's attachments.
  expect(
    opened1.payload.attachments.map((a: { filename: string }) => a.filename),
  ).toEqual(["notes.txt", "cover.png"]);
  expect(opened1.payload.embeds[0].image).toBe("attachment://cover.png");
  const draft = payload({
    ...opened1.payload,
    embeds: [{ ...opened1.payload.embeds[0], title: "Cover story, revised" }],
  });
  const after = await edit(s, opened1.id, draft);
  expect(after.edit).toMatchObject({
    status: "done",
    targets: [{ status: "sent", messageId: seeded.id }],
  });
  expect(after.payload.embeds[0].title).toBe("Cover story, revised");
  expect(s.fake.messages).toHaveLength(1);
  expect(seeded.payload).toMatchObject({
    embeds: [
      {
        title: "Cover story, revised",
        image: { url: "attachment://cover.png" },
      },
    ],
  });
  expect(seeded.attachments).toEqual([
    { id: notesId, filename: "notes.txt" },
    { id: coverId, filename: "cover.png" },
  ]);
  // Opening it again shows what Discord now holds, without a second entry.
  const again = await opened(s, link(guildId(3), news, seeded.id));
  expect(again.id).toBe(opened1.id);
  expect(again.payload.embeds[0].title).toBe("Cover story, revised");
  expect((await history(s)).entries).toHaveLength(1);
});

test("a file removed in the editor is deleted from the message", async () => {
  const s = await setup();
  const seeded = s.fake.seed({
    channelId: news,
    content: "Two files",
    attachments: [
      { id: "91000000000000001", filename: "a.txt" },
      { id: "91000000000000002", filename: "b.txt" },
    ],
  });
  const first = await opened(s, link(guildId(3), news, seeded.id));
  await edit(
    s,
    first.id,
    payload({
      ...first.payload,
      attachments: first.payload.attachments.slice(1),
    }),
  );
  expect(seeded.attachments).toEqual([
    { id: "91000000000000002", filename: "b.txt" },
  ]);
});

test("a message in an announcement channel is filed as one", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: announcements, content: "News" });
  const result = await opened(s, link(guildId(1), announcements, seeded.id));
  expect(result.targets[0]).toMatchObject({
    channelKind: "announcement",
    channelName: "announcements",
    publishStatus: null,
  });
});

test("a message inside a thread is edited in the thread", async () => {
  const s = await setup();
  const thread = s.fake.seedThread({ parentId: general, name: "Release chat" });
  const seeded = s.fake.seed({ channelId: thread.id, content: "In thread" });
  const result = await opened(s, link(guildId(1), thread.id, seeded.id));
  expect(result.targets[0]).toMatchObject({
    guildName: "Lanternfall Community",
    channelId: thread.id,
    channelName: "Release chat",
    channelKind: "text",
  });
  const after = await edit(
    s,
    result.id,
    payload({ content: "Edited in thread" }),
  );
  expect(after.edit.status).toBe("done");
  expect(seeded.payload).toMatchObject({ content: "Edited in thread" });
});

test("a forum post's first message is filed under its forum, with the post's title and tags", async () => {
  const s = await setup();
  const thread = s.fake.seedThread({
    parentId: bugReports,
    name: "Crash on start",
    tags: [bugTag],
  });
  const starter = s.fake.seed({
    id: thread.id,
    channelId: thread.id,
    content: "Steps to reproduce",
  });
  const result = await opened(s, link(guildId(1), thread.id, starter.id));
  expect(result).toMatchObject({
    payload: {
      forumTitle: "Crash on start",
      forumTags: { [bugReports]: [bugTag] },
      forumTagNames: { [bugReports]: ["Bug"] },
    },
    targets: [
      {
        channelId: bugReports,
        channelName: "bug-reports",
        channelKind: "forum",
        forumTitle: "Crash on start",
        forumTags: ["Bug"],
        messageId: thread.id,
      },
    ],
  });
  const after = await edit(
    s,
    result.id,
    payload({ ...result.payload, content: "Updated steps" }),
  );
  expect(after.edit.status).toBe("done");
  expect(starter.payload).toMatchObject({ content: "Updated steps" });
});

test("a copy whose outcome was never confirmed is linked to the message instead of filed twice", async () => {
  const s = await setup();
  s.fake.fail(news, { status: 0 });
  const response = await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: {
      id: randomUUID(),
      payload: payload({ content: "Lost answer" }),
      channelIds: [news],
    },
  });
  const stuck = await settle(s, response.json().id);
  expect(stuck.targets[0]).toMatchObject({
    status: "unknown",
    messageId: null,
  });
  expect((await history(s)).entries[0]).toMatchObject({ unconfirmed: true });
  // The post did reach Discord.
  const seeded = s.fake.seed({ channelId: news, content: "Lost answer" });
  const result = await opened(s, link(guildId(3), news, seeded.id));
  expect(result).toMatchObject({
    id: stuck.id,
    outcome: "linked",
    imported: false,
    status: "done",
    targets: [{ status: "sent", error: null, messageId: seeded.id }],
  });
  const listed = await history(s);
  expect(listed.entries).toHaveLength(1);
  expect(listed.entries[0]).toMatchObject({
    unconfirmed: false,
    status: "done",
  });
  const after = await edit(
    s,
    stuck.id,
    payload({ content: "Lost answer, fixed" }),
  );
  expect(after.edit.status).toBe("done");
  expect(seeded.payload).toMatchObject({ content: "Lost answer, fixed" });
});

test("a waiting copy is only linked to a message that says the same thing in the same channel", async () => {
  const s = await setup();
  s.fake.fail(news, { status: 0 });
  const response = await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: {
      id: randomUUID(),
      payload: payload({ content: "Lost answer" }),
      channelIds: [news],
    },
  });
  await settle(s, response.json().id);
  const other = s.fake.seed({ channelId: news, content: "Something else" });
  const elsewhere = s.fake.seed({ channelId: results, content: "Lost answer" });
  expect((await opened(s, link(guildId(3), news, other.id))).outcome).toBe(
    "added",
  );
  expect(
    (await opened(s, link(guildId(3), results, elsewhere.id))).outcome,
  ).toBe("added");
  expect((await history(s)).entries).toHaveLength(3);
});

test("a message sent from here is opened through its own entry", async () => {
  const s = await setup();
  const id = randomUUID();
  await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: {
      id,
      payload: payload({ content: "Sent here" }),
      channelIds: [news, results],
    },
  });
  const sent = await settle(s, id);
  const copy = sent.targets[1];
  const result = await opened(s, link(guildId(3), results, copy.messageId));
  expect(result).toMatchObject({ id, outcome: "known", imported: false });
  expect(result.targets).toHaveLength(2);
  expect((await history(s)).entries).toHaveLength(1);
});

test.each([
  ["a message that isn’t a link", "hello", 400, "INVALID_LINK", /message link/],
  [
    "a direct message link",
    "https://discord.com/channels/@me/110348291550000007/1311234567890123456",
    400,
    "INVALID_LINK",
    /direct message/,
  ],
])("refuses %s", async (_name, reference, status, code, message) => {
  const s = await setup();
  const response = await open(s, reference);
  expect(response.statusCode).toBe(status);
  expect(response.json()).toMatchObject({ code });
  expect(response.json().error).toMatch(message);
  expect(s.fake.messageReads).toEqual([]);
});

test("refuses a body that isn't a reference", async () => {
  const s = await setup();
  const response = await s.app.inject({
    method: "POST",
    url: "/api/messages/import",
    headers: s.headers,
    payload: { reference: 5 },
  });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({
    code: "INVALID_LINK",
    error: expect.stringMatching(/link to a message/),
  });
});

test("refuses a link whose server isn’t the channel’s", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news });
  const response = await open(s, link(guildId(1), news, seeded.id));
  expect(response.statusCode).toBe(400);
  expect(response.json()).toMatchObject({ code: "INVALID_LINK" });
  expect(response.json().error).toMatch(/server in that link/);
});

test("says when the channel doesn’t exist", async () => {
  const s = await setup();
  const response = await open(
    s,
    link(guildId(3), "110348291559999999", "1311234567890123456"),
  );
  expect(response.statusCode).toBe(404);
  expect(response.json()).toMatchObject({ code: "CHANNEL_NOT_FOUND" });
});

test("says when the channel has no such message", async () => {
  const s = await setup();
  const response = await open(s, link(guildId(3), news, "1311234567890999999"));
  expect(response.statusCode).toBe(404);
  expect(response.json()).toMatchObject({ code: "MESSAGE_NOT_FOUND" });
  expect(response.json().error).toMatch(/may have been deleted/);
});

test("says when a link isn’t to a channel with messages", async () => {
  const s = await setup();
  const info = fakeGuilds[0].channels.find((c) => c.name === "Info")!;
  const response = await open(
    s,
    link(guildId(1), info.id, "1311234567890999999"),
  );
  expect(response.statusCode).toBe(400);
  expect(response.json().error).toMatch(/text channel/);
});

test("says when someone else posted the message", async () => {
  const s = await setup();
  const seeded = s.fake.seed({
    channelId: news,
    content: "Hello",
    authorId: someoneElse,
  });
  const response = await open(s, link(guildId(3), news, seeded.id));
  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ code: "NOT_BOT_MESSAGE" });
  expect((await history(s)).entries).toEqual([]);
});

test("says when the bot can’t see the channel", async () => {
  const s = await setup();
  const response = await open(
    s,
    link(guildId(2), staffOnly, "1311234567890999999"),
  );
  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ code: "NO_ACCESS" });
  expect(response.json().error).toMatch(/View Channel/);
});

test("says when the bot may not read the channel’s history", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news, content: "Hello" });
  s.fake.denyRead(news);
  const response = await open(s, link(guildId(3), news, seeded.id));
  expect(response.statusCode).toBe(422);
  expect(response.json()).toMatchObject({ code: "NO_READ_HISTORY" });
  expect(response.json().error).toMatch(/Read Message History/);
  expect(response.json().error).not.toMatch(/View Channel/);
  expect((await history(s)).entries).toEqual([]);
});

test("says when the thread is archived", async () => {
  const s = await setup();
  const thread = s.fake.seedThread({
    parentId: general,
    name: "Old chat",
    archived: true,
  });
  const seeded = s.fake.seed({ channelId: thread.id, content: "Hello" });
  const response = await open(s, link(guildId(1), thread.id, seeded.id));
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({ code: "THREAD_ARCHIVED" });
  expect(s.fake.messageReads).toEqual([]);
});

test.each([
  ["a poll", { extra: { poll: { question: { text: "Which?" } } } }, /poll/],
  [
    "buttons that need the bot",
    {
      components: [
        {
          type: 1,
          components: [{ type: 2, style: 1, custom_id: "go", label: "Go" }],
        },
      ],
    },
    /respond through the bot/,
  ],
  ["a system message", { type: 7 }, /regular message/],
])(
  "won’t open a message with %s, and lists why",
  async (_name, extra, reason) => {
    const s = await setup();
    const seeded = s.fake.seed({ channelId: news, content: "Hello", ...extra });
    const response = await open(s, link(guildId(3), news, seeded.id));
    expect(response.statusCode).toBe(422);
    const body = response.json();
    expect(body).toMatchObject({ code: "UNSUPPORTED_MESSAGE" });
    expect(body.reasons.join(" ")).toMatch(reason);
    expect((await history(s)).entries).toEqual([]);
  },
);

test("a message with stickers can still be opened", async () => {
  const s = await setup();
  const seeded = s.fake.seed({
    channelId: news,
    content: "With a sticker",
    extra: { sticker_items: [{ id: "1", name: "wave", format_type: 1 }] },
  });
  expect((await opened(s, link(guildId(3), news, seeded.id))).outcome).toBe(
    "added",
  );
});

test.each([
  [429, "DISCORD_RATE_LIMITED", 503],
  [500, "DISCORD_UNAVAILABLE", 502],
])(
  "passes on a Discord %s as a problem to retry, not as a bad link",
  async (status, code, answer) => {
    const s = await setup();
    const seeded = s.fake.seed({ channelId: news, content: "Hello" });
    s.fake.fail(news, { status, retryAfter: status === 429 ? 600 : undefined });
    const response = await open(s, link(guildId(3), news, seeded.id));
    expect(response.statusCode).toBe(answer);
    expect(response.json()).toMatchObject({ code });
  },
);

test("an unreachable Discord is reported as such", async () => {
  const down = await setup();
  down.fake.close();
  const failed = await open(
    down,
    link(guildId(3), news, "1311234567890999999"),
  );
  expect(failed.statusCode).toBe(502);
  expect(failed.json()).toMatchObject({ code: "DISCORD_UNREACHABLE" });
});

test("needs a signed-in session and a CSRF token", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news, content: "Hello" });
  const payloadBody = { reference: link(guildId(3), news, seeded.id) };
  const signedOut = await s.app.inject({
    method: "POST",
    url: "/api/messages/import",
    headers: { origin: "http://localhost", host: "localhost" },
    payload: payloadBody,
  });
  expect(signedOut.statusCode).toBe(401);
  const noToken = { ...s.headers };
  delete noToken["x-csrf-token"];
  const withoutToken = await s.app.inject({
    method: "POST",
    url: "/api/messages/import",
    headers: noToken,
    payload: payloadBody,
  });
  expect(withoutToken.statusCode).toBe(403);
  expect(s.fake.messageReads).toEqual([]);
});

test("the bot token never appears in an answer", async () => {
  const s = await setup();
  const seeded = s.fake.seed({ channelId: news, content: "Hello" });
  const answers = [
    await open(s, link(guildId(3), news, seeded.id)),
    await open(s, "nope"),
    await open(s, link(guildId(3), news, "1311234567890999999")),
  ];
  for (const answer of answers)
    expect(answer.body).not.toContain("e2e-test-token");
});

test("an embed with no colour is opened without one and stays colourless when saved", async () => {
  const s = await setup();
  const seeded = s.fake.seed({
    channelId: news,
    embeds: [{ title: "Plain" }, { title: "Teal", color: 0x0d9488 }],
  });
  const result = await opened(s, link(guildId(3), news, seeded.id));
  expect(result.payload.embeds.map((e: { color: string }) => e.color)).toEqual([
    "",
    "#0d9488",
  ]);
  await edit(
    s,
    result.id,
    payload({
      embeds: [
        { ...result.payload.embeds[0], title: "Plain, revised" },
        result.payload.embeds[1],
      ],
    }),
  );
  const [plain, teal] = seeded.payload.embeds as Record<string, unknown>[];
  expect(plain).toMatchObject({ title: "Plain, revised" });
  expect(plain).not.toHaveProperty("color");
  expect(teal).toMatchObject({ color: 0x0d9488 });
});

test("a link to a file from an earlier message stays a link and the message keeps only its own files", async () => {
  const s = await setup();
  const earlier = `https://cdn.discordapp.com/attachments/${news}/${flake(2 * 60 * 60 * 1000)}/old.png?ex=1`;
  const seeded = s.fake.seed({
    channelId: news,
    content: "Quotes an old picture",
    embeds: [{ title: "Old", image: { url: earlier } }],
  });
  const result = await opened(s, link(guildId(3), news, seeded.id));
  expect(result.payload.embeds[0].image).toBe(earlier);
  expect(result.payload.attachments).toEqual([]);
  const after = await edit(
    s,
    result.id,
    payload({ ...result.payload, content: "Still quotes it" }),
  );
  expect(after.edit.status).toBe("done");
  expect(seeded.payload).toMatchObject({
    embeds: [{ image: { url: earlier } }],
  });
});

const lostAnswer = async (s: Setup, content: string) => {
  s.fake.fail(news, { status: 0 });
  const response = await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: {
      id: randomUUID(),
      payload: payload({ content }),
      channelIds: [news],
    },
  });
  return settle(s, response.json().id);
};

test("a message posted before the send existed isn't linked to it", async () => {
  const s = await setup();
  const stuck = await lostAnswer(s, "Daily reminder");
  const earlier = s.fake.seed({
    channelId: news,
    content: "Daily reminder",
    timestamp: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  });
  const result = await opened(s, link(guildId(3), news, earlier.id));
  expect(result).toMatchObject({ outcome: "added", imported: true });
  expect(result.id).not.toBe(stuck.id);
  const waiting = (
    await s.app.inject({
      url: `/api/sends/${stuck.id}`,
      headers: s.headers,
    })
  ).json();
  expect(waiting.targets[0]).toMatchObject({
    status: "unknown",
    messageId: null,
  });
});

test("with two copies that could be the message, none is linked", async () => {
  const s = await setup();
  const first = await lostAnswer(s, "Daily reminder");
  const second = await lostAnswer(s, "Daily reminder");
  const seeded = s.fake.seed({ channelId: news, content: "Daily reminder" });
  const result = await opened(s, link(guildId(3), news, seeded.id));
  expect(result.outcome).toBe("added");
  for (const stuck of [first, second]) {
    const now = (
      await s.app.inject({
        url: `/api/sends/${stuck.id}`,
        headers: s.headers,
      })
    ).json();
    expect(now.targets[0]).toMatchObject({
      status: "unknown",
      messageId: null,
    });
  }
});

test("a message from a send still being delivered isn't opened for editing", async () => {
  const s = await setup();
  s.fake.slow(150);
  const id = randomUUID();
  await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: {
      id,
      payload: payload({ content: "Slow" }),
      channelIds: [news, results],
    },
  });
  let first: { messageId: string | null } | undefined;
  for (let i = 0; i < 500 && !first?.messageId; i++) {
    first = (
      await s.app.inject({ url: `/api/sends/${id}`, headers: s.headers })
    ).json().targets[0];
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const blocked = await open(s, link(guildId(3), news, first!.messageId!));
  expect(blocked.statusCode).toBe(409);
  expect(blocked.json()).toEqual({
    code: "EDIT_IN_PROGRESS",
    error: "Wait for the current delivery or update to finish.",
  });
  await settle(s, id);
  expect(
    (await open(s, link(guildId(3), news, first!.messageId!))).statusCode,
  ).toBe(200);
});

test("a message whose update is still running isn't opened for editing", async () => {
  const s = await setup();
  const id = randomUUID();
  await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: {
      id,
      payload: payload({ content: "Edited" }),
      channelIds: [news],
    },
  });
  const sent = await settle(s, id);
  s.fake.slow(200);
  await s.app.inject({
    method: "PUT",
    url: `/api/sends/${id}`,
    headers: s.headers,
    payload: {
      id: randomUUID(),
      payload: payload({ content: "Edited again" }),
    },
  });
  const blocked = await open(
    s,
    link(guildId(3), news, sent.targets[0].messageId),
  );
  expect(blocked.statusCode).toBe(409);
  expect(blocked.json()).toMatchObject({ code: "EDIT_IN_PROGRESS" });
  await settle(s, id);
});

test("a message whose every copy is recorded as deleted isn't opened for editing", async () => {
  const s = await setup();
  const id = randomUUID();
  await s.app.inject({
    method: "POST",
    url: "/api/sends",
    headers: s.headers,
    payload: { id, payload: payload({ content: "Gone" }), channelIds: [news] },
  });
  const sent = await settle(s, id);
  const db = new Database(join(s.dir, "embed-dash.db"));
  db.prepare(
    "UPDATE send_targets SET edit_status = 'failed', edit_error = 'MESSAGE_DELETED' WHERE send_id = ?",
  ).run(id);
  db.close();
  const blocked = await open(
    s,
    link(guildId(3), news, sent.targets[0].messageId),
  );
  expect(blocked.statusCode).toBe(409);
  expect(blocked.json()).toEqual({
    code: "COPIES_DELETED",
    error: "Every confirmed copy was deleted in Discord.",
  });
});

test("a forum made after the server listing was cached still opens as a forum post", async () => {
  const s = await setup();
  s.fake.remove(bugReports);
  // Warms the listing without the forum.
  const listed = await s.app.inject({ url: "/api/guilds", headers: s.headers });
  expect(
    listed
      .json()
      .guilds.flatMap((g: { channels: { id: string }[] }) => g.channels)
      .some((c: { id: string }) => c.id === bugReports),
  ).toBe(false);
  s.fake.restore(bugReports);
  const thread = s.fake.seedThread({
    parentId: bugReports,
    name: "Crash on load",
    tags: [bugTag],
  });
  const starter = s.fake.seed({
    id: thread.id,
    channelId: thread.id,
    content: "Steps",
  });
  const result = await opened(s, link(guildId(1), thread.id, starter.id));
  expect(result.targets[0]).toMatchObject({
    channelId: bugReports,
    channelKind: "forum",
    guildName: "Lanternfall Community",
  });
});
