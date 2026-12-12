import { searchEmoji, searchTerm, type PickerEmoji } from "./emoji";

/** Characters of a Discord shortcode name, such as `+1`, `flag_gb` or `t-rex`. */
const nameChar = /[\w+-]/;
/** A colon right after a letter or digit is prose ("Note:", "10:30"), not a shortcode. */
const wordChar = /\w/;

/** Suggestions start once this many name characters follow the colon, as in Discord. */
export const triggerLength = 2;
export const suggestionMax = 8;

/** The end of the backtick run at or after `from` that closes one of length `n`, or -1. */
function closingRun(text: string, from: number, n: number) {
  for (let j = text.indexOf("`", from); j !== -1;) {
    let m = 0;
    while (text[j + m] === "`") m++;
    if (m === n) return j;
    j = text.indexOf("`", j + m);
  }
  return -1;
}

/**
 * Whether the character at `index` is inside inline code or a code block, where
 * Discord shows shortcodes as typed. A backtick run or fence that isn't closed
 * yet counts as code to the end: it is most likely being typed, and its closing
 * backtick is still to come.
 */
export function inCode(text: string, index: number): boolean {
  let i = 0;
  while (i <= index && i < text.length) {
    const char = text[i];
    if (char === "\\") {
      i += 2;
      continue;
    }
    if (char !== "`") {
      i++;
      continue;
    }
    if (text.startsWith("```", i)) {
      const close = text.indexOf("```", i + 3);
      if (close === -1 || index < close + 3) return true;
      i = close + 3;
      continue;
    }
    let n = 0;
    while (text[i + n] === "`") n++;
    const close = closingRun(text, i + n, n);
    if (close === -1 || index < close + n) return true;
    i = close + n;
  }
  return false;
}

export interface Trigger {
  /** Where the opening colon is. */
  from: number;
  /** The name typed so far, without the colon. */
  query: string;
}

/** The shortcode being typed just before the caret, such as `:ban` in "hi :ban". */
export function triggerAt(text: string, caret: number): Trigger | null {
  let start = caret;
  while (start > 0 && nameChar.test(text[start - 1]!)) start--;
  const from = start - 1;
  if (text[from] !== ":") return null;
  if (from > 0 && wordChar.test(text[from - 1]!)) return null;
  const query = text.slice(start, caret);
  if (query.length < triggerLength || inCode(text, from)) return null;
  return { from, query };
}

/** A whole `:name:` that the closing colon just before the caret has completed. */
export function completedAt(
  text: string,
  caret: number,
): { from: number; to: number; name: string } | null {
  if (text[caret - 1] !== ":") return null;
  const trigger = triggerAt(text, caret - 1);
  return trigger && { from: trigger.from, to: caret, name: trigger.query };
}

/**
 * The emoji a complete shortcode names, in any case as the suggestions match;
 * an exact match comes first, and earlier entries (a server's own) win a shared name.
 */
export function findShortcode(all: readonly PickerEmoji[], name: string) {
  const lower = name.toLowerCase();
  return (
    all.find((emoji) => emoji.shortcodes.includes(name)) ??
    all.find((emoji) =>
      emoji.shortcodes.some((code) => code.toLowerCase() === lower),
    )
  );
}

export interface Suggestion {
  emoji: PickerEmoji;
  /** The shortcode shown beside it: the one that best matches what was typed. */
  code: string;
}

/** The best matches for a typed name, by shortcode, with the picker's ranking. */
export function suggest(
  all: readonly PickerEmoji[],
  query: string,
): Suggestion[] {
  const term = searchTerm(query);
  const suggestions: Suggestion[] = [];
  const seen = new Set<string>();
  for (const emoji of searchEmoji(all, term)) {
    const codes = emoji.shortcodes.map((code) => code.toLowerCase());
    const at = [
      codes.indexOf(term),
      codes.findIndex((code) => code.startsWith(term)),
      codes.findIndex((code) => code.includes(term)),
    ].find((index) => index !== -1);
    if (at === undefined || seen.has(emoji.text)) continue;
    seen.add(emoji.text);
    suggestions.push({ emoji, code: emoji.shortcodes[at]! });
    if (suggestions.length === suggestionMax) break;
  }
  return suggestions;
}
