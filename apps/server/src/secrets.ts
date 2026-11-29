import { readFileSync } from "node:fs";

/**
 * Secret files are read in the encodings that say what they are: UTF-8, with
 * or without a byte-order mark, and UTF-16 LE or BE with a byte-order mark
 * (what Windows PowerShell 5 `echo … > file` and Notepad's "Unicode" option
 * write). UTF-16 without a BOM is not guessed at: some UTF-8 files read as
 * a different but clean value in it, so a file that isn't valid UTF-8, or
 * holds a NUL byte, is refused instead.
 */
export function decodeSecret(bytes: Uint8Array): string {
  const [first, second] = bytes;
  if (first === 0xef && second === 0xbb && bytes[2] === 0xbf)
    return strict("utf-8", bytes.subarray(3));
  if (first === 0xff && second === 0xfe)
    return strict("utf-16le", bytes.subarray(2));
  if (first === 0xfe && second === 0xff)
    return strict("utf-16be", bytes.subarray(2));
  if (bytes.includes(0)) throw new Error("Not UTF-8 text");
  return strict("utf-8", bytes);
}

function strict(encoding: string, bytes: Uint8Array) {
  return new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(
    bytes,
  );
}

/** Emoji sequences legitimately hold joiners and variation selectors, so they are set aside before the check. */
const emoji = /\p{RGI_Emoji}/gv;
/**
 * Control characters (NUL, line breaks inside the value), format characters
 * and everything Unicode says renders as nothing when unsupported
 * (Default_Ignorable_Code_Point: joiners, fillers, variation selectors).
 * Visible combining accents are not in these sets.
 */
const hidden =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;

const invisible = (value: string) => hidden.test(value.replace(emoji, ""));

const recreate =
  'Recreate it as plain text on one line, saved as UTF-8 (see "Secret files" in the README).';

function unreadable(source: string, error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ENOENT" || code === "ENOTDIR")
    return `${source} doesn't exist. Create it, or fix the path. ${recreate}`;
  if (code === "EACCES" || code === "EPERM") {
    const uid = process.getuid?.();
    return `${source} can't be read by the user the server runs as${uid === undefined ? "" : ` (uid ${uid})`}. Give that user read access to the file (see "Secret files" in the README).`;
  }
  return `${source} can't be read. Check that it is a readable file. ${recreate}`;
}

/**
 * A secret from `${name}_FILE` (which wins) or `${name}`, without surrounding
 * whitespace or line endings, which are never part of a token or password.
 * Errors name the variable and file but never repeat what is in them.
 */
export function readSecret(
  env: NodeJS.ProcessEnv,
  name: string,
  resolvePath: (path: string) => string,
  { spaces = false } = {},
): string | undefined {
  const file = env[`${name}_FILE`];
  let raw = env[name];
  let source = name;
  if (file) {
    const path = resolvePath(file);
    source = `${name}_FILE (${path})`;
    let bytes: Buffer;
    try {
      bytes = readFileSync(path);
    } catch (error) {
      throw new Error(unreadable(source, error), { cause: error });
    }
    try {
      raw = decodeSecret(bytes);
    } catch {
      throw new Error(
        `${source} is not saved as UTF-8 text. Save it as UTF-8 (PowerShell: Set-Content -Encoding utf8; Notepad: "UTF-8"). ${recreate}`,
      );
    }
  }
  if (raw === undefined) return undefined;
  const value = raw.trim();
  const fix = file ? ` ${recreate}` : "";
  if (!value) throw new Error(`${source} is empty.${fix}`);
  if (invisible(value))
    throw new Error(
      `${source} contains invisible or control characters, such as a NUL or a line break inside the value.${fix}`,
    );
  if (!spaces && /\s/.test(value))
    throw new Error(`${source} must not contain spaces.${fix}`);
  return value;
}
