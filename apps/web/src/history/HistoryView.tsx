import { DeleteSendDialog } from "./DeleteSendDialog";
import { PublishOutcome, ForumReceipt } from "../send/SendPanel";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ChevronDown } from "lucide-react";
import {
  Link,
  useParams,
  useSearchParams,
  useNavigate,
  useLocation,
  useNavigationType,
} from "react-router";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  historyFiltersSchema,
  historySortSchema,
  type HistoryEntry,
  type HistorySort,
  messageTitle,
  historyDetailSchema,
  historyResponseSchema,
  messageLink,
} from "@embed-dash/shared";
import { withIds, useDraft } from "../compose/draft";
import { DiscordPreview } from "../preview/DiscordPreview";
import { useBot } from "../bot";
import {
  asAppError,
  connectionFailure,
  failureFrom,
  type AppError,
} from "../errors";
import { Verdict } from "../send/SendPanel";
import trayStyles from "../send/Tray.module.css";
import catalogueStyles from "../send/Catalogue.module.css";
import {
  date,
  localZone,
  historyRequest,
  destinationSummary,
  failureSummary,
  historyTime,
  storedHistorySort,
  historySortStorageKey,
} from "./presentation";
import { startSend } from "../send/sendApi";
import { ImportFailure, openMessage } from "./importApi";
import { OpenByLinkDialog } from "./OpenByLinkDialog";
import type { Session } from "../shell/SessionGate";
import type { Theme } from "../theme";
import { FailureDetail } from "../ui/FailureDetail";
import styles from "./HistoryView.module.css";

// Remember the opened row across route remounts, including the global Escape shortcut.
const returnRows = new Map<string, string>();

const statusLabel = {
  scheduled: "Scheduled",
  cancelled: "Cancelled",
  done: "All sent",
  partial: "Partial",
  failed: "Failed",
  unconfirmed: "Unconfirmed",
  sending: "Sending",
};
async function load(url: string) {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw connectionFailure("load-history");
  }
  if (!response.ok) throw await failureFrom("load-history", response);
  return response.json() as Promise<unknown>;
}
function Loading() {
  return (
    <div className={styles.loading} role="status">
      <span className="visually-hidden">Loading history…</span>
      {[0, 1, 2].map((key) => (
        <div key={key} />
      ))}
    </div>
  );
}
function Failure({ error, retry }: { error: Error; retry: () => void }) {
  const failure = asAppError("load-history", error);
  return (
    <div className={styles.state}>
      <p role="alert">✗ {failure.message}</p>
      <FailureDetail error={failure} />
      <button onClick={retry}>Try again</button>
    </div>
  );
}
export default function HistoryView({ theme }: { theme: Theme }) {
  const { id } = useParams();
  useEffect(() => () => returnRows.clear(), []);
  return (
    <section className={styles.view}>
      {id ? <Detail id={id} theme={theme} /> : <HistoryList />}
    </section>
  );
}
const hiddenSearchHint = "(max-width: 700px), (pointer: coarse)";
const subscribeHint = (change: () => void) => {
  const query = window.matchMedia?.(hiddenSearchHint);
  query?.addEventListener?.("change", change);
  return () => query?.removeEventListener?.("change", change);
};

function RowTime({ entry, sort }: { entry: HistoryEntry; sort: HistorySort }) {
  const time = historyTime(entry, sort);
  return (
    <time dateTime={new Date(time.value).toISOString()}>
      {time.label} {date(time.value)}
    </time>
  );
}

