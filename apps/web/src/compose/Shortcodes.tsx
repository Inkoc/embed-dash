import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  customImage,
  fromCustom,
  loadUnicodeEmoji,
  rememberRecent,
  type PickerEmoji,
} from "./emoji";
import { insertSnippet, type Edit } from "./markdown";
import { useServerEmoji } from "./serverEmoji";
import {
  completedAt,
  findShortcode,
  suggest,
  triggerAt,
  type Suggestion,
  type Trigger,
} from "./shortcode";
import styles from "./Shortcodes.module.css";

type Field = HTMLTextAreaElement | HTMLInputElement;

interface Options {
  area: RefObject<Field | null>;
  value: string;
  /** Applies an edit as one native insertion, so Ctrl/⌘+Z restores what was typed. */
  apply: (edit: Edit) => void;
}

/**
 * Discord's `:shortcode:` typing: a list of suggestions once `:` and two name
 * characters are typed, and a complete known shortcode turned into its emoji
 * as its closing colon is typed. The emoji data loads on the first trigger.
 */
export function useShortcodes({ area, value, apply }: Options) {
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [wanted, setWanted] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  const completing = useRef(false);
  const listId = useId();

  const unicode = useQuery({
    queryKey: ["unicode-emoji"],
    queryFn: loadUnicodeEmoji,
    staleTime: Infinity,
    retry: false,
    enabled: wanted,
  });
  const servers = useServerEmoji(wanted);
  const all = useMemo<PickerEmoji[]>(
    () => [
      ...(servers.data?.servers ?? []).flatMap((s) => s.emoji.map(fromCustom)),
      ...(unicode.data ?? []).flatMap((c) => c.emoji),
    ],
    [servers.data, unicode.data],
  );
  const suggestions = useMemo(
    () => (trigger ? suggest(all, trigger.query) : []),
    [all, trigger],
  );

  const status: "loading" | "error" | null = unicode.isError
    ? "error"
    : unicode.isPending || (servers.isPending && suggestions.length === 0)
      ? "loading"
      : null;
  const open =
    trigger !== null &&
    trigger.from !== dismissed &&
    (suggestions.length > 0 || status !== null);
  const current = Math.min(active, Math.max(suggestions.length - 1, 0));

  const read = () => {
    const element = area.current;
    if (!element || document.activeElement !== element) return null;
    const caret = element.selectionStart ?? 0;
    if (caret !== element.selectionEnd) return null;
    return triggerAt(element.value, caret);
  };
  const follow = () => {
    const next = read();
    if (next?.from !== trigger?.from || next?.query !== trigger?.query) {
      setTrigger(next);
      setActive(0);
      if (next) setWanted(true);
      if (next?.from !== dismissed) setDismissed(null);
    }
  };

  // A closing colon is handled once the typed text has rendered and its input
  // event is over: Chrome refuses a native edit during one, and only a native
  // edit of its own lets undo bring the typed shortcode back. Typing on
  // before then cancels it, since the colon is no longer the last thing typed.
  useEffect(() => {
    if (!completing.current) return;
    const timer = setTimeout(() => {
      completing.current = false;
      const element = area.current;
      if (!element || document.activeElement !== element) return;
      const done = completedAt(element.value, element.selectionStart ?? 0);
      const emoji = done && findShortcode(all, done.name);
      if (!done || !emoji) return;
      rememberRecent(emoji.text);
      apply(insertSnippet(done.from, done.to, emoji.text));
    });
    return () => clearTimeout(timer);
  }, [value, all, area, apply]);

  const choose = (suggestion: Suggestion) => {
    const element = area.current;
    if (!element || !trigger) return;
    const caret = element.selectionStart ?? trigger.from;
    // A space after the emoji, as Discord adds, unless one already follows.
    const space = /^\s/.test(element.value.slice(caret)) ? "" : " ";
    rememberRecent(suggestion.emoji.text);
    setTrigger(null);
    apply(insertSnippet(trigger.from, caret, suggestion.emoji.text + space));
  };

  return {
    onChange: (event: ChangeEvent<Field>) => {
      const input = event.nativeEvent as InputEvent;
      completing.current =
        input.inputType === "insertText" && !!input.data?.endsWith(":");
      follow();
    },
    onSelect: follow,
    onBlur: () => setTrigger(null),
    /** True when the key was the list's to handle. */
    onKeyDown: (event: KeyboardEvent<Field>) => {
      if (
        !open ||
        event.nativeEvent.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return false;
      const count = suggestions.length;
      if (event.key === "Escape") setDismissed(trigger.from);
      else if (count && event.key === "ArrowDown")
        setActive((current + 1) % count);
      else if (count && event.key === "ArrowUp")
        setActive((current - 1 + count) % count);
      else if (
        count &&
        (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey))
      )
        choose(suggestions[current]!);
      else return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    },
    field: {
      "aria-autocomplete": "list" as const,
      // Only while the listbox itself is there, not its loading or error line.
      "aria-controls": open && suggestions.length > 0 ? listId : undefined,
      "aria-activedescendant":
        open && suggestions.length > 0 ? `${listId}-${current}` : undefined,
    },
    list: {
      open,
      id: listId,
      query: trigger?.query ?? "",
      suggestions,
      current,
      status,
      onChoose: choose,
    },
  };
}

