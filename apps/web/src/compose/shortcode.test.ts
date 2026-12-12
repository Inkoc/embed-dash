import { expect, test } from "vitest";
import type { PickerEmoji } from "./emoji";
import {
  completedAt,
  findShortcode,
  inCode,
  suggest,
  triggerAt,
} from "./shortcode";

const emoji = (
  text: string,
  name: string,
  shortcodes: string[],
  custom?: PickerEmoji["custom"],
): PickerEmoji => ({ text, name, shortcodes, tags: [], custom });

const all = [
  emoji("<:party:223456789012345678>", "party", ["party"], {
    id: "223456789012345678",
    animated: false,
  }),
  emoji("‼️", "double exclamation mark", ["bangbang"]),
  emoji("💥", "collision", ["boom", "collision"]),
  emoji("🥳", "partying face", ["partying_face"]),
  emoji("🎉", "party popper", ["tada"]),
  emoji("👍", "thumbs up", ["+1", "thumbsup"]),
];

test("a colon and two name characters before the caret start a shortcode", () => {
  expect(triggerAt("Hi :ba", 6)).toEqual({ from: 3, query: "ba" });
  expect(triggerAt(":+1", 3)).toEqual({ from: 0, query: "+1" });
  expect(triggerAt("Hi :b", 5)).toBeNull();
  // The caret decides: only what is before it counts.
  expect(triggerAt("Hi :bang there", 7)).toEqual({ from: 3, query: "ban" });
});

test("a colon in prose, a time or a link doesn't start one", () => {
  expect(triggerAt("Note:ab", 7)).toBeNull();
  expect(triggerAt("at 10:30", 8)).toBeNull();
  expect(triggerAt("https://ab", 10)).toBeNull();
  expect(triggerAt("Hi : ab", 7)).toBeNull();
});

test("code spans and blocks keep shortcodes as typed", () => {
  // A backtick still waiting for its closing one is code being typed.
  expect(triggerAt("`:ba", 4)).toBeNull();
  expect(triggerAt("```\n:ba", 7)).toBeNull();
  expect(triggerAt("`:ba`", 4)).toBeNull();
  expect(triggerAt("``a :ba ``", 7)).toBeNull();
  expect(triggerAt("```\n:ba\n```", 7)).toBeNull();
  expect(triggerAt("```\nx\n``` :ba", 13)).toEqual({ from: 10, query: "ba" });
  expect(triggerAt("`x` :ba", 7)).toEqual({ from: 4, query: "ba" });
  // An escaped backtick opens nothing.
  expect(triggerAt("\\` :ba `", 6)).toEqual({ from: 3, query: "ba" });
});

test("inCode follows fences and backtick runs of matching length", () => {
  const text = "a `b` ``c`d`` ```e```";
  expect(inCode(text, 0)).toBe(false);
  expect(inCode(text, 3)).toBe(true);
  expect(inCode(text, 5)).toBe(false);
  expect(inCode(text, 9)).toBe(true);
  expect(inCode(text, 17)).toBe(true);
  expect(inCode("`unclosed", 3)).toBe(true);
  expect(inCode("x `unclosed", 0)).toBe(false);
});

test("a closing colon completes the shortcode before it", () => {
  expect(completedAt("Hi :bangbang:", 13)).toEqual({
    from: 3,
    to: 13,
    name: "bangbang",
  });
  expect(completedAt("Hi :bangbang", 12)).toBeNull();
  expect(completedAt("`:bangbang:`", 11)).toBeNull();
  expect(completedAt("`:bangbang:", 11)).toBeNull();
  // An unknown name's closing colon doesn't open another one.
  expect(completedAt(":nope:boom:", 11)).toBeNull();
});

test("a complete shortcode names one emoji; a server's own wins a shared name", () => {
  expect(findShortcode(all, "bangbang")?.text).toBe("‼️");
  expect(findShortcode(all, "collision")?.text).toBe("💥");
  expect(findShortcode(all, "nope")).toBeUndefined();
  // Any case, as the suggestions match it; an exact match comes first.
  expect(findShortcode(all, "BangBang")?.text).toBe("‼️");
  const cased = [emoji("🅰️", "a", ["Party"]), emoji("🎈", "b", ["party"])];
  expect(findShortcode(cased, "party")?.text).toBe("🎈");
  const shared = [all[0]!, emoji("🎈", "party", ["party"])];
  expect(findShortcode(shared, "party")?.custom).toBeDefined();
});

test("suggestions match shortcodes, best first, with the code that matched", () => {
  expect(suggest(all, "part").map((s) => s.code)).toEqual([
    "party",
    "partying_face",
  ]);
  expect(suggest(all, "coll")[0]).toMatchObject({ code: "collision" });
  expect(suggest(all, "+1")[0]).toMatchObject({ code: "+1" });
  // Matching only a name, not a shortcode, is no suggestion.
  expect(suggest(all, "popper")).toEqual([]);
  const many = Array.from({ length: 20 }, (_, i) =>
    emoji(String(i), `star ${i}`, [`star_${i}`]),
  );
  expect(suggest(many, "star")).toHaveLength(8);
});
