import { z } from "zod";
import { emptyEmbed, type EmbedDraft } from "./index.js";

const media = z.object({ url: z.string() });
export const externalEmbed = z.object({
  title: z.string().nullish(),
  description: z.string().nullish(),
  url: z.string().nullish(),
  color: z.number().int().min(0).max(0xffffff).nullish(),
  timestamp: z.iso.datetime({ offset: true }).nullish(),
  author: z
    .object({
      name: z.string(),
      url: z.string().nullish(),
      icon_url: z.string().nullish(),
    })
    .nullish(),
  footer: z
    .object({ text: z.string(), icon_url: z.string().nullish() })
    .nullish(),
  fields: z
    .array(
      z.object({
        name: z.string(),
        value: z.string(),
        inline: z.boolean().nullish(),
      }),
    )
    .nullish(),
  image: media.nullish(),
  thumbnail: media.nullish(),
});
/** An embed as Discord's message object spells it, in the composer's terms. */
export function embedDraft(
  embed: z.infer<typeof externalEmbed>,
  /** What an embed without a colour becomes; the composer's default unless the caller keeps it colourless. */
  noColor = emptyEmbed().color,
): EmbedDraft {
  return {
    ...emptyEmbed(),
    color:
      embed.color == null
        ? noColor
        : `#${embed.color.toString(16).padStart(6, "0")}`,
    title: embed.title ?? "",
    description: embed.description ?? "",
    url: embed.url ?? "",
    timestamp: embed.timestamp ?? "",
    author: {
      name: embed.author?.name ?? "",
      url: embed.author?.url ?? "",
      iconUrl: embed.author?.icon_url ?? "",
    },
    footer: {
      text: embed.footer?.text ?? "",
      iconUrl: embed.footer?.icon_url ?? "",
    },
    fields: (embed.fields ?? []).map((field) => ({
      ...field,
      inline: field.inline ?? false,
    })),
    image: embed.image?.url ?? "",
    thumbnail: embed.thumbnail?.url ?? "",
  };
}
