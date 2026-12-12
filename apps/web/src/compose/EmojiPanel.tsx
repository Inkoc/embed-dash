import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Apple,
  Flag,
  Heart,
  History,
  Leaf,
  Lightbulb,
  PersonStanding,
  Plane,
  Server,
  Smile,
  Volleyball,
  type LucideIcon,
} from "lucide-react";
import { emojiResponseSchema, type EmojiResponse } from "@embed-dash/shared";
import { connectionFailure, failureFrom, type AppError } from "../errors";
import { FailureDetail } from "../ui/FailureDetail";
import { ServerMark } from "../send/ServerMark";
import {
  customImage,
  fromCustom,
  loadUnicodeEmoji,
  parseCustom,
  readRecent,
  rememberRecent,
  searchEmoji,
  type PickerEmoji,
} from "./emoji";
import styles from "./EmojiPanel.module.css";

/** The custom emoji of every server the bot is in; the server caches the listing for a minute. */
function useServerEmoji() {
  return useQuery<EmojiResponse, AppError>({
    queryKey: ["emoji"],
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const response = await fetch("/api/emoji").catch(() => {
        throw connectionFailure("load-emoji");
      });
      if (!response.ok) throw await failureFrom("load-emoji", response);
      return emojiResponseSchema.parse(await response.json());
    },
  });
}

const categoryIcons: Record<string, LucideIcon> = {
  "smileys-emotion": Smile,
  "people-body": PersonStanding,
  "animals-nature": Leaf,
  "food-drink": Apple,
  "travel-places": Plane,
  activities: Volleyball,
  objects: Lightbulb,
  symbols: Heart,
  flags: Flag,
};

interface Section {
  key: string;
  title: string;
  /** Beside the title: a server's icon or label holder. */
  mark?: ReactNode;
  emoji: PickerEmoji[];
  /** Shown in place of the grid while the section loads, fails or is empty. */
  status?: ReactNode;
}

interface Jump {
  key: string;
  label: string;
  icon: LucideIcon;
}

/**
 * The emoji picker that opens in the formatting toolbar's tray: a search, the
 * operator's recent picks, each server's custom emoji and the Unicode
 * categories. Escape closes it and returns to the text, like the other inserts.
 */
