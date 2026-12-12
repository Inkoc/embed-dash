import { createServer, type IncomingMessage } from "node:http";
import { buttonLimits } from "../packages/shared/src/buttons.js";

function validComponents(value: unknown): boolean {
  const object = (item: unknown): item is Record<string, unknown> =>
    !!item && typeof item === "object" && !Array.isArray(item);
  if (!Array.isArray(value) || value.length > buttonLimits.buttonRows)
    return false;
  return value.every(
    (row) =>
      object(row) &&
      row.type === 1 &&
      Array.isArray(row.components) &&
      row.components.length >= 1 &&
      row.components.length <= buttonLimits.buttonsPerRow &&
      row.components.every((button) => {
        if (
          !object(button) ||
          button.type !== 2 ||
          button.style !== 5 ||
          typeof button.url !== "string"
        )
          return false;
        if (
          button.url !== button.url.trim() ||
          /\s/u.test(button.url) ||
          [...button.url].length > buttonLimits.buttonUrl
        )
          return false;
        try {
          if (!["http:", "https:"].includes(new URL(button.url).protocol))
            return false;
        } catch {
          return false;
        }
        if (
          button.label !== undefined &&
          (typeof button.label !== "string" ||
            button.label !== button.label.trim() ||
            [...button.label].length > buttonLimits.buttonLabel)
        )
          return false;
        if (
          button.emoji !== undefined &&
          (!object(button.emoji) ||
            typeof button.emoji.name !== "string" ||
            !button.emoji.name.trim() ||
            (button.emoji.id !== undefined &&
              (typeof button.emoji.id !== "string" ||
                !/^\d{17,20}$/.test(button.emoji.id))) ||
            (button.emoji.animated !== undefined &&
              typeof button.emoji.animated !== "boolean"))
        )
          return false;
        return (
          (typeof button.label === "string" && !!button.label.trim()) ||
          button.emoji !== undefined
        );
      }),
  );
}

const botId = "123456789012345678";

export const fakeUsers = {
  allowed: {
    id: "111111111111111111",
    username: "ada",
    global_name: "Ada Lovelace",
    avatar: null,
  },
  blocked: {
    id: "222222222222222222",
    username: "grace",
    global_name: "Grace Hopper",
    avatar: null,
  },
};
export const fakeOAuth = {
  clientId: "999999999999999999",
  secret: "e2e-secret",
};
const view = 1 << 10;
const send = 1 << 11;
const embed = 1 << 14;
const attach = 1 << 15;
const mentionAll = 1 << 17;
const posting = String(view | send | embed | attach | mentionAll);

interface FakeChannel {
  id: string;
  name: string;
  type: 0 | 4 | 5 | 15;
  flags?: number;
  available_tags?: { id: string; name: string; moderated: boolean }[];
  position: number;
  parent_id?: string;
  permission_overwrites?: {
    id: string;
    type: 0 | 1;
    allow: string;
    deny: string;
  }[];
}
interface FakeGuild {
  id: string;
  name: string;
  system_channel_id: string | null;
  channels: FakeChannel[];
  emojis?: { id: string; name: string; animated: boolean }[];
}

/** Snowflake-like IDs: a fixed prefix per server so call numbers read naturally. */
const id = (guild: number, n: number) =>
  `11034829155${String(guild).padStart(2, "0")}${String(n).padStart(5, "0")}`;

function guild(
  n: number,
  name: string,
  channels: [string, FakeChannel["type"], Partial<FakeChannel>?][],
  systemIndex: number | null = null,
): FakeGuild {
  const listed = channels.map(([channelName, type, extra], i) => ({
    id: id(n, i + 1),
    name: channelName,
    type,
    position: i,
    ...extra,
  }));
  return {
    id: id(n, 0),
    name,
    system_channel_id: systemIndex === null ? null : listed[systemIndex].id,
    channels: listed,
  };
}

const denySend = (guildN: number) => ({
  permission_overwrites: [
    { id: id(guildN, 0), type: 0 as const, allow: "0", deny: String(send) },
  ],
});

