import { useState, type CSSProperties } from "react";
import { ImageOff } from "lucide-react";
import { isAcceptedLink, type AttachmentDraft } from "@embed-dash/shared";
import { fitMedia, keptInDiscord, mediaBox, previewSource } from "./media";
import styles from "./DiscordPreview.module.css";

type Kind = "image" | "thumbnail" | "authorIcon" | "footerIcon";

const sizes: Record<Kind, [number, number]> = {
  image: [400, 200],
  thumbnail: [80, 80],
  authorIcon: [24, 24],
  footerIcon: [20, 20],
};
const labels: Partial<Record<Kind, string>> = {
  image: "Embed image",
  thumbnail: "Embed thumbnail",
};

/**
 * What the preview loads for a picture link, with an `attachment://` name
 * swapped for the uploaded file it points to. Null when Discord wouldn't show
 * the link at all (it also fails validation); empty when it names a file that
 * isn't attached, which is shown as a picture that didn't load.
 */
export const mediaSource = (
  url: string,
  attachments: readonly AttachmentDraft[],
) =>
  url.trim() && isAcceptedLink(url, true)
    ? previewSource(url.trim(), attachments)
    : null;

/** A picture's size once loaded, for the link it was loaded from. */
interface Loaded {
  src: string;
  width: number;
  height: number;
}

/**
 * Every picture in an embed. A link that doesn't load shows a placeholder in
 * its place, the way Discord marks a broken image, so the layout stays true.
 * The large image and the thumbnail are drawn at the size Discord fits them
 * to; `onFit` hears the large image's, which can set the embed's width.
 */
export function Media({
  url,
  kind,
  attachments,
  onFit,
}: {
  url: string;
  kind: Kind;
  attachments: readonly AttachmentDraft[];
  onFit?: (fitted: Loaded) => void;
}) {
  const [failed, setFailed] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const src = mediaSource(url, attachments);
  if (src === null) return null;
  const [width, height] = sizes[kind];
  const box = kind === "image" || kind === "thumbnail" ? mediaBox[kind] : null;
  const fitted =
    box && loaded?.src === src
      ? fitMedia(loaded.width, loaded.height, box)
      : null;
  const label = labels[kind];
  if (!src || failed === src) {
    // Not a failure: the file is in Discord, and the edit keeps it.
    const kept = keptInDiscord(url.trim(), attachments);
    return (
      <span
        className={`${styles[kind]} ${styles.broken}`}
        role={label ? "img" : undefined}
        aria-label={
          label
            ? `${label} (${kept ? "kept in Discord, not shown here" : "didn’t load"})`
            : undefined
        }
      >
        {label && <ImageOff aria-hidden="true" />}
      </span>
    );
  }
  return (
    <img
      className={styles[kind]}
      src={src}
      alt={label ?? ""}
      width={width}
      height={height}
      loading={kind === "image" ? "lazy" : undefined}
      style={fitted ? fittedStyle(kind, fitted) : undefined}
      onLoad={(event) => {
        const { naturalWidth, naturalHeight } = event.currentTarget;
        // A picture with no size of its own (some SVGs) keeps the default box.
        if (!box || !naturalWidth || !naturalHeight) return;
        setLoaded({ src, width: naturalWidth, height: naturalHeight });
        if (onFit)
          onFit({ src, ...fitMedia(naturalWidth, naturalHeight, box) });
      }}
      onError={() => setFailed(src)}
    />
  );
}

/*
 * The large image fills the embed up to its fitted width, so it still shrinks
 * in a narrow chat; the thumbnail is drawn at exactly its fitted size.
 */
const fittedStyle = (
  kind: Kind,
  { width, height }: { width: number; height: number },
): CSSProperties =>
  kind === "image"
    ? ({
        "--image-fit": `${width}px`,
        aspectRatio: `${width} / ${height}`,
      } as CSSProperties)
    : { width, height };
