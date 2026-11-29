import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { locate, useDraft, type Draft } from "./draft";

export type Pane = "edit" | "preview";

interface EditorState {
  /** Which half shows on stacked screens. */
  pane: Pane;
  setPane: (pane: Pane) => void;
  isOpen: (key: string) => boolean;
  setOpen: (key: string, open: boolean) => void;
  /** Controls show their problem only after they have been left once. */
  isTouched: (id: string) => boolean;
  touch: (id: string) => void;
  /** Opens whatever hides an issue's control, shows its message and moves focus there. */
  reveal: (path: string) => void;
  /** Moves focus to an element by id once React has rendered the change that created or moved it. */
  focusAfter: (id: string, change: () => void) => void;
  /** Whether the forward action was tried on this blank draft; any change hides the answer again. */
  nothingToSend: boolean;
  /** Answers the forward action on a blank draft: says so and puts the cursor in the message text. */
  nudge: () => void;
  reset: () => void;
}

const EditorStateContext = createContext<EditorState | null>(null);

function focusById(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  element.scrollIntoView?.({ block: "center" });
  element.focus({ preventScroll: true });
}

/**
 * Sits above the views with the draft, because the phone action bar and the
 * forward shortcut live outside the composer but still need to reach a field.
 */
export function EditorStateProvider({ children }: { children: ReactNode }) {
  const { draft } = useDraft();
  const [pane, setPane] = useState<Pane>("edit");
  const [open, setOpenKeys] = useState<ReadonlySet<string>>(new Set());
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [nudged, setNudged] = useState<Draft | null>(null);

  const setOpen = useCallback((key: string, value: boolean) => {
    setOpenKeys((keys) => {
      const next = new Set(keys);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const mark = useCallback((marked: string[]) => {
    setTouched((ids) =>
      marked.every((id) => ids.has(id)) ? ids : new Set([...ids, ...marked]),
    );
  }, []);
  // A control left by pressing another one shows its problem only once the
  // press ends. Shown on blur, mid-press, the message would push the pressed
  // control (an add button under the empty field just added) out from under
  // the pointer, and its click would be lost.
  const pressed = useRef(false);
  const waiting = useRef<string[]>([]);
  useEffect(() => {
    let timer = 0;
    const down = () => {
      pressed.current = true;
    };
    const up = () => {
      pressed.current = false;
      if (!waiting.current.length) return;
      const ids = waiting.current.splice(0);
      // After the click this release produces, which follows in the same task.
      timer = window.setTimeout(() => mark(ids));
    };
    addEventListener("pointerdown", down, true);
    for (const type of ["pointerup", "pointercancel", "keydown"])
      addEventListener(type, up, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerdown", down, true);
      for (const type of ["pointerup", "pointercancel", "keydown"])
        removeEventListener(type, up, true);
    };
  }, [mark]);
  const touch = useCallback(
    (id: string) => {
      if (pressed.current) waiting.current.push(id);
      else mark([id]);
    },
    [mark],
  );
  const focusAfter = useCallback((id: string, change: () => void) => {
    flushSync(change);
    focusById(id);
  }, []);
  const reveal = useCallback(
    (path: string) => {
      const target = locate(draft, path);
      focusAfter(target.id, () => {
        setPane("edit");
        setOpenKeys((keys) => {
          const next = new Set([...keys, ...target.open]);
          for (const key of target.unfold) next.delete(key);
          return next;
        });
        touch(target.id);
      });
    },
    [draft, focusAfter, touch],
  );
  // The answer is the line above the message, so that line is what comes into
  // view (clear of the sticky bars); the cursor then goes to the message
  // text without scrolling it away.
  const nudge = useCallback(() => {
    flushSync(() => {
      setPane("edit");
      setNudged(draft);
    });
    document.getElementById("starter")?.scrollIntoView?.({ block: "nearest" });
    document.getElementById("in-content")?.focus({ preventScroll: true });
  }, [draft]);
  const reset = useCallback(() => {
    setOpenKeys(new Set());
    setTouched(new Set());
  }, []);

  const value = useMemo(
    () => ({
      pane,
      setPane,
      isOpen: (key: string) => open.has(key),
      setOpen,
      isTouched: (id: string) => touched.has(id),
      touch,
      reveal,
      focusAfter,
      nothingToSend: nudged === draft,
      nudge,
      reset,
    }),
    [
      pane,
      open,
      touched,
      setOpen,
      touch,
      reveal,
      focusAfter,
      nudged,
      draft,
      nudge,
      reset,
    ],
  );
  return <EditorStateContext value={value}>{children}</EditorStateContext>;
}

export function useEditorState() {
  const value = useContext(EditorStateContext);
  if (!value) throw new Error("useEditorState needs an EditorStateProvider");
  return value;
}