/** Servers for the end-to-end tests: names, IDs and permissions the specs rely on. */
export const fakeGuilds: FakeGuild[] = [
  guild(
    1,
    "Lanternfall Community",
    [
      ["Info", 4],
      ["announcements", 5, { parent_id: id(1, 1) }],
      ["patch-notes", 0, { parent_id: id(1, 1) }],
      ["Chat", 4],
      ["general", 0, { parent_id: id(1, 4) }],
      [
        "events",
        0,
        {
          parent_id: id(1, 4),
          permission_overwrites: [
            {
              id: id(1, 0),
              type: 0 as const,
              allow: "0",
              deny: String(mentionAll),
            },
          ],
        },
      ],
      [
        "bug-reports",
        15,
        {
          parent_id: id(1, 4),
          flags: 16,
          available_tags: [
            { id: "123456789012345679", name: "Bug", moderated: false },
          ],
        },
      ],
      ["moderators", 0, { parent_id: id(1, 4), ...denySend(1) }],
    ],
    4,
  ),
  guild(2, "Lanternfall Modding Guild", [
    ["mod-announcements", 5],
    ["release-notes", 0],
    ["toolkit-help", 15],
    [
      "staff-only",
      0,
      {
        permission_overwrites: [
          { id: id(2, 0), type: 0, allow: "0", deny: String(view) },
        ],
      },
    ],
  ]),
  guild(
    3,
    "Lanternfall Cup EU",
    [
      ["news", 0],
      ["match-schedule", 0],
      ["results", 0],
    ],
    0,
  ),
  guild(4, "Saltmarsh Wiki Editors", [
    ["edits", 0],
    [
      "wiki-news",
      0,
      {
        permission_overwrites: [
          { id: botId, type: 1, allow: "0", deny: String(embed) },
        ],
      },
    ],
  ]),
  // A large server, so the drawer folds and the catalogue stays short.
  guild(
    5,
    "Heron Keepers RP",
    Array.from({ length: 40 }, (_, i): [string, 0] => [
      `story-${String(i + 1).padStart(2, "0")}`,
      0,
    ]),
  ),
  // Enough servers that the rail gets its filter and the phone strip has to scroll.
  ...[
    "DE",
    "FR",
    "NA",
    "Speedruns",
    "Tidal Caves",
    "Oil Economy",
    "Archive",
  ].map((region, i) => guild(6 + i, `Lanternfall ${region}`, [["lobby", 0]])),
];
/** The first server's custom emoji, a one-letter name among them. */
export const fakeEmoji = [
  { id: "110348291550100901", name: "a", animated: false },
  { id: "110348291550100902", name: "lanternparty", animated: true },
];
fakeGuilds[0]!.emojis = fakeEmoji;

/** A message the fake accepted, as Discord's create-message route received it. */
export interface FakeMessage {
  attachments?: { id: string; filename: string }[];
  id: string;
  channelId: string;
  /** `payload_json` for a multipart request, the JSON body otherwise. */
  payload: Record<string, unknown>;
  /** Parts named `files[n]`, with only what a test needs to tell them apart. */
  files: { field: string; filename: string; size: number }[];
  multipart: boolean;
  timestamp: string;
  editedTimestamp?: string;
  flags?: number;
  /** Who posted it; the bot unless a test says otherwise. */
  author?: { id: string; username: string; bot: boolean };
  /** Message type, 0 (default) for an ordinary message. */
  type?: number;
  /** Further fields of Discord's message object, such as a poll or stickers. */
  extra?: Record<string, unknown>;
}

interface FakeThread {
  id: string;
  parentId: string;
  name: string;
  tags: string[];
  archived?: boolean;
}

