import type { AttachmentDraft } from "@embed-dash/shared";
import { attachmentName, isImportedFileId } from "@embed-dash/shared";
import { contentUrl, isImage } from "../compose/uploads";

/** What an `attachment://` link shows locally: the stored image, or nothing when no attached image has that name. */
export function previewSource(
  url: string,
  attachments: readonly AttachmentDraft[],
): string {
  const name = attachmentName(url);
  if (name === null) return url;
  const file = attachments.find((item) => item.filename === name);
  return file && isImage(file) && !isImportedFileId(file.id)
    ? contentUrl(file.id)
    : "";
}

/** Whether an `attachment://` link names a file Discord holds, which the preview has no copy of to show. */
export function keptInDiscord(
  url: string,
  attachments: readonly AttachmentDraft[],
): boolean {
  const name = attachmentName(url);
  return (
    name !== null &&
    attachments.some(
      (item) => item.filename === name && isImportedFileId(item.id),
    )
  );
}
