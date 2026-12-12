import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./ConfirmDialog.module.css";
import { keepTabInside } from "./dialogTab";

interface Props {
  open: boolean;
  pending?: boolean;
  hideCancel?: boolean;
  focusTitle?: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red only when the action destroys work; sending is an ordinary, deliberate step. */
  tone?: "danger" | "primary";
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before something that can't be undone; Cancel has focus, so Enter is the safe answer. */
export function ConfirmDialog({
  open,
  pending = false,
  hideCancel = false,
  focusTitle = false,
  title,
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "danger",
  onConfirm,
  onCancel,
}: Props) {
  const titleId = useId();
  const bodyId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      (cancel.current ?? confirm.current)?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  useEffect(() => {
    if (open && focusTitle && !pending) heading.current?.focus();
  }, [open, focusTitle, pending, title]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
      onClose={onCancel}
      onKeyDown={keepTabInside}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className={styles.sheet}>
        <h2 ref={heading} tabIndex={-1} id={titleId}>
          {title}
        </h2>
        <div id={bodyId} className={styles.body}>
          {children}
        </div>
        <div className={styles.actions}>
          {!hideCancel && (
            <button
              disabled={pending}
              ref={cancel}
              data-dialog-cancel
              type="button"
              className={styles.cancel}
              onClick={onCancel}
            >
              {cancelLabel}
            </button>
          )}
          <button
            ref={confirm}
            disabled={pending}
            type="button"
            className={styles[tone]}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
