import { z } from "zod";
import { attachmentReference } from "./links.js";
import { embedDraft, externalEmbed } from "./externalEmbed.js";
import { importedFileId, snowflakeTime } from "./keptFiles.js";
import {
  messageDraftSchema,
  type AttachmentDraft,
  type MessageDraft,
} from "./index.js";

const snowflake = z.string().regex(/^\d{17,20}$/);

export interface MessageReference {
  /** Null when the person gave IDs; the channel then says which server it is in. */
  guildId: string | null;
  channelId: string;
  messageId: string;
}

const discordHosts = /^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/i;

/** Reads a message link, or a channel ID and a message ID, and says what is wrong when it can't. */
export function parseMessageReference(
  input: string,
): { ok: true; reference: MessageReference } | { ok: false; error: string } {
  // Discord wraps a link in angle brackets when it should not show an embed.
  const value = input
    .trim()
    .replace(/^<(.*)>$/s, "$1")
    .trim();
  const fail = (error: string) => ({ ok: false as const, error });
  if (!value)
    return fail("Paste a message link, or a channel ID and a message ID.");
  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return fail("That isn’t a valid link.");
    }
    if (!discordHosts.test(url.hostname))
      return fail("That isn’t a Discord message link.");
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] !== "channels" || parts.length < 3)
      return fail("That link doesn’t point to a message.");
    const [, guild, channel, message] = parts;
    if (guild === "@me")
      return fail(
        "That message is in a direct message. Only messages the bot posted in a server can be edited.",
      );
    if (parts.length === 3)
      return fail("That link points to a channel, not a message.");
    if (
      parts.length > 4 ||
      !snowflake.safeParse(guild).success ||
      !snowflake.safeParse(channel).success ||
      !snowflake.safeParse(message).success
    )
      return fail("That link doesn’t point to a message.");
    return {
      ok: true,
      reference: { guildId: guild!, channelId: channel!, messageId: message! },
    };
  }
  const ids = value.match(/^(\d{17,20})[\s/,:;-]+(\d{17,20})$/);
  if (ids)
    return {
      ok: true,
      reference: { guildId: null, channelId: ids[1]!, messageId: ids[2]! },
    };
  if (snowflake.safeParse(value).success)
    return fail(
      "That is one ID. Add the message ID after the channel ID, or paste the message link.",
    );
  return fail("That isn’t a message link or a pair of IDs.");
}

export const messageReferenceSchema = z
  .string()
  .max(1000)
  .transform((value, ctx): MessageReference => {
    const parsed = parseMessageReference(value);
    if (parsed.ok) return parsed.reference;
    ctx.addIssue({ code: "custom", message: parsed.error });
    return z.NEVER;
  });

export const importMessageRequestSchema = z
  .object({ reference: messageReferenceSchema })
  .strict();

/** Why a message can't be opened, in words for the operator. */
export const importErrors = {
  INVALID_LINK: "That doesn’t look like a link to a message in a server.",
  CHANNEL_NOT_FOUND:
    "There is no channel with that ID, or the bot isn’t in its server. Check the link.",
  MESSAGE_NOT_FOUND:
    "That channel has no message with that ID. Check the link; the message may have been deleted.",
  NO_ACCESS:
    "The bot can’t see that channel. Give it View Channel there, or check that the link is from a server the bot is in.",
  NO_READ_HISTORY:
    "The bot needs the Read Message History permission in that channel to open its messages. Give it that permission, then try again.",
  NOT_BOT_MESSAGE:
    "The bot didn’t post that message. Only messages posted by this bot can be edited.",
  THREAD_ARCHIVED:
    "This thread is archived. Unarchive it in Discord, then try again.",
  EDIT_IN_PROGRESS: "Wait for the current delivery or update to finish.",
  COPIES_DELETED: "Every confirmed copy was deleted in Discord.",
  UNSUPPORTED_MESSAGE:
    "The editor can’t keep everything in this message, so editing it here would remove or break parts of it.",
} as const;
export type ImportErrorCode = keyof typeof importErrors;

