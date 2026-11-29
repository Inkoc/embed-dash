import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import type Database from "better-sqlite3";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  channelTypes,
  discordChannelSchema,
  discordMessageSchema,
  importDiscordMessage,
  importErrors,
  importMessageRequestSchema,
  messagePayloadSchema,
  type DiscordChannel,
  type GuildsResponse,
  type ImportedMessage,
  type ImportErrorCode,
  type KeptFile,
  type MessagePayload,
} from "@embed-dash/shared";
import { discordFailure, safeErrorDetails } from "./errors.js";
import { searchText } from "./payload.js";
import { sends, sendTargets } from "./schema.js";

interface Deps {
  sqlite: Database.Database;
  discord: {
    getBot: () => Promise<{ id: string }>;
    getChannel: (channelId: string) => Promise<unknown>;
    getMessage: (channelId: string, messageId: string) => Promise<unknown>;
    listGuilds: (options?: { refresh?: boolean }) => Promise<GuildsResponse>;
  };
  readSend: (send: typeof sends.$inferSelect) => object;
  /** Why History's Edit button would be disabled for this send, or null when it can be edited. */
  editBlock: (sendId: string) => "EDIT_IN_PROGRESS" | "COPIES_DELETED" | null;
  /** Settles a send's status from its copies. */
  finish: (sendId: string) => void;
  /** The destinations History offers are cached; a new entry makes them stale. */
  forgetDestinations: () => void;
}

/** How far a send's recorded time and Discord's can disagree. */
const clockSkewMs = 60_000;

const messageChannelTypes: readonly number[] = [
  ...channelTypes.text,
  ...channelTypes.announcement,
];

const statuses: Record<ImportErrorCode, number> = {
  INVALID_LINK: 400,
  CHANNEL_NOT_FOUND: 404,
  MESSAGE_NOT_FOUND: 404,
  NO_ACCESS: 422,
  NO_READ_HISTORY: 422,
  NOT_BOT_MESSAGE: 422,
  THREAD_ARCHIVED: 409,
  EDIT_IN_PROGRESS: 409,
  COPIES_DELETED: 409,
  UNSUPPORTED_MESSAGE: 422,
};

const unreadable = (reply: FastifyReply) =>
  reply.code(502).send({
    code: "DISCORD_REQUEST_FAILED",
    error: "Discord answered in a form this app can’t read.",
  });

/** Whether a copy still waiting for its message ID is this message, judged by what it says. */
function sameWords(stored: MessagePayload, found: ImportedMessage) {
  const same = (a: string, b: string) => a.trim() === b.trim();
  return (
    same(stored.content, found.content) &&
    stored.embeds.length === found.embeds.length &&
    stored.embeds.every((embed, i) => {
      const other = found.embeds[i]!;
      return (
        same(embed.title, other.title) &&
        same(embed.description, other.description) &&
        same(embed.author.name, other.author.name) &&
        same(embed.footer.text, other.footer.text) &&
        embed.fields.length === other.fields.length &&
        embed.fields.every(
          (field, f) =>
            same(field.name, other.fields[f]!.name) &&
            same(field.value, other.fields[f]!.value),
        )
      );
    })
  );
}

/**
 * Opening a message by its link: Discord is asked whether the bot posted it and
 * whether it can still be edited, then the message is filed in History as a
 * one-copy send so the ordinary edit and retry paths apply to it.
 */
