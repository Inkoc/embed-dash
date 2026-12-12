import { expect, test } from "vitest";
import compact from "emojibase-data/en/compact.json";
import iamcal from "emojibase-data/en/shortcodes/iamcal.json";
import {
  customSnippet,
  fromCustom,
  parseCustom,
  readRecent,
  recentMax,
  rememberRecent,
  searchEmoji,
  searchTerm,
  toCategories,
} from "./emoji";

const categories = toCategories(compact, iamcal);
const unicode = categories.flatMap((c) => c.emoji);

test("Unicode emoji come in Unicode's categories, without the skin-tone components", () => {
  expect(categories.map((c) => c.name)).toEqual([
    "Smileys & emotion",
    "People & body",
    "Animals & nature",
    "Food & drink",
    "Travel & places",
    "Activities",
    "Objects",
    "Symbols",
    "Flags",
  ]);
  expect(categories[0]!.emoji[0]!.text).toBe("😀");
  expect(unicode.some((e) => e.name.includes("skin tone"))).toBe(false);
});

test("search matches shortcodes, names and tags, best match first", () => {
  expect(searchEmoji(unicode, "bangbang")[0]!.text).toBe("‼️");
  // Typed as a shortcode, with colons and capitals.
  expect(searchEmoji(unicode, " :BangBang: ")[0]!.text).toBe("‼️");
  expect(searchEmoji(unicode, "thumbsup")[0]!.text).toBe("👍");
  expect(searchEmoji(unicode, "waving hand")[0]!.text).toBe("👋");
  expect(searchEmoji(unicode, "")).toEqual([]);
  expect(searchEmoji(unicode, "zzzqqq")).toEqual([]);
  const party = fromCustom({ id: "1", name: "partyparrot", animated: true });
  expect(searchEmoji([...unicode, party], "partyp")[0]).toBe(party);
  expect(searchTerm("  Red   HEART ")).toBe("red heart");
});

test("custom emoji are written as Discord's tags and read back", () => {
  const id = "123456789012345678";
  expect(customSnippet({ name: "wave", id, animated: false })).toBe(
    `<:wave:${id}>`,
  );
  expect(customSnippet({ name: "a", id, animated: true })).toBe(`<a:a:${id}>`);
  expect(parseCustom(`<a:a:${id}>`)).toMatchObject({
    name: "a",
    custom: { id, animated: true },
  });
  expect(parseCustom("🚀")).toBeNull();
});

const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

test("recent emoji: newest first, no repeats, capped", () => {
  const storage = memory();
  expect(readRecent(storage)).toEqual([]);
  rememberRecent("👍", storage);
  rememberRecent("🚀", storage);
  expect(rememberRecent("👍", storage)).toEqual(["👍", "🚀"]);
  expect(readRecent(storage)).toEqual(["👍", "🚀"]);
  for (let i = 0; i < recentMax + 4; i++) rememberRecent(String(i), storage);
  expect(readRecent(storage)).toHaveLength(recentMax);
});

test("storage that fails or holds junk never breaks the recent list", () => {
  const broken = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("full");
    },
  };
  expect(readRecent(broken)).toEqual([]);
  expect(rememberRecent("👍", broken)).toEqual(["👍"]);
  expect(readRecent({ getItem: () => "{not json" })).toEqual([]);
  expect(readRecent({ getItem: () => '{"a":1}' })).toEqual([]);
  expect(readRecent({ getItem: () => '["👍", 3, ""]' })).toEqual(["👍"]);
  expect(readRecent(undefined)).toEqual([]);
});