const media = z.object({
  url: z.string(),
  content_type: z.string().nullish(),
});
const discordEmbed = externalEmbed.extend({
  type: z.string().optional(),
  image: media.nullish(),
  thumbnail: media.nullish(),
});
const linkButton = z.object({
  type: z.literal(2),
  style: z.literal(5),
  url: z.string(),
  label: z.string().nullish(),
  emoji: z
    .object({
      name: z.string(),
      id: z.string().nullish(),
      animated: z.boolean().nullish(),
    })
    .nullish(),
  disabled: z.boolean().nullish(),
});

/** The parts of Discord's message object the composer reads; the rest is ignored. */
export const discordMessageSchema = z.object({
  id: snowflake,
  channel_id: snowflake,
  type: z.number().int(),
  flags: z.number().int().default(0),
  content: z.string().default(""),
  author: z.object({ id: z.string() }),
  timestamp: z.string(),
  edited_timestamp: z.string().nullish(),
  attachments: z
    .array(
      z.object({
        id: snowflake,
        filename: z.string().min(1),
        size: z.number().int().nonnegative().default(0),
        content_type: z.string().nullish(),
      }),
    )
    .default([]),
  embeds: z.array(discordEmbed).default([]),
  components: z.array(z.unknown()).default([]),
  poll: z.unknown().optional(),
  message_snapshots: z.array(z.unknown()).optional(),
});
export type DiscordMessage = z.infer<typeof discordMessageSchema>;

/** Discord's channel types a message can be opened in, and the thread types among them. */
export const channelTypes = {
  text: [0, 2, 13],
  announcement: [5],
  threads: [10, 11, 12],
} as const;

/** The parts of Discord's channel object that say where a message lives. */
export const discordChannelSchema = z.object({
  id: snowflake,
  type: z.number().int(),
  guild_id: snowflake.nullish(),
  name: z.string().nullish(),
  parent_id: snowflake.nullish(),
  applied_tags: z.array(snowflake).optional(),
  thread_metadata: z.object({ archived: z.boolean() }).optional(),
});
export type DiscordChannel = z.infer<typeof discordChannelSchema>;

/** A kept file as the server records it: the draft's id, Discord's id and the name. */
export interface KeptFile {
  uploadId: string;
  id: string;
  filename: string;
}

export type ImportedMessage = Pick<
  MessageDraft,
  "content" | "components" | "embeds" | "attachments"
> & { silent: boolean; kept: KeptFile[] };

const messageFlags = {
  suppressNotifications: 1 << 12,
  voiceMessage: 1 << 13,
  componentsV2: 1 << 15,
};
/** Regular messages and replies; every other type is a system message or a special kind. */
const editableTypes = new Set([0, 19]);

/** How long before its message a file can have been uploaded, and how far clocks can disagree. */
const uploadLead = 10 * 60 * 1000;
const clockSkew = 60 * 1000;

