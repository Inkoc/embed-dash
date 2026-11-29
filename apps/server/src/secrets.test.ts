import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "vitest";
import { decodeSecret, readSecret } from "./secrets.js";

const secret = "Fixture-Secret.42";
const dir = mkdtempSync(join(tmpdir(), "embed-secrets-"));
afterAll(() => rmSync(dir, { recursive: true }));

const utf16be = (text: string) => Buffer.from(text, "utf16le").swap16();
const bom = { le: [0xff, 0xfe], be: [0xfe, 0xff], utf8: [0xef, 0xbb, 0xbf] };

function fromFile(bytes: Uint8Array, options?: { spaces?: boolean }) {
  const file = join(dir, "secret");
  writeFileSync(file, bytes);
  return readSecret({ TOKEN_FILE: file }, "TOKEN", (path) => path, options);
}

const encodings: [string, (text: string) => Buffer][] = [
  ["UTF-8", (text) => Buffer.from(text)],
  ["UTF-8 with BOM", (text) => Buffer.from(`\ufeff${text}`)],
  ["UTF-16 LE with BOM", (text) => Buffer.from(`\ufeff${text}`, "utf16le")],
  ["UTF-16 BE with BOM", (text) => utf16be(`\ufeff${text}`)],
];

test.each(encodings)("reads %s with any line ending", (_name, encode) => {
  for (const ending of ["", "\n", "\r\n", "\r\n\r\n", "  \t\n"])
    expect(fromFile(encode(`${secret}${ending}`))).toBe(secret);
  expect(fromFile(encode(` \t${secret}\r\n`))).toBe(secret);
});

test.each(
  [
    "пароль-42",
    "Пароль",
    "pass雪",
    "密码",
    "密码🔐x",
    "zażółć-gęślą",
    "🔐 safe ❤\ufe0f 👨\u200d👩\u200d👧",
  ].flatMap((text) =>
    encodings.map(([name, encode]) => [text, name, encode] as const),
  ),
)("reads the password %s from %s", (text, _name, encode) => {
  for (const ending of ["", "\n", "\r\n"])
    expect(fromFile(encode(`${text}${ending}`), { spaces: true })).toBe(text);
});

const utf8Advice =
  /is not saved as UTF-8 text\. Save it as UTF-8 \(PowerShell: Set-Content -Encoding utf8; Notepad: "UTF-8"\)/;

test.each(
  [secret, "пароль-42", "Пароль", "pass雪", "密码", "🔐🔐"].flatMap((text) =>
    [
      ["LE", Buffer.from(`${text}\r\n`, "utf16le")],
      ["BE", utf16be(`${text}\r\n`)],
      ["LE without a line ending", Buffer.from(text, "utf16le")],
      ["BE without a line ending", utf16be(text)],
    ].map(([order, bytes]) => [text, order, bytes] as const),
  ),
)(
  "refuses %s in BOM-less UTF-16 %s, with the advice",
  (text, _order, bytes) => {
    const read = () => fromFile(bytes as Buffer);
    // Some of these bytes are valid UTF-8 without a NUL (Cyrillic, some CJK):
    // then the UTF-8 reading is refused for its control characters instead.
    expect(read).toThrow(/is not saved as UTF-8 text|invisible or control/);
    expect(read).toThrow("saved as UTF-8");
    expect(read).not.toThrow(text);
  },
);

test.each([
  ["a\nb\n"],
  ["a\r\nb"],
  ["a\nb"],
  ["a\u0001b\u0002"],
  ["\u0001a\u0002b\u0003c"],
  ["ab\ncd\nef\n"],
  ["Fixture\tSecret"],
])("valid UTF-8 %j is read as it is and refused", (text) => {
  expect(decodeSecret(Buffer.from(text))).toBe(text);
  expect(() => fromFile(Buffer.from(text))).toThrow(
    /invisible or control|must not contain spaces/,
  );
});

test.each([
  ["multi-line UTF-8 with a stray NUL", Buffer.from("ab\ncd\0\n")],
  ["UTF-8 ending in a NUL", Buffer.from("abc\0")],
  [
    "BOM-less UTF-16 with an invisible character",
    Buffer.from(`${secret}\u200b\r\n`, "utf16le"),
  ],
  [
    "BOM-less UTF-16 with alternating controls",
    Buffer.from("a\u0001b\u0002", "utf16le"),
  ],
])("refuses %s with the UTF-8 advice", (_name, bytes) => {
  expect(() => fromFile(bytes)).toThrow(utf8Advice);
});