/** One forced answer for the next posts to a channel. */
interface Forced {
  status: number;
  /** Discord's JSON error code, e.g. 50013 Missing Permissions. */
  code?: number;
  /** A 429 answers with this `Retry-After`, in seconds. */
  retryAfter?: number;
  times: number;
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function parseMultipart(body: Buffer, contentType: string) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/.exec(contentType);
  const marker = Buffer.from(`--${boundary?.[1] ?? boundary?.[2] ?? ""}`);
  const parts: { name: string; filename?: string; data: Buffer }[] = [];
  let at = body.indexOf(marker);
  while (at !== -1) {
    const next = body.indexOf(marker, at + marker.length);
    if (next === -1) break;
    const part = body.subarray(at + marker.length + 2, next - 2);
    const split = part.indexOf("\r\n\r\n");
    const head = part.subarray(0, split).toString("utf8");
    parts.push({
      name: /name="([^"]*)"/.exec(head)?.[1] ?? "",
      filename: /filename="([^"]*)"/.exec(head)?.[1],
      data: part.subarray(split + 4),
    });
    at = next;
  }
  return parts;
}

const contentTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  txt: "text/plain; charset=utf-8",
};

/**
 * Discord's message object as its create, edit and crosspost routes answer
 * with it, following the documented fields: ids on every component, CDN links
 * for files, `type: "rich"` embeds, and — as Discord documents `attachments` —
 * only the files that no embed shows.
 */
function messageObject(message: FakeMessage) {
  const payload = message.payload as {
    content?: string;
    flags?: number;
    embeds?: Record<string, unknown>[];
    components?: { components: object[] }[];
  };
  const shown = new Set<string>();
  const file = (attachment: { id: string; filename: string }) => {
    const path = `attachments/${message.channelId}/${attachment.id}/${attachment.filename}?ex=6750a1b2&is=674f5032&hm=0f1e2d3c4b5a69788796a5b4c3d2e1f0`;
    return {
      url: `https://cdn.discordapp.com/${path}`,
      proxy_url: `https://media.discordapp.net/${path}`,
      content_type:
        contentTypes[attachment.filename.split(".").pop()!.toLowerCase()] ??
        "application/octet-stream",
    };
  };
  const linked = (url: unknown) => {
    const name =
      typeof url === "string" && url.startsWith("attachment://")
        ? url.slice("attachment://".length)
        : undefined;
    const attachment = message.attachments?.find((a) => a.filename === name);
    if (!attachment) return undefined;
    shown.add(attachment.filename);
    return file(attachment);
  };
  const media = (value: unknown) => {
    if (!value || typeof value !== "object") return value;
    const resolved = linked((value as { url?: unknown }).url);
    return resolved
      ? {
          url: resolved.url,
          proxy_url: resolved.proxy_url,
          width: 512,
          height: 256,
          content_type: resolved.content_type,
          placeholder: "3PcNA4AoeId3eIeAdniHd4h4gAAAAAA=",
          placeholder_version: 1,
          flags: 0,
        }
      : value;
  };
  const icon = (value: unknown) => {
    if (!value || typeof value !== "object") return value;
    const { icon_url: url, ...rest } = value as { icon_url?: unknown };
    const resolved = linked(url);
    return resolved
      ? { ...rest, icon_url: resolved.url, proxy_icon_url: resolved.proxy_url }
      : value;
  };
  const embeds = (payload.embeds ?? []).map((embed) => ({
    type: "rich",
    ...embed,
    ...(embed.fields
      ? {
          fields: (embed.fields as object[]).map((field) => ({
            inline: false,
            ...field,
          })),
        }
      : {}),
    ...(embed.image ? { image: media(embed.image) } : {}),
    ...(embed.thumbnail ? { thumbnail: media(embed.thumbnail) } : {}),
    ...(embed.author ? { author: icon(embed.author) } : {}),
    ...(embed.footer ? { footer: icon(embed.footer) } : {}),
    content_scan_version: 0,
  }));
  let componentId = 0;
  const components = (payload.components ?? []).map((row) => ({
    ...row,
    id: ++componentId,
    components: row.components.map((button) => ({
      ...button,
      id: ++componentId,
    })),
  }));
  return {
    ...message.extra,
    type: message.type ?? 0,
    content: payload.content ?? "",
    mentions: [],
    mention_roles: [],
    attachments: (message.attachments ?? [])
      .filter((a) => !shown.has(a.filename))
      .map((a) => {
        const { url, proxy_url, content_type } = file(a);
        return {
          id: a.id,
          filename: a.filename,
          size: message.files.find((f) => f.filename === a.filename)?.size ?? 0,
          url,
          proxy_url,
          content_type,
          content_scan_version: 0,
          ...(content_type.startsWith("image/")
            ? {
                width: 512,
                height: 256,
                placeholder: "3PcNA4AoeId3eIeAdniHd4h4gAAAAAA=",
                placeholder_version: 1,
              }
            : {}),
        };
      }),
    embeds,
    timestamp: message.timestamp,
    edited_timestamp: message.editedTimestamp ?? null,
    flags: (payload.flags ?? 0) | (message.flags ?? 0),
    components,
    id: message.id,
    channel_id: message.channelId,
    author: {
      id: message.author?.id ?? botId,
      username: message.author?.username ?? "Walking Skeleton Bot",
      avatar: null,
      discriminator: "6114",
      public_flags: 0,
      flags: 0,
      bot: message.author?.bot ?? true,
      banner: null,
      accent_color: null,
      global_name: null,
      avatar_decoration_data: null,
      collectibles: null,
      display_name_styles: null,
      banner_color: null,
      clan: null,
      primary_guild: null,
    },
    pinned: false,
    mention_everyone: false,
    tts: false,
  };
}

