import { ChevronDown } from "lucide-react";
import { appearances, setAppearance, usePreviewAppearance } from "./appearance";
import styles from "./AppearancePicker.module.css";

const names = {
  light: "Light",
  dark: "Dark",
  darker: "Darker",
  darkest: "Darkest",
} as const;

/**
 * Which Discord chat colours the preview is drawn in. It reads like the label
 * it replaces ("Discord dark"), and it is separate from the app theme because
 * the members reading the message chose their own Discord appearance.
 */
export function AppearancePicker() {
  const appearance = usePreviewAppearance();
  return (
    <label className={styles.picker}>
      <span>
        Discord <span className="visually-hidden">appearance</span>
      </span>
      <span className={styles.field}>
        <select
          value={appearance}
          onChange={(event) =>
            setAppearance(event.target.value as typeof appearance)
          }
        >
          {appearances.map((name) => (
            <option key={name} value={name}>
              {names[name]}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>
  );
}
