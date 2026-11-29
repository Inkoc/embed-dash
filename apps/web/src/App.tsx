import { lazy, Suspense, useEffect, useState } from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";
import { EditPanel, EditGuard, EditProvider } from "./compose/EditPanel";
import { ComposeActionBar, ComposeView } from "./compose/ComposeView";
import { DraftProvider, isBlank, useDraft } from "./compose/draft";
import { EditorStateProvider, useEditorState } from "./compose/editorState";
import { SelectionProvider } from "./send/selection";
import { SendingProvider } from "./send/sending";
import { SendView } from "./send/SendView";
import { TemplatesView } from "./templates/TemplatesView";
import { SessionGate } from "./shell/SessionGate";
import { BotStatus } from "./shell/BotStatus";
import { ShortcutsDialog } from "./shell/ShortcutsDialog";
import { TopBar, type View } from "./shell/TopBar";
import { pressKey, shortcutFor } from "./shortcuts";
import { useTheme } from "./theme";
import styles from "./App.module.css";

const HistoryView = lazy(() => import("./history/HistoryView"));
const order: Record<View, number> = {
  compose: 0,
  send: 1,
  history: 2,
  templates: 3,
};
const viewFor = (path: string): View =>
  path.startsWith("/history")
    ? "history"
    : path === "/send"
      ? "send"
      : path === "/templates"
        ? "templates"
        : "compose";

export function App() {
  return (
    <SessionGate>
      <DraftProvider>
        <EditorStateProvider>
          <SelectionProvider>
            <SendingProvider>
              <Shell />
            </SendingProvider>
          </SelectionProvider>
        </EditorStateProvider>
      </DraftProvider>
    </SessionGate>
  );
}

function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const view = viewFor(location.pathname);
  const { theme, toggle } = useTheme();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const { draft, issues, editing } = useDraft();
  const { reveal, nudge } = useEditorState();
  const blank = !editing && isBlank(draft);
  const firstIssue = issues[0]?.path;

  // The incoming view slides in from the side of its tab. Nothing waits for the
  // outgoing view, so a click or key always lands on the new view at once.
  const [arrival, setArrival] = useState<{
    view: View;
    direction: "none" | "forward" | "back";
    /** Arrived through a "Go to the field" link, which brings its own focus and scroll. */
    reveal: boolean;
  }>({ view, direction: "none", reveal: false });
  if (arrival.view !== view)
    setArrival({
      view,
      direction: order[view] > order[arrival.view] ? "forward" : "back",
      reveal: !!location.state?.reveal,
    });

  useEffect(() => {
    if (arrival.direction === "none" || arrival.reveal) return;
    scrollTo({ top: 0 });
    document
      .querySelector<HTMLElement>("main h2")
      ?.focus({ preventScroll: true });
  }, [arrival]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("dialog[open]"))
        return;
      const action = shortcutFor(event);
      if (action === "forward" && view === "compose") {
        event.preventDefault();
        pressKey("forward");
        // A draft Discord would reject doesn't go forward; the shortcut shows the first problem instead.
        if (blank) nudge();
        else if (firstIssue) reveal(firstIssue);
        else if (editing) {
          const button = Array.from(
            document.querySelectorAll<HTMLButtonElement>("[data-edit-save]"),
          ).find((b) => b.getClientRects().length > 0);
          button?.click();
        } else void navigate("/send");
      } else if (action === "back" && view === "send") {
        event.preventDefault();
        pressKey("back");
        void navigate("/");
      } else if (
        action === "back" &&
        view === "history" &&
        location.pathname !== "/history"
      ) {
        event.preventDefault();
        pressKey("back");
        void navigate(`/history${location.search}`, {
          state: { historyBack: true },
        });
      } else if (action === "search") {
        const search = document.querySelector<HTMLElement>(
          "[data-shortcut='search']",
        );
        if (!search) return;
        event.preventDefault();
        pressKey("search");
        search.focus();
      } else if (action === "help") {
        event.preventDefault();
        pressKey("help");
        setShowShortcuts(true);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [
    view,
    navigate,
    firstIssue,
    reveal,
    blank,
    nudge,
    location.pathname,
    location.search,
    editing,
  ]);

  return (
    <>
      <a className={styles.skip} href="#main">
        Skip to main content
      </a>
      <TopBar
        view={view}
        editing={!!editing}
        theme={theme}
        onToggleTheme={toggle}
        onShowShortcuts={() => setShowShortcuts(true)}
      />
      {editing && <EditGuard />}
      <EditProvider key={editing?.id ?? "draft"}>
        <main id="main" data-view={view}>
          <h1 className="visually-hidden">embed-dash</h1>
          <BotStatus variant="notice" />
          <div
            key={view}
            className={styles.view}
            data-direction={arrival.view === view ? arrival.direction : "none"}
          >
            {/* Inside the arriving view, so the panel and the composer under it arrive as one. */}
            {editing && (view === "compose" || view === "send") && (
              <EditPanel />
            )}
            <Routes>
              <Route path="/" element={<ComposeView theme={theme} />} />
              <Route
                path="/send"
                element={editing ? <Navigate to="/" replace /> : <SendView />}
              />
              <Route
                path="/history/:id?"
                element={
                  <Suspense fallback={<HistoryLoading />}>
                    <HistoryView theme={theme} />
                  </Suspense>
                }
              />
              <Route path="/templates" element={<TemplatesView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          {view === "compose" && <ComposeActionBar />}
        </main>
      </EditProvider>
      <ShortcutsDialog
        open={showShortcuts}
        onClose={() => setShowShortcuts(false)}
      />
    </>
  );
}

/** The History screen's shape while its code loads: a head, the filters and a few rows, still. */
function HistoryLoading() {
  return (
    <div className={styles.loading} aria-busy="true">
      <p className="visually-hidden" role="status">
        Loading history…
      </p>
      <div aria-hidden="true">
        <span className={styles.skel} data-w="title" />
        <span className={styles.skel} data-w="filters" />
        <div className={styles.skelSheet}>
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className={styles.skelRow}>
              <span className={styles.skel} data-w="name" />
              <span className={styles.skel} data-w="meta" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
