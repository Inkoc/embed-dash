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

/** The box Discord fits each embed picture into (tokens.css draws the same sizes before a picture loads). */
export const mediaBox = {
  image: { width: 400, height: 300 },
  thumbnail: { width: 80, height: 80 },
} as const;

/**
 * An image at least this wide, once fitted, sets the embed's width: Discord
 * caps the embed at the image plus its bar and padding, so text wraps at the
 * image's edge instead of running out to the embed's usual cap.
 */
export const widthSettingImage = 300;

/**
 * The size Discord shows a picture at: scaled down, never up, to fit the box,
 * keeping its proportions, rounded the way Discord's client rounds them.
 */
export function fitMedia(
  width: number,
  height: number,
  box: { width: number; height: number },
) {
  const across = width > box.width ? box.width / width : 1;
  let w = Math.round(width * across);
  let h = Math.round(height * across);
  const down = h > box.height ? box.height / h : 1;
  w = Math.round(w * down);
  h = Math.round(h * down);
  return { width: w, height: h };
}
