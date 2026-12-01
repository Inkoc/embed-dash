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
  const [alsoDeleteFromDiscord, setDiscord] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState<DeleteSendResponse | null>(null);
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
      title={outcome?.removed ? "Send removed" : "Delete this send?"}
      confirmLabel={
        pending
          ? "Deleting…"
          : outcome?.removed
            ? "Done"
            : outcome
              ? "Retry deletion"
              : "Delete send"
      }
      cancelLabel={outcome?.removed ? "Close" : "Keep in History"}
      pending={pending}
      onCancel={close}
      onConfirm={() => (outcome?.removed ? onRemoved() : void remove())}
    >
      <div className={styles.body}>
        <p>
          <strong>{messageTitle(send.payload)}</strong> · {send.targets.length}{" "}
          {send.targets.length === 1 ? "channel" : "channels"}
        </p>
        {!outcome?.removed && (
          <>
            <p>
              This removes the send from History. Deleting Discord copies cannot
              be undone.
            </p>
            <label className={styles.choice}>
              <input
                type="checkbox"
                checked={alsoDeleteFromDiscord}
                disabled={pending}
                onChange={(event) => setDiscord(event.target.checked)}
              />
              Also delete from Discord
            </label>
            {!alsoDeleteFromDiscord && (
              <p>Discord copies will stay in their channels.</p>
            )}
            {!!missing && (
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
        {outcome && (
          <div role="status">
            <p>
              {outcome.removed
                ? "Removed from History."
                : "Some copies could not be deleted. This send is still in History. Retry, or uncheck Also delete from Discord to remove only the History entry."}
            </p>
            <ul className={styles.results}>
              {outcome.results.map((result) => (
                <li key={result.targetId}>
                  #{result.channelName}:{" "}
                  {result.status === "failed"
                    ? `Failed — ${result.reason}`
                    : result.status === "already-deleted"
                      ? "Already deleted"
                      : result.status === "skipped"
                        ? "Skipped — no message ID"
                        : "Deleted"}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </ConfirmDialog>,
    document.body,
  );
}