interface ListProps {
  open: boolean;
  id: string;
  query: string;
  suggestions: Suggestion[];
  current: number;
  status: "loading" | "error" | null;
  onChoose: (suggestion: Suggestion) => void;
}

/** The suggestions under the field; focus stays in the text, which points at the current one. */
export function ShortcodeList({
  open,
  id,
  query,
  suggestions,
  current,
  status,
  onChoose,
}: ListProps) {
  const count = suggestions.length;
  const list = useRef<HTMLDivElement>(null);
  // The list, then its current row, come into view: on a phone the row can
  // sit under the pinned bars, which the page's scroll padding keeps clear, or
  // below the list's own scrolled edge.
  useEffect(() => {
    if (!open) return;
    list.current?.scrollIntoView?.({ block: "nearest" });
    document
      .getElementById(`${id}-${current}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, count, current, id]);
  const announcement = !open
    ? ""
    : count
      ? `${count} emoji ${count === 1 ? "suggestion" : "suggestions"}. Up and down to choose, Enter to insert.`
      : status === "error"
        ? "Couldn’t load emoji."
        : "Loading emoji…";
  return (
    <div className={styles.anchor}>
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {open && (
        <div ref={list} className={styles.list}>
          <p className={styles.head} aria-hidden="true">
            <span>
              Emoji matching <code>:{query}</code>
            </span>
            <span className={styles.keys}>
              <kbd>↑</kbd>
              <kbd>↓</kbd> choose · <kbd>Enter</kbd> insert · <kbd>Esc</kbd>{" "}
              close
            </span>
          </p>
          {count > 0 ? (
            <ul
              id={id}
              role="listbox"
              aria-label="Emoji suggestions"
              className={styles.options}
            >
              {suggestions.map((suggestion, i) => (
                <li
                  key={suggestion.emoji.text}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === current}
                  className={styles.option}
                  // Keeps focus, and the caret, in the text.
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => onChoose(suggestion)}
                >
                  <Glyph emoji={suggestion.emoji} />
                  <code className={styles.code}>:{suggestion.code}:</code>
                  <span className={styles.name}>
                    {suggestion.emoji.custom
                      ? "Server emoji"
                      : suggestion.emoji.name}
                  </span>
                  {i === current && (
                    <kbd className={styles.enter} aria-hidden="true">
                      Enter
                    </kbd>
                  )}
                </li>
              ))}
            </ul>
          ) : status === "error" ? (
            <p className={styles.status}>
              Couldn’t load emoji. Use the Emoji button to try again.
            </p>
          ) : (
            <p className={styles.status}>Loading emoji…</p>
          )}
        </div>
      )}
    </div>
  );
}

function Glyph({ emoji }: { emoji: PickerEmoji }) {
  const [failed, setFailed] = useState(false);
  if (!emoji.custom || failed)
    return (
      <span className={styles.glyph} aria-hidden="true">
        {emoji.custom ? "" : emoji.text}
      </span>
    );
  return (
    <img
      className={styles.glyph}
      src={customImage(emoji.custom)}
      alt=""
      width={24}
      height={24}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
