import { expect, test } from "vitest";
import {
  discordMessageSchema,
  importDiscordMessage,
  importMessageRequestSchema,
  importedFileId,
  isImportedFileId,
  parseMessageReference,
  validateMessage,
} from "./index.js";

const guild = "110348291550000000";
const channel = "110348291550000007";
const message = "1311234567890123456";

test.each([
  [`https://discord.com/channels/${guild}/${channel}/${message}`],
  [`https://ptb.discord.com/channels/${guild}/${channel}/${message}`],
  [`https://canary.discord.com/channels/${guild}/${channel}/${message}/`],
  [`https://discordapp.com/channels/${guild}/${channel}/${message}?x=1`],
  [`  <https://discord.com/channels/${guild}/${channel}/${message}>  `],
])("reads the message link %s", (link) => {
  expect(parseMessageReference(link)).toEqual({
    ok: true,
    reference: { guildId: guild, channelId: channel, messageId: message },
  });
});

test.each([
  `${channel} ${message}`,
  `${channel}/${message}`,
  `${channel}, ${message}`,
  `${channel}-${message}`,
  `  ${channel}:${message} `,
])("reads the channel and message IDs %j", (ids) => {
  expect(parseMessageReference(ids)).toEqual({
    ok: true,
    reference: { guildId: null, channelId: channel, messageId: message },
  });
});

test.each([
  ["", /Paste a message link/],
  ["   ", /Paste a message link/],
  ["hello", /isn’t a message link or a pair of IDs/],
  [channel, /one ID/],
  [`${channel} ${message} ${message}`, /isn’t a message link or a pair/],
  ["https://example.com/channels/1/2/3", /isn’t a Discord message link/],
  [
    `https://discord.com.evil.example/channels/${guild}/${channel}/${message}`,
    /isn’t a Discord message link/,
  ],
  ["https://", /isn’t a valid link/],
  [`https://discord.com/channels/@me/${channel}/${message}`, /direct message/],
  [`https://discord.com/channels/${guild}/${channel}`, /points to a channel/],
  [`https://discord.com/channels/${guild}`, /doesn’t point to a message/],
  [`https://discord.com/users/${guild}`, /doesn’t point to a message/],
  [
    `https://discord.com/channels/${guild}/${channel}/${message}/extra`,
    /doesn’t point to a message/,
  ],
  [
    `https://discord.com/channels/${guild}/abc/${message}`,
    /doesn’t point to a message/,
  ],
])("explains why %j isn't a message reference", (input, error) => {
  const parsed = parseMessageReference(input);
  expect(parsed.ok).toBe(false);
  if (!parsed.ok) expect(parsed.error).toMatch(error);
});

test("the request schema carries the parsed reference and the reason it refused one", () => {
  expect(
    importMessageRequestSchema.parse({
      reference: `${channel} ${message}`,
    }),
  ).toEqual({
    reference: { guildId: null, channelId: channel, messageId: message },
  });
  const refused = importMessageRequestSchema.safeParse({ reference: "nope" });
  expect(refused.success).toBe(false);
  expect(refused.error?.issues[0]?.message).toMatch(/message link/);
  expect(
    importMessageRequestSchema.safeParse({ reference: "x".repeat(1001) })
      .success,
  ).toBe(false);
  expect(
    importMessageRequestSchema.safeParse({
      reference: `${channel} ${message}`,
      extra: true,
    }).success,
  ).toBe(false);
});

test("imported file ids are told apart from upload ids", () => {
  expect(importedFileId("91000000000000001")).toBe("discord-91000000000000001");
  expect(isImportedFileId("discord-91000000000000001")).toBe(true);
  expect(isImportedFileId("2f5c0d61-9a54-4bd5-95a4-8d0c6d3a8bb1")).toBe(false);
});

const base = {
  id: message,
  channel_id: channel,
  type: 0,
  flags: 0,
  content: "Patch notes",
  author: { id: "123456789012345678" },
  timestamp: "2026-11-27T18:00:00.123000+00:00",
};
const read = (extra: Record<string, unknown> = {}) =>
  importDiscordMessage(discordMessageSchema.parse({ ...base, ...extra }));
