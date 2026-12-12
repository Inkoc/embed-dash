import type { CustomEmoji } from "@embed-dash/shared";

/** One choice in the emoji picker, Unicode or a server's own. */
export interface PickerEmoji {
  /** What goes into the text: the character itself, or `<:name:id>`. */
  text: string;
  /** Read aloud and shown under the grid, such as "double exclamation mark". */
  name: string;
  /** Discord-style shortcodes without colons, such as "bangbang". */
  shortcodes: string[];
  /** More words a search matches, such as "punctuation". */
  tags: string[];
  /** Set for a server's custom emoji. */
  custom?: { id: string; animated: boolean };
}

export interface UnicodeCategory {
  key: string;
  name: string;
  emoji: PickerEmoji[];
}

/** The categories as Unicode orders them; the skin-tone components are left out. */
const categoryNames: Record<number, [string, string]> = {
  0: ["smileys-emotion", "Smileys & emotion"],
  1: ["people-body", "People & body"],
  3: ["animals-nature", "Animals & nature"],
  4: ["food-drink", "Food & drink"],
  5: ["travel-places", "Travel & places"],
  6: ["activities", "Activities"],
  7: ["objects", "Objects"],
  8: ["symbols", "Symbols"],
  9: ["flags", "Flags"],
};

interface CompactEmoji {
  group?: number;
  hexcode: string;
  label: string;
  order?: number;
  tags?: string[];
  unicode: string;
}

/** Groups emojibase's compact data into categories, with Discord-style (iamcal) shortcodes. */
export function toCategories(
  data: readonly CompactEmoji[],
  shortcodes: Record<string, string | string[]>,
): UnicodeCategory[] {
  const categories = new Map<number, UnicodeCategory>();
  const sorted = [...data].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const entry of sorted) {
    const named = entry.group === undefined ? null : categoryNames[entry.group];
    if (!named) continue;
    let category = categories.get(entry.group!);
    if (!category) {
      category = { key: named[0], name: named[1], emoji: [] };
      categories.set(entry.group!, category);
    }
    const codes = shortcodes[entry.hexcode] ?? [];
    category.emoji.push({
      text: entry.unicode,
      name: entry.label,
      shortcodes: Array.isArray(codes) ? codes : [codes],
      tags: entry.tags ?? [],
    });
  }
  return [...categories.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, category]) => category);
}

/** The Unicode set is about 100 KB compressed, so it loads only when the picker first opens. */
export async function loadUnicodeEmoji(): Promise<UnicodeCategory[]> {
  const [data, codes] = await Promise.all([
    import("emojibase-data/en/compact.json"),
    import("emojibase-data/en/shortcodes/iamcal.json"),
  ]);
  return toCategories(
    data.default as CompactEmoji[],
    codes.default as Record<string, string | string[]>,
  );
}

export const customSnippet = (
  emoji: Pick<CustomEmoji, "name" | "id" | "animated">,
) => `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;

export const fromCustom = (emoji: CustomEmoji): PickerEmoji => ({
  text: customSnippet(emoji),
  name: emoji.name,
  shortcodes: [emoji.name],
  tags: [],
  custom: { id: emoji.id, animated: emoji.animated },
});

/** Discord's CDN, as the preview requests it. */
export const customImage = (custom: { id: string; animated: boolean }) =>
  `https://cdn.discordapp.com/emojis/${custom.id}.webp?size=48${custom.animated ? "&animated=true" : ""}`;

const customText = /^<(a)?:(\w{1,32}):(\d{17,21})>$/;

/** Rebuilds a remembered custom emoji from its text, or null for anything else. */
export function parseCustom(text: string): PickerEmoji | null {
  const match = customText.exec(text);
  if (!match) return null;
  return fromCustom({ animated: !!match[1], name: match[2]!, id: match[3]! });
}

/** How well an emoji answers a search; 0 is no match, higher ranks first. */
function score(emoji: PickerEmoji, query: string): number {
  if (emoji.shortcodes.includes(query)) return 6;
  if (emoji.name.toLowerCase() === query) return 5;
  if (emoji.shortcodes.some((code) => code.toLowerCase().startsWith(query)))
    return 4;
  const name = emoji.name.toLowerCase();
  if (name.startsWith(query) || name.includes(` ${query}`)) return 3;
  if (emoji.tags.includes(query)) return 2;
  if (
    name.includes(query) ||
    emoji.shortcodes.some((code) => code.toLowerCase().includes(query))
  )
    return 1;
  return 0;
}

/** Normalises what was typed: case, spaces, and the colons of a shortcode. */
export const searchTerm = (typed: string) =>
  typed.trim().toLowerCase().replace(/^:|:$/g, "").replace(/\s+/g, " ");

/** Matches by shortcode, name and tag, best first; ties keep the picker's order. */
export function searchEmoji(
  all: readonly PickerEmoji[],
  typed: string,
): PickerEmoji[] {
  const query = searchTerm(typed);
  if (!query) return [];
  return all
    .map((emoji, index) => ({ emoji, index, score: score(emoji, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.emoji);
}

const recentKey = "embed-dash:recent-emoji";
export const recentMax = 16;

/** Reaching localStorage itself throws when the browser blocks site data. */
function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Recently inserted emoji texts, newest first; an unreadable store means none. */
export function readRecent(
  storage: Pick<Storage, "getItem"> | undefined = browserStorage(),
): string[] {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(recentKey) ?? "[]");
    return Array.isArray(stored)
      ? stored
          .filter((text): text is string => typeof text === "string" && !!text)
          .slice(0, recentMax)
      : [];
  } catch {
    return [];
  }
}

/** Puts `text` first and remembers the list; a full or blocked store only loses the memory. */
export function rememberRecent(
  text: string,
  storage: Pick<Storage, "getItem" | "setItem"> | undefined = browserStorage(),
): string[] {
  const next = [text, ...readRecent(storage).filter((t) => t !== text)].slice(
    0,
    recentMax,
  );
  try {
    storage?.setItem(recentKey, JSON.stringify(next));
  } catch {
    // The picker works the same without the memory.
  }
  return next;
}