test.each([
  ["empty", Buffer.alloc(0), "is empty"],
  ["blank lines", Buffer.from("\r\n \n"), "is empty"],
  ["a BOM alone", Buffer.from(bom.le), "is empty"],
  ["NUL", Buffer.from(`${secret}\0x`), "not saved as UTF-8"],
  ["NUL only", Buffer.from([0, 0, 0]), "not saved as UTF-8"],
  ["two lines", Buffer.from(`${secret}\nsecond`), "invisible or control"],
  ["escape", Buffer.from(`${secret}\x1b`), "invisible or control"],
  ["zero-width space", Buffer.from(`${secret}\u200b1`), "invisible or control"],
  ["inner BOM", Buffer.from(`a\ufeff${secret}`), "invisible or control"],
  [
    "NUL in UTF-16 with BOM",
    Buffer.from(`\ufeff${secret}\0x`, "utf16le"),
    "invisible or control",
  ],
  ["trailing NUL", Buffer.from(`${secret}x\0`), "not saved as UTF-8"],
  ["NUL padding", Buffer.from(`${secret}\0\0\0`), "not saved as UTF-8"],
  ["grapheme joiner", Buffer.from(`${secret}\u034f`), "invisible or control"],
  ["Hangul filler", Buffer.from(`\u3164${secret}`), "invisible or control"],
  ["soft hyphen", Buffer.from(`a\u00ad${secret}`), "invisible or control"],
  ["word joiner", Buffer.from(`${secret}\u2060`), "invisible or control"],
  [
    "lone variation selector",
    Buffer.from(`${secret}\ufe0f`),
    "invisible or control",
  ],
  ["bidi override", Buffer.from(`\u202e${secret}`), "invisible or control"],
  ["invalid UTF-8", Buffer.from([0x66, 0xc3, 0x28]), "not saved as UTF-8"],
  [
    "odd-length UTF-16",
    Buffer.concat([
      Buffer.from(bom.le),
      Buffer.from("abc", "utf16le"),
      Buffer.from([0x61]),
    ]),
    "not saved as UTF-8",
  ],
  ["inner space", Buffer.from(`${secret} x`), "must not contain spaces"],
])("rejects %s, naming the file but not its contents", (_name, bytes, why) => {
  const read = () => fromFile(bytes);
  expect(read).toThrow(why);
  expect(read).toThrow(join(dir, "secret"));
  expect(read).toThrow("TOKEN_FILE");
  expect(read).toThrow("plain text on one line");
  try {
    read();
  } catch (error) {
    expect((error as Error).message).not.toContain(secret);
  }
});

test("a password may hold inner spaces but not line breaks", () => {
  expect(fromFile(Buffer.from(" correct horse \r\n"), { spaces: true })).toBe(
    "correct horse",
  );
  expect(() =>
    fromFile(Buffer.from("correct\nhorse"), { spaces: true }),
  ).toThrow("invisible or control");
});

test("variables are checked the same way, and the file wins", () => {
  const file = join(dir, "winner");
  writeFileSync(file, `${secret}\n`);
  const read = (env: NodeJS.ProcessEnv) =>
    readSecret(env, "TOKEN", (path) => path);
  expect(read({})).toBeUndefined();
  expect(read({ TOKEN: ` ${secret}\n` })).toBe(secret);
  expect(read({ TOKEN: "env", TOKEN_FILE: file })).toBe(secret);
  expect(() => read({ TOKEN: " " })).toThrow("TOKEN is empty.");
  expect(() => read({ TOKEN: `${secret}\u200b` })).toThrow(
    "TOKEN contains invisible or control characters",
  );
});

test("visible combining accents are kept", () => {
  expect(fromFile(Buffer.from("cafe\u0301-ñ\u0303"))).toBe(
    "cafe\u0301-ñ\u0303",
  );
});

test("a missing or unreadable file is named with what to do, never its contents", () => {
  const read = (path: string) => () =>
    readSecret({ TOKEN_FILE: path }, "TOKEN", (file) => file);
  const missing = join(dir, "missing");
  expect(read(missing)).toThrow(`TOKEN_FILE (${missing}) doesn't exist.`);
  expect(read(missing)).toThrow("plain text on one line");
  expect(read(dir)).toThrow(`TOKEN_FILE (${dir}) can't be read.`);
  const locked = join(dir, "locked");
  writeFileSync(locked, secret, { mode: 0o000 });
  // Root reads any file, so the permission case only shows for other users.
  if (process.getuid?.() !== 0) {
    expect(read(locked)).toThrow(
      `TOKEN_FILE (${locked}) can't be read by the user the server runs as (uid ${process.getuid?.()}).`,
    );
    expect(read(locked)).not.toThrow(secret);
  }
});