/** An attachment ID issued `agoMs` before the fixtures' message was posted. */
const postedAt = Date.parse(base.timestamp);
const fileId = (agoMs = 1000, n = 1) =>
  String((BigInt(postedAt - agoMs - 1420070400000) << 22n) + BigInt(n));
const cdn = (id: string, name: string, at = channel) =>
  `https://cdn.discordapp.com/attachments/${at}/${id}/${name}?ex=6750a1b2&is=674f5032&hm=0f1e`;

test("a plain message keeps its text and nothing else", () => {
  const result = read();
  expect(result).toEqual({
    ok: true,
    message: {
      content: "Patch notes",
      components: undefined,
      embeds: [],
      attachments: [],
      silent: false,
      kept: [],
    },
  });
});

test("embeds keep their text, colour, fields and web images; Discord’s own extras are ignored", () => {
  const result = read({
    embeds: [
      {
        type: "rich",
        title: "Release",
        description: "Notes",
        url: "https://example.com/post",
        color: 0x0d9488,
        timestamp: "2026-11-27T18:00:00.000000+00:00",
        author: {
          name: "Ada",
          url: "https://example.com",
          icon_url: "https://example.com/a.png",
          proxy_icon_url: "https://media.example/a",
        },
        footer: { text: "Foot", icon_url: "https://example.com/f.png" },
        fields: [
          { name: "One", value: "1", inline: true },
          { name: "Two", value: "2" },
        ],
        image: { url: "https://example.com/i.png", width: 10, height: 10 },
        thumbnail: { url: "https://example.com/t.png" },
        content_scan_version: 0,
      },
    ],
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.message.embeds).toEqual([
    {
      color: "#0d9488",
      title: "Release",
      url: "https://example.com/post",
      description: "Notes",
      author: {
        name: "Ada",
        url: "https://example.com",
        iconUrl: "https://example.com/a.png",
      },
      fields: [
        { name: "One", value: "1", inline: true },
        { name: "Two", value: "2", inline: false },
      ],
      image: "https://example.com/i.png",
      thumbnail: "https://example.com/t.png",
      footer: { text: "Foot", iconUrl: "https://example.com/f.png" },
      timestamp: "2026-11-27T18:00:00.000000+00:00",
    },
  ]);
});

test("the unfurls Discord adds for links are left out", () => {
  const result = read({
    content: "https://example.com/post",
    embeds: [
      { type: "article", title: "Example", url: "https://example.com/post" },
      { type: "rich", title: "Mine" },
    ],
  });
  expect(result.ok && result.message.embeds.map((e) => e.title)).toEqual([
    "Mine",
  ]);
});

test("files are kept under ids that can't be mistaken for uploads", () => {
  const result = read({
    attachments: [
      {
        id: "91000000000000001",
        filename: "notes.txt",
        size: 2048,
        content_type: "text/plain; charset=utf-8",
      },
      { id: "91000000000000002", filename: "cover.png", size: 10 },
    ],
  });
  expect(result).toMatchObject({
    ok: true,
    message: {
      attachments: [
        {
          id: "discord-91000000000000001",
          filename: "notes.txt",
          size: 2048,
          contentType: "text/plain; charset=utf-8",
        },
        {
          id: "discord-91000000000000002",
          filename: "cover.png",
          size: 10,
          contentType: "application/octet-stream",
        },
      ],
      kept: [
        {
          uploadId: "discord-91000000000000001",
          id: "91000000000000001",
          filename: "notes.txt",
        },
        {
          uploadId: "discord-91000000000000002",
          id: "91000000000000002",
          filename: "cover.png",
        },
      ],
    },
  });
});

test("a file an embed shows, which Discord leaves out of the attachments, is kept and linked by name", () => {
  const [cover, thumb, icon] = [
    fileId(1000, 3),
    fileId(1000, 4),
    fileId(1000, 5),
  ];
  const result = read({
    embeds: [
      {
        type: "rich",
        title: "Cover",
        image: {
          url: cdn(cover, "cover.png"),
          content_type: "image/png",
        },
        thumbnail: { url: cdn(thumb, "thumb.png") },
        author: { name: "Ada", icon_url: cdn(icon, "ada.png") },
        footer: { text: "x", icon_url: "https://example.com/f.png" },
      },
    ],
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const [embed] = result.message.embeds;
  expect(embed).toMatchObject({
    image: "attachment://cover.png",
    thumbnail: "attachment://thumb.png",
    author: { iconUrl: "attachment://ada.png" },
    footer: { iconUrl: "https://example.com/f.png" },
  });
  expect(result.message.attachments.map((a) => a.filename)).toEqual([
    "cover.png",
    "thumb.png",
    "ada.png",
  ]);
  expect(result.message.attachments[0]).toMatchObject({
    id: `discord-${cover}`,
    contentType: "image/png",
    size: 0,
  });
  expect(result.message.kept.map((k) => k.id)).toEqual([cover, thumb, icon]);
  expect(validateMessage(result.message)).toEqual([]);
});

test("a listed file an embed also shows is kept once", () => {
  const result = read({
    attachments: [{ id: "91000000000000003", filename: "cover.png", size: 5 }],
    embeds: [
      {
        type: "rich",
        image: { url: cdn("91000000000000003", "cover.png") },
      },
    ],
  });
  expect(result.ok && result.message.attachments).toHaveLength(1);
  expect(result.ok && result.message.embeds[0]?.image).toBe(
    "attachment://cover.png",
  );
});

test("an address in another channel, or a name attachment:// can't carry, stays an address", () => {
  const elsewhere = cdn(fileId(2000, 3), "cover.png", "110348291550000099");
  const spaced = cdn(fileId(2000, 4), "my%20cover.png");
  const result = read({
    embeds: [
      { type: "rich", image: { url: elsewhere }, thumbnail: { url: spaced } },
    ],
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.message.embeds[0]).toMatchObject({
    image: elsewhere,
    thumbnail: spaced,
  });
  // The second file is still kept, so an edit doesn't delete what the embed shows.
  expect(result.message.attachments.map((a) => a.filename)).toEqual([
    "my cover.png",
  ]);
});

test("a file from an earlier message in the same channel stays an address and isn't kept", () => {
  const earlier = cdn(fileId(2 * 60 * 60 * 1000, 7), "old.png");
  const result = read({
    embeds: [{ type: "rich", image: { url: earlier } }],
  });
  expect(result).toMatchObject({
    ok: true,
    message: { embeds: [{ image: earlier }], attachments: [], kept: [] },
  });
});

test("a file uploaded shortly before the message, or added by a later edit, is its own", () => {
  const justBefore = fileId(30 * 1000, 8);
  const editedAt = "2026-11-27T18:30:00.000000+00:00";
  const addedLater = String(
    (BigInt(Date.parse(editedAt) - 5000 - 1420070400000) << 22n) + 9n,
  );
  const result = read({
    edited_timestamp: editedAt,
    embeds: [
      {
        type: "rich",
        image: { url: cdn(justBefore, "a.png") },
        thumbnail: { url: cdn(addedLater, "b.png") },
      },
    ],
  });
  expect(result).toMatchObject({
    ok: true,
    message: {
      embeds: [
        { image: "attachment://a.png", thumbnail: "attachment://b.png" },
      ],
    },
  });
  // Without the edit, the later file isn't this message's.
  const unedited = read({
    embeds: [{ type: "rich", thumbnail: { url: cdn(addedLater, "b.png") } }],
  });
  expect(unedited.ok && unedited.message.embeds[0]?.thumbnail).toBe(
    cdn(addedLater, "b.png"),
  );
});

test("an embed with no colour stays without one, and a colour stays as it is", () => {
  const result = read({
    embeds: [
      { type: "rich", title: "Plain" },
      { type: "rich", title: "Black", color: 0 },
      { type: "rich", title: "Teal", color: 0x0d9488 },
    ],
  });
  expect(result.ok && result.message.embeds.map((e) => e.color)).toEqual([
    "",
    "#000000",
    "#0d9488",
  ]);
  expect(
    result.ok && validateMessage(result.message).map((i) => i.path),
  ).toEqual([]);
});

test("link buttons come across, with their emoji and without Discord's ids", () => {
  const result = read({
    components: [
      {
        type: 1,
        id: 1,
        components: [
          {
            type: 2,
            id: 2,
            style: 5,
            label: "Read more",
            url: "https://example.com",
          },
          {
            type: 2,
            id: 3,
            style: 5,
            label: null,
            url: "https://example.com/two",
            emoji: { name: "🔥", id: null },
          },
          {
            type: 2,
            id: 4,
            style: 5,
            label: "Custom",
            url: "https://example.com/three",
            emoji: {
              name: "lantern",
              id: "110348291550000123",
              animated: true,
            },
          },
        ],
      },
    ],
  });
  expect(result).toMatchObject({
    ok: true,
    message: {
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
            {
              type: 2,
              style: 5,
              label: "",
              url: "https://example.com/two",
              emoji: { name: "🔥" },
            },
            {
              type: 2,
              style: 5,
              label: "Custom",
              url: "https://example.com/three",
              emoji: {
                name: "lantern",
                id: "110348291550000123",
                animated: true,
              },
            },
          ],
        },
      ],
    },
  });
  expect(
    result.ok && result.message.components?.[0]?.components[0],
  ).not.toHaveProperty("id");
});

test("a message sent silently stays silent", () => {
  expect(read({ flags: 1 << 12 })).toMatchObject({
    ok: true,
    message: { silent: true },
  });
  expect(read({ flags: 1 << 2 })).toMatchObject({
    ok: true,
    message: { silent: false },
  });
});

test("replies, stickers and reactions don't block editing", () => {
  expect(
    read({
      type: 19,
      sticker_items: [{ id: "1", name: "wave" }],
      reactions: [],
    }),
  ).toMatchObject({ ok: true });
});

test.each([
  [{ type: 7 }, "It isn’t a regular message."],
  [{ flags: 1 << 15 }, "It uses Discord’s newer component layout."],
  [{ flags: 1 << 13 }, "It is a voice message."],
  [{ poll: { question: { text: "Which?" } } }, "It has a poll."],
  [{ message_snapshots: [{ message: {} }] }, "It is a forwarded message."],
  [
    {
      components: [
        {
          type: 1,
          components: [{ type: 2, style: 1, custom_id: "a", label: "Go" }],
        },
      ],
    },
    "It has buttons or menus that respond through the bot, not only link buttons.",
  ],
  [
    {
      components: [
        { type: 1, components: [{ type: 3, custom_id: "menu", options: [] }] },
      ],
    },
    "It has buttons or menus that respond through the bot, not only link buttons.",
  ],
  [
    { components: [{ type: 17, components: [] }] },
    "It has buttons or menus that respond through the bot, not only link buttons.",
  ],
  [
    {
      components: [
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: "Go",
              url: "https://example.com",
              disabled: true,
            },
          ],
        },
      ],
    },
    "It has a disabled button.",
  ],
])("blocks editing %j", (extra, reason) => {
  const result = read(extra);
  expect(result).toEqual({
    ok: false,
    reasons: expect.arrayContaining([reason]),
  });
});

test("every reason is listed, not only the first", () => {
  const result = read({ type: 7, poll: {}, flags: 1 << 13 });
  expect(result.ok === false && result.reasons).toHaveLength(3);
});

test("text the composer would flag is still loaded, so it can be fixed in the editor", () => {
  const result = read({
    content: "",
    attachments: [{ id: "91000000000000001", filename: "a.txt", size: 1 }],
  });
  expect(result.ok).toBe(true);
  if (result.ok)
    expect(validateMessage(result.message).length).toBeGreaterThan(0);
});

test("a message in an unexpected shape is refused by the schema", () => {
  expect(discordMessageSchema.safeParse({ id: "nope" }).success).toBe(false);
});