/** A channel without View Channel for everyone or for the bot answers 403 to reads. */
function hidden(channel: FakeChannel, guildId: string) {
  return !!channel.permission_overwrites?.some(
    (o) =>
      (o.id === guildId || o.id === botId) &&
      BigInt(o.deny) & BigInt(view) &&
      !(BigInt(o.allow) & BigInt(view)),
  );
}

/** A thread channel as Discord answers for it, with its starter message nested when it has just been made. */
function threadObject(thread: FakeThread, timestamp: string) {
  return {
    id: thread.id,
    type: 11,
    last_message_id: thread.id,
    flags: 0,
    guild_id: fakeGuilds.find((g) =>
      g.channels.some((c) => c.id === thread.parentId),
    )!.id,
    name: thread.name,
    parent_id: thread.parentId,
    rate_limit_per_user: 0,
    bitrate: 64000,
    user_limit: 0,
    rtc_region: null,
    owner_id: botId,
    thread_metadata: {
      archived: thread.archived ?? false,
      archive_timestamp: timestamp,
      auto_archive_duration: 4320,
      locked: false,
      create_timestamp: timestamp,
    },
    message_count: 0,
    member_count: 1,
    total_message_sent: 0,
    applied_tags: thread.tags,
    member: {
      id: thread.id,
      user_id: botId,
      join_timestamp: timestamp,
      flags: 1,
      mute_config: null,
      muted: false,
    },
  };
}