export function HistoryList() {
  const hintHidden = useSyncExternalStore(
    subscribeHint,
    () => window.matchMedia?.(hiddenSearchHint).matches ?? false,
  );
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState(storedHistorySort);
  const effectiveSort = historySortSchema.safeParse(params.get("sort"));
  const selectedSort = effectiveSort.success ? effectiveSort.data : sort;
  const requestParams = new URLSearchParams(params);
  if (selectedSort !== "last-edited") requestParams.set("sort", selectedSort);
  const location = useLocation();
  const { beginEdit } = useDraft();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [opening, setOpening] = useState(false);
  const [checking, setChecking] = useState(false);
  const [openError, setOpenError] = useState<ImportFailure | null>(null);
  const openTrigger = useRef<HTMLButtonElement>(null);
  // Closing the dialog while the server is still checking drops that answer.
  const attempt = useRef(0);
  const closeOpening = () => {
    attempt.current += 1;
    setOpening(false);
    setChecking(false);
    setOpenError(null);
    requestAnimationFrame(() => openTrigger.current?.focus());
  };
  async function openByLink(reference: string) {
    const mine = ++attempt.current;
    setChecking(true);
    setOpenError(null);
    try {
      const message = await openMessage(
        reference,
        client.getQueryData<Session>(["session"])?.csrfToken ?? "",
      );
      if (attempt.current !== mine) return;
      void client.invalidateQueries({ queryKey: ["history"] });
      setOpening(false);
      setChecking(false);
      beginEdit(message);
      void navigate("/", {
        state: {
          historyReturn: `/history/${message.id}${params.size ? `?${params}` : ""}`,
        },
      });
    } catch (error) {
      if (attempt.current !== mine) return;
      setChecking(false);
      setOpenError(
        error instanceof ImportFailure
          ? error
          : new ImportFailure(asAppError("import-message", error)),
      );
    }
  }
  const navigationType = useNavigationType();
  const returning = useRef(
    navigationType === "POP" ||
      (location.state as { historyBack?: boolean } | null)?.historyBack,
  );
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const initialParams = useRef(params.toString());
  useEffect(() => {
    if (!returning.current) returnRows.clear();
    if (!returnRows.has(initialParams.current)) heading.current?.focus();
  }, []);
  const results = useRef<HTMLUListElement>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useState(params.get("q") ?? "");
  const urlQuery = params.get("q") ?? "";
  const [previousQuery, setPreviousQuery] = useState(urlQuery);
  if (previousQuery !== urlQuery) {
    setPreviousQuery(urlQuery);
    setSearchValue(urlQuery);
  }
  useEffect(() => {
    if (searchValue === (params.get("q") ?? "")) return;
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params);
      if (searchValue) next.set("q", searchValue);
      else next.delete("q");
      next.delete("page");
      setParams(next, { replace: true });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchValue, params, setParams]);
  const validation = historyFiltersSchema.safeParse(Object.fromEntries(params));
  const [filtersOpen, setFiltersOpen] = useState(!validation.success);
  const dateError = validation.success
    ? undefined
    : validation.error.issues.find((issue) => issue.path[0] === "to")?.message;
  const activeFilters = ["guildId", "channelId", "from", "to", "status"].filter(
    (key) => params.get(key),
  ).length;
  const query = useQuery({
    enabled: validation.success,
    queryKey: ["history", requestParams.toString()],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      if (!validation.success)
        throw new Error("Correct the history filters before searching.");
      return historyResponseSchema.parse(
        await load(`/api/sends?${historyRequest(requestParams)}`),
      );
    },
    retry: false,
  });
  const entries = query.data?.entries;
  const tabbable = entries?.some((entry) => entry.id === active)
    ? active
    : entries?.[0]?.id;
  useEffect(() => {
    if (query.isPlaceholderData || query.isFetching || !entries) return;
    const returning = returnRows.get(params.toString());
    if (pendingFocus.current === params.toString() || returning) {
      const row = returning
        ? [
            ...(results.current?.querySelectorAll<HTMLAnchorElement>("a") ??
              []),
          ].find((link) => link.dataset.id === returning)
        : results.current?.querySelector<HTMLAnchorElement>("a");
      if (document.activeElement === search.current || returning) row?.focus();
      pendingFocus.current = null;
      returnRows.delete(params.toString());
    }
  }, [entries, params, query.isPlaceholderData, query.isFetching]);
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    if (key === "guildId") next.delete("channelId");
    if (!historyFiltersSchema.safeParse(Object.fromEntries(next)).success)
      setFiltersOpen(true);
    setParams(next, { replace: true });
  };
  const destinations = query.data?.destinations ?? [];
  const guilds = [
    ...new Map(
      destinations.map((target) => [
        target.guildId,
        target.guildName || target.guildId,
      ]),
    ).entries(),
  ];
  const channels = [
    ...new Map(
      destinations
        .filter(
          (target) =>
            !params.get("guildId") || target.guildId === params.get("guildId"),
        )
        .map((target) => [target.channelId, target]),
    ).values(),
  ];
  const filtered = ["q", "guildId", "channelId", "from", "to", "status"].some(
    (key) => params.has(key),
  );
  const page = Number(params.get("page") ?? 1);
  return (
    <>
      <header className={styles.head}>
        <div>
          <h2 ref={heading} tabIndex={-1}>
            History
          </h2>
          <p>Every send, filed with its results.</p>
        </div>
        <div className={styles.headActions}>
          <button
            ref={openTrigger}
            aria-haspopup="dialog"
            onClick={() => setOpening(true)}
          >
            Edit a message by link
          </button>
          <button
            disabled={!validation.success}
            onClick={() => void query.refetch()}
          >
            Refresh
          </button>
        </div>
        <OpenByLinkDialog
          open={opening}
          pending={checking}
          error={openError}
          onSubmit={(reference) => void openByLink(reference)}
          onCancel={closeOpening}
        />
      </header>
      <div className={styles.sheet}>
        <form
          className={styles.filters}
          onSubmit={(event) => event.preventDefault()}
        >
          <div className={styles.search}>
            <label>
              Search history{" "}
              <kbd data-k="search" aria-hidden="true">
                /
              </kbd>
              <input
                data-shortcut="search"
                type="search"
                aria-describedby={
                  hintHidden ? undefined : "history-search-hint"
                }
                ref={search}
                value={searchValue}
                onChange={(event) => {
                  pendingFocus.current = null;
                  setSearchValue(event.target.value);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "Enter") {
                    event.preventDefault();
                    if (
                      searchValue !== urlQuery ||
                      query.isPlaceholderData ||
                      query.isFetching
                    ) {
                      const next = new URLSearchParams(params);
                      if (searchValue) next.set("q", searchValue);
                      else next.delete("q");
                      next.delete("page");
                      pendingFocus.current = next.toString();
                      if (searchValue !== urlQuery) change("q", searchValue);
                    } else
                      results.current
                        ?.querySelector<HTMLAnchorElement>("a")
                        ?.focus();
                  }
                }}
                placeholder="Message text, server or channel"
                maxLength={500}
              />
            </label>
            <span
              id="history-search-hint"
              className={styles.searchHint}
              hidden={hintHidden}
            >
              ↓ Move to results
            </span>
          </div>
          <div className={styles.sort}>
            <label>
              Sort by
              <select
                value={
                  params.get("status") === "scheduled"
                    ? "soonest-first"
                    : selectedSort
                }
                aria-describedby={
                  params.get("status") === "scheduled"
                    ? "history-sort-hint"
                    : undefined
                }
                disabled={params.get("status") === "scheduled"}
                onChange={(event) => {
                  const next = historySortSchema.parse(event.target.value);
                  setSort(next);
                  try {
                    localStorage.setItem(historySortStorageKey, next);
                  } catch {
                    // Storage may be unavailable; sorting still works for this visit.
                  }
                  change("sort", next);
                }}
              >
                {params.get("status") === "scheduled" && (
                  <option value="soonest-first">Soonest first</option>
                )}
                <option value="last-edited">Last edited</option>
                <option value="newest-sent">Newest sent</option>
                <option value="oldest-sent">Oldest sent</option>
              </select>
            </label>
            {params.get("status") === "scheduled" && (
              <p id="history-sort-hint">Scheduled sends are soonest first.</p>
            )}
          </div>
          <button
            type="button"
            className={styles.filterToggle}
            aria-expanded={filtersOpen}
            aria-controls="history-filters"
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            {filtersOpen ? "Hide filters" : "Filters"}{" "}
            <span>{activeFilters} active</span>
            <ChevronDown aria-hidden="true" />
          </button>
          <div
            id="history-filters"
            className={styles.filterFields}
            data-open={filtersOpen || undefined}
          >
            <label>
              Server
              <select
                value={params.get("guildId") ?? ""}
                onChange={(event) => change("guildId", event.target.value)}
              >
                <option value="">All servers</option>
                {guilds.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Channel
              <select
                value={params.get("channelId") ?? ""}
                onChange={(event) => change("channelId", event.target.value)}
              >
                <option value="">All channels</option>
                {channels.map((target) => (
                  <option key={target.channelId} value={target.channelId}>
                    #{target.channelName || target.channelId} ·{" "}
                    {target.guildName || target.guildId}
                  </option>
                ))}
              </select>
            </label>
            <label>
              From ({localZone()})
              <input
                type="date"
                max={params.get("to") || undefined}
                value={params.get("from") ?? ""}
                onChange={(event) => change("from", event.target.value)}
              />
            </label>
            <div className={styles.dateFilter}>
              <label>
                Through ({localZone()})
                <input
                  type="date"
                  min={params.get("from") || undefined}
                  aria-invalid={!!dateError || undefined}
                  aria-describedby={
                    dateError ? "history-date-error" : undefined
                  }
                  value={params.get("to") ?? ""}
                  onChange={(event) => change("to", event.target.value)}
                />
              </label>
              {dateError && (
                <p id="history-date-error" className={styles.fieldError}>
                  ✗ {dateError}
                </p>
              )}
            </div>
            <label>
              Status
              <select
                value={params.get("status") ?? ""}
                onChange={(event) => change("status", event.target.value)}
              >
                <option value="">All statuses</option>
                {Object.entries(statusLabel).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => setParams({})}>
              Clear filters
            </button>
          </div>
        </form>
        {!validation.success ? (
          <div className={styles.state}>
            <p>
              {dateError
                ? "Update the dates to view history."
                : "Correct the history filters or clear them to view history."}
            </p>
            <button onClick={() => setParams({})}>Clear filters</button>
          </div>
        ) : query.isPending ? (
          <Loading />
        ) : query.isError ? (
          <Failure error={query.error} retry={() => void query.refetch()} />
        ) : query.data.entries.length === 0 ? (
          <div className={styles.state}>
            <h3>
              {filtered ? "No matching sends" : "Your history starts here"}
            </h3>
            <p>
              {filtered
                ? "Try another search or clear the filters."
                : "Sent messages and their channel results will be filed here."}
            </p>
            {filtered ? (
              <button onClick={() => setParams({})}>Clear filters</button>
            ) : (
              <Link to="/">Compose your first message</Link>
            )}
          </div>
        ) : (
          <>
            <div className={styles.resultList}>
              <span
                ref={cursor}
                className={catalogueStyles.cursor}
                aria-hidden="true"
              />
              <ul
                ref={results}
                className={styles.entries}
                aria-label="Sent messages"
                onFocus={(event) => {
                  const link = (event.target as HTMLElement).closest("a");
                  if (!link || !cursor.current || !results.current) return;
                  setActive(link.dataset.id!);
                  const row = link.getBoundingClientRect();
                  const box = results.current.getBoundingClientRect();
                  cursor.current.style.transform = `translateY(${row.top - box.top}px)`;
                  cursor.current.style.height = `${row.height}px`;
                  cursor.current.dataset.show = "";
                }}
                onBlur={(event) => {
                  if (!results.current?.contains(event.relatedTarget as Node)) {
                    if (cursor.current) delete cursor.current.dataset.show;
                  }
                }}
                onKeyDown={(event) => {
                  const rows = [...results.current!.querySelectorAll("a")];
                  const at = rows.indexOf(event.target as HTMLAnchorElement);
                  const to =
                    event.key === "ArrowDown"
                      ? at + 1
                      : event.key === "ArrowUp"
                        ? at - 1
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? rows.length - 1
                            : null;
                  if (to === null) return;
                  event.preventDefault();
                  if (to < 0) search.current?.focus();
                  else rows[Math.min(to, rows.length - 1)]?.focus();
                }}
              >
                {query.data.entries.map((entry) => (
                  <li key={entry.id}>
                    <Link
                      className={styles.entry}
                      data-id={entry.id}
                      tabIndex={entry.id === tabbable ? 0 : -1}
                      onClick={() =>
                        returnRows.set(params.toString(), entry.id)
                      }
                      to={`/history/${entry.id}${params.size ? `?${params}` : ""}`}
                    >
                      <span
                        className={styles.swatch}
                        style={{
                          backgroundColor: /^#[\da-f]{6}$/i.test(entry.color)
                            ? entry.color
                            : undefined,
                        }}
                        aria-hidden="true"
                      />
                      <strong>
                        {entry.title}
                        <span className={styles.names}>
                          {destinationSummary(entry.destinations, urlQuery)}
                        </span>
                        {entry.forumTags?.map((tags) => (
                          <span className={styles.names} key={tags}>
                            {tags}
                          </span>
                        ))}
                        {entry.imported && (
                          <span className={styles.names}>
                            Opened from a link
                          </span>
                        )}
                        {entry.deliveryFailures.length > 0 && (
                          <span className={styles.updateNotice}>
                            Delivery: {failureSummary(entry.deliveryFailures)}{" "}
                            not sent
                          </span>
                        )}
                        {entry.updateFailures.length > 0 && (
                          <span className={styles.updateNotice}>
                            Update: {failureSummary(entry.updateFailures)} not
                            updated
                          </span>
                        )}
                        {!!entry.publishFailureCount && (
                          <span className={styles.updateNotice}>
                            {entry.publishFailureCount} not published
                          </span>
                        )}
                        {entry.updateFailureCount > 0 &&
                          entry.updateFailures.length === 0 && (
                            <span className={styles.updateNotice}>
                              {entry.updateFailureCount}{" "}
                              {entry.updateFailureCount === 1
                                ? "copy not updated"
                                : "copies not updated"}
                            </span>
                          )}
                      </strong>
                      <RowTime entry={entry} sort={selectedSort} />
                      <span>
                        {entry.channelCount}{" "}
                        {entry.channelCount === 1 ? "channel" : "channels"}
                      </span>
                      <span data-status={entry.status}>
                        <Verdict
                          reveal={false}
                          state={
                            entry.status === "scheduled"
                              ? "scheduled"
                              : entry.status === "cancelled"
                                ? "cancelled"
                                : entry.unconfirmed
                                  ? "unknown"
                                  : entry.status === "done"
                                    ? "sent"
                                    : entry.status === "sending"
                                      ? "posting"
                                      : entry.status === "partial"
                                        ? "partial"
                                        : "failed"
                          }
                          label={
                            entry.unconfirmed
                              ? "Unconfirmed"
                              : statusLabel[entry.status]
                          }
                          index={0}
                        />
                      </span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            {(page > 1 || query.data.hasMore) && (
              <nav className={styles.pagination} aria-label="History pages">
                <button
                  disabled={page <= 1}
                  onClick={() => change("page", String(page - 1))}
                >
                  Previous
                </button>
                <span>Page {page}</span>
                <button
                  disabled={!query.data.hasMore}
                  onClick={() => change("page", String(page + 1))}
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </>
  );
}
function Detail({ id, theme }: { id: string; theme: Theme }) {
  const [params] = useSearchParams();
  useEffect(() => {
    returnRows.set(params.toString(), id);
  }, [id, params]);
  const bot = useBot();
  const { beginEdit } = useDraft();
  const navigate = useNavigate();
  const client = useQueryClient();
  const heading = useRef<HTMLHeadingElement>(null);
  const arrived = useRef(false);
  const retryFocus = useRef<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryProblem, setRetryProblem] = useState<AppError | null>(null);
  const query = useQuery({
    queryKey: ["history-detail", id],
    queryFn: async () =>
      historyDetailSchema.parse(
        await load(`/api/sends/${encodeURIComponent(id)}`),
      ),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.status === "scheduled"
        ? (query.state.data.scheduledAt ?? 0) - Date.now() > 60000
          ? 30000
          : 1000
        : query.state.data?.status === "sending" ||
            query.state.data?.edit?.status === "sending"
          ? 1000
          : false,
  });
  useEffect(() => {
    if (query.data && !arrived.current) {
      heading.current?.focus();
      arrived.current = true;
    }
  }, [query.data]);
  useEffect(() => {
    if (retryFocus.current && query.data?.edit?.status === "done") {
      document.getElementById(`update-${retryFocus.current}`)?.focus();
      retryFocus.current = null;
    }
  }, [query.data]);
  async function retryCopy(targetId: string, update = false) {
    setRetrying(true);
    setRetryProblem(null);
    try {
      await startSend(
        update ? "retry-edit" : "retry",
        `/api/sends/${id}/${update ? "edits/retry" : "retry"}`,
        { targetIds: [targetId] },
        client.getQueryData<Session>(["session"])?.csrfToken ?? "",
      );
      if (update) retryFocus.current = targetId;
      await query.refetch();
      void client.invalidateQueries({ queryKey: ["history"] });
    } catch (error) {
      setRetryProblem(asAppError(update ? "retry-edit" : "retry", error));
    } finally {
      setRetrying(false);
    }
  }
  const previewTime =
    query.data?.status === "scheduled"
      ? (query.data.scheduledAt ?? query.data.createdAt)
      : query.data?.createdAt;
  const draft = useMemo(
    () => (query.data ? withIds(query.data.payload) : null),
    [query.data],
  );
  return (
    <>
      <header className={styles.head}>
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {query.data ? messageTitle(query.data.payload) : "Send details"}
          </h2>
          {query.data?.status === "scheduled" && query.data.scheduledAt && (
            <p>Due {date(query.data.scheduledAt)}</p>
          )}
          {query.data?.imported && (
            <p>Opened from a Discord link, not sent from here.</p>
          )}
          {query.data?.lastEditedAt && (
            <p>Last edited {date(query.data.lastEditedAt)}</p>
          )}
          <Link
            to={`/history${params.size ? `?${params}` : ""}`}
            state={{ historyBack: true }}
            aria-keyshortcuts="Escape"
          >
            ← Back to history{" "}
            <kbd data-k="back" aria-hidden="true">
              Esc
            </kbd>
          </Link>
        </div>
        {query.data && (
          <div className={styles.detailActions}>
            <button
              className={styles.edit}
              disabled={
                query.data.status === "sending" ||
                query.data.status === "cancelled" ||
                query.data.edit?.status === "sending" ||
                (query.data.status !== "scheduled" &&
                  !query.data.targets.some(
                    (t) =>
                      t.messageId &&
                      !query.data.edit?.targets.some(
                        (e) =>
                          e.id === t.id && e.error?.code === "MESSAGE_DELETED",
                      ),
                  ))
              }
              aria-describedby="edit-availability"
              onClick={() => {
                beginEdit(query.data);
                void navigate("/", {
                  state: {
                    historyReturn: `/history/${id}${params.size ? `?${params}` : ""}`,
                  },
                });
              }}
            >
              Edit
            </button>
            {query.data.status !== "scheduled" && (
              <button
                className={styles.delete}
                ref={deleteTrigger}
                aria-haspopup="dialog"
                disabled={
                  query.data.status === "sending" ||
                  query.data.edit?.status === "sending"
                }
                onClick={() => setDeleting(true)}
              >
                Delete
              </button>
            )}
            {deleting && (
              <DeleteSendDialog
                send={query.data}
                csrfToken={
                  client.getQueryData<Session>(["session"])?.csrfToken ?? ""
                }
                onChanged={() => {
                  void query.refetch();
                  void client.invalidateQueries({ queryKey: ["history"] });
                }}
                onClose={() => {
                  setDeleting(false);
                  requestAnimationFrame(() => deleteTrigger.current?.focus());
                }}
                onRemoved={() => {
                  void client.invalidateQueries({ queryKey: ["history"] });
                  void navigate(`/history${params.size ? `?${params}` : ""}`);
                }}
              />
            )}
            {query.data.status === "scheduled" && (
              <>
                <button
                  ref={cancelTrigger}
                  disabled={cancelling}
                  onClick={() => setConfirmCancel(true)}
                >
                  Cancel scheduled send
                </button>
                <ConfirmDialog
                  open={confirmCancel}
                  tone="danger"
                  title="Cancel this scheduled send?"
                  confirmLabel="Cancel scheduled send"
                  cancelLabel="Keep it"
                  onCancel={() => {
                    setConfirmCancel(false);
                    requestAnimationFrame(() => cancelTrigger.current?.focus());
                  }}
                  onConfirm={() => {
                    if (cancelling) return;
                    setCancelling(true);
                    void fetch(`/api/sends/${id}`, {
                      method: "DELETE",
                      headers: {
                        "x-csrf-token":
                          client.getQueryData<Session>(["session"])
                            ?.csrfToken ?? "",
                      },
                    })
                      .then(async (response) => {
                        if (!response.ok)
                          throw await failureFrom("schedule", response);
                        await query.refetch();
                        void client.invalidateQueries({
                          queryKey: ["history"],
                        });
                      })
                      .catch((error) =>
                        setRetryProblem(asAppError("schedule", error)),
                      )
                      .finally(() => {
                        setCancelling(false);
                        setConfirmCancel(false);
                        requestAnimationFrame(() => {
                          if (cancelTrigger.current)
                            cancelTrigger.current.focus();
                          else heading.current?.focus();
                        });
                      });
                  }}
                >
                  <p>
                    The message due{" "}
                    <strong>
                      {date(query.data.scheduledAt ?? query.data.createdAt)}
                    </strong>{" "}
                    will not be delivered.
                  </p>
                </ConfirmDialog>
              </>
            )}
            <p id="edit-availability">
              {query.data.status === "cancelled"
                ? "Cancelled before delivery."
                : query.data.status === "scheduled"
                  ? "Edit the message, due time and destinations before delivery starts."
                  : query.data.status === "sending" ||
                      query.data.edit?.status === "sending"
                    ? "Wait for the current delivery or update to finish."
                    : !query.data.targets.some((t) => t.messageId)
                      ? "No confirmed copies to edit."
                      : query.data.targets.every(
                            (t) =>
                              !t.messageId ||
                              query.data.edit?.targets.some(
                                (e) =>
                                  e.id === t.id &&
                                  e.error?.code === "MESSAGE_DELETED",
                              ),
                          )
                        ? "Every confirmed copy was deleted in Discord."
                        : "Update the existing copies in their original channels."}
            </p>
          </div>
        )}
      </header>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Failure error={query.error} retry={() => void query.refetch()} />
      ) : (
        draft && (
          <div className={styles.detail}>
            <section className={styles.sheet}>
              <div className={styles.sectionHead}>
                <h3>Message preview</h3>
                <span>Discord {theme}</span>
                <time dateTime={new Date(previewTime!).toISOString()}>
                  {date(previewTime!)}
                </time>
              </div>
              {query.data.edit?.targets.some((t) => t.status !== "sent") && (
                <p className={styles.versionNotice}>
                  This is the latest saved version. Check each copy’s update
                  result below; copies that were not updated may still show an
                  earlier version.
                </p>
              )}
              <div
                className={`${styles.preview} ${styles.historyPreview}`}
                data-theme={theme}
              >
                <DiscordPreview
                  draft={draft}
                  bot={bot.data}
                  botPending={bot.isPending}
                  time={date(previewTime!)}
                />
              </div>
            </section>
            <section className={styles.sheet}>
              <div className={styles.sectionHead}>
                <h3>Channel results</h3>
                <p>
                  {query.data.targets.every(
                    (target) => target.status === "unknown",
                  )
                    ? "Unconfirmed"
                    : statusLabel[query.data.status]}{" "}
                  · {query.data.targets.length}{" "}
                  {query.data.targets.length === 1 ? "channel" : "channels"}
                </p>
              </div>
              {query.data.targets.some(
                (t) => t.status === "sent" && t.publishStatus === "failed",
              ) && (
                <p className={styles.publicationNotice}>
                  Some announcements were not published. Use Retry publish on
                  those copies.
                </p>
              )}
              {retryProblem && (
                <div className={styles.state}>
                  <p role="alert">{retryProblem.message}</p>
                  <FailureDetail error={retryProblem} />
                </div>
              )}
              <ul>
                {query.data.targets.map((target) => {
                  const update = query.data.edit?.targets.find(
                    (t) => t.id === target.id,
                  );
                  return (
                    <li
                      className={`${trayStyles.slip} ${styles.target}`}
                      key={target.id}
                    >
                      <strong>#{target.channelName || target.channelId}</strong>
                      <span>{target.guildName || target.guildId}</span>
                      <p>
                        Delivery:{" "}
                        <Verdict
                          reveal={false}
                          state={
                            query.data.status === "scheduled" ||
                            query.data.status === "cancelled"
                              ? query.data.status
                              : target.status
                          }
                          label={
                            query.data.status === "scheduled"
                              ? "Scheduled"
                              : query.data.status === "cancelled"
                                ? "Cancelled"
                                : undefined
                          }
                          index={0}
                        />
                      </p>
                      {target.error && <p>{target.error.message}</p>}
                      <ForumReceipt target={target} />
                      <PublishOutcome target={target} />
                      {target.status === "failed" &&
                        !target.messageId &&
                        target.error?.code !== "FORUM_TAG_UNAVAILABLE" &&
                        target.error?.code !== "FORUM_TITLE_REQUIRED" && (
                          <button
                            disabled={
                              retrying ||
                              query.data.status === "sending" ||
                              query.data.edit?.status === "sending"
                            }
                            onClick={() => void retryCopy(target.id)}
                          >
                            Retry send
                            <span className="visually-hidden">
                              {" "}
                              to #{target.channelName || target.channelId}
                            </span>
                          </button>
                        )}
                      {update && (
                        <div
                          className={styles.updateResult}
                          id={`update-${target.id}`}
                          tabIndex={-1}
                        >
                          <p>
                            Latest update:{" "}
                            <Verdict
                              reveal={false}
                              index={0}
                              state={
                                update.error?.code === "MESSAGE_DELETED"
                                  ? "deleted"
                                  : update.error?.code === "EDIT_UNCONFIRMED"
                                    ? "unknown"
                                    : update.status
                              }
                              label={
                                update.error?.code === "MESSAGE_DELETED"
                                  ? "Deleted in Discord"
                                  : update.error?.code === "EDIT_UNCONFIRMED"
                                    ? "Unconfirmed"
                                    : update.status === "sent"
                                      ? "Updated"
                                      : update.status === "failed"
                                        ? "Not updated to the latest version"
                                        : "Updating"
                              }
                            />
                          </p>
                          {update.error && <p>{update.error.message}</p>}
                          {update.status === "failed" &&
                            update.error?.code !== "MESSAGE_DELETED" && (
                              <button
                                disabled={
                                  retrying ||
                                  query.data.status === "sending" ||
                                  query.data.edit?.status === "sending"
                                }
                                onClick={() => void retryCopy(target.id, true)}
                              >
                                Retry update
                                <span className="visually-hidden">
                                  {" "}
                                  to #{target.channelName || target.channelId}
                                </span>
                              </button>
                            )}
                        </div>
                      )}
                      {target.messageId && (
                        <a
                          href={messageLink({
                            ...target,
                            channelId:
                              target.channelKind === "forum"
                                ? target.messageId!
                                : target.channelId,
                            messageId: target.messageId,
                          })}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open in Discord
                          <span className="visually-hidden">
                            : #{target.channelName || target.channelId}
                          </span>
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        )
      )}
    </>
  );
}
