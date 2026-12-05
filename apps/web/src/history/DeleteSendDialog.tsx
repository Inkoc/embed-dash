import { Check, CircleCheck, CircleX, Minus } from "lucide-react";
import choiceStyles from "../ui/Choice.module.css";
import { createPortal } from "react-dom";
import { useState } from "react";
import {
  deleteSendResponseSchema,
  messageTitle,
  type HistoryDetail,
  type DeleteSendResponse,
} from "@embed-dash/shared";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import styles from "./DeleteSendDialog.module.css";

export function DeleteSendDialog({
  send,
  csrfToken,
  onClose,
  onRemoved,
  onChanged,
}: {
  send: HistoryDetail;
  csrfToken: string;
  onClose: () => void;
  onRemoved: () => void;
  onChanged: () => void;
}) {
  const [alsoDeleteFromDiscord, setDiscord] = useState(
    send.status !== "cancelled",
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<DeleteSendResponse | null>(null);
  const hasForum = send.targets.some((t) => t.channelKind === "forum");
  const missing = send.targets.filter((t) => !t.messageId).length;
  async function remove() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/sends/${send.id}/delete`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({ alsoDeleteFromDiscord }),
      });
      if (!response.ok) {
        setError(
          response.status === 409
            ? "Another operation is running. Wait for it to finish, then retry."
            : "Could not delete this send. Try again.",
        );
        return;
      }
      const result = deleteSendResponseSchema.parse(await response.json());
      setOutcome(result);
      if (!result.removed) onChanged();
    } catch {
      setError(
        "Could not confirm deletion. Check your connection, then retry.",
      );
    } finally {
      setPending(false);
    }
  }
  const close = () => {
    if (!pending) {
      if (outcome?.removed) onRemoved();
      else onClose();
    }
  };
  return createPortal(
    <ConfirmDialog
      open
      title={
        outcome?.removed
          ? "Send removed"
          : outcome
            ? "Some copies weren’t deleted"
            : send.status === "cancelled"
              ? "Remove this cancelled send?"
              : "Delete this send?"
      }
      hideCancel={!!outcome?.removed}
      tone={outcome?.removed ? "primary" : "danger"}
      focusTitle={!!outcome || !!error}
      confirmLabel={
        pending
          ? alsoDeleteFromDiscord
            ? "Deleting…"
            : "Removing…"
          : outcome?.removed
            ? "Done"
            : !alsoDeleteFromDiscord
              ? "Remove from History"
              : outcome
                ? "Retry deletion"
                : "Delete send"
      }
      cancelLabel="Keep in History"
      pending={pending}
      onCancel={close}
      onConfirm={() => (outcome?.removed ? onRemoved() : void remove())}
    >
      <div className={styles.body}>
        {outcome && (
          <div role="status">
            <p>
              {outcome.removed
                ? "Removed from History."
                : "Some copies could not be deleted. This send is still in History. Retry, or uncheck Also delete from Discord to remove only the History entry."}
            </p>
            <ul className={styles.results}>
              {outcome.results.map((result) => (
                <li key={result.targetId} data-status={result.status}>
                  <span
                    className={
                      result.status === "failed"
                        ? styles.failed
                        : result.status === "skipped"
                          ? styles.skipped
                          : styles.deleted
                    }
                  >
                    {result.status === "failed" ? (
                      <CircleX aria-hidden="true" />
                    ) : result.status === "skipped" ? (
                      <Minus aria-hidden="true" />
                    ) : (
                      <CircleCheck aria-hidden="true" />
                    )}
                  </span>
                  <span>
                    #{result.channelName}:{" "}
                    <strong>
                      {result.status === "failed"
                        ? "Failed"
                        : result.status === "already-deleted"
                          ? "Already deleted"
                          : result.status === "skipped"
                            ? "Skipped — no message ID"
                            : "Deleted"}
                    </strong>
                    {result.status === "failed" && <> — {result.reason}</>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p>
          <strong>{messageTitle(send.payload)}</strong> · {send.targets.length}{" "}
          {send.targets.length === 1 ? "channel" : "channels"}
        </p>
        {!outcome?.removed && (
          <>
            <p>
              {send.status === "cancelled"
                ? "This cancelled send was never delivered. Remove its History entry."
                : "Remove this send from History and, if selected, Discord. Deleted copies cannot be restored."}
            </p>
            {send.status !== "cancelled" && (
              <label className={choiceStyles.row}>
                <input
                  className={choiceStyles.input}
                  type="checkbox"
                  checked={alsoDeleteFromDiscord}
                  disabled={pending}
                  onChange={(event) => setDiscord(event.target.checked)}
                />
                <span className={choiceStyles.mark} aria-hidden="true">
                  <Check />
                </span>
                Also delete from Discord
              </label>
            )}
            {hasForum && (
              <p>
                The forum post’s thread may remain after its message is deleted.
              </p>
            )}
            {!alsoDeleteFromDiscord && send.status !== "cancelled" && (
              <p>Discord copies will stay in their channels.</p>
            )}
            {!!missing && send.status !== "cancelled" && (
              <p>
                {missing} {missing === 1 ? "copy has" : "copies have"} no
                message ID and cannot be removed from Discord. They won’t block
                removal from History.
              </p>
            )}
          </>
        )}
        {pending && (
          <p role="status">
            Deleting copies. Keep this dialog open while Discord responds.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </ConfirmDialog>,
    document.body,
  );
}