/** The fake Discord, plus what tests need to steer and inspect it. */
export function startFakeDiscord(port: number) {
  const messages: FakeMessage[] = [];
  const messageReads: string[] = [];
  let lastAttachment = 91000000000000000n;
  const forced = new Map<string, Forced>();
  const published: string[] = [];
  const threads: FakeThread[] = [];
  const unreadable = new Set<string>();
  const forcedPublishes = new Map<string, Forced>();
  const forcedDeletes = new Map<string, Forced>();
  const forcedEdits = new Map<string, Forced>();
  const removed = new Set<string>();
  // Real snowflakes are past Number.MAX_SAFE_INTEGER, so ids must stay strings throughout.
  let lastMessage = 1_311_234_567_890_123_456n;
  let postDelayMs = 0;
  let publishDelayMs = 0;
  let listingDelayMs = 0;
  const server = createServer(async (request, response) => {
    response.setHeader("content-type", "application/json");
    const reply = (body: unknown, status = 200) => {
      response.statusCode = status;
      response.end(JSON.stringify(body));
    };
    const url = new URL(request.url ?? "/", "http://fake");
    const bearer = request.headers.authorization?.match(
      /^Bearer e2e-access-(\w+)$/,
    );
    if (url.pathname === "/oauth2/authorize") {
      // Stands in for Discord's consent screen: approve at once as the chosen user.
      const target = new URL(url.searchParams.get("redirect_uri") ?? "");
      // Browser cookies ignore ports, so a spec picks the user with a plain cookie.
      const chosen = request.headers.cookie?.match(/(?:^|; )fake_user=(\w+)/);
      target.searchParams.set("code", chosen?.[1] ?? "allowed");
      target.searchParams.set("state", url.searchParams.get("state") ?? "");
      response.statusCode = 302;
      response.setHeader("location", target.toString());
      return response.end();
    }
    if (url.pathname === "/api/oauth2/token" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const form = new URLSearchParams(body);
      const user = form.get("code");
      if (
        form.get("client_secret") === fakeOAuth.secret &&
        form.get("client_id") === fakeOAuth.clientId &&
        (user === "allowed" || user === "blocked")
      )
        return reply({
          access_token: `e2e-access-${user}`,
          refresh_token: "e2e-refresh",
          scope: "identify",
        });
      return reply({ error: "invalid_grant" }, 400);
    }
    if (url.pathname === "/api/oauth2/token/revoke") return reply({});
    if (url.pathname === "/api/v10/users/@me" && bearer)
      return reply(fakeUsers[bearer[1] as keyof typeof fakeUsers]);
    if (request.headers.authorization !== "Bot e2e-test-token")
      return reply({ message: "401: Unauthorized" }, 401);
    const path = url.pathname.replace(/^\/api\/v10/, "");
    if (path === "/users/@me")
      return reply({
        id: botId,
        username: "Walking Skeleton Bot",
        avatar: null,
      });
    if (path === "/users/@me/guilds") {
      if (listingDelayMs)
        await new Promise((resolve) => setTimeout(resolve, listingDelayMs));
      const after = url.searchParams.get("after");
      const limit = Number(url.searchParams.get("limit") ?? 200);
      const start = after ? fakeGuilds.findIndex((g) => g.id === after) + 1 : 0;
      return reply(
        fakeGuilds
          .slice(start, start + limit)
          .map((g) => ({ id: g.id, name: g.name, icon: null })),
      );
    }
    const [, section, guildId, sub, memberId, action] = path.split("/");
    if (
      section === "channels" &&
      action === "crosspost" &&
      request.method === "POST"
    ) {
      const answer = forcedPublishes.get(guildId);
      if (answer) {
        if (--answer.times <= 0) forcedPublishes.delete(guildId);
        if (answer.retryAfter)
          response.setHeader("retry-after", String(answer.retryAfter));
        return reply(
          { message: "Publish refused", code: answer.code ?? 0 },
          answer.status,
        );
      }
      const message = messages.find(
        (m) => m.id === memberId && m.channelId === guildId,
      );
      if (
        !message ||
        !fakeGuilds.some((g) =>
          g.channels.some((c) => c.id === guildId && c.type === 5),
        )
      )
        return reply({ code: 10008 }, 404);
      if (published.includes(memberId))
        return reply({ message: "Already crossposted", code: 40033 }, 400);
      published.push(memberId);
      if (publishDelayMs)
        await new Promise((resolve) => setTimeout(resolve, publishDelayMs));
      // Discord marks the original as crossposted and answers with it.
      message.flags = (message.flags ?? 0) | 1;
      return reply(messageObject(message));
    }
    if (
      ["POST", "PATCH", "GET", "DELETE"].includes(request.method ?? "") &&
      section === "channels" &&
      (sub === "messages" || sub === "threads")
    ) {
      // Here `guildId` is the channel: the path is /channels/{id}/messages.
      const channel = guildId;
      const failures =
        request.method === "DELETE"
          ? forcedDeletes
          : request.method === "PATCH" && forcedEdits.has(channel)
            ? forcedEdits
            : forced;
      const answer = failures.get(channel);
      if (answer) {
        if (--answer.times <= 0) failures.delete(channel);
        // Status 0: the connection drops without an answer, so the post's fate is unknown.
        if (answer.status === 0) return request.socket.destroy();
        if (answer.retryAfter !== undefined)
          response.setHeader("retry-after", String(answer.retryAfter));
        return reply(
          { message: "Forced failure", code: answer.code ?? 0 },
          answer.status,
        );
      }
      const exists =
        threads.some((t) => t.id === channel) ||
        fakeGuilds.some((g) =>
          g.channels.some((c) => c.id === channel && !removed.has(c.id)),
        );
      if (!exists)
        return reply({ message: "Unknown Channel", code: 10003 }, 404);
      const existing = messages.find(
        (m) => m.id === memberId && m.channelId === channel,
      );
      if (request.method !== "POST" && !existing)
        return reply({ message: "Unknown Message", code: 10008 }, 404);
      if (request.method === "DELETE") {
        messages.splice(messages.indexOf(existing!), 1);
        response.removeHeader("content-type");
        response.writeHead(204);
        return response.end();
      }
      if (request.method === "GET") {
        messageReads.push(channel);
        const owner = fakeGuilds.find((g) =>
          g.channels.some((c) => c.id === channel),
        );
        if (
          owner &&
          hidden(
            owner.channels.find((c) => c.id === channel)!,
            owner.id,
          )
        )
          return reply({ message: "Missing Access", code: 50001 }, 403);
        // Discord answers a read without Read Message History as Missing Access.
        if (unreadable.has(channel))
          return reply({ message: "Missing Access", code: 50001 }, 403);
        return reply(messageObject(existing!));
      }
      if (
        request.method === "PATCH" &&
        threads.find((t) => t.id === channel)?.archived
      )
        return reply({ message: "Thread is archived", code: 50083 }, 400);
      const body = await readBody(request);
      if (postDelayMs) await new Promise((r) => setTimeout(r, postDelayMs));
      const type = request.headers["content-type"] ?? "";
      const multipart = type.startsWith("multipart/form-data");
      const parts = multipart ? parseMultipart(body, type) : [];
      const json = multipart
        ? parts.find((part) => part.name === "payload_json")?.data.toString()
        : body.toString();
      let payload = JSON.parse(json || "{}") as FakeMessage["payload"];
      let thread: (typeof threads)[number] | undefined;
      if (sub === "threads") {
        const forum = fakeGuilds
          .flatMap((g) => g.channels)
          .find((c) => c.id === channel && c.type === 15);
        const tags = payload.applied_tags;
        if (
          !forum ||
          typeof payload.name !== "string" ||
          !payload.name.trim() ||
          payload.name.length > 100 ||
          !payload.message ||
          !Array.isArray(tags) ||
          tags.length > 5 ||
          new Set(tags).size !== tags.length ||
          tags.some((t) => !forum.available_tags?.some((a) => a.id === t)) ||
          tags.some(
            (t) =>
              forum.available_tags?.find((a) => a.id === t)?.moderated &&
              !forum.permission_overwrites?.some(
                (o) => BigInt(o.allow) & (1n << 34n),
              ),
          ) ||
          ((forum.flags ?? 0) & 16 && !tags.length)
        )
          return reply({ message: "Invalid forum post", code: 50035 }, 400);
        thread = {
          id: String(++lastMessage),
          parentId: channel,
          name: payload.name,
          tags: tags as string[],
        };
        payload = payload.message as FakeMessage["payload"];
      } else if (
        request.method === "POST" &&
        fakeGuilds
          .flatMap((g) => g.channels)
          .some((c) => c.id === channel && c.type === 15)
      )
        return reply({ code: 50035 }, 400);
      const files = parts
        .filter((part) => part.filename !== undefined)
        .map((part) => ({
          field: part.name,
          filename: part.filename!,
          size: part.data.length,
        }));

      if (
        payload.components !== undefined &&
        !validComponents(payload.components)
      )
        return reply({ message: "Invalid components", code: 50035 }, 400);

      const declared = payload.attachments as
        { id: string | number; filename: string }[] | undefined;
      const invalid = () =>
        reply({ message: "Invalid Form Body", code: 50035 }, 400);
      if (
        declared !== undefined &&
        (!Array.isArray(declared) ||
          declared.some(
            (a) =>
              !a ||
              typeof a.filename !== "string" ||
              !["number", "string"].includes(typeof a.id),
          ) ||
          new Set(declared.map((a) => String(a.id))).size !== declared.length)
      )
        return invalid();
      const kept = (declared ?? []).filter(
        (a) => typeof a.id === "string" && /^\d{17,20}$/.test(a.id),
      );
      const added = (declared ?? []).filter((a) => !kept.includes(a));
      if (
        kept.some(
          (a) =>
            !existing?.attachments?.some(
              (old) => old.id === a.id && old.filename === a.filename,
            ),
        )
      )
        return invalid();
      if (
        added.length !== files.length ||
        added.some(
          (a, i) =>
            String(a.id) !== String(i) ||
            a.filename !== files[i].filename ||
            files[i].field !== `files[${i}]`,
        )
      )
        return invalid();
      const addedAttachments = files.map((f) => ({
        id: String(++lastAttachment),
        filename: f.filename,
      }));
      const attachments =
        declared === undefined && request.method === "PATCH"
          ? (existing!.attachments ?? [])
          : [
              ...kept.map((a) => ({ id: String(a.id), filename: a.filename })),
              ...addedAttachments,
            ];
      if (request.method === "PATCH") {
        const keptNames = new Set(
          (declared === undefined ? attachments : kept).map((a) => a.filename),
        );
        existing!.files = [
          ...existing!.files.filter((f) => keptNames.has(f.filename)),
          ...files,
        ];
        existing!.payload = { ...existing!.payload, ...payload };
        existing!.attachments = attachments;
        existing!.multipart = multipart;
        existing!.editedTimestamp = new Date().toISOString();
        return reply(messageObject(existing!));
      }
      const message = {
        id: thread?.id ?? String(++lastMessage),
        channelId: thread?.id ?? channel,
        attachments,
        payload,
        files,
        multipart,
        timestamp: new Date().toISOString(),
      };
      messages.push(message);
      if (thread) {
        threads.push(thread);
        // A thread channel with its starter message nested, as Discord answers a forum post.
        return reply({
          ...threadObject(thread, message.timestamp),
          message: { ...messageObject(message), position: 0 },
        });
      }
      return reply(messageObject(message));
    }
    if (section === "channels" && !sub && request.method === "GET") {
      const thread = threads.find((t) => t.id === guildId);
      if (thread)
        return reply(
          threadObject(
            thread,
            messages.find((m) => m.id === thread.id)?.timestamp ??
              new Date().toISOString(),
          ),
        );
      const owner = fakeGuilds.find((g) =>
        g.channels.some((c) => c.id === guildId && !removed.has(c.id)),
      );
      if (!owner)
        return reply({ message: "Unknown Channel", code: 10003 }, 404);
      const listed = owner.channels.find((c) => c.id === guildId)!;
      if (hidden(listed, owner.id))
        return reply({ message: "Missing Access", code: 50001 }, 403);
      return reply({
        id: listed.id,
        type: listed.type,
        guild_id: owner.id,
        name: listed.name,
        parent_id: listed.parent_id ?? null,
        position: listed.position,
        flags: listed.flags ?? 0,
      });
    }
    const found = fakeGuilds.find((g) => g.id === guildId);
    if (section !== "guilds" || !found)
      return reply({ message: "Unknown Guild" }, 404);
    if (!sub)
      return reply({
        id: found.id,
        name: found.name,
        icon: null,
        owner_id: "1",
        system_channel_id: found.system_channel_id,
        emojis: found.emojis ?? [],
        roles: [{ id: found.id, permissions: posting }],
      });
    if (sub === "members" && memberId === botId) return reply({ roles: [] });
    if (sub === "channels")
      return reply(found.channels.filter((c) => !removed.has(c.id)));
    reply({ message: "Not found" }, 404);
  });
  return Object.assign(server.listen(port, "127.0.0.1"), {
    /** Every message accepted so far, oldest first. */
    messages,
    threads,
    published,
    slowPublish: (ms: number) => void (publishDelayMs = ms),
    failPublish: (
      channelId: string,
      failure: Omit<Forced, "times"> & { times?: number },
    ) => void forcedPublishes.set(channelId, { times: 1, ...failure }),
    messageReads,
    /** Answers the next `times` posts to a channel with this failure. */
    fail: (
      channelId: string,
      failure: Omit<Forced, "times"> & { times?: number },
    ) => void forced.set(channelId, { times: 1, ...failure }),
    failDelete: (
      channelId: string,
      failure: Omit<Forced, "times"> & { times?: number },
    ) => void forcedDeletes.set(channelId, { times: 1, ...failure }),
    /** Refuses updates independently of initial delivery. */
    failEdit: (
      channelId: string,
      failure: Omit<Forced, "times"> & { times?: number },
    ) => void forcedEdits.set(channelId, { times: 1, ...failure }),
    /** Every accepted post takes this long to answer. */
    slow: (ms: number) => void (postDelayMs = ms),
    /** Every guild listing takes this long to answer. */
    slowListing: (ms: number) => void (listingDelayMs = ms),
    /** The channel vanishes from listings and posts to it get a 404. */
    remove: (channelId: string) => void removed.add(channelId),
    /** Puts a removed channel back, as one created after a listing was cached. */
    restore: (channelId: string) => void removed.delete(channelId),
    /** Reading messages in the channel answers 403 Missing Access, as without Read Message History. */
    denyRead: (channelId: string) => void unreadable.add(channelId),
    /** A message that exists in Discord without having been sent through this app. */
    seed: (seeded: {
      /** Set for a forum post's starter message, whose id is its thread's. */
      id?: string;
      channelId: string;
      content?: string;
      embeds?: Record<string, unknown>[];
      components?: object[];
      attachments?: { id: string; filename: string; size?: number }[];
      authorId?: string;
      flags?: number;
      type?: number;
      /** ISO time it was posted; now unless a test needs it earlier. */
      timestamp?: string;
      extra?: Record<string, unknown>;
    }): FakeMessage => {
      const message: FakeMessage = {
        id: seeded.id ?? String(++lastMessage),
        channelId: seeded.channelId,
        payload: {
          content: seeded.content ?? "",
          embeds: seeded.embeds ?? [],
          components: seeded.components ?? [],
        },
        attachments: (seeded.attachments ?? []).map(({ id, filename }) => ({
          id,
          filename,
        })),
        files: (seeded.attachments ?? []).map((a, i) => ({
          field: `files[${i}]`,
          filename: a.filename,
          size: a.size ?? 1024,
        })),
        multipart: false,
        timestamp: seeded.timestamp ?? new Date().toISOString(),
        flags: seeded.flags,
        type: seeded.type,
        extra: seeded.extra,
        ...(seeded.authorId
          ? {
              author: {
                id: seeded.authorId,
                username: "Someone Else",
                bot: false,
              },
            }
          : {}),
      };
      messages.push(message);
      return message;
    },
    /** A thread under a channel; a post in a forum has its starter message seeded under the thread's own id. */
    seedThread: (seeded: {
      parentId: string;
      name: string;
      tags?: string[];
      archived?: boolean;
    }): FakeThread => {
      const thread = {
        id: String(++lastMessage),
        parentId: seeded.parentId,
        name: seeded.name,
        tags: seeded.tags ?? [],
        archived: seeded.archived,
      };
      threads.push(thread);
      return thread;
    },
  });
}