export function EmojiPanel({ onDone }: { onDone: (snippet?: string) => void }) {
  const unicode = useQuery({
    queryKey: ["unicode-emoji"],
    queryFn: loadUnicodeEmoji,
    staleTime: Infinity,
    retry: false,
  });
  const servers = useServerEmoji();
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(() => readRecent());
  const [current, setCurrent] = useState(0);
  const [described, setDescribed] = useState<PickerEmoji | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const field = useId();

  useEffect(() => {
    scroller.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const custom = useMemo(
    () =>
      (servers.data?.servers ?? []).map((server) => ({
        server,
        emoji: server.emoji.map(fromCustom),
      })),
    [servers.data],
  );
  const byText = useMemo(
    () =>
      new Map(
        (unicode.data ?? []).flatMap((c) => c.emoji.map((e) => [e.text, e])),
      ),
    [unicode.data],
  );
  const everything = useMemo(
    () => [
      ...custom.flatMap((c) => c.emoji),
      ...(unicode.data ?? []).flatMap((c) => c.emoji),
    ],
    [custom, unicode.data],
  );
  const results = useMemo(
    () => searchEmoji(everything, query),
    [everything, query],
  );
  const searching = query.trim() !== "";

  const retry = (what: { refetch: () => unknown }) => (
    <button
      type="button"
      className={styles.quiet}
      onClick={() => void what.refetch()}
    >
      Retry
    </button>
  );
  const failure = (error: AppError, what: { refetch: () => unknown }) => (
    <div className={styles.status} role="alert">
      <p className={styles.error}>{error.message}</p>
      <FailureDetail error={error} />
      {retry(what)}
    </div>
  );
  const skeleton = (label: string) => (
    <div className={styles.skeleton} role="status">
      <span className="visually-hidden">{label}</span>
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} className={styles.skel} aria-hidden="true" />
      ))}
    </div>
  );

  const unicodeError = unicode.isError ? (
    <div className={styles.status} role="alert">
      <p className={styles.error}>
        Couldn’t load the Unicode emoji. Check your connection, then retry.
      </p>
      {retry(unicode)}
    </div>
  ) : null;

  const sections: Section[] = [];
  if (searching) {
    const pending = unicode.isPending || servers.isPending;
    sections.push({
      key: "results",
      title: "Results",
      emoji: results,
      status:
        results.length > 0 ? undefined : pending ? (
          skeleton("Loading emoji")
        ) : (
          <div className={styles.status}>
            <p>No emoji match “{query.trim()}”.</p>
            <button
              type="button"
              className={styles.quiet}
              onClick={() => {
                setQuery("");
                search.current?.focus();
              }}
            >
              Clear search
            </button>
          </div>
        ),
    });
  } else {
    if (recent.length > 0)
      sections.push({
        key: "recent",
        title: "Recently used",
        emoji: recent.map(
          (text) =>
            parseCustom(text) ??
            byText.get(text) ?? { text, name: text, shortcodes: [], tags: [] },
        ),
      });
    if (servers.isPending)
      sections.push({
        key: "servers",
        title: "Server emoji",
        emoji: [],
        status: skeleton("Loading server emoji"),
      });
    else if (servers.isError)
      sections.push({
        key: "servers",
        title: "Server emoji",
        emoji: [],
        status: failure(servers.error, servers),
      });
    else if (custom.length === 0)
      sections.push({
        key: "servers",
        title: "Server emoji",
        emoji: [],
        status: (
          <div className={styles.status}>
            <p>The bot’s servers have no custom emoji.</p>
            {retry(servers)}
          </div>
        ),
      });
    else
      custom.forEach(({ server, emoji }, i) =>
        sections.push({
          key: i === 0 ? "servers" : `server-${server.id}`,
          title: server.name,
          mark: <ServerMark guild={server} size="sm" />,
          emoji,
        }),
      );
    if (unicode.data)
      for (const category of unicode.data)
        sections.push({
          key: category.key,
          title: category.name,
          emoji: category.emoji,
        });
    else
      sections.push({
        key: "smileys-emotion",
        title: "Unicode emoji",
        emoji: [],
        status: unicodeError ?? skeleton("Loading Unicode emoji"),
      });
  }

  const jumps: Jump[] = searching
    ? []
    : [
        ...(recent.length > 0
          ? [{ key: "recent", label: "Recently used", icon: History }]
          : []),
        { key: "servers", label: "Server emoji", icon: Server },
        ...(unicode.data ?? []).map((c) => ({
          key: c.key,
          label: c.name,
          icon: categoryIcons[c.key] ?? Smile,
        })),
      ];

  const flat = sections.flatMap((s) => s.emoji);
  const focusIndex = Math.min(current, Math.max(flat.length - 1, 0));

  const choose = (emoji: PickerEmoji) => {
    setRecent(rememberRecent(emoji.text));
    onDone(emoji.text);
  };

  const focusCell = (index: number) => {
    setCurrent(index);
    cells.current[index]?.focus();
  };

  /** The cell in the row above or below, nearest the same column, across sections. */
  const verticalNeighbour = (from: number, down: boolean) => {
    const origin = cells.current[from]?.getBoundingClientRect();
    if (!origin) return from;
    let row: number | null = null;
    let best = from;
    let distance = Infinity;
    const step = down ? 1 : -1;
    for (let i = from + step; i >= 0 && i < flat.length; i += step) {
      const box = cells.current[i]!.getBoundingClientRect();
      const top = Math.round(box.top);
      if (top === Math.round(origin.top)) continue;
      if (row === null) row = top;
      else if (top !== row) break;
      const gap = Math.abs(box.left - origin.left);
      if (gap < distance) {
        distance = gap;
        best = i;
      }
    }
    return best;
  };

  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = cells.current.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    if (from === -1) return;
    const moves: Record<string, () => number> = {
      ArrowRight: () => Math.min(from + 1, flat.length - 1),
      ArrowLeft: () => Math.max(from - 1, 0),
      ArrowDown: () => verticalNeighbour(from, true),
      ArrowUp: () => verticalNeighbour(from, false),
      Home: () => 0,
      End: () => flat.length - 1,
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    focusCell(move());
  };

  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && flat.length > 0) {
      event.preventDefault();
      focusCell(searching ? 0 : focusIndex);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (searching && results[0]) choose(results[0]);
    }
  };

  const jumpTo = (key: string) => {
    const box = scroller.current;
    const target = box?.querySelector<HTMLElement>(`[data-section="${key}"]`);
    if (!box || !target) return;
    box.scrollTop = target.offsetTop;
    const first = sections
      .slice(
        0,
        sections.findIndex((s) => s.key === key),
      )
      .reduce((n, s) => n + s.emoji.length, 0);
    if (first < flat.length) setCurrent(first);
  };

  let index = 0;
  const shown = described;
  return (
    <div
      className={styles.panel}
      role="group"
      aria-label="Insert an emoji"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onDone();
      }}
    >
      <div className={styles.head}>
        <div className={styles.search}>
          <label htmlFor={`${field}-search`}>Search emoji</label>
          <input
            ref={search}
            id={`${field}-search`}
            type="text"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            value={query}
            aria-describedby={`${field}-help`}
            aria-controls={`${field}-grid`}
            placeholder="e.g. bangbang or party"
            onChange={(event) => {
              setQuery(event.target.value);
              setCurrent(0);
              if (scroller.current) scroller.current.scrollTop = 0;
            }}
            onKeyDown={onSearchKey}
          />
          <p id={`${field}-help`} className={styles.help}>
            Name or shortcode. ↓ moves into the grid, Enter inserts the first
            match.
          </p>
        </div>
        {jumps.length > 0 && <JumpBar jumps={jumps} onJump={jumpTo} />}
      </div>

      <p className="visually-hidden" role="status">
        {searching && results.length > 0
          ? `${results.length} ${results.length === 1 ? "emoji matches" : "emoji match"}`
          : ""}
      </p>

      <div
        ref={scroller}
        id={`${field}-grid`}
        className={styles.scroller}
        onKeyDown={onGridKey}
        onPointerLeave={() => setDescribed(null)}
      >
        {sections.map((section) => {
          const titleId = `${field}-${section.key}`;
          return (
            <section
              key={section.key}
              data-section={section.key}
              className={styles.section}
              aria-labelledby={titleId}
            >
              <p id={titleId} className={styles.sectionTitle}>
                {section.mark}
                <span>{section.title}</span>
              </p>
              {section.status ?? (
                <div className={styles.grid}>
                  {section.emoji.map((emoji) => {
                    const at = index++;
                    return (
                      <button
                        key={`${section.key}:${emoji.text}`}
                        ref={(element) => {
                          cells.current[at] = element;
                        }}
                        type="button"
                        className={styles.cell}
                        tabIndex={at === focusIndex ? 0 : -1}
                        aria-label={label(emoji)}
                        onFocus={() => {
                          setCurrent(at);
                          setDescribed(emoji);
                        }}
                        onPointerEnter={() => setDescribed(emoji)}
                        onClick={() => choose(emoji)}
                      >
                        <Glyph emoji={emoji} />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <div className={styles.bottom}>
        <div className={styles.foot} aria-hidden="true">
          {shown ? (
            <>
              <Glyph emoji={shown} />
              <span className={styles.footName}>{shown.name}</span>
              {shown.shortcodes[0] && (
                <code className={styles.footCode}>:{shown.shortcodes[0]}:</code>
              )}
            </>
          ) : (
            <span>Inserted where the cursor was in the text.</span>
          )}
        </div>
        <button
          type="button"
          className={styles.cancel}
          onClick={() => onDone()}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

const label = (emoji: PickerEmoji) =>
  emoji.custom
    ? `:${emoji.name}:${emoji.custom.animated ? ", animated" : ""}`
    : emoji.name;

/** The emoji itself: the character, or the custom image from Discord's CDN. */
function Glyph({ emoji }: { emoji: PickerEmoji }) {
  const [failed, setFailed] = useState(false);
  if (!emoji.custom) return <span className={styles.char}>{emoji.text}</span>;
  if (failed) return <span className={styles.missing}>:{emoji.name}:</span>;
  return (
    <img
      className={styles.image}
      src={customImage(emoji.custom)}
      alt=""
      width={28}
      height={28}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

/** Jumps to a section; one tab stop, walked with the arrow keys like the toolbar. */
function JumpBar({
  jumps,
  onJump,
}: {
  jumps: Jump[];
  onJump: (key: string) => void;
}) {
  const [current, setCurrent] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.min(current, jumps.length - 1);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      Home: 0,
      End: jumps.length - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key]! + jumps.length) % jumps.length;
    setCurrent(next);
    buttons.current[next]?.focus();
  };
  return (
    <div
      role="toolbar"
      aria-label="Jump to a section"
      className={styles.jumps}
      onKeyDown={onKey}
    >
      {jumps.map((jump, i) => (
        <button
          key={jump.key}
          ref={(element) => {
            buttons.current[i] = element;
          }}
          type="button"
          className={styles.jump}
          tabIndex={i === at ? 0 : -1}
          aria-label={jump.label}
          title={jump.label}
          onFocus={() => setCurrent(i)}
          onClick={() => onJump(jump.key)}
        >
          <jump.icon aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