export function registerImport(
  app: FastifyInstance,
  { sqlite, discord, readSend, editBlock, finish, forgetDestinations }: Deps,
) {
  const db = drizzle(sqlite);
  let botId: string | undefined;

  const refuse = (
    reply: FastifyReply,
    code: ImportErrorCode,
    extra: object = {},
    error: string = importErrors[code],
  ) => reply.code(statuses[code]).send({ code, error, ...extra });

  /** What Discord's answer to the channel or the message request means for this link. */
  const explain = (
    reply: FastifyReply,
    error: unknown,
    asking: "channel" | "message",
  ) => {
    const { status, discordCode } = safeErrorDetails(error);
    if (discordCode === 10003) return refuse(reply, "CHANNEL_NOT_FOUND");
    if (discordCode === 10008 || status === 404)
      return refuse(
        reply,
        asking === "message" ? "MESSAGE_NOT_FOUND" : "CHANNEL_NOT_FOUND",
      );
    // The channel was readable a moment ago, so a refusal to read its messages is the history permission.
    if (status === 403)
      return refuse(
        reply,
        asking === "message" ? "NO_READ_HISTORY" : "NO_ACCESS",
      );
    return lookupFailed(reply, error);
  };
  const lookupFailed = (reply: FastifyReply, error: unknown) => {
    const { code, message, statusCode, ...details } = discordFailure(error);
    app.log.warn({ code, ...details }, "Discord message lookup failed");
    return reply.code(statusCode).send({ code, error: message });
  };

  app.post("/api/messages/import", async (request, reply) => {
    const parsed = importMessageRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return refuse(
        reply,
        "INVALID_LINK",
        {},
        issue?.code === "custom" ? issue.message : importErrors.INVALID_LINK,
      );
    }
    const { reference } = parsed.data;

    let channel: DiscordChannel;
    try {
      botId ??= (await discord.getBot()).id;
      const found = discordChannelSchema.safeParse(
        await discord.getChannel(reference.channelId),
      );
      if (!found.success) return unreadable(reply);
      channel = found.data;
    } catch (error) {
      return explain(reply, error, "channel");
    }
    const guildId = channel.guild_id;
    if (!guildId)
      return refuse(
        reply,
        "INVALID_LINK",
        {},
        "That message is in a direct message. Only messages the bot posted in a server can be edited.",
      );
    if (reference.guildId && reference.guildId !== guildId)
      return refuse(
        reply,
        "INVALID_LINK",
        {},
        "The server in that link isn’t the one this channel belongs to. Copy the link again from Discord.",
      );
    const inThread = (channelTypes.threads as readonly number[]).includes(
      channel.type,
    );
    if (!inThread && !messageChannelTypes.includes(channel.type))
      return refuse(
        reply,
        "INVALID_LINK",
        {},
        "That link isn’t to a message in a text channel, an announcement channel or a thread.",
      );
    if (channel.thread_metadata?.archived)
      return refuse(reply, "THREAD_ARCHIVED");

    let listing: GuildsResponse;
    try {
      listing = await discord.listGuilds();
    } catch (error) {
      return lookupFailed(reply, error);
    }
    let raw: unknown;
    try {
      raw = await discord.getMessage(reference.channelId, reference.messageId);
    } catch (error) {
      return explain(reply, error, "message");
    }
    const message = discordMessageSchema.safeParse(raw);
    if (!message.success) return unreadable(reply);
    if (message.data.author.id !== botId)
      return refuse(reply, "NOT_BOT_MESSAGE");
    const imported = importDiscordMessage(message.data);
    if (!imported.ok)
      return refuse(reply, "UNSUPPORTED_MESSAGE", {
        reasons: imported.reasons,
      });

    const locate = (from: GuildsResponse) => {
      const found = from.guilds.find((g) => g.id === guildId);
      return {
        guild: found,
        // A post in a forum is its thread's first message, and its copy is the forum channel's.
        parent: inThread
          ? found?.channels.find((c) => c.id === channel.parent_id)
          : undefined,
      };
    };
    let { guild, parent } = locate(listing);
    // The listing is cached; a server joined or a forum made since isn't in it yet.
    if (!guild || (inThread && !parent)) {
      try {
        ({ guild, parent } = locate(
          await discord.listGuilds({ refresh: true }),
        ));
      } catch (error) {
        return lookupFailed(reply, error);
      }
    }
    const starter = inThread && message.data.id === channel.id;
    if (starter && parent?.kind !== "forum")
      return refuse(reply, "UNSUPPORTED_MESSAGE", {
        reasons: ["It is the first message of a post in a media channel."],
      });
    const forum = starter && parent ? parent : undefined;
    const place = forum
      ? { channelId: forum.id, name: forum.name, kind: "forum" as const }
      : {
          channelId: channel.id,
          name: channel.name || channel.id,
          kind: (channelTypes.announcement as readonly number[]).includes(
            channel.type,
          )
            ? ("announcement" as const)
            : ("text" as const),
        };
    const tags = channel.applied_tags ?? [];
    const payload = messagePayloadSchema.parse({
      content: imported.message.content,
      components: imported.message.components,
      embeds: imported.message.embeds,
      attachments: imported.message.attachments,
      pings: [],
      silent: imported.message.silent,
      ...(forum
        ? {
            forumTitle: channel.name ?? "",
            forumTags: { [forum.id]: tags },
            forumTagNames: {
              [forum.id]: tags.map(
                (id) =>
                  forum.availableTags?.find((tag) => tag.id === id)?.name ?? id,
              ),
            },
          }
        : {}),
    });
    const attachmentsJson = (files: readonly KeptFile[]) =>
      JSON.stringify(files);
    const postedAt = Date.parse(message.data.timestamp);

    // Nothing below awaits, so two requests for one message can't both file it.
    const filed = sqlite.transaction(() => {
      const copy = db
        .select()
        .from(sendTargets)
        .where(eq(sendTargets.messageId, message.data.id))
        .get();
      if (copy) {
        const send = db
          .select()
          .from(sends)
          .where(eq(sends.id, copy.sendId))
          .get()!;
        const blocked = editBlock(send.id);
        if (blocked) return { outcome: "blocked" as const, code: blocked };
        // What History holds for a message opened before is what Discord had then: bring it up to date.
        if (
          send.imported &&
          send.status === "done" &&
          send.editStatus !== "sending"
        ) {
          db.update(sends)
            .set({
              payloadJson: JSON.stringify(payload),
              searchText: searchText(payload),
              updatedAt: Date.now(),
            })
            .where(eq(sends.id, send.id))
            .run();
          db.update(sendTargets)
            .set({
              guildName: guild?.name ?? guildId,
              guildSearch: (guild?.name ?? guildId).toLowerCase(),
              channelName: place.name,
              channelSearch: place.name.toLowerCase(),
              attachmentsJson: attachmentsJson(imported.message.kept),
            })
            .where(eq(sendTargets.id, copy.id))
            .run();
        }
        return { id: send.id, outcome: "known" as const };
      }
      // A copy whose answer was lost, in this channel and saying the same thing, is this message.
      const candidates = db
        .select({
          target: sendTargets,
          payloadJson: sends.payloadJson,
          sentAt: sends.createdAt,
        })
        .from(sendTargets)
        .innerJoin(sends, eq(sends.id, sendTargets.sendId))
        .where(
          and(
            eq(sendTargets.channelId, place.channelId),
            eq(sendTargets.status, "unknown"),
            isNull(sendTargets.messageId),
          ),
        )
        .all()
        // A message older than the send can't be its copy; the same words posted again are another post.
        .filter(
          ({ sentAt, payloadJson }) =>
            (Number.isNaN(postedAt) || postedAt >= sentAt - clockSkewMs) &&
            sameWords(
              messagePayloadSchema.parse(JSON.parse(payloadJson)),
              imported.message,
            ),
        );
      // With two or more to choose from, any pick could be wrong and mark the wrong copy as sent.
      const waiting = candidates.length === 1 ? candidates[0] : undefined;
      if (waiting) {
        const stored = messagePayloadSchema.parse(
          JSON.parse(waiting.payloadJson),
        );
        db.update(sendTargets)
          .set({
            status: "sent",
            error: null,
            messageId: message.data.id,
            attachmentsJson: attachmentsJson(
              stored.attachments.flatMap((file) => {
                const kept = imported.message.kept.find(
                  (k) => k.filename === file.filename,
                );
                return kept ? [{ ...kept, uploadId: file.id }] : [];
              }),
            ),
          })
          .where(eq(sendTargets.id, waiting.target.id))
          .run();
        finish(waiting.target.sendId);
        return { id: waiting.target.sendId, outcome: "linked" as const };
      }
      const id = randomUUID();
      const now = Date.now();
      db.insert(sends)
        .values({
          id,
          payloadJson: JSON.stringify(payload),
          searchText: searchText(payload),
          status: "done",
          imported: true,
          createdAt: Number.isNaN(postedAt) ? now : postedAt,
          updatedAt: now,
        })
        .run();
      db.insert(sendTargets)
        .values({
          id: randomUUID(),
          sendId: id,
          guildId,
          guildName: guild?.name ?? guildId,
          guildSearch: (guild?.name ?? guildId).toLowerCase(),
          channelId: place.channelId,
          channelName: place.name,
          channelSearch: place.name.toLowerCase(),
          channelKind: place.kind,
          messageId: message.data.id,
          attachmentsJson: attachmentsJson(imported.message.kept),
          status: "sent",
          position: 0,
        })
        .run();
      return { id, outcome: "added" as const };
    })();
    if (filed.outcome === "blocked") return refuse(reply, filed.code);
    forgetDestinations();
    return {
      ...readSend(db.select().from(sends).where(eq(sends.id, filed.id)).get()!),
      outcome: filed.outcome,
    };
  });
}