const cdnFile =
  /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/(\d+)\/(\d+)\/([^/?#]+)(?:[?#].*)?$/;

/**
 * Turns a message fetched from Discord into the composer's terms, or lists what
 * the composer would lose. Anything an edit would drop or break (buttons that
 * need the bot, polls, forwards, voice messages, the newer component layout)
 * blocks editing; things an edit leaves alone (stickers, reactions, the reply
 * a message answers) don't.
 */
export function importDiscordMessage(
  message: DiscordMessage,
): { ok: true; message: ImportedMessage } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  if (!editableTypes.has(message.type))
    reasons.push("It isn’t a regular message.");
  if (message.flags & messageFlags.componentsV2)
    reasons.push("It uses Discord’s newer component layout.");
  if (message.flags & messageFlags.voiceMessage)
    reasons.push("It is a voice message.");
  if (message.poll) reasons.push("It has a poll.");
  if (message.message_snapshots?.length)
    reasons.push("It is a forwarded message.");

  const files = new Map<string, AttachmentDraft>(
    message.attachments.map((file) => [
      file.id,
      {
        id: importedFileId(file.id),
        filename: file.filename,
        size: file.size,
        contentType: file.content_type ?? "application/octet-stream",
      },
    ]),
  );
  // Discord keeps a file an embed shows out of `attachments` and links it by
  // its address instead. Editing without it would delete the file, so it is
  // kept, and the embed points at it by name again.
  // Only a file this message owns is adopted: one of its listed files, or one
  // uploaded around the time it was posted or last edited. An address into an
  // earlier message's file stays an ordinary link.
  const posted = Date.parse(message.timestamp);
  const lastChange = Date.parse(message.edited_timestamp ?? "") || posted;
  const owns = (id: string) =>
    files.has(id) ||
    (snowflakeTime(id) >= posted - uploadLead &&
      snowflakeTime(id) <= lastChange + clockSkew);
  const own = (url: string | undefined, type?: string | null) => {
    const found = url ? cdnFile.exec(url) : null;
    if (!found || found[1] !== message.channel_id || !owns(found[2]!))
      return url ?? "";
    let filename: string;
    try {
      filename = decodeURIComponent(found[3]!);
    } catch {
      return url!;
    }
    const file = files.get(found[2]!) ?? {
      id: importedFileId(found[2]!),
      filename,
      size: 0,
      contentType: type ?? "application/octet-stream",
    };
    files.set(found[2]!, file);
    return attachmentReference.test(`attachment://${file.filename}`)
      ? `attachment://${file.filename}`
      : url!;
  };

  // The unfurls Discord adds for links in the text come back as embeds of other
  // types; Discord makes them again, so only the embeds someone wrote are kept.
  const embeds = message.embeds
    .filter((embed) => (embed.type ?? "rich") === "rich")
    .map((embed) => {
      const draft = embedDraft(embed, "");
      return {
        ...draft,
        image: own(embed.image?.url, embed.image?.content_type),
        thumbnail: own(embed.thumbnail?.url, embed.thumbnail?.content_type),
        author: {
          ...draft.author,
          iconUrl: own(embed.author?.icon_url ?? undefined),
        },
        footer: {
          ...draft.footer,
          iconUrl: own(embed.footer?.icon_url ?? undefined),
        },
      };
    });

  const rows = z
    .array(
      z.object({
        type: z.literal(1),
        components: z.array(linkButton).min(1),
      }),
    )
    .safeParse(message.components);
  let components: MessageDraft["components"];
  if (!rows.success) {
    if (message.components.length)
      reasons.push(
        "It has buttons or menus that respond through the bot, not only link buttons.",
      );
  } else {
    if (rows.data.some((row) => row.components.some((b) => b.disabled)))
      reasons.push("It has a disabled button.");
    components = rows.data.map((row) => ({
      type: 1 as const,
      components: row.components.map((button) => ({
        type: 2 as const,
        style: 5 as const,
        label: button.label ?? "",
        url: button.url,
        ...(button.emoji
          ? {
              emoji: {
                name: button.emoji.name,
                ...(button.emoji.id ? { id: button.emoji.id } : {}),
                ...(button.emoji.animated ? { animated: true } : {}),
              },
            }
          : {}),
      })),
    }));
  }
  if (reasons.length) return { ok: false, reasons };

  const attachments = [...files.values()];
  const draft = messageDraftSchema.parse({
    content: message.content,
    ...(components?.length ? { components } : {}),
    embeds,
    attachments,
  });
  return {
    ok: true,
    message: {
      content: draft.content,
      components: draft.components,
      embeds: draft.embeds,
      attachments: draft.attachments,
      silent: !!(message.flags & messageFlags.suppressNotifications),
      kept: [...files.entries()].map(([id, file]) => ({
        uploadId: file.id,
        id,
        filename: file.filename,
      })),
    },
  };
}
