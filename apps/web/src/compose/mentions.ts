import type { PingKind } from "@embed-dash/shared";
import { parseMarkdown, type MarkdownNode } from "../preview/markdown";
import type { Draft } from "./draft";

const kindOf: Record<string, PingKind> = {
  user: "users",
  role: "roles",
  everyone: "everyone",
  here: "everyone",
};

function collect(nodes: readonly MarkdownNode[], found: Set<PingKind>) {
  for (const node of nodes) {
    const kind = kindOf[node.type];
    if (kind) found.add(kind);
    // Mentions nest inside bold, quotes, lists and the like.
    if (Array.isArray(node.content))
      collect(node.content as MarkdownNode[], found);
  }
}

const kindsIn = (texts: readonly string[]) => {
  const found = new Set<PingKind>();
  for (const text of texts)
    if (text) collect(parseMarkdown(text, "rich"), found);
  return found;
};

/**
 * Which kinds of mention the draft holds, by where they sit. Only embed
 * descriptions and field values parse mentions; titles, field names, author and
 * footer show them as typed, so they aren't counted.
 */
export function mentionsByPart(draft: Draft): {
  text: ReadonlySet<PingKind>;
  embeds: ReadonlySet<PingKind>;
} {
  return {
    text: kindsIn([draft.content]),
    embeds: kindsIn(
      draft.embeds.flatMap((embed) => [
        embed.description,
        ...embed.fields.map((field) => field.value),
      ]),
    ),
  };
}

export interface MentionNotes {
  /** Kinds mentioned in the message text while their "Let mentions notify" option is off. */
  quiet: PingKind[];
  /** Mentions sit in embeds and none in the text, so nobody would be notified at all. */
  embedOnly: boolean;
}

export function mentionNotes(
  draft: Draft,
  pings: readonly PingKind[],
): MentionNotes {
  const { text, embeds } = mentionsByPart(draft);
  return {
    quiet: [...text].filter((kind) => !pings.includes(kind)),
    embedOnly: embeds.size > 0 && text.size === 0,
  };
}
