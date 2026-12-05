import { useSyncExternalStore } from "react";

/** The Discord chat colours the preview is drawn in, ordered light to dark. */
export const appearances = ["light", "dark", "darker", "darkest"] as const;
export type Appearance = (typeof appearances)[number];
/** Also read by the pre-paint script in index.html. */
export const appearanceStorageKey = "embed-dash:preview-appearance";

const root = () => document.documentElement;
const isAppearance = (value: unknown): value is Appearance =>
  appearances.includes(value as Appearance);

/*
 * The preview's colour tokens are keyed to `data-preview` on the root, so
 * every preview (Compose, History, the template miniatures) follows the one
 * choice, and the app theme never touches it.
 */
function read(): Appearance {
  const applied = root().dataset.preview;
  if (isAppearance(applied)) return applied;
  // index.html didn't run (tests): the same rule it applies.
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(appearanceStorageKey);
  } catch {
    // Storage refused: Discord's own default below.
  }
  const appearance = isAppearance(stored) ? stored : "dark";
  root().dataset.preview = appearance;
  return appearance;
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setAppearance(next: Appearance) {
  try {
    localStorage.setItem(appearanceStorageKey, next);
  } catch {
    // Private browsing can refuse storage; the choice still holds for this visit.
  }
  root().dataset.preview = next;
  for (const listener of listeners) listener();
}

export const usePreviewAppearance = () =>
  useSyncExternalStore(subscribe, read, read);
