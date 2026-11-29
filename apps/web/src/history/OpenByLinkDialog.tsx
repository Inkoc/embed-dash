import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert } from "lucide-react";
import { parseMessageReference } from "@embed-dash/shared";
import { FailureDetail } from "../ui/FailureDetail";
import dialogStyles from "../ui/ConfirmDialog.module.css";
import { keepTabInside } from "../ui/dialogTab";
import fieldStyles from "../compose/TextControl.module.css";
import type { ImportFailure } from "./importApi";
import styles from "./OpenByLinkDialog.module.css";

interface Props {
  open: boolean;
  /** While the server is checking the message: the only time Open message is disabled. */
  pending: boolean;
  /** Why the server wouldn't open the message. */
  error: ImportFailure | null;
  onSubmit: (reference: string) => void;
  onCancel: () => void;
}

/**
 * Asks for a message link, or a channel ID and a message ID, to edit a message
 * the bot posted whether or not this app sent it. The shape is checked as the
 * field is left; whether the bot posted it, and can still edit it, is the
 * server's to say.
 */
export function OpenByLinkDialog({
  open,
  pending,
  error,
  onSubmit,
  onCancel,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [left, setLeft] = useState(false);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setValue("");
      setLeft(false);
      element.showModal();
      input.current?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const parsed = parseMessageReference(value);
  const problem = left && !parsed.ok ? parsed.error : undefined;
  const describedBy = [
    `${id}-hint`,
    problem && `${id}-problem`,
    error && `${id}-error`,
  ]
    .filter(Boolean)
    .join(" ");

  // Rendered at the end of the page so a view's own button styles don't reach the dialog.
  return createPortal(
    <dialog
      ref={dialog}
      className={`${dialogStyles.dialog} ${styles.dialog}`}
      aria-labelledby={`${id}-title`}
      onClose={onCancel}
      onKeyDown={keepTabInside}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <form
        className={dialogStyles.sheet}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!parsed.ok) {
            setLeft(true);
            input.current?.focus();
            return;
          }
          onSubmit(value.trim());
        }}
      >
        <h2 id={`${id}-title`}>Edit a message by link</h2>
        <p className={dialogStyles.body}>
          Open a message the bot posted, even one that wasn’t sent from here,
          and edit it.
        </p>
        <div className={fieldStyles.control}>
          <div className={fieldStyles.top}>
            <label htmlFor={`${id}-reference`}>Message link or IDs</label>
          </div>
          <input
            ref={input}
            id={`${id}-reference`}
            className={fieldStyles.field}
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://discord.com/channels/…"
            value={value}
            aria-invalid={problem || error ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => setValue(event.target.value)}
            onBlur={() => setLeft(true)}
          />
          <p id={`${id}-hint`} className={styles.hint}>
            In Discord, choose Copy Message Link on the message, or enter its
            channel ID and message ID with a space between. The bot needs Read
            Message History in that channel.
          </p>
          {problem && (
            <p id={`${id}-problem`} className={fieldStyles.problem}>
              <CircleAlert aria-hidden="true" />
              <span>{problem}</span>
            </p>
          )}
          {error && (
            <div id={`${id}-error`} role="alert" className={styles.failure}>
              <p className={fieldStyles.problem}>
                <CircleAlert aria-hidden="true" />
                <span>{error.reason}</span>
              </p>
              {error.reasons.length > 0 && (
                <ul className={styles.reasons}>
                  {error.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
              <FailureDetail error={error} />
            </div>
          )}
        </div>
        <div className={dialogStyles.actions}>
          <button
            type="button"
            className={dialogStyles.cancel}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="submit"
            className={dialogStyles.primary}
            disabled={pending}
          >
            {pending ? "Opening…" : "Open message"}
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}
